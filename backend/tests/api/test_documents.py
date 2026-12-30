from __future__ import annotations

import json

import httpx
import pytest

from tests.conftest import assert_error

DOCUMENTS = "/api/v1/documents"
TASK_ID = "0f8fad5b-d9cb-469f-a165-70867728950e"
ROW_KEYS = {
    "id", "title", "correspondent", "document_type", "storage_path", "tags", "created", "added",
    "modified", "archive_serial_number", "original_file_name", "archived_file_name", "page_count",
    "mime_type", "file_version", "owner", "user_can_change",
}  # fmt: skip


async def test_list_shape_and_paging(client, store):
    body = (await client.get(DOCUMENTS)).json()
    total = len(store.documents)
    assert (body["count"], body["page"], body["page_size"], body["has_next"]) == (
        total, 1, 250, True,
    )  # fmt: skip
    assert len(body["results"]) == 250
    assert set(body["results"][0]) == ROW_KEYS
    assert body["results"][0]["created"] == "2026-12-14"

    second = (await client.get(DOCUMENTS, params={"page": 2})).json()
    assert second["has_next"] is False
    ids = [row["id"] for row in body["results"] + second["results"]]
    assert sorted(ids) == sorted(store.documents)


async def test_list_asks_upstream_for_the_row_fields_only(client, upstream):
    await client.get(DOCUMENTS)
    params = upstream.last.url.params
    # `versions` says which file is served, and becomes `file_version`.
    assert set(params["fields"].split(",")) == ROW_KEYS - {"file_version"} | {"versions"}
    assert set(params) == {"fields", "page", "page_size", "ordering"}


async def test_every_parameter_is_translated_and_nothing_else_is_forwarded(client, upstream):
    response = await client.get(
        DOCUMENTS,
        params={
            "page": 1, "page_size": 10, "ordering": "-added", "query": " power & light ",
            "tags_all": "1,2", "tags_any": "3", "tags_none": "4", "untagged": "true",
            "correspondents": "5,6", "document_types": "7", "no_correspondent": "true",
            "no_document_type": "true", "created_from": "2024-01-01", "created_to": "2024-12-31",
            "added_from": "2024-02-01", "added_to": "2024-11-30", "inbox": "true",
            "storage_paths": "8,9", "storage_paths_none": "10", "no_storage_path": "true",
            "owner__id": "1", "fields": "content", "full_perms": "true",
        },
    )  # fmt: skip
    assert response.status_code == 200
    params = dict(upstream.last.url.params)
    del params["fields"]
    assert params == {
        "page": "1", "page_size": "10", "ordering": "-added", "query": "power & light",
        "tags__id__all": "1,2", "tags__id__in": "3", "tags__id__none": "4", "is_tagged": "false",
        "correspondent__id__in": "5,6", "document_type__id__in": "7",
        "correspondent__isnull": "true", "document_type__isnull": "true",
        "storage_path__id__in": "8,9", "storage_path__id__none": "10",
        "storage_path__isnull": "true",
        "created__date__gte": "2024-01-01", "created__date__lte": "2024-12-31",
        "added__date__gte": "2024-02-01", "added__date__lte": "2024-11-30", "is_in_inbox": "true",
    }  # fmt: skip


async def test_false_and_empty_filters_are_not_sent(client, upstream):
    await client.get(DOCUMENTS, params={"untagged": "false", "inbox": "false", "query": " "})
    assert set(upstream.last.url.params) == {"fields", "page", "page_size", "ordering"}


@pytest.mark.parametrize(
    ("params", "ordering"),
    [
        ({}, "-created,-id"),
        ({"ordering": "title"}, "title,-id"),
        ({"query": "bill"}, None),  # ranked by relevance
        ({"query": "bill", "ordering": "title"}, "title"),
    ],
)
async def test_ordering(client, upstream, params, ordering):
    assert (await client.get(DOCUMENTS, params=params)).status_code == 200
    assert upstream.last.url.params.get("ordering") == ordering


async def test_filters_select_the_right_documents(client, store):
    async def rows(**params):
        response = await client.get(DOCUMENTS, params={"page_size": 500, **params})
        return response.json()["results"]

    assert all({2, 13} <= set(row["tags"]) for row in await rows(tags_all="2,13"))
    assert all(row["tags"] == [] for row in await rows(untagged=True))
    assert {row["correspondent"] for row in await rows(correspondents="1,2")} == {1, 2}
    assert {row["correspondent"] for row in await rows(no_correspondent=True)} == {None}
    assert {row["storage_path"] for row in await rows(storage_paths="1,4")} == {1, 4}
    assert {row["storage_path"] for row in await rows(no_storage_path=True)} == {None}
    # Leaving out some storage paths keeps the documents that have none.
    others = {row["storage_path"] for row in await rows(storage_paths_none="1,4")}
    assert others == {None, *store.items["storage_paths"]} - {1, 4}
    year = await rows(created_from="2024-01-01", created_to="2024-12-31")
    assert year and {row["created"][:4] for row in year} == {"2024"}
    hits = await rows(query="washing machine")
    assert {row["title"] for row in hits} == {
        "Washing machine", "Washing machine operating manual", "Washing machine door seal repair",
    }  # fmt: skip
    assert set(hits[0]) == ROW_KEYS


@pytest.mark.parametrize(
    "params",
    [
        {"ordering": "content"}, {"ordering": "created,owner"}, {"ordering": "--created"},
        {"page_size": 0}, {"page_size": 501}, {"page": 0}, {"tags_all": "1,"},
        {"tags_all": "1 OR 1"}, {"correspondents": "٣"}, {"created_from": "yesterday"},
        {"storage_paths": "1;2"}, {"storage_paths_none": "null"}, {"no_storage_path": "perhaps"},
        {"query": "x" * 501}, {"inbox": "perhaps"},
    ],
)  # fmt: skip
async def test_rejected_list_parameters(client, upstream, params):
    detail = assert_error(await client.get(DOCUMENTS, params=params), 422, "invalid_request")
    assert next(iter(params)) in detail["message"]
    assert upstream.requests == []


async def test_page_past_the_end(client):
    assert_error(await client.get(DOCUMENTS, params={"page": 99}), 404, "not_found")


KINDS = {
    "tags": "tags", "correspondents": "correspondents", "document_types": "document-types",
    "storage_paths": "storage-paths",
}  # fmt: skip


async def test_counts_are_those_of_the_documents(client, store):
    response = await client.get(f"{DOCUMENTS}/counts")
    # Not read as a document with the id "counts".
    assert response.status_code == 200
    counts = response.json()
    assert set(counts) == set(KINDS)
    # Every item is there, also one without documents.
    unused = (await client.post("/api/v1/tags", json={"name": "Unused"})).json()["id"]
    counts = (await client.get(f"{DOCUMENTS}/counts")).json()
    assert counts["tags"][str(unused)] == 0
    for kind in KINDS:
        assert counts[kind] == {
            str(number): len(store.documents_with(kind, number)) for number in store.items[kind]
        }


async def test_what_the_counts_ask_upstream(client, upstream):
    """One small page, without a filter, whatever the query string says."""
    params = {"tags_all": "1", "inbox": "true", "page_size": "500", "fields": "content"}
    response = await client.get(f"{DOCUMENTS}/counts", params=params)
    assert response.status_code == 200
    [request] = upstream.requests
    assert (request.method, request.url.path) == ("GET", "/api/documents/")
    assert dict(request.url.params) == {
        "page_size": "1", "fields": "id", "include_selection_data": "true",
    }  # fmt: skip


async def test_counts_leave_out_old_versions(client, store):
    """The lists count them, and so say more than the documents list shows."""
    document = next(d for d in store.documents.values() if d.tags and None not in (
        d.correspondent, d.document_type, d.storage_path
    ))  # fmt: skip
    ids = {
        "tags": document.tags[0], "correspondents": document.correspondent,
        "document_types": document.document_type, "storage_paths": document.storage_path,
    }  # fmt: skip
    before = (await client.get(f"{DOCUMENTS}/counts")).json()
    store.add_version(document, {})
    assert (await client.get(f"{DOCUMENTS}/counts")).json() == before
    for kind, path in KINDS.items():
        items = (await client.get(f"/api/v1/{path}")).json()["results"]
        listed = next(item for item in items if item["id"] == ids[kind])
        assert listed["document_count"] == before[kind][str(ids[kind])] + 1


async def test_counts_are_those_of_the_signed_in_user(client, reader, upstream):
    """Paperless-ngx counts what this user may see, so each request needs the user's own token."""

    def by_user(request: httpx.Request) -> httpx.Response:
        count = 5 if request.headers["authorization"] == tokens[0] else 2
        entries = [{"id": 1, "document_count": count}]
        data = {f"selected_{kind}": entries for kind in KINDS}
        return httpx.Response(200, json={"selection_data": data})

    tokens = []
    for browser in (client, reader):
        await browser.get(f"{DOCUMENTS}/counts")
        tokens.append(upstream.last.headers["authorization"])
    assert tokens[0] != tokens[1]
    upstream.override = by_user
    assert (await client.get(f"{DOCUMENTS}/counts")).json()["tags"] == {"1": 5}
    assert (await reader.get(f"{DOCUMENTS}/counts")).json()["tags"] == {"1": 2}


async def test_counts_refused_by_paperless(client, upstream):
    upstream.respond(403, text="Insufficient permissions")
    assert_error(await client.get(f"{DOCUMENTS}/counts"), 403, "permission_denied")
    upstream.fail()
    assert_error(await client.get(f"{DOCUMENTS}/counts"), 502, "paperless_unreachable")


@pytest.mark.parametrize(
    "body",
    [
        [], {"count": 1, "next": None, "results": [{"id": 1}]}, {"selection_data": None},
        # Without its counts, every tag would look unused.
        {"selection_data": {"selected_correspondents": [], "selected_document_types": [],
                            "selected_storage_paths": []}},
        {"selection_data": {"selected_tags": {"1": 3}, "selected_correspondents": [],
                            "selected_document_types": [], "selected_storage_paths": []}},
    ],
)  # fmt: skip
async def test_counts_from_a_server_that_does_not_send_them(client, upstream, body):
    upstream.respond(200, json=body)
    assert_error(await client.get(f"{DOCUMENTS}/counts"), 502, "paperless_error")


async def test_detail(client, store):
    noted = next(document for document in store.documents.values() if document.notes)
    body = (await client.get(f"{DOCUMENTS}/{noted.id}")).json()
    assert set(body) == ROW_KEYS | {"content", "notes"}
    assert body["storage_path"] == noted.storage_path is not None
    assert body["content"] == noted.content
    assert set(body["notes"][0]) == {"id", "note", "created", "user"}
    assert body["notes"][0]["user"] == "demo"


async def test_unknown_document(client):
    for method, suffix in (("GET", ""), ("DELETE", ""), ("GET", "/thumb"), ("GET", "/preview")):
        response = await client.request(method, f"{DOCUMENTS}/999999{suffix}")
        assert_error(response, 404, "not_found")
    assert_error(await client.patch(f"{DOCUMENTS}/999999", json={"title": "x"}), 404, "not_found")


@pytest.mark.parametrize("path", ["abc", "0", "-1", "99999999999", "1%2F..%2F..%2Fusers"])
async def test_document_id_must_be_a_plain_number(client, upstream, path):
    response = await client.get(f"{DOCUMENTS}/{path}")
    assert response.status_code in (404, 422)
    assert upstream.requests == []


async def test_patch_forwards_exactly_what_was_sent(client, upstream, store):
    changes = {
        "title": " New title ", "correspondent": None, "document_type": 3, "tags": [2, 1],
        "created": "2025-05-06", "archive_serial_number": 4711,
    }  # fmt: skip
    response = await client.patch(f"{DOCUMENTS}/10", json=changes)
    assert response.status_code == 200
    assert json.loads(upstream.last.content) == {**changes, "title": "New title"}
    assert response.json()["title"] == "New title"
    assert response.json()["correspondent"] is None
    assert "content" in response.json()

    await client.patch(f"{DOCUMENTS}/10", json={"correspondent": None})
    assert json.loads(upstream.last.content) == {"correspondent": None}


@pytest.mark.parametrize(
    "changes",
    [
        {"remove_inbox_tags": True},
        {"remove_inbox_tags": False},
        {"title": "Done", "tags": [1, 2], "remove_inbox_tags": True},
    ],
)
async def test_the_inbox_flag_goes_upstream_as_sent(client, upstream, changes):
    response = await client.patch(f"{DOCUMENTS}/10", json=changes)
    assert response.status_code == 200
    assert len(upstream.requests) == 1
    assert json.loads(upstream.last.content) == changes
    assert "remove_inbox_tags" not in response.json()


async def test_the_inbox_flag_removes_the_inbox_tags(client, store):
    store.items["tags"][14].is_inbox_tag = True
    document = store.documents[10]

    async def patch(before: list[int], **changes) -> list[int]:
        document.tags = before
        response = await client.patch(f"{DOCUMENTS}/10", json=changes)
        assert response.json()["tags"] == document.tags
        return document.tags

    assert await patch([1, 2, 14], remove_inbox_tags=True) == [2]
    assert await patch([1, 2, 14], remove_inbox_tags=False) == [1, 2, 14]
    assert await patch([2], remove_inbox_tags=True) == [2]
    # Together with tags: from those that were sent, except an inbox tag that is new among them.
    assert await patch([1, 2], tags=[1, 2, 3], remove_inbox_tags=True) == [2, 3]
    assert await patch([1, 2], tags=[1, 2, 14], remove_inbox_tags=True) == [2, 14]


async def test_the_inbox_flag_follows_the_tree(client, store):
    # Inbox (1) ─ 2 ─ 3, and 14 beside 2.
    for tag, parent in ((2, 1), (3, 2), (14, 1)):
        store.items["tags"][tag].parent = parent
    document = store.documents[10]

    async def patch(before: list[int], **changes) -> list[int]:
        document.tags = before
        response = await client.patch(
            f"{DOCUMENTS}/10", json={"remove_inbox_tags": True, **changes}
        )
        return response.json()["tags"]

    assert await patch([1, 2, 3, 7]) == [7]
    # The new tag needs the inbox tag above it, which therefore stays with all that is below.
    assert await patch([1, 2, 7], tags=[1, 2, 7, 14]) == [1, 2, 7, 14]


async def test_patch_sets_and_clears_the_storage_path(client, upstream, store):
    for value in (4, None):
        response = await client.patch(f"{DOCUMENTS}/10", json={"storage_path": value})
        assert response.status_code == 200 and response.json()["storage_path"] == value
        assert json.loads(upstream.last.content) == {"storage_path": value}
        assert store.documents[10].storage_path == value
    response = await client.patch(f"{DOCUMENTS}/10", json={"storage_path": 999})
    assert "storage_path" in assert_error(response, 400, "validation_error")["fields"]


async def test_a_storage_path_the_reader_may_not_see_stays_on_the_document(reader):
    paths = (await reader.get("/api/v1/storage-paths")).json()["results"]
    rows = (await reader.get(DOCUMENTS, params={"page_size": 500})).json()["results"]
    unknown = {row["storage_path"] for row in rows} - {path["id"] for path in paths} - {None}
    assert unknown == {8}
    row = next(row for row in rows if row["storage_path"] == 8)
    assert (await reader.get(f"{DOCUMENTS}/{row['id']}")).json()["storage_path"] == 8


async def test_the_row_says_whether_there_is_an_archived_pdf(client):
    rows = (await client.get(DOCUMENTS, params={"page_size": 500})).json()["results"]
    photos = [row for row in rows if row["mime_type"] == "image/jpeg"]
    archived = [row["archived_file_name"] for row in photos if row["archived_file_name"]]
    assert 0 < len(archived) < len(photos)
    assert all(name.endswith(".pdf") for name in archived)


@pytest.mark.parametrize(
    "changes",
    [
        {"owner": 2}, {"title": ""}, {"title": None}, {"title": "x" * 129}, {"tags": None},
        {"tags": ["x"]}, {"created": "06.05.2025"}, {"created": None}, {"correspondent": 0},
        {"storage_path": 0}, {"storage_path": "Finance/Bank"},
        {"archive_serial_number": -1}, {"remove_inbox_tags": None},
        {"remove_inbox_tags": "true"}, {"remove_inbox_tags": 1}, {"remove_inbox_tags": [1]},
    ],
)  # fmt: skip
async def test_rejected_patch(client, upstream, changes):
    response = await client.patch(f"{DOCUMENTS}/10", json=changes)
    assert_error(response, 422, "invalid_request")
    assert upstream.requests == []


async def test_patch_refused_by_paperless(client):
    response = await client.patch(f"{DOCUMENTS}/10", json={"correspondent": 999})
    assert "correspondent" in assert_error(response, 400, "validation_error")["fields"]


async def test_delete(client, store):
    response = await client.delete(f"{DOCUMENTS}/10")
    assert response.status_code == 204 and response.content == b""
    assert 10 not in store.documents


async def test_bulk_edit(client, store):
    async def edit(**body):
        response = await client.post(f"{DOCUMENTS}/bulk-edit", json={"documents": [1, 2], **body})
        assert response.status_code == 200, response.text
        assert response.json() == {"task_id": None}

    await edit(action="modify_tags", add_tags=[14], remove_tags=store.documents[1].tags[:])
    assert store.documents[1].tags == [14] and 14 in store.documents[2].tags
    await edit(action="modify_tags", remove_tags=[14])
    assert store.documents[1].tags == []
    await edit(action="set_correspondent", correspondent=5)
    assert {store.documents[i].correspondent for i in (1, 2)} == {5}
    await edit(action="set_document_type", document_type=4)
    assert {store.documents[i].document_type for i in (1, 2)} == {4}
    await edit(action="set_correspondent", correspondent=None)
    await edit(action="set_document_type", document_type=None)
    await edit(action="set_storage_path", storage_path=7)
    assert {store.documents[i].storage_path for i in (1, 2)} == {7}
    await edit(action="set_storage_path", storage_path=None)
    assert {store.documents[i].storage_path for i in (1, 2)} == {None}
    assert store.documents[2].correspondent is None and store.documents[2].document_type is None
    await edit(action="delete")
    assert not {1, 2} & set(store.documents)


@pytest.mark.parametrize(
    "body",
    [
        {"documents": [], "action": "delete"},
        {"documents": list(range(1, 1002)), "action": "delete"},
        {"documents": [1], "action": "reprocess"},
        {"documents": [1]},
        {"documents": [1], "action": "delete", "correspondent": 1},
        {"documents": [1], "action": "set_correspondent"},
        {"documents": [1], "action": "set_storage_path"},
        {"documents": [1], "action": "set_storage_path", "storage_path": 0},
        {"documents": [1], "action": "set_storage_path", "correspondent": 1},
        {"documents": ["x"], "action": "delete"},
    ],
)
async def test_rejected_bulk_edit(client, upstream, body):
    response = await client.post(f"{DOCUMENTS}/bulk-edit", json=body)
    assert_error(response, 422, "invalid_request")
    assert upstream.requests == []


async def test_bulk_edit_accepts_a_thousand_documents(client, upstream):
    upstream.respond(200, json={"result": "OK"})
    body = {"documents": list(range(1, 1001)), "action": "delete"}
    assert (await client.post(f"{DOCUMENTS}/bulk-edit", json=body)).status_code == 200
    sent = json.loads(upstream.last.content)
    assert (len(sent["documents"]), sent["method"], sent["parameters"]) == (1000, "delete", {})


@pytest.mark.parametrize("value", [3, None])
async def test_what_goes_upstream_to_set_a_storage_path(client, upstream, value):
    body = {"documents": [1, 2], "action": "set_storage_path", "storage_path": value}
    assert (await client.post(f"{DOCUMENTS}/bulk-edit", json=body)).status_code == 200
    assert (upstream.last.method, upstream.last.url.path) == ("POST", "/api/documents/bulk_edit/")
    assert json.loads(upstream.last.content) == {
        "documents": [1, 2],
        "method": "set_storage_path",
        "parameters": {"storage_path": value},
    }


async def test_a_queued_bulk_edit_is_done_when_its_task_is(client, store, clock):
    """Paperless-ngx from 3.5 on."""
    store.bulk_async = True
    before = store.documents[1].storage_path
    body = {"documents": [1], "action": "set_storage_path", "storage_path": 7}
    response = await client.post(f"{DOCUMENTS}/bulk-edit", json=body)
    task_id = response.json()["task_id"]
    assert response.status_code == 200 and task_id
    task_url = f"/api/v1/tasks/{task_id}"
    assert (await client.get(task_url)).json() == {
        "task_id": task_id, "status": "pending", "message": None,
        "document_id": None, "file_name": None,
    }  # fmt: skip

    clock.now += 20
    # Nobody has waited for the task yet.
    assert (await client.get(f"{DOCUMENTS}/1")).json()["storage_path"] == before != 7
    assert (await client.get(task_url)).json()["status"] == "success"
    assert (await client.get(f"{DOCUMENTS}/1")).json()["storage_path"] == 7


async def test_a_queued_bulk_edit_is_refused_at_once(client, store):
    store.bulk_async = True
    body = {"documents": [1], "action": "set_storage_path", "storage_path": 999}
    assert_error(await client.post(f"{DOCUMENTS}/bulk-edit", json=body), 400, "validation_error")
    assert store.tasks == {}


@pytest.mark.parametrize(
    ("answer", "task_id"),
    [
        ({"json": {"result": "OK"}}, None),
        ({"json": {"result": "OK", "task_id": None}}, None),
        ({"content": b""}, None),
        ({"text": "<p>OK</p>"}, None),
        ({"content": b"\xff\xfe"}, None),
        ({"json": ["OK"]}, None),
        ({"json": {"result": "OK", "task_id": TASK_ID}}, TASK_ID),
    ],
)
async def test_bulk_edit_that_succeeded_is_never_an_error(client, upstream, answer, task_id):
    upstream.respond(200, **answer)
    edit = {"documents": [1], "action": "delete"}
    response = await client.post(f"{DOCUMENTS}/bulk-edit", json=edit)
    assert (response.status_code, response.json()) == (200, {"task_id": task_id})


@pytest.mark.parametrize("task_id", ["../../users", "", 7])
async def test_bulk_edit_queued_as_a_task_nobody_can_follow(client, upstream, task_id):
    upstream.respond(200, json={"result": "OK", "task_id": task_id})
    edit = {"documents": [1], "action": "delete"}
    assert_error(await client.post(f"{DOCUMENTS}/bulk-edit", json=edit), 502, "paperless_error")


async def test_rotate_is_done_when_the_document_has_a_new_version(client, upstream, store, clock):
    url = f"{DOCUMENTS}/1"
    before = (await client.get(url)).json()
    preview = (await client.get(f"{url}/preview")).content
    response = await client.post(f"{url}/rotate", json={"degrees": 90})
    assert (upstream.last.method, upstream.last.url.path) == ("POST", "/api/documents/rotate/")
    assert json.loads(upstream.last.content) == {"documents": [1], "degrees": 90}
    task_id = response.json()["task_id"]
    assert (response.status_code, response.json()) == (200, {"task_id": task_id}) and task_id

    clock.now += 20
    task = (await client.get(f"/api/v1/tasks/{task_id}")).json()
    assert (task["status"], task["document_id"]) == ("success", None)
    # That task has only queued the one that stores the turned file.
    assert (await client.get(url)).json() == before
    clock.now += 20
    after = (await client.get(url)).json()
    assert after["file_version"] != before["file_version"]
    assert after["modified"] > before["modified"]
    changed = {"file_version", "modified"}
    assert {k: v for k, v in after.items() if k not in changed} == {
        k: v for k, v in before.items() if k not in changed
    }
    turned = (await client.get(f"{url}/preview")).content
    assert b"/Rotate 90" in turned and b"/Rotate" not in preview
    # An edit of the document is no new file.
    renamed = (await client.patch(url, json={"title": "Other"})).json()
    assert renamed["file_version"] == after["file_version"]


@pytest.mark.parametrize(
    "body",
    [{}, {"degrees": 0}, {"degrees": 45}, {"degrees": -90}, {"degrees": 360}, {"degrees": "90"},
     {"degrees": None}, {"degrees": 90, "documents": [2]}, {"degrees": 90, "source_mode": "x"}],
)  # fmt: skip
async def test_rotate_rejects_other_input(client, upstream, body):
    response = await client.post(f"{DOCUMENTS}/1/rotate", json=body)
    assert_error(response, 422, "invalid_request")
    assert upstream.requests == []


async def test_rotate_refused_by_paperless(client, store):
    rotate = {"degrees": 270}
    # The right to change it is not enough: Paperless-ngx wants the owner for this.
    store.documents[1].owner = 2
    row = (await client.get(f"{DOCUMENTS}/1")).json()
    assert (row["user_can_change"], row["owner"]) == (True, 2)
    response = await client.post(f"{DOCUMENTS}/1/rotate", json=rotate)
    assert_error(response, 403, "permission_denied")
    # It calls an unknown document wrong input, as in a bulk edit.
    response = await client.post(f"{DOCUMENTS}/999999/rotate", json=rotate)
    assert_error(response, 400, "validation_error")
    assert store.tasks == {}


async def test_a_reader_cannot_write(reader, store):
    before = store.documents[1].title
    responses = [
        await reader.patch(f"{DOCUMENTS}/1", json={"title": "x"}),
        await reader.delete(f"{DOCUMENTS}/1"),
        await reader.post(f"{DOCUMENTS}/bulk-edit", json={"documents": [1], "action": "delete"}),
        await reader.post(f"{DOCUMENTS}/upload", files={"file": ("a.pdf", b"x")}),
        await reader.post(f"{DOCUMENTS}/1/rotate", json={"degrees": 90}),
    ]
    for response in responses:
        assert_error(response, 403, "permission_denied")
    assert store.documents[1].title == before
    row = (await reader.get(DOCUMENTS, params={"page_size": 1})).json()["results"][0]
    assert row["user_can_change"] is False


@pytest.mark.parametrize(
    "error", [httpx.ConnectError, httpx.ReadTimeout, httpx.RemoteProtocolError]
)
async def test_paperless_does_not_answer(client, upstream, error):
    upstream.fail(error)
    for path in ("", "/1", "/1/preview"):
        assert_error(await client.get(f"{DOCUMENTS}{path}"), 502, "paperless_unreachable")


async def test_paperless_answers_with_an_error(client, store):
    store.trouble = "error"
    for path in ("", "/1", "/1/preview"):
        response = await client.get(f"{DOCUMENTS}{path}")
        assert_error(response, 502, "paperless_error")
        assert "Server Error" not in response.text


@pytest.mark.parametrize(
    "body", [[], {}, {"count": 1}, {"count": 1, "next": None, "results": [{"title": "no id"}]}]
)
async def test_paperless_answers_with_an_unknown_shape(client, upstream, body):
    upstream.respond(200, json=body)
    assert_error(await client.get(DOCUMENTS), 502, "paperless_error")


async def test_unsupported_server_version(client, upstream):
    upstream.respond(406, json={"detail": "Invalid version"})
    detail = assert_error(await client.get(DOCUMENTS), 502, "paperless_error")
    assert "not supported" in detail["message"]


async def test_redirects_are_not_followed(client, upstream):
    upstream.respond(302, headers={"Location": "https://elsewhere.example/"})
    assert_error(await client.get(DOCUMENTS), 502, "paperless_error")
    assert len(upstream.requests) == 1


async def test_a_path_prefix_in_paperless_url_is_kept(gateway, upstream):
    client = await gateway(paperless_url="http://paperless.internal/docs")
    upstream.fail()
    await client.post("/api/v1/auth/login", json={"token": "abc"})
    assert str(upstream.last.url) == "http://paperless.internal/docs/api/ui_settings/"
