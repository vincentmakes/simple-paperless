from __future__ import annotations

import pytest

from tests.conftest import PAPERLESS_URL, assert_error, sign_in


async def test_shape(client):
    body = (await client.get("/api/v1/bootstrap")).json()
    assert body["version"][0].isdigit()
    assert body["user"] == {
        "id": 1, "username": "demo", "display_name": "Dana Winter", "is_superuser": False,
    }  # fmt: skip
    assert body["paperless"] == {
        "url": PAPERLESS_URL, "host": "paperless.internal:8000", "version": "3.6.3",
    }  # fmt: skip
    assert body["limits"] == {"max_upload_mb": 100, "max_documents": 10_000}
    assert body["rescan_tag"] == ""
    assert body["default_view"] is None


async def test_permissions_are_filtered(client, reader):
    full = (await client.get("/api/v1/bootstrap")).json()["permissions"]
    assert len(full) == 24
    assert full[-8:] == [
        "view_storagepath", "add_storagepath", "change_storagepath", "delete_storagepath",
        "view_savedview", "add_savedview", "change_savedview", "delete_savedview",
    ]  # fmt: skip
    assert "view_uisettings" not in full and "view_note" not in full
    body = (await reader.get("/api/v1/bootstrap")).json()
    assert body["permissions"] == [
        "view_document", "view_tag", "view_correspondent", "view_documenttype",
        "view_storagepath", "view_savedview",
    ]  # fmt: skip
    assert body["user"]["display_name"] == "reader"


async def test_a_superuser_has_every_permission(anonymous):
    # The fake lists none for this user, as a superuser's rights do not depend on the list.
    body = (await sign_in(anonymous, "mfa", code="123456")).json()
    assert len(body["permissions"]) == 24


async def test_public_url_and_limits_come_from_the_configuration(gateway):
    client = await gateway(
        paperless_public_url="https://docs.example.com/", max_upload_mb=7, max_documents=50,
        rescan_tag=" ai-process ",
    )  # fmt: skip
    body = (await sign_in(client)).json()
    assert body["paperless"]["url"] == "https://docs.example.com"
    assert body["paperless"]["host"] == "docs.example.com"
    assert body["limits"] == {"max_upload_mb": 7, "max_documents": 50}
    assert body["rescan_tag"] == "ai-process"


async def test_the_default_view_of_the_user(client, reader, upstream, store):
    store.ui_settings[1] = {"theme": {}, "simple_paperless": {"default_view": 3}}
    upstream.requests.clear()
    assert (await client.get("/api/v1/bootstrap")).json()["default_view"] == 3
    # With the settings that are read anyway.
    assert [request.url.path for request in upstream.requests] == ["/api/ui_settings/"]
    assert (await reader.get("/api/v1/bootstrap")).json()["default_view"] is None


@pytest.mark.parametrize("ours", [
    None, [3], {}, *({"default_view": value} for value in ("3", True, 0, -3, 2**31, [3], None)),
])  # fmt: skip
async def test_a_default_view_that_cannot_be_read_is_none(client, store, ours):
    store.ui_settings[1] = {"simple_paperless": ours}
    response = await client.get("/api/v1/bootstrap")
    assert (response.status_code, response.json()["default_view"]) == (200, None)


@pytest.mark.parametrize("settings", [None, [], [1], "x", 3])
async def test_settings_of_another_shape_are_no_reason_not_to_start(client, upstream, settings):
    body = {"user": {"id": 1, "username": "x"}, "settings": settings, "permissions": []}
    upstream.respond(200, json=body, headers={"X-Version": "3.6.3"})
    response = await client.get("/api/v1/bootstrap")
    assert (response.status_code, response.json()["default_view"]) == (200, None)
    assert response.json()["paperless"]["version"] == "3.6.3"


async def test_version_falls_back_to_the_header_then_to_null(client, upstream):
    body = {"user": {"id": 1, "username": "x"}, "settings": {}, "permissions": []}
    upstream.respond(200, json=body, headers={"X-Version": "3.5.1"})
    response = await client.get("/api/v1/bootstrap")
    assert response.json()["paperless"]["version"] == "3.5.1"
    upstream.respond(200, json=body)
    response = await client.get("/api/v1/bootstrap")
    assert response.json()["paperless"]["version"] is None


@pytest.mark.parametrize(
    ("version", "shown"),
    [("3.4.9", "3.4.9"), ("2.20.15", "2.20.15"), ("v3.4.0", "3.4.0"), ("3.4.0-dev", "3.4.0")],
)
async def test_a_server_that_is_too_old_is_refused(client, store, version, shown):
    store.version = version
    # At sign-in, where no session is made, and for a session from before.
    refused = await client.post("/api/v1/auth/login", json={"username": "demo", "password": "demo"})
    assert "set-cookie" not in refused.headers
    for response in (refused, await client.get("/api/v1/bootstrap")):
        detail = assert_error(response, 502, "paperless_too_old")
        assert detail["params"] == {"required": "3.5", "version": shown}
        assert detail["message"] == (
            f"This app needs Paperless-ngx 3.5 or later. This server has version {shown}."
        )
    # The way out stays open.
    assert (await client.post("/api/v1/auth/logout")).status_code == 204


async def test_the_header_is_as_good_as_the_settings(client, upstream):
    body = {"user": {"id": 1, "username": "x"}, "settings": {}, "permissions": []}
    upstream.respond(200, json=body, headers={"X-Version": "3.4.2"})
    assert_error(await client.get("/api/v1/bootstrap"), 502, "paperless_too_old")


@pytest.mark.parametrize(
    "version",
    ["3.5.0", "3.5", "v3.5.0", "3.5.0-dev", "3.6.3", "3.10.0", "10.1.0", "dev", "3", "unknown"],
)
async def test_other_servers_are_accepted_also_unreadable_ones(anonymous, store, version):
    store.version = version
    assert (await sign_in(anonymous)).json()["paperless"]["version"] == version
