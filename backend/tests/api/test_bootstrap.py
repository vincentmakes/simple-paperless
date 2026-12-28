from __future__ import annotations

from tests.conftest import PAPERLESS_URL, sign_in


async def test_shape(client):
    body = (await client.get("/api/v1/bootstrap")).json()
    assert body["version"][0].isdigit()
    assert body["user"] == {
        "id": 1, "username": "demo", "display_name": "Dana Winter", "is_superuser": False,
    }  # fmt: skip
    assert body["paperless"] == {
        "url": PAPERLESS_URL, "host": "paperless.internal:8000", "version": "2.20.3",
    }  # fmt: skip
    assert body["limits"] == {"max_upload_mb": 100, "max_documents": 10_000}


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
        paperless_public_url="https://docs.example.com/", max_upload_mb=7, max_documents=50
    )
    body = (await sign_in(client)).json()
    assert body["paperless"]["url"] == "https://docs.example.com"
    assert body["paperless"]["host"] == "docs.example.com"
    assert body["limits"] == {"max_upload_mb": 7, "max_documents": 50}


async def test_version_falls_back_to_the_header_then_to_null(client, upstream):
    body = {"user": {"id": 1, "username": "x"}, "settings": {}, "permissions": []}
    upstream.respond(200, json=body, headers={"X-Version": "2.9.0"})
    response = await client.get("/api/v1/bootstrap")
    assert response.json()["paperless"]["version"] == "2.9.0"
    upstream.respond(200, json=body)
    response = await client.get("/api/v1/bootstrap")
    assert response.json()["paperless"]["version"] is None
