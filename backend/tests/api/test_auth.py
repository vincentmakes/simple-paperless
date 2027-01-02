from __future__ import annotations

import logging

import httpx
import pytest

from fake_paperless.store import USERS
from tests.conftest import assert_error, browser, running_app, sign_in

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
    assert name == "__Host-sp_session"
    assert attributes == {"httponly", "secure", "samesite=strict", "path=/", "max-age=2592000"}
    assert DEMO.token not in cookie


async def test_cookie_works_over_http_in_development(gateway):
    client = await gateway(environment="development", base_url="http://localhost")
    cookie = (await sign_in(client)).headers["set-cookie"].lower()
    assert "secure" not in cookie
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert (await client.get(BOOTSTRAP)).status_code == 200


async def test_running_without_https_drops_only_what_needs_https(gateway):
    client = await gateway(session_cookie_secure=False, base_url="http://nas.local:8989")
    response = await sign_in(client)
    cookie = response.headers["set-cookie"].lower()
    # Browsers refuse the `__Host-` prefix without `Secure`.
    assert cookie.startswith("sp_session=") and "secure" not in cookie
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert "strict-transport-security" not in response.headers
    # Browsers ignore this one over plain http, and report an error on every page.
    assert "cross-origin-opener-policy" not in response.headers
    assert response.headers["cross-origin-resource-policy"] == "same-origin"
    assert "content-security-policy" in response.headers
    assert (await client.get(BOOTSTRAP)).status_code == 200
    # The API docs belong to development.
    assert (await client.get("/api/docs")).status_code == 404
    origin = {"Origin": "http://nas.local:8989"}
    gone = (await client.post("/api/v1/auth/logout", headers=origin)).headers["set-cookie"].lower()
    assert gone.startswith("sp_session=") and "max-age=0" in gone and "secure" not in gone


async def test_a_cookie_without_the_prefix_is_no_session_over_https(anonymous):
    """Another subdomain could have planted it."""
    await sign_in(anonymous)
    value = anonymous.cookies["__Host-sp_session"]
    anonymous.cookies.clear()
    response = await anonymous.get(BOOTSTRAP, headers={"Cookie": f"sp_session={value}"})
    assert_error(response, 401, "not_authenticated")


async def test_plain_http_is_not_refused(gateway):
    """It may be a TLS proxy that does not announce itself; only the browser knows."""
    client = await gateway(base_url="http://nas.local:8989")
    assert "secure" in (await sign_in(client)).headers["set-cookie"].lower()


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


@pytest.mark.parametrize(
    ("path", "body"),
    [(LOGIN, {"username": "demo", "password": "demo"}), ("/api/v1/auth/sso/start", {})],
)
async def test_a_forged_request_uses_up_no_attempt(gateway, path, body):
    """Or a page of another site could keep its visitors from signing in."""
    client = await gateway(login_rate_limit="2/minute", sso_provider_id="fake-sso")
    own = {"Origin": "https://gateway.test"}
    for headers in ({**own, "X-Requested-With": ""}, {"Origin": "https://evil.example"}):
        for _ in range(3):
            assert_error(await client.post(path, json=body, headers=headers), 403, "csrf_failed")
    for _ in range(2):
        assert (await client.post(path, json=body, headers=own)).status_code == 200
    # The limit was there all the time.
    assert_error(await client.post(path, json=body, headers=own), 429, "rate_limited")


async def test_login_is_rate_limited_per_ipv6_network(upstream):
    """A client has all addresses of its /64, and could use another one for every attempt."""
    bad = {"username": "demo", "password": "wrong"}
    async with running_app(upstream, login_rate_limit="2/minute") as app:
        for address, status in (
            ("2001:db8:0:1::1", 401),
            ("2001:db8:0:1:ffff::2", 401),
            ("2001:db8:0:1::3", 429),
            ("2001:db8:0:2::1", 401),
        ):
            async with browser(app, address) as client:
                assert (await client.post(LOGIN, json=bad)).status_code == status, address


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
    # Not "storage": that would remove the installed app as well.
    assert response.headers["clear-site-data"] == '"cache"'
    assert_error(await client.get(BOOTSTRAP), 401, "not_authenticated")


async def test_a_revoked_token_ends_the_session(client, store):
    store.trouble = "revoked"
    response = await client.get("/api/v1/documents")
    assert_error(response, 401, "not_authenticated")
    assert "max-age=0" in response.headers["set-cookie"].lower()
    assert not client.cookies
    assert response.headers["clear-site-data"] == '"cache"'


async def test_the_question_for_a_password_stays_here(client, store):
    """Paperless-ngx asks for credentials with its 401. A browser may open its own dialog then."""
    store.trouble = "revoked"
    response = await client.get(BOOTSTRAP)
    assert_error(response, 401, "not_authenticated")
    assert "www-authenticate" not in response.headers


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
    cookie = anonymous.cookies["__Host-sp_session"]
    gateway_log = "\n".join(r.getMessage() for r in caplog.records if r.name.startswith("app"))
    assert "HTTP 500" in gateway_log
    assert DEMO.token not in caplog.text and cookie not in caplog.text
