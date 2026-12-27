from __future__ import annotations

import logging

import httpx
import pytest

from fake_paperless.store import USERS
from tests.conftest import assert_error, sign_in

DEMO, READER, MFA = USERS
LOGIN = "/api/v1/auth/login"
BOOTSTRAP = "/api/v1/bootstrap"


async def test_password_login_returns_bootstrap_and_sets_the_cookie(anonymous, upstream):
    response = await sign_in(anonymous)
    assert response.json() == (await anonymous.get(BOOTSTRAP)).json()
    assert response.json()["user"]["username"] == "demo"
    assert DEMO.token not in response.text
    assert upstream.last.headers["authorization"] == f"Token {DEMO.token}"
    assert all(r.headers["accept"] == "application/json; version=9" for r in upstream.requests)


async def test_cookie_flags_in_production(anonymous):
    cookie = (await sign_in(anonymous)).headers["set-cookie"]
    name, _, rest = cookie.partition("=")
    attributes = {part.strip().lower() for part in rest.split(";")[1:]}
    assert name == "sp_session"
    assert attributes == {"httponly", "secure", "samesite=strict", "path=/", "max-age=2592000"}
    assert DEMO.token not in cookie


async def test_cookie_works_over_http_in_development(gateway):
    client = await gateway(environment="development", base_url="http://localhost")
    cookie = (await sign_in(client)).headers["set-cookie"].lower()
    assert "secure" not in cookie
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert (await client.get(BOOTSTRAP)).status_code == 200


@pytest.mark.parametrize(
    "body", [{"username": "demo", "password": "wrong"}, {"username": "nobody", "password": "x"}]
)
async def test_wrong_password(anonymous, body):
    response = await anonymous.post(LOGIN, json=body)
    assert_error(response, 401, "invalid_credentials")
    assert "set-cookie" not in response.headers


async def test_mfa(anonymous):
    body = {"username": "mfa", "password": "mfa"}
    assert_error(await anonymous.post(LOGIN, json=body), 401, "mfa_required")
    wrong = await anonymous.post(LOGIN, json={**body, "code": "000000"})
    assert_error(wrong, 401, "mfa_required")
    right = await anonymous.post(LOGIN, json={**body, "code": "123456"})
    assert right.status_code == 200
    assert right.json()["user"]["is_superuser"] is True


async def test_token_login(anonymous):
    response = await anonymous.post(LOGIN, json={"token": f" {READER.token}\n"})
    assert response.status_code == 200
    assert response.json()["user"]["username"] == "reader"
    assert (await anonymous.get(BOOTSTRAP)).status_code == 200


async def test_token_login_with_a_wrong_token(anonymous):
    response = await anonymous.post(LOGIN, json={"token": "0" * 40})
    assert_error(response, 401, "invalid_credentials")
    assert "set-cookie" not in response.headers


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"username": "demo"},
        {"username": "demo", "password": "sesame-open", "extra": 1},
        {"username": "demo", "password": "sesame-open", "token": "abc"},
        {"token": "abc\r\nX-Injected: 1"},
        {"token": ""},
    ],
)
async def test_malformed_login(anonymous, upstream, body):
    response = await anonymous.post(LOGIN, json=body)
    assert_error(response, 422, "invalid_request")
    assert "sesame-open" not in response.text
    assert upstream.requests == []


async def test_login_is_rate_limited_per_client(gateway, upstream):
    client = await gateway(login_rate_limit="2/minute")
    bad = {"username": "demo", "password": "wrong"}
    for _ in range(2):
        assert (await client.post(LOGIN, json=bad)).status_code == 401
    seen = len(upstream.requests)
    # A forwarded address must not open a fresh bucket.
    response = await client.post(LOGIN, json=bad, headers={"X-Forwarded-For": "203.0.113.9"})
    assert_error(response, 429, "rate_limited")
    assert len(upstream.requests) == seen


async def test_upstream_throttling_is_passed_on(anonymous, upstream):
    upstream.respond(429, json={"detail": "Request was throttled."})
    response = await anonymous.post(LOGIN, json={"username": "demo", "password": "demo"})
    assert_error(response, 429, "rate_limited")


async def test_wrong_paperless_url_is_not_reported_as_wrong_credentials(anonymous, upstream):
    upstream.respond(404, text="nginx")
    for body in ({"username": "demo", "password": "demo"}, {"token": "abc"}):
        assert_error(await anonymous.post(LOGIN, json=body), 502, "paperless_error")
    upstream.respond(200, text="<html>Some other site</html>")
    for body in ({"username": "demo", "password": "demo"}, {"token": "abc"}):
        assert_error(await anonymous.post(LOGIN, json=body), 502, "paperless_error")


async def test_login_without_the_ui_settings_permission_names_it(anonymous, upstream):
    upstream.respond(403, text="Insufficient permissions")
    detail = assert_error(
        await anonymous.post(LOGIN, json={"token": "abc"}), 403, "permission_denied"
    )
    assert "UI settings" in detail["message"]


async def test_logout_deletes_the_cookie(client):
    response = await client.post("/api/v1/auth/logout")
    assert response.status_code == 204
    assert "max-age=0" in response.headers["set-cookie"].lower()
    assert_error(await client.get(BOOTSTRAP), 401, "not_authenticated")


async def test_a_revoked_token_ends_the_session(client, store):
    store.trouble = "revoked"
    response = await client.get("/api/v1/documents")
    assert_error(response, 401, "not_authenticated")
    assert "max-age=0" in response.headers["set-cookie"].lower()
    assert "sp_session" not in client.cookies


async def test_users_do_not_share_upstream_cookies(anonymous, upstream):
    """All users share one connection pool, so it must not remember anybody's cookies."""

    def with_cookie(request: httpx.Request) -> httpx.Response:
        user = {"id": 1, "username": "x", "is_superuser": False}
        return httpx.Response(
            200,
            json={"user": user, "settings": {}, "permissions": []},
            headers={"Set-Cookie": "sessionid=upstream; Path=/", "WWW-Authenticate": "Basic"},
        )

    upstream.override = with_cookie
    response = await anonymous.post(LOGIN, json={"token": "abc"})
    assert "sessionid" not in response.headers["set-cookie"]
    assert "www-authenticate" not in response.headers
    await anonymous.get(BOOTSTRAP)
    assert "cookie" not in upstream.last.headers


async def test_secrets_stay_out_of_the_log(anonymous, store, caplog):
    caplog.set_level(logging.DEBUG)
    await sign_in(anonymous)
    store.trouble = "error"
    await anonymous.get("/api/v1/documents")
    cookie = anonymous.cookies["sp_session"]
    gateway_log = "\n".join(r.getMessage() for r in caplog.records if r.name.startswith("app"))
    assert "HTTP 500" in gateway_log
    assert DEMO.token not in caplog.text and cookie not in caplog.text
