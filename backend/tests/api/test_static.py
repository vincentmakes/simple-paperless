from __future__ import annotations

import pytest

from tests.conftest import assert_error


@pytest.fixture
async def spa(gateway, tmp_path):
    (tmp_path / "secret.txt").write_text("outside")
    root = tmp_path / "static"
    (root / "assets").mkdir(parents=True)
    (root / "icons").mkdir()
    (root / "icons" / "icon-192.png").write_bytes(b"\x89PNG")
    (root / "index.html").write_text("<html>app</html>")
    (root / "sw.js").write_text("// worker")
    (root / "manifest.webmanifest").write_text("{}")
    (root / "licences.txt").write_text("MIT")
    (root / "favicon.svg").write_text("<svg/>")
    (root / "assets" / "app-1a2b.js").write_text("// app")
    (root / "assets" / "pdf.worker-3c.mjs").write_text("// worker")
    (root / "assets" / "link").symlink_to(tmp_path / "secret.txt")
    return await gateway(static_dir=root)


@pytest.mark.parametrize("path", ["/", "/index.html", "/documents/41", "/deep/link?x=1"])
async def test_index_for_every_page(spa, path):
    response = await spa.get(path)
    assert response.status_code == 200 and response.text == "<html>app</html>"
    assert response.headers["cache-control"] == "no-cache"
    assert response.headers["content-type"].startswith("text/html")


@pytest.mark.parametrize(
    ("path", "content_type", "cache"),
    [
        ("/assets/app-1a2b.js", "text/javascript", "public, max-age=31536000, immutable"),
        ("/assets/pdf.worker-3c.mjs", "text/javascript", "public, max-age=31536000, immutable"),
        ("/sw.js", "text/javascript", "no-store"),
        ("/manifest.webmanifest", "application/manifest+json", "no-cache"),
        ("/icons/icon-192.png", "image/png", "public, max-age=3600"),
        ("/licences.txt", "text/plain", "public, max-age=3600"),
        ("/favicon.svg", "image/svg+xml", "public, max-age=3600"),
    ],
)
async def test_files(spa, path, content_type, cache):
    response = await spa.get(path)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith(content_type)
    assert response.headers["cache-control"] == cache


async def test_the_service_worker_runs_under_the_content_security_policy(spa):
    policy = (await spa.get("/sw.js")).headers["content-security-policy"]
    assert "script-src 'self';" in policy and "worker-src 'self'" in policy


@pytest.mark.parametrize(
    "path",
    ["/%2e%2e/secret.txt", "/..%2fsecret.txt", "/assets/..%2f..%2fsecret.txt", "/assets/link",
     "/%2fetc%2fpasswd", "/x%00y", "/" + "a" * 5000],
)  # fmt: skip
async def test_nothing_outside_the_directory_is_served(spa, path):
    response = await spa.get(path)
    assert "outside" not in response.text and "root:" not in response.text
    assert response.status_code in (200, 404)
    if response.status_code == 200:
        assert response.text == "<html>app</html>"


async def test_a_missing_asset_is_a_404_not_the_page(spa):
    assert_error(await spa.get("/assets/app-old.js"), 404, "not_found")


async def test_unknown_api_paths_stay_json(spa, anonymous):
    for client in (spa, anonymous):
        for path in ("/api/unknown", "/api/v1/nothing", "/api/v1/tags/", "/api/"):
            assert_error(await client.get(path), 404, "not_found")
        assert_error(await client.post("/api/unknown"), 404, "not_found")
    assert_error(await spa.get("/api"), 404, "not_found")


async def test_without_a_static_directory_only_the_api_is_served(anonymous):
    assert_error(await anonymous.get("/"), 404, "not_found")
    response = await anonymous.get("/api/v1/health")
    assert response.json()["status"] == "ok"


async def test_health_does_not_ask_paperless(anonymous, upstream):
    upstream.fail()
    assert (await anonymous.get("/api/v1/health")).status_code == 200
    assert upstream.requests == []
