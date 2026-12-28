"""Tags, correspondents and document types, which behave alike."""

from __future__ import annotations

import json

import httpx
import pytest

from tests.conftest import assert_error

COLLECTIONS = ["tags", "correspondents", "document-types"]
KEYS = {
    "tags": {"color", "text_color", "is_inbox_tag", "parent"},
    "correspondents": {"last_correspondence"},
    "document-types": set(),
}


@pytest.fixture(params=COLLECTIONS)
def collection(request) -> str:
    return request.param


async def test_list(client, store, collection):
    results = (await client.get(f"/api/v1/{collection}")).json()["results"]
    assert len(results) == len(store.items[collection.replace("-", "_")])
    assert set(results[0]) == {"id", "name", "document_count", "user_can_change"} | KEYS[collection]
    names = [item["name"].casefold() for item in results]
    assert names == sorted(names)
    assert sum(item["document_count"] for item in results) > 0


async def test_last_correspondence_is_asked_for(client):
    results = (await client.get("/api/v1/correspondents")).json()["results"]
    dates = {item["name"]: item["last_correspondence"] for item in results}
    assert dates["Harbour Bank"] == "2026-12-08"


async def test_the_whole_list_is_collected_page_by_page(client, upstream, store):
    """The page links point to another host; only the page number may be used."""

    def small_pages(request: httpx.Request) -> httpx.Response:
        assert request.url.host == "paperless.internal"
        page = int(request.url.params["page"])
        return httpx.Response(
            200,
            json={
                "count": 5,
                "next": f"https://evil.example/?page={page + 1}" if page < 3 else None,
                "results": [
                    {"id": page * 10 + n, "name": f"{'zyx'[page - 1]}{n}"}
                    for n in range(2 if page < 3 else 1)
                ],
            },
        )

    upstream.override = small_pages
    results = (await client.get("/api/v1/tags")).json()["results"]
    assert [item["name"] for item in results] == ["x0", "y0", "y1", "z0", "z1"]
    assert [r.url.params["page"] for r in upstream.requests] == ["1", "2", "3"]


async def test_create_rename_delete(client, collection):
    url = f"/api/v1/{collection}"
    created = await client.post(url, json={"name": " Brand new "})
    assert created.status_code == 201
    item = created.json()
    assert item["name"] == "Brand new" and item["document_count"] == 0

    renamed = await client.patch(f"{url}/{item['id']}", json={"name": "Renamed"})
    assert renamed.status_code == 200 and renamed.json()["name"] == "Renamed"

    deleted = await client.delete(f"{url}/{item['id']}")
    assert deleted.status_code == 204
    assert_error(await client.delete(f"{url}/{item['id']}"), 404, "not_found")


async def test_tag_colour_and_inbox_flag(client, upstream):
    body = {"name": "Green", "color": "#00Ff00", "is_inbox_tag": True}
    tag = (await client.post("/api/v1/tags", json=body)).json()
    assert (tag["color"], tag["text_color"], tag["is_inbox_tag"]) == ("#00Ff00", "#000000", True)
    await client.patch(f"/api/v1/tags/{tag['id']}", json={"color": "#112233"})
    assert json.loads(upstream.last.content) == {"color": "#112233"}


async def test_a_taken_name_gives_the_same_error_every_time(client):
    """The fake walks through the shapes the real server uses."""
    for _ in range(3):
        response = await client.post("/api/v1/tags", json={"name": "Invoice"})
        detail = assert_error(response, 400, "validation_error")
        assert detail["fields"] == {"name": ["This name is already in use."]}


@pytest.mark.parametrize(
    "body",
    [{}, {"name": ""}, {"name": "  "}, {"name": "x" * 129}, {"name": "x", "match": "y"},
     {"name": None}],
)  # fmt: skip
async def test_rejected_name(client, upstream, collection, body):
    response = await client.post(f"/api/v1/{collection}", json=body)
    assert_error(response, 422, "invalid_request")
    assert upstream.requests == []


@pytest.mark.parametrize("color", ["red", "#fff", "#12345g", "#1234567", "#123456\n", None])
async def test_rejected_colour(client, upstream, color):
    for method, url in (("POST", "/api/v1/tags"), ("PATCH", "/api/v1/tags/1")):
        response = await client.request(method, url, json={"name": "x", "color": color})
        assert_error(response, 422, "invalid_request")
    assert upstream.requests == []


async def test_a_reader_cannot_write(reader, collection):
    url = f"/api/v1/{collection}"
    assert (await reader.get(url)).status_code == 200
    for response in (
        await reader.post(url, json={"name": "x"}),
        await reader.patch(f"{url}/1", json={"name": "x"}),
        await reader.delete(f"{url}/1"),
    ):
        assert_error(response, 403, "permission_denied")
