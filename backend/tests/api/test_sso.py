"""Single sign-on, all the way: the fake is both Paperless-ngx and the identity provider."""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import time
from collections.abc import Callable
from dataclasses import replace
from typing import Any
from urllib.parse import parse_qs, parse_qsl, urlsplit

import httpx
import pytest

from app.core.sso_state import SsoStateCodec
from app.services.sso_lookup import SsoProviderLookup
from fake_paperless.app import create_app as create_fake
from fake_paperless.sso import (
    ACCESS_TOKEN_PREFIX,
    CLIENT_ID,
    CLIENT_SECRET,
    GROUPS,
    HEADLESS_PATH,
    IDP_PATH,
    PROVIDER_ID,
    PROVIDER_NAME,
    STRANGER,
    encode_jwt,
    id_token_claims,
    signing_key,
)
from fake_paperless.store import USERS
from tests.conftest import (
    PAPERLESS_URL,
    assert_error,
    browser,
    make_settings,
    running_app,
    sign_in,
)

DEMO, READER, MFA = USERS
INFO = "/api/v1/auth/sso"
START = "/api/v1/auth/sso/start"
CALLBACK = "/api/v1/auth/sso/callback"
BOOTSTRAP = "/api/v1/bootstrap"
ORIGIN = {"Origin": "https://gateway.test"}
STATE_COOKIE = "__Host-sp_sso"
SESSION_COOKIE = "__Host-sp_session"

CONFIG = f"{HEADLESS_PATH}/config"
EXCHANGE = f"{HEADLESS_PATH}/auth/provider/token"
SESSION = f"{HEADLESS_PATH}/auth/session"
DISCOVERY = f"{IDP_PATH}/.well-known/openid-configuration"
TOKEN = f"{IDP_PATH}/token"
USERINFO = f"{IDP_PATH}/userinfo"
ISSUER = f"{PAPERLESS_URL}{IDP_PATH}"

SSO = {"sso_provider_id": PROVIDER_ID, "sso_client_secret": CLIENT_SECRET}


@pytest.fixture
async def client(gateway) -> httpx.AsyncClient:
    """Nobody is signed in, and single sign-on is on."""
    return await gateway(**SSO)


@pytest.fixture
def visit(store) -> Callable[..., Any]:
    """What the browser does at the identity provider, past the gateway: from the address it was
    given to the one it is sent back to."""

    async def go(url: str, account: str | None = "demo") -> str:
        transport = httpx.ASGITransport(create_fake(store))
        async with httpx.AsyncClient(transport=transport) as idp:
            if account is None:
                url = url.replace("/authorize?", "/authorize/decide?")
            response = await idp.get(f"{url}&login_hint={account}" if account else url)
        assert response.status_code == 302, response.text
        return response.headers["location"]

    return go


async def begin(client: httpx.AsyncClient, **body: Any) -> str:
    response = await client.post(START, json=body, headers=ORIGIN)
    assert response.status_code == 200, response.text
    assert response.json().keys() == {"url"}
    return response.json()["url"]


@pytest.fixture
def walk(visit) -> Callable[..., Any]:
    """The whole way; returns the answer of the callback."""

    async def go(client: httpx.AsyncClient, account: str | None = "demo", **body: Any):
        return await client.get(await visit(await begin(client, **body), account))

    return go


def paths(upstream) -> list[str]:
    return [request.url.path for request in upstream.requests]


def sent_to(upstream, path: str) -> list[httpx.Request]:
    return [request for request in upstream.requests if request.url.path == path]


def answer_at(upstream, path: str, *args: Any, **kwargs: Any) -> None:
    """Answer in the fake's place at this one address."""

    def override(request: httpx.Request) -> httpx.Response | None:
        return httpx.Response(*args, **kwargs) if request.url.path == path else None

    upstream.override = override


def break_at(upstream, path: str) -> None:
    def override(request: httpx.Request) -> None:
        if request.url.path == path:
            raise httpx.ConnectError("simulated", request=request)

    upstream.override = override


def answer_with_id_token(upstream, store, **changes: Any) -> None:
    """Let the token endpoint give out a well-signed ID token with these claims. None: without."""
    claims = {**id_token_claims(store, ISSUER, "demo"), **changes}
    claims = {name: value for name, value in claims.items() if value is not None}
    answer_at(upstream, TOKEN, 200, json={"id_token": encode_jwt(claims, signing_key())})


def state_cookie(client: httpx.AsyncClient) -> str:
    # It ends in "=", so it is sent in quotes, which are not a part of it.
    return client.cookies[STATE_COOKIE].strip('"')


def set_cookies(response: httpx.Response) -> dict[str, str]:
    cookies = response.headers.get_list("set-cookie")
    return {cookie.partition("=")[0]: cookie for cookie in cookies}


def assert_result(
    response: httpx.Response,
    result: str,
    next_path: str | None = None,
    *,
    attempt_goes_on: bool = False,
) -> None:
    """Every answer of the callback: back to the sign-in page, no session touched unless it is
    `done`, and the attempt over unless it was another one that came back."""
    assert response.status_code == 303, response.text
    target = urlsplit(response.headers["location"])
    assert (target.scheme, target.netloc, target.path) == ("", "", "/login")
    expected = {"sso": result, **({"next": next_path} if next_path else {})}
    assert dict(parse_qsl(target.query)) == expected
    assert response.headers["cache-control"] == "no-store"
    cookies = set_cookies(response)
    assert "clear-site-data" not in response.headers
    if attempt_goes_on:
        assert result == "expired" and cookies == {}
        return
    assert "max-age=0" in cookies[STATE_COOKIE].lower()
    if result != "done":
        assert cookies.keys() == {STATE_COOKIE}


# ── GET /auth/sso ────────────────────────────────────────────────────────────


async def test_it_is_off_unless_a_provider_is_set(anonymous, upstream):
    response = await anonymous.get(INFO)
    assert (response.status_code, response.json()) == (200, {"provider": None})
    assert_error(await anonymous.post(START, json={}, headers=ORIGIN), 404, "not_found")
    assert_result(await anonymous.get(f"{CALLBACK}?code=a&state=b"), "expired")
    assert upstream.requests == []


async def test_the_name_comes_from_paperless(client, upstream):
    response = await client.get(INFO)
    assert (response.status_code, response.json()) == (200, {"provider": {"name": PROVIDER_NAME}})
    [request] = upstream.requests
    assert (request.method, request.url.path, request.url.query) == ("GET", CONFIG, b"")
    assert request.headers["accept"] == "application/json"
    assert "authorization" not in request.headers and "cookie" not in request.headers


async def test_a_session_that_is_no_good_does_not_matter(client):
    response = await client.get(INFO, headers={"Cookie": f"{SESSION_COOKIE}=forged"})
    assert response.json() == {"provider": {"name": PROVIDER_NAME}}


async def test_a_provider_that_paperless_does_not_list(gateway, caplog):
    client = await gateway(sso_provider_id="other")
    assert (await client.get(INFO)).json() == {"provider": None}
    assert_error(await client.post(START, json={}, headers=ORIGIN), 502, "sso_unavailable")
    # Once, since the answer is kept.
    [record] = [r for r in caplog.records if r.name.startswith("app")]
    assert "other" in record.getMessage() and "SSO_PROVIDER_ID" in record.getMessage()


def provider_entry(**changes: Any) -> dict[str, Any]:
    entry = {
        "id": PROVIDER_ID,
        "name": PROVIDER_NAME,
        "flows": ["provider_redirect", "provider_token"],
        "client_id": CLIENT_ID,
        "openid_configuration_url": f"{ISSUER}/.well-known/openid-configuration",
    }
    return {**entry, **changes}


@pytest.mark.parametrize(
    "answer",
    [
        {"status_code": 404, "text": "Not found"},
        {"status_code": 401, "json": {"detail": "x"}},
        {"status_code": 403, "text": "Forbidden"},
        {"status_code": 200, "text": "<html>"},
        {"status_code": 200, "json": []},
        {"status_code": 200, "json": {"data": None}},
        {"status_code": 200, "json": {"data": {"socialaccount": {"providers": "x"}}}},
        *(
            {"status_code": 200, "json": {"data": {"socialaccount": {"providers": [entry]}}}}
            for entry in (
                None,
                provider_entry(flows=["provider_redirect"]),
                provider_entry(flows=None),
                provider_entry(client_id=None),
                provider_entry(openid_configuration_url=7),
            )
        ),
    ],
)
async def test_a_server_that_does_not_offer_it(client, upstream, answer):
    upstream.respond(**answer)
    response = await client.get(INFO)
    assert (response.status_code, response.json()) == (200, {"provider": None})
    response = await client.post(START, json={}, headers=ORIGIN)
    assert_error(response, 502, "sso_unavailable")
    assert "set-cookie" not in response.headers


async def test_a_server_that_is_in_trouble(gateway, upstream):
    for trouble, code in (
        (upstream.fail, "paperless_unreachable"),
        (lambda: upstream.respond(500, text="<h1>Error</h1>"), "paperless_error"),
        (lambda: upstream.respond(302, headers={"Location": "/x"}), "paperless_error"),
    ):
        client = await gateway(**SSO)
        trouble()
        response = await client.get(INFO)
        assert (response.status_code, response.json()) == (200, {"provider": None})
        assert_error(await client.post(START, json={}, headers=ORIGIN), 502, code)


async def test_an_answer_that_is_nested_too_deeply(client, upstream):
    upstream.respond(200, content=b"[" * 100_000)
    for _ in range(2):
        response = await client.get(INFO)
        assert (response.status_code, response.json()) == (200, {"provider": None})
    # The failure is kept like any other.
    assert paths(upstream) == [CONFIG]


async def test_the_answer_is_kept_for_a_while(upstream, clock):
    async with running_app(upstream, **SSO) as app, browser(app) as client:
        app.state.sso_lookup = SsoProviderLookup(PROVIDER_ID, clock)

        async def ask() -> tuple[bool, int]:
            found = (await client.get(INFO)).json()["provider"] is not None
            return found, len(sent_to(upstream, CONFIG))

        assert await ask() == (True, 1)
        clock.now += 299
        assert await ask() == (True, 1)
        await begin(client)
        assert len(sent_to(upstream, CONFIG)) == 1
        clock.now += 1
        upstream.fail()
        assert await ask() == (False, 2)
        upstream.override = None
        clock.now += 29
        assert await ask() == (False, 2)
        # The reason is kept as well.
        assert_error(
            await client.post(START, json={}, headers=ORIGIN), 502, "paperless_unreachable"
        )
        clock.now += 1
        assert await ask() == (True, 3)


async def test_many_who_ask_at_once_are_one_request(client, upstream):
    answers = await asyncio.gather(*(client.get(INFO) for _ in range(20)))
    assert all(answer.json()["provider"] for answer in answers)
    assert paths(upstream) == [CONFIG]


# ── POST /auth/sso/start ─────────────────────────────────────────────────────


async def test_start(client, upstream):
    first, second = [
        dict(parse_qsl(urlsplit(await begin(client)).query, strict_parsing=True)) for _ in range(2)
    ]
    assert (await begin(client)).startswith(f"{ISSUER}/authorize?")
    fixed = {
        "response_type": "code",
        "client_id": CLIENT_ID,
        "redirect_uri": f"https://gateway.test{CALLBACK}",
        "scope": "openid profile email",
        "code_challenge_method": "S256",
    }
    changing = {"state", "nonce", "code_challenge"}
    assert first.keys() == second.keys() == {*fixed, *changing}
    assert {name: first[name] for name in fixed} == fixed
    for name in changing:
        assert len(first[name]) >= 43 and first[name] != second[name]

    assert paths(upstream) == [CONFIG, DISCOVERY, DISCOVERY, DISCOVERY]
    for request in upstream.requests:
        assert "authorization" not in request.headers and "cookie" not in request.headers
        assert CLIENT_SECRET not in f"{request.url}{request.headers}{request.content}"


@pytest.mark.parametrize(
    ("settings", "origin", "expected"),
    [
        ({}, "https://gateway.test:443", "https://gateway.test"),
        ({}, "https://GATEWAY.test/path", "https://gateway.test"),
        (
            {"base_url": "http://nas.local:8989", "session_cookie_secure": False},
            "http://nas.local:8989",
            "http://nas.local:8989",
        ),
        ({"base_url": "http://[::1]:8989"}, "http://[::1]:8989", "http://[::1]:8989"),
        # A TLS proxy that does not announce itself.
        ({"base_url": "http://gateway.test"}, "https://gateway.test", "https://gateway.test"),
        ({"allowed_origins": "https://b.example"}, "https://b.example", "https://b.example"),
    ],
)
async def test_the_way_back_is_the_address_the_browser_uses(gateway, settings, origin, expected):
    client = await gateway(**SSO, **settings)
    headers = {"Origin": origin, "X-Forwarded-Proto": "", "X-Forwarded-Host": ""}
    response = await client.post(START, json={}, headers=headers)
    assert response.status_code == 200, response.text
    query = parse_qs(urlsplit(response.json()["url"]).query)
    assert query["redirect_uri"] == [f"{expected}{CALLBACK}"]


async def test_a_forwarded_host_is_not_where_the_way_back_leads(client):
    headers = {**ORIGIN, "X-Forwarded-Host": "evil.example", "X-Forwarded-Proto": "https"}
    url = (await client.post(START, json={}, headers=headers)).json()["url"]
    assert "evil.example" not in url


@pytest.mark.parametrize(
    ("settings", "name", "secure"),
    [({}, STATE_COOKIE, {"secure"}), ({"session_cookie_secure": False}, "sp_sso", set())],
)
async def test_the_state_cookie(gateway, visit, settings, name, secure):
    client = await gateway(**SSO, **settings)
    response = await client.post(START, json={}, headers=ORIGIN)
    [cookie] = response.headers.get_list("set-cookie")
    assert cookie.startswith(f"{name}=")
    attributes = {part.strip().lower() for part in cookie.split(";")[1:]}
    assert attributes == {"httponly", "samesite=lax", "path=/", "max-age=600", *secure}
    back = await client.get(await visit(response.json()["url"]))
    assert back.headers["location"] == "/login?sso=done"
    assert name not in client.cookies


@pytest.mark.parametrize(
    "answer",
    [
        {"status_code": 500, "text": "x"},
        {"status_code": 302, "headers": {"Location": f"{ISSUER}/elsewhere"}},
        {"status_code": 200, "text": "<html>"},
        {"status_code": 200, "json": {"token_endpoint": f"{ISSUER}/token"}},
    ],
)
async def test_an_identity_provider_without_a_usable_discovery(client, upstream, answer):
    answer_at(upstream, DISCOVERY, **answer)
    response = await client.post(START, json={}, headers=ORIGIN)
    assert_error(response, 502, "sso_unavailable")
    assert "set-cookie" not in response.headers
    assert paths(upstream) == [CONFIG, DISCOVERY]


async def test_an_identity_provider_that_does_not_answer(client, upstream):
    break_at(upstream, DISCOVERY)
    assert_error(await client.post(START, json={}, headers=ORIGIN), 502, "sso_unavailable")


async def test_start_refuses_what_does_not_come_from_the_app(client, upstream):
    assert_error(await client.post(START, json={}), 422, "invalid_request")
    evil = {"Origin": "https://evil.example"}
    assert_error(await client.post(START, json={}, headers=evil), 403, "csrf_failed")
    no_header = {**ORIGIN, "X-Requested-With": ""}
    assert_error(await client.post(START, json={}, headers=no_header), 403, "csrf_failed")
    for body in ({"url": "x"}, {"next": 1}, []):
        response = await client.post(START, json=body, headers=ORIGIN)
        assert_error(response, 422, "invalid_request")
    assert upstream.requests == []


async def test_start_counts_as_an_attempt_to_sign_in(gateway):
    client = await gateway(**SSO, login_rate_limit="2/minute")
    await begin(client)
    await begin(client)
    assert_error(await client.post(START, json={}, headers=ORIGIN), 429, "rate_limited")
    body = {"username": "demo", "password": "demo"}
    assert_error(await client.post("/api/v1/auth/login", json=body), 429, "rate_limited")


async def test_the_scope_can_be_set(gateway, walk):
    client = await gateway(**SSO, sso_scope="openid groups")
    assert parse_qs(urlsplit(await begin(client)).query)["scope"] == ["openid groups"]
    assert_result(await walk(client), "done")


# ── The way back ─────────────────────────────────────────────────────────────


@pytest.mark.parametrize("user", [DEMO, READER])
async def test_signing_in(client, upstream, store, walk, user):
    response = await walk(client, user.username)
    assert_result(response, "done")

    cookie = set_cookies(response)[SESSION_COOKIE]
    attributes = {part.strip().lower() for part in cookie.split(";")[1:]}
    assert attributes == {"httponly", "secure", "samesite=strict", "path=/", "max-age=2592000"}
    assert (await client.get(BOOTSTRAP)).json()["user"]["username"] == user.username
    assert upstream.last.headers["authorization"] == f"Token {user.token}"

    assert paths(upstream) == [
        CONFIG, DISCOVERY, TOKEN, USERINFO, EXCHANGE, SESSION, "/api/ui_settings/",
        "/api/ui_settings/",
    ]  # fmt: skip
    # What the exchange opened is closed again.
    assert store.sso_sessions == {}
    [end] = sent_to(upstream, SESSION)
    assert end.method == "DELETE" and len(end.headers["x-session-token"]) == 32
    assert "authorization" not in end.headers


async def test_it_gives_the_same_session_as_a_password(client, walk):
    await walk(client)
    by_sso = (await client.get(BOOTSTRAP)).json()
    assert (await sign_in(client)).json() == by_sso


async def test_the_page_to_return_to_is_passed_on(client, walk):
    path = "/documents/41?q=a b&c=%2F+ü#x"
    assert_result(await walk(client, next=path), "done", path)
    assert_result(await walk(client, None, next=path), "cancelled", path)


@pytest.mark.parametrize(
    "path",
    [None, "", "https://evil.example", "//evil.example", "/\\evil.example", "/x/..//evil.example",
     "/a\r\nSet-Cookie: x=y", "/login?next=/a", "/" + "x" * 1024],
)  # fmt: skip
async def test_another_page_to_return_to_is_dropped(client, walk, path):
    assert_result(await walk(client, next=path), "done")


async def test_the_token_request(client, upstream, walk):
    await walk(client)
    [request] = sent_to(upstream, TOKEN)
    form = dict(parse_qsl(request.content.decode()))
    assert form.keys() == {
        "grant_type", "code", "redirect_uri", "code_verifier", "client_id", "client_secret",
    }  # fmt: skip
    assert form["grant_type"] == "authorization_code"
    assert form["redirect_uri"] == f"https://gateway.test{CALLBACK}"
    assert "cookie" not in request.headers


def discovery_document(**changes: Any) -> dict[str, Any]:
    document = {
        "authorization_endpoint": f"{ISSUER}/authorize",
        "token_endpoint": f"{ISSUER}/token",
        "userinfo_endpoint": f"{ISSUER}/userinfo",
    }
    return {**document, **changes}


BASIC = ["client_secret_basic"]
POST = ["client_secret_post"]


@pytest.mark.parametrize(
    ("offered", "setting", "by_header"),
    [
        # Both, as the fake says by itself.
        (None, "", False),
        (BASIC, "", True),
        (POST, "", False),
        ([], "", False),
        # What the operator says counts, whatever discovery offers.
        (None, "client_secret_basic", True),
        (POST, "client_secret_basic", True),
        (BASIC, "client_secret_post", False),
    ],
)
async def test_how_the_secret_reaches_the_token_endpoint(
    gateway, upstream, walk, offered, setting, by_header
):
    client = await gateway(**SSO, sso_token_auth_method=setting)
    if offered is not None:
        document = discovery_document(token_endpoint_auth_methods_supported=offered)
        answer_at(upstream, DISCOVERY, 200, json=document)
    assert_result(await walk(client), "done")
    [request] = sent_to(upstream, TOKEN)
    form = dict(parse_qsl(request.content.decode()))
    in_body = (form.get("client_id"), form.get("client_secret"))
    basic = base64.b64encode(f"{CLIENT_ID}:{CLIENT_SECRET}".encode()).decode()
    if by_header:
        assert request.headers["authorization"] == f"Basic {basic}"
        assert in_body == (None, None)
    else:
        assert "authorization" not in request.headers
        assert in_body == (CLIENT_ID, CLIENT_SECRET)
    for other in upstream.requests:
        sent = f"{other.url} {dict(other.headers)} {other.content.decode()}"
        assert other is request or not (CLIENT_SECRET in sent or basic in sent)


@pytest.mark.parametrize("setting", ["", "client_secret_basic", "client_secret_post"])
async def test_a_public_client_sends_no_secret(gateway, upstream, walk, setting):
    client = await gateway(sso_provider_id=PROVIDER_ID, sso_token_auth_method=setting)
    # The fake's client is a confidential one, so it refuses.
    assert_result(await walk(client), "failed")
    [request] = sent_to(upstream, TOKEN)
    form = dict(parse_qsl(request.content.decode()))
    assert form["client_id"] == CLIENT_ID and "client_secret" not in form
    assert "authorization" not in request.headers


async def test_the_exchange(client, upstream, walk):
    await walk(client)
    [request] = sent_to(upstream, EXCHANGE)
    body = json.loads(request.content)
    id_token = body["token"].pop("id_token")
    assert id_token.count(".") == 2
    assert body == {
        "provider": PROVIDER_ID,
        "process": "login",
        "token": {"client_id": CLIENT_ID},
    }
    assert request.headers["accept"] == "application/json"
    assert not {"authorization", "cookie", "x-session-token"} & set(request.headers)


async def test_a_session_that_cannot_be_ended_does_not_matter(client, upstream, walk, caplog):
    break_at(upstream, SESSION)
    assert_result(await walk(client), "done")
    answer_at(upstream, SESSION, 500, text="x")
    assert_result(await walk(client), "done")
    assert not [r for r in caplog.records if r.name.startswith("app")]


# ── The other results ────────────────────────────────────────────────────────


async def assert_nobody_came_in(response, client, result: str) -> None:
    assert_result(response, result)
    assert SESSION_COOKIE not in client.cookies and STATE_COOKIE not in client.cookies
    assert_error(await client.get(BOOTSTRAP), 401, "not_authenticated")


async def test_cancelled(client, upstream, walk):
    await assert_nobody_came_in(await walk(client, None), client, "cancelled")
    assert paths(upstream) == [CONFIG, DISCOVERY]


@pytest.mark.parametrize("account", [STRANGER, "mfa"])
async def test_a_step_that_is_still_open(client, upstream, store, walk, account):
    result = {STRANGER: "no_account", "mfa": "code_needed"}[account]
    await assert_nobody_came_in(await walk(client, account), client, result)
    # That had opened a session, too.
    assert store.sso_sessions == {}
    assert len(sent_to(upstream, EXCHANGE)) == len(sent_to(upstream, SESSION)) == 1


async def test_a_server_that_lets_nobody_sign_up(client, upstream, walk):
    answer_at(upstream, EXCHANGE, 403, json={"status": 403})
    await assert_nobody_came_in(await walk(client), client, "no_account")


def flows(*entries: Any) -> dict[str, Any]:
    return {"status": 401, "data": {"flows": list(entries)}, "meta": {"is_authenticated": False}}


@pytest.mark.parametrize(
    "answer",
    [
        {"status_code": 400, "json": {"status": 400, "errors": [{"code": "invalid_token"}]}},
        {"status_code": 400, "text": ""},
        {"status_code": 401, "json": flows({"id": "login"}, {"id": "mfa_authenticate"})},
        {"status_code": 401, "json": flows({"id": "verify_email", "is_pending": True})},
        {"status_code": 401, "json": flows(None, {"is_pending": True})},
        {"status_code": 401, "json": {"data": {"flows": 1}, "meta": {"session_token": 1}}},
        {"status_code": 401, "text": "x"},
        {"status_code": 302, "headers": {"Location": "/accounts/login/"}},
        {"status_code": 404, "text": "x"},
        {"status_code": 500, "text": "<h1>Error</h1>"},
        {"status_code": 200, "text": "<html>"},
        {"status_code": 200, "json": {"meta": {"is_authenticated": True}}},
        {"status_code": 200, "json": {"meta": {"access_token": "a\r\nX-Injected: 1"}}},
        {"status_code": 200, "json": {"meta": {"access_token": "abc\n"}}},
        {"status_code": 200, "json": {"meta": {"access_token": "x" * 513}}},
        {"status_code": 200, "json": {"meta": {"access_token": ""}}},
    ],
)
async def test_an_exchange_that_fails(client, upstream, walk, answer):
    answer_at(upstream, EXCHANGE, **answer)
    await assert_nobody_came_in(await walk(client), client, "failed")
    # An ID token is good for one attempt, so there is no second.
    assert len(sent_to(upstream, EXCHANGE)) == 1
    assert "/api/ui_settings/" not in paths(upstream)


@pytest.mark.parametrize(
    "answer",
    [
        {"status_code": 400, "json": {"error": "invalid_grant"}},
        {"status_code": 401, "json": {"error": "invalid_client"}},
        {"status_code": 302, "headers": {"Location": f"{ISSUER}/elsewhere"}},
        {"status_code": 200, "json": {"access_token": "x"}},
    ],
)
async def test_a_code_that_is_not_redeemed(client, upstream, walk, answer):
    answer_at(upstream, TOKEN, **answer)
    await assert_nobody_came_in(await walk(client), client, "failed")
    assert paths(upstream) == [CONFIG, DISCOVERY, TOKEN]


@pytest.mark.parametrize("path", [TOKEN, EXCHANGE, "/api/ui_settings/"])
async def test_a_server_that_goes_away_on_the_way(client, upstream, walk, path):
    break_at(upstream, path)
    await assert_nobody_came_in(await walk(client), client, "failed")
    assert paths(upstream)[-1] == path


@pytest.mark.parametrize("nonce", [None, "another", 1, "ü"])
async def test_an_id_token_of_another_sign_in(client, upstream, store, walk, nonce):
    answer_with_id_token(upstream, store, nonce=nonce)
    await assert_nobody_came_in(await walk(client), client, "failed")
    assert EXCHANGE not in paths(upstream)


@pytest.mark.parametrize("status", [401, 403, 404, 500])
async def test_a_token_that_does_not_work(client, upstream, walk, status):
    answer_at(upstream, "/api/ui_settings/", status, text="x")
    await assert_nobody_came_in(await walk(client), client, "failed")


async def test_an_error_nobody_thought_of(client, walk, monkeypatch, caplog):
    def broken(*_args: Any) -> None:
        raise RuntimeError("secret detail")

    monkeypatch.setattr("app.services.oidc.nonce_of", broken)
    await assert_nobody_came_in(await walk(client), client, "failed")
    assert "RuntimeError" in caplog.text and "secret detail" not in caplog.text


async def test_answers_of_the_identity_provider_that_are_no_good(client, upstream):
    for changes, result in (
        ({"error": "server_error", "error_description": "x"}, "failed"),
        ({}, "failed"),
        ({"code": ""}, "failed"),
        ({"code": "x" * 4097}, "failed"),
    ):
        state = parse_qs(urlsplit(await begin(client)).query)["state"][0]
        upstream.requests.clear()
        params = {"state": state, **changes}
        response = await client.get(CALLBACK, params=params)
        await assert_nobody_came_in(response, client, result)
        assert upstream.requests == []


async def test_parameters_that_a_provider_adds_do_not_matter(client, visit):
    back = await visit(await begin(client))
    response = await client.get(f"{back}&session_state=x&iss=https%3A%2F%2Fidp&scope=openid")
    assert_result(response, "done")


async def test_the_way_back_counts_as_an_attempt_to_sign_in(gateway, upstream, walk):
    client = await gateway(**SSO, login_rate_limit="3/minute")
    # Not without a sign-in that has begun: any page can send a browser here, and could otherwise
    # keep whoever looks at it from signing in.
    for _ in range(5):
        assert_result(await client.get(f"{CALLBACK}?code=x&state=y"), "expired")
    assert_result(await walk(client), "done")
    client.cookies.clear()
    upstream.requests.clear()
    await assert_nobody_came_in(await walk(client), client, "failed")
    # The provider is still known from the first time.
    assert paths(upstream) == [DISCOVERY]


# ── The state ────────────────────────────────────────────────────────────────


async def test_the_way_back_works_once(client, upstream, visit):
    back = await visit(await begin(client))
    cookie = state_cookie(client)
    assert_result(await client.get(back), "done")
    seen = len(upstream.requests)
    again = await client.get(back)
    assert_result(again, "expired")
    assert len(upstream.requests) == seen
    # With a copy of the cookie the identity provider refuses the code.
    replay = await client.get(back, headers={"Cookie": f"{STATE_COOKIE}={cookie}"})
    assert_result(replay, "failed")


async def test_a_way_back_that_is_not_this_ones_leaves_it_alone(gateway, upstream, visit):
    """Any page can send a browser to the callback while somebody signs in."""
    client = await gateway(**SSO, login_rate_limit="2/minute")
    back = await visit(await begin(client, next="/manage"))
    cookie = state_cookie(client)
    seen = len(upstream.requests)
    for params in (
        {},
        {"code": "x"},
        {"error": "access_denied"},
        {"code": "x", "state": ""},
        {"code": "x", "state": "another"},
        {"code": "x", "state": "ü"},
        {"code": "x", "state": "x" * 5000},
    ):
        response = await client.get(CALLBACK, params=params)
        assert_result(response, "expired", "/manage", attempt_goes_on=True)
        assert state_cookie(client) == cookie
    assert len(upstream.requests) == seen
    assert_result(await client.get(back), "done", "/manage")
    assert STATE_COOKIE not in client.cookies


async def test_a_tab_from_before_does_not_end_the_newer_attempt(client, visit):
    older = await visit(await begin(client), "reader")
    newer = await visit(await begin(client), "demo")
    assert_result(await client.get(older), "expired", attempt_goes_on=True)
    assert_result(await client.get(newer), "done")
    assert (await client.get(BOOTSTRAP)).json()["user"]["username"] == "demo"


async def test_the_way_back_needs_the_browser_that_began(client, gateway, upstream, visit):
    back = await visit(await begin(client))
    own = state_cookie(client)
    codec = SsoStateCodec(make_settings())
    state = codec.decode(own)
    other_key = SsoStateCodec(make_settings(secret_key="another-secret-key-another-secret-key"))
    seen = len(upstream.requests)
    for cookie in (
        None,
        "forged",
        own[:-6] + "AAAAAA",
        other_key.encode(state),
        codec.encode(state, now=int(time.time()) - 610),
    ):
        other = await gateway(**SSO)
        headers = {"Cookie": f"{STATE_COOKIE}={cookie}"} if cookie else {}
        await assert_nobody_came_in(await other.get(back, headers=headers), other, "expired")
    # A browser that is on an attempt of its own.
    other = await gateway(**SSO)
    own = codec.encode(replace(state, state="another"))
    response = await other.get(back, headers={"Cookie": f"{STATE_COOKIE}={own}"})
    assert_result(response, "expired", attempt_goes_on=True)
    assert_error(await other.get(BOOTSTRAP), 401, "not_authenticated")
    assert len(upstream.requests) == seen
    assert_result(await client.get(back), "done")


async def test_a_session_from_before_stays_when_it_fails(client, walk):
    await sign_in(client)
    session = client.cookies[SESSION_COOKIE]
    for account in (None, STRANGER, "mfa"):
        await walk(client, account)
    await client.get(CALLBACK)
    assert client.cookies[SESSION_COOKIE] == session
    assert (await client.get(BOOTSTRAP)).json()["user"]["username"] == "demo"
    # And is replaced when somebody else signs in.
    await walk(client, "reader")
    assert (await client.get(BOOTSTRAP)).json()["user"]["username"] == "reader"


async def test_switched_off_while_somebody_is_away(client, gateway, upstream, visit):
    back = await visit(await begin(client))
    off = await gateway()
    seen = len(upstream.requests)
    headers = {"Cookie": f"{STATE_COOKIE}={state_cookie(client)}"}
    assert_result(await off.get(back, headers=headers), "failed")
    assert len(upstream.requests) == seen


# ── Groups ───────────────────────────────────────────────────────────────────


async def test_groups_in_the_id_token_and_in_userinfo(client, upstream, walk):
    assert_result(await walk(client), "done")
    [request] = sent_to(upstream, USERINFO)
    assert (request.method, request.url.query, request.content) == ("GET", b"", b"")
    scheme, _, token = request.headers["authorization"].partition(" ")
    assert scheme == "Bearer" and token.startswith(ACCESS_TOKEN_PREFIX)
    assert request.headers["accept"] == "application/json"
    assert "cookie" not in request.headers


async def test_groups_in_userinfo_only(client, upstream, store, walk, caplog):
    store.sso_groups = "userinfo"
    await assert_nobody_came_in(await walk(client), client, "misconfigured")
    assert paths(upstream) == [CONFIG, DISCOVERY, TOKEN, USERINFO]
    [record] = [r for r in caplog.records if r.name.startswith("app")]
    assert record.levelno == logging.WARNING and "SSO_SCOPE" in record.getMessage()
    assert not any(value in caplog.text for value in (*GROUPS, "demo"))


@pytest.mark.parametrize(
    ("in_userinfo", "result"),
    [
        # The ID token has all of `GROUPS`.
        ([*GROUPS, "bookkeeping"], "misconfigured"),
        (GROUPS[:1], "misconfigured"),
        (GROUPS[::-1], "done"),
        ([], "done"),
    ],
)
async def test_other_groups_in_userinfo(client, upstream, walk, caplog, in_userinfo, result):
    answer_at(upstream, USERINFO, 200, json={"sub": "demo", "groups": in_userinfo})
    assert_result(await walk(client), result)
    assert (EXCHANGE in paths(upstream)) == (result == "done")
    assert not any(name in caplog.text for name in (*GROUPS, "bookkeeping"))


async def test_no_groups_anywhere(client, store, walk):
    store.sso_groups = "none"
    assert_result(await walk(client), "done")


@pytest.mark.parametrize(
    "answer",
    [
        {"status_code": 401, "json": {"groups": GROUPS}},
        {"status_code": 302, "headers": {"Location": f"{ISSUER}/elsewhere"}},
        {"status_code": 200, "text": "eyJhbGciOiJSUzI1NiJ9.e30.c2ln"},
        {"status_code": 200, "json": GROUPS},
        {"status_code": 200, "json": {"groups": GROUPS, "x": "x" * 256 * 1024}},
        None,
    ],
)
async def test_userinfo_that_cannot_be_read_stops_nobody(client, upstream, store, walk, answer):
    store.sso_groups = "userinfo"
    if answer:
        answer_at(upstream, USERINFO, **answer)
    else:
        break_at(upstream, USERINFO)
    assert_result(await walk(client), "done")
    assert len(sent_to(upstream, USERINFO)) == 1
    assert f"{IDP_PATH}/elsewhere" not in paths(upstream)


async def test_a_provider_without_userinfo_or_access_token(client, upstream, store, walk):
    store.sso_groups = "userinfo"
    answer_at(upstream, DISCOVERY, 200, json=discovery_document(userinfo_endpoint=None))
    assert_result(await walk(client), "done")

    # The nonce is known only once the browser has been given it.
    def without_access_token(request: httpx.Request) -> httpx.Response | None:
        if request.url.path != TOKEN:
            return None
        code = parse_qs(request.content.decode())["code"][0]
        claims = id_token_claims(store, ISSUER, "demo")
        claims["nonce"] = store.authorization_codes[code].nonce
        return httpx.Response(200, json={"id_token": encode_jwt(claims, signing_key())})

    upstream.override = without_access_token
    assert_result(await walk(client), "done")
    assert USERINFO not in paths(upstream)


# ── Secrets ──────────────────────────────────────────────────────────────────


async def test_nothing_secret_gets_anywhere_else(client, upstream, store, visit, caplog):
    caplog.set_level(logging.DEBUG)
    codec = SsoStateCodec(make_settings())
    for account, groups in (("demo", "both"), ("mfa", "both"), (STRANGER, "both"),
                            ("demo", "userinfo"), (None, "both")):  # fmt: skip
        store.sso_groups = groups
        upstream.requests.clear()
        caplog.clear()
        url = await begin(client)
        state = codec.decode(state_cookie(client))
        assert CLIENT_SECRET not in f"{url}{state}"
        back = await visit(url, account)
        response = await client.get(back)

        codes = parse_qs(urlsplit(back).query).get("code", [])
        id_tokens = [
            json.loads(request.content)["token"]["id_token"]
            for request in sent_to(upstream, EXCHANGE)
        ]
        everything = [
            state.state, state.nonce, state.verifier, *codes, *id_tokens, CLIENT_SECRET,
            ACCESS_TOKEN_PREFIX, DEMO.token, MFA.token,
        ]  # fmt: skip
        # What the browser is told. (Its address bar had the state and the code before.)
        shown = f"{response.headers}{response.text}"
        assert not any(value in shown for value in everything)
        # The test's own two clients log the addresses they ask, which the gateway does not.
        log = "\n".join(
            record.getMessage()
            for record in caplog.records
            if "https://gateway.test" not in record.getMessage()
            and f"{IDP_PATH}/authorize" not in record.getMessage()
        )
        assert "HTTP Request" in log
        assert not any(value in log for value in everything)

        # Upstream, each goes to the one address it is for.
        basic = base64.b64encode(f"{CLIENT_ID}:{CLIENT_SECRET}".encode()).decode()
        for secret, address in (
            (CLIENT_SECRET, TOKEN),
            (basic, TOKEN),
            (state.state, None),
            (state.nonce, None),
            (state.verifier, TOKEN),
            *((code, TOKEN) for code in codes),
            *((id_token, EXCHANGE) for id_token in id_tokens),
            (ACCESS_TOKEN_PREFIX, USERINFO),
            (DEMO.token, "/api/ui_settings/"),
        ):
            for request in upstream.requests:
                sent = f"{request.url} {dict(request.headers)} {request.content.decode()}"
                assert secret not in sent or request.url.path == address


async def test_coming_back_without_the_custom_header(upstream, visit):
    async with running_app(upstream, **SSO) as app, browser(app) as client:
        back = await visit(await begin(client))
        # The identity provider's site starts that navigation, and cannot add it.
        del client.headers["X-Requested-With"]
        assert_result(await client.get(back), "done")
