"""Storage paths. They resemble the other metadata, but have a template and can be hidden."""

from __future__ import annotations

import json

import pytest

from tests.conftest import assert_error

URL = "/api/v1/storage-paths"
UPSTREAM = "/api/storage_paths/"


def sent(upstream) -> tuple[str, str, dict]:
    request = upstream.last
    return request.method, request.url.path, json.loads(request.content)


async def test_list(client, upstream, store):
    results = (await client.get(URL)).json()["results"]
    assert len(results) == len(store.items["storage_paths"])
    assert results[0] == {
        "id": 7, "name": "Car", "path": "car/{{ created_year }}/{{ title }}",
        "document_count": 21, "user_can_change": True,
    }  # fmt: skip
    names = [item["name"].casefold() for item in results]
    assert names == sorted(names)
    assert (upstream.last.method, upstream.last.url.path) == ("GET", UPSTREAM)
    # `full_perms`, whatever its value, would cost `user_can_change` on older servers.
    assert set(upstream.last.url.params) == {"page", "page_size"}


async def test_create(client, upstream):
    body = {"name": " Travel/Hotels ", "path": " travel/{{ title }} "}
    response = await client.post(URL, json=body)
    assert response.status_code == 201
    assert response.json() == {
        "id": 11, "name": "Travel/Hotels", "path": "travel/{{ title }}",
        "document_count": 0, "user_can_change": True,
    }  # fmt: skip
    expected = {"name": "Travel/Hotels", "path": "travel/{{ title }}"}
    assert sent(upstream) == ("POST", UPSTREAM, expected)
    assert not upstream.last.url.query


async def test_the_template_comes_back_as_the_server_stored_it(client, upstream):
    old_style = {"name": "Old", "path": "{created_year}/{title}"}
    created = (await client.post(URL, json=old_style)).json()
    assert json.loads(upstream.last.content) == old_style
    assert created["path"] == "{{ created_year }}/{{ title }}"
    response = await client.patch(f"{URL}/{created['id']}", json={"path": "{asn}"})
    assert response.json()["path"] == "{{ asn }}"


@pytest.mark.parametrize(
    "changes",
    [{"name": "Money/Bank"}, {"path": "bank/{{ title }}"}, {"name": "Bank", "path": "b/{{ asn }}"}],
)
async def test_update_sends_only_what_was_sent(client, upstream, changes):
    response = await client.patch(f"{URL}/1", json=changes)
    assert response.status_code == 200
    assert changes.items() <= response.json().items()
    assert sent(upstream) == ("PATCH", f"{UPSTREAM}1/", changes)
    assert not upstream.last.url.query


async def test_delete_leaves_the_documents_without_one(client, upstream, store):
    documents = store.documents_with("storage_paths", 1)
    assert documents
    response = await client.delete(f"{URL}/1")
    assert response.status_code == 204 and response.content == b""
    assert (upstream.last.method, upstream.last.url.path) == ("DELETE", f"{UPSTREAM}1/")
    assert {document.storage_path for document in documents} == {None}


async def test_unknown_storage_path(client):
    assert_error(await client.patch(f"{URL}/999", json={"name": "x"}), 404, "not_found")
    assert_error(await client.delete(f"{URL}/999"), 404, "not_found")


async def test_a_reader_cannot_write(reader):
    for response in (
        await reader.post(URL, json={"name": "x", "path": "x"}),
        await reader.patch(f"{URL}/1", json={"name": "x"}),
        await reader.delete(f"{URL}/1"),
    ):
        assert_error(response, 403, "permission_denied")
    results = (await reader.get(URL)).json()["results"]
    assert {item["user_can_change"] for item in results} == {False}


async def test_the_list_may_be_refused(client, upstream):
    upstream.respond(403, text="Insufficient permissions")
    assert_error(await client.get(URL), 403, "permission_denied")


@pytest.mark.parametrize(
    "path", ["{{ nonsense }}/x", "{nonsense}", "{{ title", "/etc/{{ title }}", "../{{ title }}"]
)
async def test_a_template_the_server_refuses(client, path):
    for response in (
        await client.post(URL, json={"name": "New", "path": path}),
        await client.patch(f"{URL}/1", json={"path": path}),
    ):
        detail = assert_error(response, 400, "validation_error")
        assert detail["fields"] == {"path": ["Invalid variable detected."]}


async def test_a_taken_name_gives_the_same_error_every_time(client):
    for _ in range(3):
        response = await client.post(URL, json={"name": "Home", "path": "x"})
        detail = assert_error(response, 400, "validation_error")
        assert detail["fields"] == {"name": ["This name is already in use."]}
    response = await client.patch(f"{URL}/1", json={"name": "Home"})
    assert "name" in assert_error(response, 400, "validation_error")["fields"]


BAD_VALUES = [
    {"name": ""}, {"name": "  "}, {"name": "x" * 129}, {"name": None}, {"path": ""},
    {"path": " "}, {"path": "x" * 4001}, {"path": "a\0b"}, {"path": None}, {"match": "x"},
    {"matching_algorithm": 1}, {"is_insensitive": False}, {"owner": None},
]  # fmt: skip


@pytest.mark.parametrize("bad", BAD_VALUES)
async def test_rejected_input(client, upstream, bad):
    for response in (
        await client.post(URL, json={"name": "x", "path": "x", **bad}),
        await client.patch(f"{URL}/1", json=bad),
    ):
        assert_error(response, 422, "invalid_request")
    assert upstream.requests == []


async def test_create_needs_both_and_the_longest_values_pass(client, upstream):
    for body in ({}, {"name": "x"}, {"path": "x"}):
        assert_error(await client.post(URL, json=body), 422, "invalid_request")
    assert upstream.requests == []
    body = {"name": "x" * 128, "path": "x" * 4000}
    assert (await client.post(URL, json=body)).status_code == 201
