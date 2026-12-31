from __future__ import annotations

import pytest

from tests.conftest import CSRF, assert_error, sign_in

LOGIN = "/api/v1/auth/login"
LOGOUT = "/api/v1/auth/logout"

PROTECTED = [
    ("GET", "/bootstrap"),
    ("GET", "/documents"),
    ("GET", "/documents/1"),
    ("PATCH", "/documents/1"),
    ("DELETE", "/documents/1"),
    ("POST", "/documents/bulk-edit"),
    ("GET", "/documents/1/thumb"),
    ("GET", "/documents/1/preview"),
    ("GET", "/documents/1/download"),
    ("POST", "/documents/upload"),
    ("GET", "/tasks/7b0c2f0e-6a59-4d21-9a3e-0a3f9b1c2d4e"),
    ("GET", "/documents/counts"),
    ("PUT", "/saved-views/1/display"),
    ("PUT", "/saved-views/default"),
    ("POST", "/documents/1/rotate"),
] + [
    (method, f"/{collection}{suffix}")
    for collection in ("tags", "correspondents", "document-types", "storage-paths", "saved-views")
    for method, suffix in (("GET", ""), ("POST", ""), ("PATCH", "/1"), ("DELETE", "/1"))
]
UNSAFE = [route for route in PROTECTED if route[0] != "GET"] + [
    ("POST", "/auth/login"),
    ("POST", "/auth/logout"),
    ("POST", "/auth/sso/start"),
]


@pytest.mark.parametrize(("method", "path"), PROTECTED)
async def test_every_route_needs_a_session(anonymous, upstream, method, path):
    response = await anonymous.request(method, f"/api/v1{path}")
    assert_error(response, 401, "not_authenticated")
    assert upstream.requests == []


def test_the_lists_above_are_complete(anonymous):
    """A new route has to be added to PROTECTED, and so gets both checks."""
    from app.main import create_app
    from tests.conftest import make_settings

    schema = create_app(make_settings()).openapi()["paths"]
    public = {
        ("GET", "/health"),
        ("POST", "/auth/login"),
        ("POST", "/auth/logout"),
        ("GET", "/auth/sso"),
        ("POST", "/auth/sso/start"),
        ("GET", "/auth/sso/callback"),
    }
    known = {(method, path.replace("/1", "/{id}")) for method, path in PROTECTED} | public
    declared = set()
    for path, methods in schema.items():
        path = path.removeprefix("/api/v1")
        path = path.replace("{document_id}", "{id}").replace("{item_id}", "{id}")
        path = path.replace("{task_id}", PROTECTED[10][1].rsplit("/", 1)[1])
        declared |= {(method.upper(), path) for method in methods}
    assert declared == known


@pytest.mark.parametrize(("method", "path"), UNSAFE)
async def test_csrf_header_is_required(client, upstream, method, path):
    response = await client.request(method, f"/api/v1{path}", headers={"X-Requested-With": "x"})
    assert_error(response, 403, "csrf_failed")
    assert upstream.requests == []


@pytest.mark.parametrize(
    ("headers", "allowed"),
    [
        ({}, True),
        ({"Origin": "https://gateway.test"}, True),
        ({"Origin": "https://gateway.test:443"}, True),
        ({"Origin": "https://extra.example"}, True),
        ({"Origin": "https://evil.example"}, False),
        ({"Origin": "https://gateway.test.evil.example"}, False),
        ({"Origin": "http://gateway.test"}, False),
        ({"Origin": "https://gateway.test:8443"}, False),
        ({"Origin": "null"}, False),
        ({"Origin": ""}, False),
        # Behind a proxy that rewrites the host.
        (
            {"Origin": "https://docs.example", "X-Forwarded-Host": "docs.example",
             "X-Forwarded-Proto": "https"},
            True,
        ),
        ({"Origin": "http://docs.example", "X-Forwarded-Host": "docs.example",
          "X-Forwarded-Proto": "https"}, False),
    ],
)  # fmt: skip
async def test_origin_check(gateway, headers, allowed):
    client = await gateway(allowed_origins="https://extra.example")
    response = await client.post(LOGOUT, headers=headers)
    if allowed:
        assert response.status_code == 204
    else:
        assert_error(response, 403, "csrf_failed")


async def test_tls_proxy_that_does_not_announce_itself(gateway):
    client = await gateway(base_url="http://docs.example")
    # Nothing tells the two apart here; the custom header is needed for both.
    for origin in ("https://docs.example", "http://docs.example"):
        response = await client.post(LOGOUT, headers={"Origin": origin})
        assert response.status_code == 204
        response = await client.post(LOGOUT, headers={"Origin": origin, "X-Requested-With": ""})
        assert_error(response, 403, "csrf_failed")
    response = await client.post(LOGOUT, headers={"Origin": "https://other.example"})
    assert_error(response, 403, "csrf_failed")


@pytest.mark.parametrize(
    ("host", "forwarded", "origin", "allowed"),
    [
        # Host rewritten, the original announced.
        ("localhost:8989", True, "https://demo-8989.example", True),
        # Host kept.
        ("demo-8989.example", False, "https://demo-8989.example", True),
        # Host rewritten without a trace: only ALLOWED_ORIGINS knows the address.
        ("localhost:8989", False, "https://demo-8989.example", True),
        # Origin rewritten as well.
        ("localhost:8989", True, "https://localhost:8989", True),
        ("localhost:8989", True, "http://localhost:8989", True),
        ("localhost:8989", True, "https://evil.example", False),
        ("localhost:8989", True, "https://other-8989.example", False),
        ("localhost:8989", True, "http://localhost:5173", False),
    ],
)
async def test_port_forwarder_of_the_demo(gateway, host, forwarded, origin, allowed):
    """GitHub Codespaces in front, with ALLOWED_ORIGINS as `scripts/demo.sh` sets it."""
    client = await gateway(
        base_url="http://localhost:8989",
        allowed_origins="https://demo-8989.example,http://localhost:8989,https://localhost:8989",
    )
    headers = {"Host": host, "Origin": origin, "X-Forwarded-Proto": "https"}
    if forwarded:
        headers["X-Forwarded-Host"] = "demo-8989.example"
    response = await client.post(LOGOUT, headers=headers)
    if allowed:
        assert response.status_code == 204
    else:
        assert_error(response, 403, "csrf_failed")


async def test_security_headers_on_every_kind_of_response(client, gateway, tmp_path):
    (tmp_path / "index.html").write_text("<html></html>")
    spa = await gateway(static_dir=tmp_path)
    responses = [
        await client.get("/api/v1/health"),
        await client.get("/api/v1/documents/999999"),
        await client.get("/api/unknown"),
        await client.post(LOGIN, json={}),
        await spa.get("/"),
        await client.get("/api/v1/documents/1/thumb"),
    ]
    for response in responses:
        headers = response.headers
        assert headers["x-content-type-options"] == "nosniff"
        assert headers["referrer-policy"] == "no-referrer"
        assert headers["x-frame-options"] == "DENY"
        assert "camera=(self)" in headers["permissions-policy"]
        assert headers["strict-transport-security"].startswith("max-age=")
        assert headers["cross-origin-resource-policy"] == "same-origin"
        assert headers["cross-origin-opener-policy"] == "same-origin"
    *pages, file = responses
    for response in pages:
        policy = response.headers["content-security-policy"]
        assert "script-src 'self';" in policy and "frame-ancestors 'none'" in policy
    assert file.headers["content-security-policy"] == "sandbox"
    assert all(response.headers["cache-control"] == "no-store" for response in responses[:4])


def directives(response) -> dict[str, str]:
    policy = response.headers["content-security-policy"]
    return dict(part.split(" ", 1) for part in policy.split("; "))


NORMAL_POLICY = {
    "default-src": "'self'",
    "script-src": "'self'",
    "style-src": "'self' 'unsafe-inline'",
    "img-src": "'self' data:",
    "font-src": "'self'",
    "connect-src": "'self'",
    "worker-src": "'self'",
    "object-src": "'none'",
    "base-uri": "'self'",
    "form-action": "'self'",
    "frame-ancestors": "'none'",
}


async def test_content_security_policy(client):
    """Whoever loosens it has to change this as well, and `dev/ARCHITECTURE.md`."""
    assert directives(await client.get("/api/v1/health")) == NORMAL_POLICY


async def test_development_has_docs_and_no_hsts_and_production_has_neither(gateway):
    development = await gateway(environment="development")
    page = await development.get("/api/docs")
    assert page.status_code == 200 and "swagger" in page.text.lower()
    assert directives(page) == {
        "default-src": "'self'",
        "script-src": "'self' 'unsafe-inline' https://cdn.jsdelivr.net",
        "style-src": "'self' 'unsafe-inline' https://cdn.jsdelivr.net",
        "img-src": "'self' data: https:",
        "frame-ancestors": "'none'",
    }
    assert "strict-transport-security" not in page.headers
    assert (await development.get("/api/openapi.json")).status_code == 200
    assert directives(await development.get("/api/v1/health")) == NORMAL_POLICY

    production = await gateway()
    for path in ("/api/docs", "/api/openapi.json", "/docs", "/redoc", "/openapi.json"):
        assert (await production.get(path)).status_code == 404


async def test_unhandled_exception_gives_a_plain_500(client, monkeypatch):
    async def broken(*_args, **_kwargs):
        raise RuntimeError("secret detail")

    monkeypatch.setattr("app.services.paperless_client.PaperlessClient.get_document", broken)
    response = await client.get("/api/v1/documents/1")
    assert_error(response, 500, "internal_error")
    assert "secret detail" not in response.text
    assert response.headers["x-frame-options"] == "DENY"


@pytest.mark.parametrize("chunked", [False, True])
async def test_oversized_json_body_is_refused(client, upstream, chunked):
    body = b'{"documents": [' + b"1," * 600_000 + b"1]}"

    async def chunks():
        for start in range(0, len(body), 65536):
            yield body[start : start + 65536]

    response = await client.post(
        "/api/v1/documents/bulk-edit",
        content=chunks() if chunked else body,
        headers={"Content-Type": "application/json"},
    )
    assert_error(response, 413, "file_too_large")
    assert upstream.requests == []


async def test_unparsable_body(anonymous):
    for body in (b"{", b"\xff\xfe"):
        response = await anonymous.post(
            LOGIN, content=body, headers={"Content-Type": "application/json"}
        )
        assert_error(response, 422, "invalid_request")


async def test_a_forged_cookie_is_no_session(anonymous):
    await sign_in(anonymous)
    cookie = anonymous.cookies["__Host-sp_session"]
    anonymous.cookies.clear()
    response = await anonymous.get(
        "/api/v1/bootstrap", headers={**CSRF, "Cookie": f"__Host-sp_session={cookie[:-6]}AAAAAA"}
    )
    assert_error(response, 401, "not_authenticated")
    assert "max-age=0" in response.headers["set-cookie"].lower()
