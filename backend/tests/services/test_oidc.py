from __future__ import annotations

import base64
import gzip
import json
from collections.abc import Callable
from dataclasses import replace
from typing import Any
from urllib.parse import parse_qsl, urlsplit

import httpx
import pytest

from app.core.errors import ApiError
from app.core.sso_state import SsoState
from app.services import oidc
from tests.conftest import as_sent, make_settings

STATE = SsoState(
    state="the-state",
    nonce="the-nonce",
    # The example of RFC 7636, appendix B.
    verifier="dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
    redirect_uri="https://gateway.test/api/v1/auth/sso/callback",
    token_endpoint="https://idp.example/token",
    client_id="paper less",
    auth="basic",
)
CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
DOCUMENT = {
    "authorization_endpoint": "https://idp.example/authorize",
    "token_endpoint": "https://idp.example/token",
}
DISCOVERY = "https://idp.example/.well-known/openid-configuration"


class Idp:
    """Answers with whatever the test has put into it."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.answer: Callable[[], httpx.Response] = lambda: httpx.Response(200, json=DOCUMENT)

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        return as_sent(self.answer())

    def respond(self, *args: Any, **kwargs: Any) -> None:
        self.answer = lambda: httpx.Response(*args, **kwargs)


@pytest.fixture
def idp() -> Idp:
    return Idp()


@pytest.fixture
def http(idp: Idp) -> httpx.AsyncClient:
    return oidc.create_idp_client(make_settings(), httpx.MockTransport(idp))


def _id_token(claims: Any) -> str:
    text = claims if isinstance(claims, bytes) else json.dumps(claims).encode()
    return f"e30.{base64.urlsafe_b64encode(text).rstrip(b'=').decode()}.c2ln"


# ── Addresses ────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "url",
    ["https://idp.example/authorize", "http://idp:9000/a", "https://idp.example",
     "https://idp.example/authorize?p=policy", "https://[::1]:9000/a"],
)  # fmt: skip
def test_an_endpoint(url):
    assert oidc.endpoint_url(url) == url


@pytest.mark.parametrize(
    "url",
    [None, 1, "", "/authorize", "//idp.example/a", "ftp://idp.example", "javascript:alert(1)",
     "https://", "https:///a", "https://user:pw@idp.example/a", "https://user@idp.example/a",
     "https://idp.example/a#b", "https://idp.example/a#", "https://idp.example:port/a",
     "https://idp.example:99999/a", "https://idp.example/a b", "https://idp\n.example/a",
     "https://good.example\\@evil.example/", "https://ídp.example/a", "https://[broken/a"],
)  # fmt: skip
def test_no_endpoint(url):
    assert oidc.endpoint_url(url) is None


@pytest.mark.parametrize(
    ("methods", "auth"),
    [
        (["client_secret_basic"], "basic"),
        (["private_key_jwt", "client_secret_basic"], "basic"),
        (["client_secret_basic", "client_secret_post"], "post"),
        (["client_secret_post"], "post"),
        (["private_key_jwt"], "post"),
        ([], "post"),
        (None, "post"),
        ("client_secret_basic", "post"),
    ],
)
def test_how_the_client_authenticates(methods, auth):
    """As django-allauth does it, or a client that works for Paperless-ngx is refused here."""
    assert oidc.choose_client_auth(methods) == auth
    assert oidc.choose_client_auth(methods, "client_secret_basic") == "basic"
    assert oidc.choose_client_auth(methods, "client_secret_post") == "post"


# ── Discovery ────────────────────────────────────────────────────────────────


async def test_discovery(http, idp):
    endpoints = await oidc.discover(http, DISCOVERY)
    assert endpoints == oidc.Endpoints(*DOCUMENT.values(), "post", None)
    [request] = idp.requests
    assert (request.method, str(request.url)) == ("GET", DISCOVERY)
    assert request.headers["user-agent"] == "simple-paperless"
    assert "authorization" not in request.headers

    for value, expected in (("https://idp.example/me", "https://idp.example/me"), ("/me", None)):
        idp.respond(200, json={**DOCUMENT, "userinfo_endpoint": value})
        assert (await oidc.discover(http, DISCOVERY)).userinfo == expected


@pytest.mark.parametrize(
    "answer",
    [
        {"status_code": 404, "json": DOCUMENT},
        {"status_code": 302, "headers": {"Location": "https://other.example/"}},
        {"status_code": 200, "text": "<html>"},
        {"status_code": 200, "json": [DOCUMENT]},
        {"status_code": 200, "content": b"[" * 100_000},
        {"status_code": 200, "json": {**DOCUMENT, "token_endpoint": None}},
        {"status_code": 200, "json": {**DOCUMENT, "authorization_endpoint": "javascript:x"}},
        *(
            {"status_code": 200, "json": {**DOCUMENT, name: "http://idp.example/x"}}
            for name in ("authorization_endpoint", "token_endpoint", "userinfo_endpoint")
        ),
        {"status_code": 200, "json": {**DOCUMENT, "padding": "x" * oidc.MAX_ANSWER_BYTES}},
    ],
)
async def test_discovery_that_cannot_be_used(http, idp, caplog, answer):
    idp.respond(**answer)
    with pytest.raises(ApiError) as error:
        await oidc.discover(http, DISCOVERY)
    assert (error.value.status_code, error.value.code) == (502, "sso_unavailable")
    # A redirect was not followed.
    assert len(idp.requests) == 1
    assert "discovery document is unusable" in caplog.text


async def test_a_provider_without_https(http, idp):
    """At home, or in the network of the containers: there is nothing to fall back from."""
    document = {
        "authorization_endpoint": "http://idp:9000/authorize",
        "token_endpoint": "http://idp:9000/token",
        "userinfo_endpoint": "https://idp.example/me",
    }
    idp.respond(200, json=document)
    endpoints = await oidc.discover(http, "http://idp:9000/.well-known/openid-configuration")
    assert (endpoints.authorization, endpoints.token, endpoints.userinfo) == (*document.values(),)


async def test_a_compressed_answer_is_not_unpacked(http, idp, caplog):
    packed = gzip.compress(json.dumps({**DOCUMENT, "x": "x" * 50_000_000}).encode())
    assert len(packed) < oidc.MAX_ANSWER_BYTES

    class Body(httpx.AsyncByteStream):
        read = False

        async def __aiter__(self):
            self.read = True
            yield packed

    for encoding in ("gzip", "GZIP", "identity, gzip", "br"):
        body = Body()
        idp.respond(200, headers={"Content-Encoding": encoding}, stream=body)
        with pytest.raises(ApiError) as error:
            await oidc.discover(http, DISCOVERY)
        assert error.value.code == "sso_unavailable"
        assert not body.read
    assert caplog.text.count("the answer is compressed") == 4
    assert idp.requests[0].headers["accept-encoding"] == "identity"

    idp.respond(200, headers={"Content-Encoding": "identity"}, json=DOCUMENT)
    assert (await oidc.discover(http, DISCOVERY)).token == DOCUMENT["token_endpoint"]


async def test_an_address_for_discovery_that_is_none(http, idp):
    with pytest.raises(ApiError):
        await oidc.discover(http, "file:///etc/passwd")
    assert idp.requests == []


# ── The authorization request ────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("endpoint", "own"),
    [
        ("https://idp.example/authorize", {}),
        ("https://idp.example/authorize?p=a%2Bb&x", {"p": "a+b", "x": ""}),
    ],
)
def test_the_authorization_address(endpoint, own):
    url = oidc.authorization_url(endpoint, STATE, "openid groups")
    assert url.startswith(endpoint)
    assert dict(parse_qsl(urlsplit(url).query, keep_blank_values=True)) == {
        **own,
        "response_type": "code",
        "client_id": "paper less",
        "redirect_uri": STATE.redirect_uri,
        "scope": "openid groups",
        "state": "the-state",
        "nonce": "the-nonce",
        "code_challenge": CHALLENGE,
        "code_challenge_method": "S256",
    }
    assert STATE.verifier not in url
    # Some servers take a plus for a plus.
    assert "scope=openid%20groups" in url


# ── The token request ────────────────────────────────────────────────────────

FORM = {
    "grant_type": "authorization_code",
    "code": "the-code",
    "redirect_uri": STATE.redirect_uri,
    "code_verifier": STATE.verifier,
}


@pytest.mark.parametrize(
    ("auth", "secret", "basic", "in_body"),
    [
        # Byte for byte, not form-encoded.
        ("basic", "a+b/c=d%20e f:g", b"paper less:a+b/c=d%20e f:g", {}),
        ("post", "a:b%c", None, {"client_id": "paper less", "client_secret": "a:b%c"}),
        ("basic", "", None, {"client_id": "paper less"}),
        ("post", "", None, {"client_id": "paper less"}),
    ],
)
async def test_the_token_request(http, idp, auth, secret, basic, in_body):
    id_token = _id_token({})
    idp.respond(200, json={"id_token": id_token, "access_token": "opaque"})
    tokens = await oidc.redeem(http, replace(STATE, auth=auth), "the-code", secret)
    assert tokens == oidc.Tokens(id_token, "opaque")
    assert id_token not in repr(tokens) and "opaque" not in repr(tokens)
    [request] = idp.requests
    assert (request.method, str(request.url)) == ("POST", STATE.token_endpoint)
    assert dict(parse_qsl(request.content.decode())) == {**FORM, **in_body}
    header = f"Basic {base64.b64encode(basic).decode()}" if basic else None
    assert request.headers.get("authorization") == header


@pytest.mark.parametrize("access_token", [None, 1, "", "a b", "a\r\nX: y", "é"])
async def test_an_access_token_that_cannot_be_sent_is_none(http, idp, access_token):
    idp.respond(200, json={"id_token": _id_token({}), "access_token": access_token})
    assert (await oidc.redeem(http, STATE, "the-code", "")).access_token is None


@pytest.mark.parametrize(
    "answer",
    [
        {"status_code": 400, "json": {"error": "invalid_grant", "error_description": "hush"}},
        {"status_code": 307, "headers": {"Location": "https://other.example/"}},
        {"status_code": 200, "text": "hush"},
        {"status_code": 200, "json": {}},
        {"status_code": 200, "json": {"id_token": 1}},
        {"status_code": 200, "json": {"id_token": "only.two"}},
        {"status_code": 200, "json": {"id_token": "a.b.c\n"}},
        {"status_code": 200, "json": {"id_token": "a.b.c", "x": "x" * oidc.MAX_ANSWER_BYTES}},
    ],
)
async def test_a_token_answer_that_cannot_be_used(http, idp, caplog, answer):
    idp.respond(**answer)
    with pytest.raises(ApiError) as error:
        await oidc.redeem(http, STATE, "the-code", "the-secret")
    assert error.value.code == "sso_unavailable"
    assert len(idp.requests) == 1
    assert "token answer is unusable" in caplog.text and "hush" not in caplog.text


# ── What the tokens say ──────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("id_token", "nonce"),
    [
        (_id_token({"nonce": "n"}), "n"),
        (_id_token({"nonce": "ü?>"}), "ü?>"),
        (_id_token({}), None),
        (_id_token({"nonce": 1}), None),
        (_id_token(["nonce"]), None),
        (_id_token(b"not json"), None),
        (_id_token(b"[" * 100_000), None),
        ("a.!.c", None),
        ("a.b.c", None),
        ("nodots", None),
        ("", None),
    ],
)
def test_the_nonce(id_token, nonce):
    assert oidc.nonce_of(id_token) == nonce


@pytest.mark.parametrize(
    ("in_id_token", "in_userinfo", "differ"),
    [
        (["a", "b"], ["a", "b"], False),
        (["b", "a"], ["a", "b", "a"], False),
        ("a", ["a"], False),
        (["a"], "a", False),
        ("a b", ["a", "b"], True),
        # Fewer, more, and others in the ID token.
        (["a"], ["a", "b"], True),
        (["a", "b"], ["a"], True),
        (["a"], ["b"], True),
        (["a"], ["A"], True),
        # Only what is text counts.
        (["a", 1, None, ""], ["a", {"b": "c"}], False),
        *((nothing, ["a"], True) for nothing in ([], "", None, 1, {"a": True}, [1])),
        *((["a"], nothing, False) for nothing in ([], "", None, 1, {"a": True}, [1], [""])),
        ([], [], False),
        (None, "", False),
    ],
)
def test_groups_that_differ(in_id_token, in_userinfo, differ):
    claims, info = {"groups": in_id_token}, {"groups": in_userinfo}
    assert oidc.groups_differ(claims, info) is differ


def test_groups_without_the_claim():
    named = {"groups": ["household"]}
    assert oidc.groups_differ({}, named) is True
    assert oidc.groups_differ(named, {}) is False
    assert oidc.groups_differ({}, {}) is False
