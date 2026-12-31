"""The fake's single sign-on: that it refuses what the real servers refuse, or else a gateway that
leaves a check out would pass against it."""

from __future__ import annotations

import base64
import hashlib
import json
import re
from html import unescape
from typing import Any
from urllib.parse import parse_qsl, urlsplit

import httpx
import pytest
from cryptography.hazmat.primitives.asymmetric.rsa import generate_private_key

from fake_paperless.app import create_app
from fake_paperless.sso import (
    ACCESS_TOKEN_PREFIX,
    CLIENT_ID,
    CLIENT_SECRET,
    GROUPS,
    HEADLESS_PATH,
    IDP_ACCOUNTS,
    IDP_PATH,
    PROVIDER_ID,
    encode_jwt,
    id_token_claims,
    public_jwk,
    signing_key,
    verify_jwt,
)
from fake_paperless.store import USERS, Store

ORIGIN = "http://fake:8010"
ISSUER = f"{ORIGIN}{IDP_PATH}"
REDIRECT_URI = "https://gateway.test/callback?keep=1"
VERIFIER = "v" * 43
CHALLENGE = (
    base64.urlsafe_b64encode(hashlib.sha256(VERIFIER.encode()).digest()).rstrip(b"=").decode()
)
AUTHORIZATION = {
    "client_id": CLIENT_ID,
    "response_type": "code",
    "redirect_uri": REDIRECT_URI,
    "scope": "openid profile email",
    "state": "a state & more",
    "nonce": "a-nonce",
    "code_challenge": CHALLENGE,
    "code_challenge_method": "S256",
}
FLOWS = [{"id": "login"}, {"id": "provider_token", "providers": [PROVIDER_ID]}]
INVALID_TOKEN = {"message": "Invalid token.", "code": "invalid_token", "param": "token"}


@pytest.fixture
def client(store: Store) -> httpx.AsyncClient:
    transport = httpx.ASGITransport(create_app(store))
    return httpx.AsyncClient(transport=transport, base_url=ORIGIN)


def _answer(response: httpx.Response) -> dict[str, str]:
    """What the identity provider sent back to the client's address."""
    assert response.status_code == 302, response.text
    target = urlsplit(response.headers["location"])
    assert target._replace(query="").geturl() == "https://gateway.test/callback"
    answer = dict(parse_qsl(target.query))
    assert answer.pop("keep") == "1"
    return answer


async def _authorize(client: httpx.AsyncClient, **changes: str | None) -> httpx.Response:
    params = {name: v for name, v in {**AUTHORIZATION, **changes}.items() if v is not None}
    return await client.get(f"{IDP_PATH}/authorize", params=params)


async def _code(client: httpx.AsyncClient, account: str = "demo") -> str:
    return _answer(await _authorize(client, login_hint=account))["code"]


async def _redeem(
    client: httpx.AsyncClient, code: str, *, basic: tuple[str, str] | None = None, **changes: Any
) -> httpx.Response:
    form = {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": REDIRECT_URI,
        "code_verifier": VERIFIER,
        **({} if basic else {"client_id": CLIENT_ID, "client_secret": CLIENT_SECRET}),
        **changes,
    }
    data = {name: value for name, value in form.items() if value is not None}
    auth = httpx.BasicAuth(*basic) if basic else None
    return await client.post(f"{IDP_PATH}/token", data=data, auth=auth)


async def _exchange(client: httpx.AsyncClient, id_token: Any, **token: Any) -> httpx.Response:
    body = {
        "provider": PROVIDER_ID,
        "process": "login",
        "token": {"client_id": CLIENT_ID, "id_token": id_token, **token},
    }
    return await client.post(f"{HEADLESS_PATH}/auth/provider/token", json=body)


async def _sign_in(client: httpx.AsyncClient, account: str) -> httpx.Response:
    answer = await _redeem(client, await _code(client, account))
    return await _exchange(client, answer.json()["id_token"])


async def test_the_configuration_names_the_provider(client):
    response = await client.get(f"{HEADLESS_PATH}/config")
    assert response.status_code == 200
    body = response.json()
    assert body.keys() == {"status", "data"} and body["status"] == 200
    assert body["data"]["socialaccount"] == {
        "providers": [
            {
                "id": "fake-sso",
                "name": "Fake SSO",
                "flows": ["provider_redirect", "provider_token"],
                "client_id": "simple-paperless-fake",
                "openid_configuration_url": f"{ISSUER}/.well-known/openid-configuration",
            }
        ]
    }


async def test_every_address_is_on_the_host_that_was_asked(store):
    transport = httpx.ASGITransport(create_app(store))
    async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1:8113") as client:
        config = (await client.get(f"{HEADLESS_PATH}/config")).json()
        [provider] = config["data"]["socialaccount"]["providers"]
        discovery = (await client.get(provider["openid_configuration_url"])).json()
    issuer = "http://127.0.0.1:8113/__fake__/idp"
    assert discovery["issuer"] == issuer
    assert discovery["authorization_endpoint"] == f"{issuer}/authorize"
    assert discovery["token_endpoint"] == f"{issuer}/token"
    assert discovery["jwks_uri"] == f"{issuer}/jwks"
    assert discovery["userinfo_endpoint"] == f"{issuer}/userinfo"
    assert discovery["id_token_signing_alg_values_supported"] == ["RS256"]
    assert discovery["code_challenge_methods_supported"] == ["S256"]
    assert discovery["token_endpoint_auth_methods_supported"] == [
        "client_secret_basic", "client_secret_post",
    ]  # fmt: skip


@pytest.mark.parametrize("account", ["demo", "reader"])
async def test_the_whole_way_ends_with_the_users_own_token(client, store, account):
    answer = _answer(await _authorize(client, login_hint=account))
    assert answer.keys() == {"code", "state"} and answer["state"] == AUTHORIZATION["state"]

    tokens = (await _redeem(client, answer["code"])).json()
    assert tokens.keys() == {"access_token", "token_type", "expires_in", "id_token"}
    assert (await client.get(f"{IDP_PATH}/jwks")).json() == {
        "keys": [public_jwk(signing_key().public_key())]
    }
    claims = verify_jwt(
        tokens["id_token"],
        signing_key().public_key(),
        issuer=ISSUER,
        audience=CLIENT_ID,
        now=store.unix_time(),
    )
    assert (claims["sub"], claims["nonce"]) == (account, "a-nonce")
    assert claims["preferred_username"] == account

    response = await _exchange(client, tokens["id_token"])
    assert response.status_code == 200
    body = response.json()
    assert body.keys() == {"status", "data", "meta"} and body["status"] == 200
    user = next(user for user in USERS if user.username == account)
    assert body["data"]["user"]["id"] == user.id
    assert body["data"]["methods"][0]["uid"] == account
    meta = body["meta"]
    assert meta.keys() == {"is_authenticated", "access_token", "session_token"}
    assert meta["is_authenticated"] is True
    assert re.fullmatch("[a-z0-9]{32}", meta["session_token"])
    assert meta["session_token"] != meta["access_token"]

    headers = {"Authorization": f"Token {meta['access_token']}"}
    settings = await client.get("/api/ui_settings/", headers=headers)
    assert settings.json()["user"]["username"] == account


async def test_an_account_with_one_time_codes_has_a_step_left(client, store):
    response = await _sign_in(client, "mfa")
    assert response.status_code == 401
    body = response.json()
    step = {"id": "mfa_authenticate", "types": ["recovery_codes", "totp"], "is_pending": True}
    assert body["data"] == {"flows": [*FLOWS, step]}
    assert body["meta"].keys() == {"is_authenticated", "session_token"}
    assert body["meta"]["is_authenticated"] is False
    assert store.sso_sessions == {body["meta"]["session_token"]: "mfa"}


async def test_somebody_without_an_account_would_have_to_sign_up(client, store):
    response = await _sign_in(client, "stranger")
    assert response.status_code == 401
    body = response.json()
    [*others, signup] = body["data"]["flows"]
    assert others == FLOWS
    assert (signup["id"], signup["is_pending"]) == ("provider_signup", True)
    assert signup["provider"]["id"] == PROVIDER_ID
    assert "access_token" not in body["meta"]
    assert store.sso_sessions == {body["meta"]["session_token"]: "stranger"}


@pytest.mark.parametrize("account", ["demo", "mfa"])
async def test_a_session_can_be_ended_once(client, store, account):
    token = (await _sign_in(client, account)).json()["meta"]["session_token"]
    assert token in store.sso_sessions
    address, headers = f"{HEADLESS_PATH}/auth/session", {"X-Session-Token": token}
    ended = await client.delete(address, headers=headers)
    assert ended.status_code == 401
    assert ended.json() == {
        "status": 401,
        "data": {"flows": FLOWS},
        "meta": {"is_authenticated": False},
    }
    assert store.sso_sessions == {}

    again = await client.delete(address, headers=headers)
    assert (again.status_code, again.json()["status"]) == (410, 410)
    assert again.json()["meta"] == {"is_authenticated": None}
    assert (await client.delete(address)).status_code == 401


# ── The page and the code ────────────────────────────────────────────────────


async def test_the_page_has_a_link_for_every_account_and_one_to_cancel(client):
    page = await _authorize(client)
    assert page.status_code == 200
    assert "<title>Fake identity provider</title>" in page.text
    assert "<script" not in page.text
    links = {name: unescape(url) for url, name in re.findall('href="(.+?)">(.+?)<', page.text)}
    assert [*links] == [*(f"Continue as {name}" for name in IDP_ACCOUNTS), "Cancel"]

    answer = _answer(await client.get(links["Continue as reader"]))
    id_token = (await _redeem(client, answer["code"])).json()["id_token"]
    response = await _exchange(client, id_token)
    assert response.json()["data"]["user"]["username"] == "reader"

    cancelled = _answer(await client.get(links["Cancel"]))
    assert cancelled == {"error": "access_denied", "state": AUTHORIZATION["state"]}


async def test_an_unknown_hint_shows_the_page(client):
    assert (await _authorize(client, login_hint="nobody")).status_code == 200


@pytest.mark.parametrize(
    "changes",
    [
        {"client_id": "other"},
        {"client_id": None},
        {"redirect_uri": None},
        {"redirect_uri": "javascript:alert(1)"},
        {"redirect_uri": "/callback"},
        {"redirect_uri": "http://[broken"},
    ],
)
async def test_nobody_is_sent_to_an_address_that_was_not_checked(client, changes):
    for path in ("authorize", "authorize/decide"):
        params = {**AUTHORIZATION, "account": "demo", "login_hint": "demo", **changes}
        params = {name: value for name, value in params.items() if value is not None}
        response = await client.get(f"{IDP_PATH}/{path}", params=params)
        assert (response.status_code, response.json()) == (400, {"error": "invalid_request"})


@pytest.mark.parametrize(
    ("changes", "error"),
    [
        ({"response_type": "token"}, "unsupported_response_type"),
        ({"scope": "profile"}, "invalid_scope"),
        ({"code_challenge": None}, "invalid_request"),
        ({"code_challenge_method": None}, "invalid_request"),
        ({"code_challenge_method": "plain"}, "invalid_request"),
    ],
)
async def test_the_client_is_told_what_is_wrong_with_its_request(client, store, changes, error):
    answer = _answer(await _authorize(client, login_hint="demo", **changes))
    assert answer == {"error": error, "state": AUTHORIZATION["state"]}
    assert store.authorization_codes == {}


async def test_a_client_signs_in_with_basic_or_in_the_body(client):
    in_header = await _redeem(client, await _code(client), basic=(CLIENT_ID, CLIENT_SECRET))
    in_body = await _redeem(client, await _code(client))
    assert (in_header.status_code, in_body.status_code) == (200, 200)


@pytest.mark.parametrize(
    "changes",
    [
        {"client_secret": "wrong"},
        {"client_secret": None},
        {"client_id": "other"},
        {"basic": (CLIENT_ID, "wrong")},
        {"basic": ("other", CLIENT_SECRET)},
        # It is not decoded, as allauth does not encode it.
        {"basic": (CLIENT_ID, CLIENT_SECRET.replace("f", "%66"))},
        {"basic": (CLIENT_ID, CLIENT_SECRET), "client_id": "other"},
    ],
)
async def test_a_client_that_cannot_prove_who_it_is(client, changes):
    code = await _code(client)
    response = await _redeem(client, code, **changes)
    assert (response.status_code, response.json()) == (401, {"error": "invalid_client"})
    # That was not the client's attempt, so the code is still good.
    assert (await _redeem(client, code)).status_code == 200


@pytest.mark.parametrize(
    ("changes", "error"),
    [
        ({"code_verifier": "w" * 43}, "invalid_grant"),
        ({"redirect_uri": "https://gateway.test/other"}, "invalid_grant"),
        ({"code_verifier": None}, "invalid_request"),
        ({"redirect_uri": None}, "invalid_request"),
        ({"grant_type": "password"}, "unsupported_grant_type"),
        (
            {"basic": (CLIENT_ID, CLIENT_SECRET), "client_secret": CLIENT_SECRET},
            "invalid_request",
        ),
    ],
)
async def test_a_code_needs_what_it_was_given_for(client, changes, error):
    response = await _redeem(client, await _code(client), **changes)
    assert (response.status_code, response.json()) == (400, {"error": error})


async def test_a_code_works_once_and_not_for_long(client, clock):
    code = await _code(client)
    assert (await _redeem(client, code)).status_code == 200
    again = await _redeem(client, code)
    assert (again.status_code, again.json()) == (400, {"error": "invalid_grant"})

    late = await _code(client)
    clock.now += 60
    assert (await _redeem(client, late)).json() == {"error": "invalid_grant"}


# ── Userinfo and groups ──────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("mode", "in_id_token", "in_userinfo"),
    [(None, GROUPS, GROUPS), ("both", GROUPS, GROUPS), ("userinfo", None, GROUPS),
     ("none", None, None)],
)  # fmt: skip
async def test_where_the_groups_are_named(client, mode, in_id_token, in_userinfo):
    if mode:
        switched = await client.post(f"/__fake__/sso-groups/{mode}")
        assert switched.json() == {"sso_groups": mode}
    tokens = (await _redeem(client, await _code(client, "reader"))).json()
    body = tokens["id_token"].split(".")[1]
    claims = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    assert claims.get("groups") == in_id_token

    assert tokens["access_token"].startswith(ACCESS_TOKEN_PREFIX)
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}
    response = await client.get(f"{IDP_PATH}/userinfo", headers=headers)
    assert response.status_code == 200
    info = response.json()
    assert info.pop("groups", None) == in_userinfo
    assert info == {
        "sub": "reader",
        "email": "reader@example.org",
        "email_verified": True,
        "name": "Reader",
        "preferred_username": "reader",
    }
    # It makes no difference to Paperless-ngx here.
    assert (await _exchange(client, tokens["id_token"])).status_code == 200


async def test_userinfo_needs_the_access_token(client):
    tokens = (await _redeem(client, await _code(client))).json()
    for value in (None, "Bearer x", f"Bearer {tokens['id_token']}", f"Token {USERS[0].token}",
                  f"Basic {tokens['access_token']}"):  # fmt: skip
        headers = {"Authorization": value} if value else {}
        response = await client.get(f"{IDP_PATH}/userinfo", headers=headers)
        assert (response.status_code, response.json()) == (401, {"error": "invalid_token"})


async def test_an_unknown_mode_of_the_groups(client):
    assert (await client.post("/__fake__/sso-groups/other")).status_code == 404


# ── The ID token ─────────────────────────────────────────────────────────────


async def _assert_refused(client: httpx.AsyncClient, id_token: str) -> None:
    response = await _exchange(client, id_token)
    assert response.status_code == 400
    assert response.json() == {"status": 400, "errors": [INVALID_TOKEN]}


@pytest.mark.parametrize(
    "changes",
    [
        {"aud": "another-client"},
        {"aud": []},
        {"iss": "http://fake:8010"},
        {"iss": None},
        {"exp": 0},
        {"exp": "soon"},
        {"iat": 2**40},
        {"nbf": 2**40},
        {"sub": 1},
    ],
)
async def test_a_token_for_somebody_or_some_time_else(client, store, changes):
    claims = {**id_token_claims(store, ISSUER, "demo"), **changes}
    await _assert_refused(client, encode_jwt(claims, signing_key()))
    assert store.sso_sessions == {}


async def test_a_token_that_was_tampered_with(client, store):
    claims = id_token_claims(store, ISSUER, "reader")
    header, body, signature = encode_jwt(claims, signing_key()).split(".")
    _, other_body, _ = encode_jwt({**claims, "sub": "demo"}, signing_key()).split(".")
    _, _, other_signature = encode_jwt(
        claims, generate_private_key(public_exponent=65537, key_size=2048)
    ).split(".")
    unsigned = base64.urlsafe_b64encode(b'{"alg":"none"}').rstrip(b"=").decode()
    for token in (
        f"{header}.{other_body}.{signature}",
        f"{header}.{body}.{other_signature}",
        f"{header}.{body}.",
        f"{unsigned}.{body}.",
        f"{header}.{body}",
        "nonsense",
    ):
        await _assert_refused(client, token)
    # The one they were made from is good.
    assert (await _exchange(client, f"{header}.{body}.{signature}")).status_code == 200


async def test_a_token_expires(client, clock):
    id_token = (await _redeem(client, await _code(client))).json()["id_token"]
    clock.now += 301
    await _assert_refused(client, id_token)


async def test_a_token_is_accepted_once(client):
    id_token = (await _redeem(client, await _code(client))).json()["id_token"]
    assert (await _exchange(client, id_token)).status_code == 200
    await _assert_refused(client, id_token)


@pytest.mark.parametrize(
    ("body", "errors"),
    [
        ({}, [("provider", "required"), ("process", "required"), ("token", "required"),
              ("token", "invalid_token")]),
        ({"process": "other"}, [("process", "invalid_choice")]),
        ({"provider": "other"}, [("token", "invalid_token")]),
        ({"token": "x"}, [("token", "invalid_token")]),
        ({"token": {"id_token": "x"}}, [("token", "client_id_required")]),
        ({"token": {"client_id": "other", "id_token": "x"}}, [("token", "invalid_token")]),
        ({"token": {"client_id": CLIENT_ID}}, [("token", "token_required")]),
        ({"token": {"client_id": CLIENT_ID, "id_token": 1}}, [("token", "token_required")]),
        ({"token": {"client_id": CLIENT_ID, "access_token": "x"}}, [("token", "invalid_token")]),
    ],
)  # fmt: skip
async def test_a_body_that_does_not_fit(client, body, errors):
    valid = {
        "provider": PROVIDER_ID,
        "process": "login",
        "token": {"client_id": CLIENT_ID, "id_token": "x"},
    }
    response = await client.post(
        f"{HEADLESS_PATH}/auth/provider/token", json={**valid, **body} if body else {}
    )
    assert response.status_code == 400
    assert response.json().keys() == {"status", "errors"}
    assert [(error["param"], error["code"]) for error in response.json()["errors"]] == errors


@pytest.mark.parametrize("content", [b"{", b"[]", b"\xff"])
async def test_a_body_that_is_no_json_object_gets_no_json_back(client, content):
    response = await client.post(f"{HEADLESS_PATH}/auth/provider/token", content=content)
    assert (response.status_code, response.content) == (400, b"")
