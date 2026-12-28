from __future__ import annotations

import pytest

from tests.conftest import assert_error, sign_in

UPLOAD = "/api/v1/documents/upload"
MB = 1024 * 1024


async def test_upload_and_follow_the_task(client, store, clock):
    response = await client.post(
        UPLOAD,
        files={"file": ("Rechnung März.pdf", b"%PDF-1.4 demo", "application/pdf")},
        data={"title": "A bill", "created": "2026-01-02", "correspondent": "3",
              "document_type": "2", "tags": ["2", "5"]},
    )  # fmt: skip
    assert response.status_code == 202
    assert set(response.json()) == {"task_id"}
    url = f"/api/v1/tasks/{response.json()['task_id']}"

    first = (await client.get(url)).json()
    assert first == {
        "task_id": response.json()["task_id"], "status": "pending", "message": None,
        "document_id": None, "file_name": "Rechnung März.pdf",
    }  # fmt: skip
    clock.now += 5
    assert (await client.get(url)).json()["status"] == "started"
    clock.now += 5
    done = (await client.get(url)).json()
    assert done["status"] == "success"

    document = store.documents[done["document_id"]]
    assert document.upload == b"%PDF-1.4 demo"
    assert (document.title, str(document.created)) == ("A bill", "2026-01-02")
    assert (document.correspondent, document.document_type) == (3, 2)
    assert {2, 5} <= set(document.tags)


async def test_upload_with_a_storage_path(client, upstream, store, clock):
    files = {"file": ("a.pdf", b"x")}
    response = await client.post(UPLOAD, files=files, data={"storage_path": "2"})
    assert response.status_code == 202
    assert b'name="storage_path"\r\n\r\n2\r\n' in upstream.last.content
    clock.now += 20
    task = (await client.get(f"/api/v1/tasks/{response.json()['task_id']}")).json()
    assert store.documents[task["document_id"]].storage_path == 2


async def test_file_alone_is_enough_and_empty_fields_count_as_absent(client, upstream):
    data = {"title": "", "correspondent": "", "storage_path": "", "created": ""}
    response = await client.post(UPLOAD, files={"file": ("a.pdf", b"x")}, data=data)
    assert response.status_code == 202
    body = upstream.last.content
    assert body.count(b"Content-Disposition") == 1
    assert b'name="document"; filename="a.pdf"' in body


async def test_large_file_arrives_unchanged(client, store, clock):
    content = bytes(range(256)) * 4 * 1024 * 3  # 3 MB: spooled to disk on the way
    response = await client.post(UPLOAD, files={"file": ("big.pdf", content)})
    clock.now += 20
    task = (await client.get(f"/api/v1/tasks/{response.json()['task_id']}")).json()
    assert store.documents[task["document_id"]].upload == content


async def test_failed_task(client, clock):
    response = await client.post(UPLOAD, files={"file": ("will-fail.pdf", b"x")})
    clock.now += 20
    task = (await client.get(f"/api/v1/tasks/{response.json()['task_id']}")).json()
    assert task["status"] == "failure" and task["document_id"] is None
    assert "will-fail.pdf" in task["message"]


@pytest.mark.parametrize(
    ("collection", "field"),
    [
        ("tags", "tags"),
        ("correspondents", "correspondent"),
        ("document_types", "document_type"),
        ("storage_paths", "storage_path"),
    ],
)
async def test_what_was_chosen_is_deleted_before_the_file_is_read(
    client, store, clock, collection, field
):
    count = len(store.documents)
    response = await client.post(UPLOAD, files={"file": ("a.pdf", b"x")}, data={field: "4"})
    assert response.status_code == 202
    store.delete_item(collection, 4)
    clock.now += 20
    task = (await client.get(f"/api/v1/tasks/{response.json()['task_id']}")).json()
    assert task["status"] == "failure" and task["document_id"] is None
    assert "does not exist" in task["message"]
    assert len(store.documents) == count


async def test_unknown_task(client):
    url = "/api/v1/tasks/00000000-0000-0000-0000-000000000000"
    assert_error(await client.get(url), 404, "not_found")
    assert_error(await client.get("/api/v1/tasks/not-a-uuid"), 422, "invalid_request")


@pytest.mark.parametrize(
    "data",
    [{"owner": "1"}, {"created": "soon"}, {"correspondent": "x"}, {"storage_path": "x"},
     {"tags": ["1", "x"]}, {"title": "x" * 129}],
)  # fmt: skip
async def test_rejected_metadata(client, upstream, data):
    response = await client.post(UPLOAD, files={"file": ("a.pdf", b"x")}, data=data)
    assert_error(response, 422, "invalid_request")
    assert upstream.requests == []


async def test_file_is_required(client, upstream):
    responses = [
        await client.post(UPLOAD, files={"other": ("a.pdf", b"x")}),
        await client.post(UPLOAD, files={"file": (None, b"just text")}),
        await client.post(UPLOAD, data={"file": "text"}),
        await client.post(UPLOAD, json={}),
        await client.post(UPLOAD, content=b"x", headers={"Content-Type": "multipart/form-data"}),
        await client.post(UPLOAD, files=[("file", ("a", b"x")), ("file", ("b", b"x"))]),
    ]
    for response in responses:
        assert_error(response, 422, "invalid_request")
    assert upstream.requests == []


async def test_type_refused_by_paperless_is_reported_on_the_file(client):
    response = await client.post(UPLOAD, files={"file": ("a.zip", b"PK")})
    assert "file" in assert_error(response, 400, "validation_error")["fields"]


class TestSizeLimit:
    @pytest.fixture
    async def small(self, gateway, upstream):
        client = await gateway(max_upload_mb=1)
        await sign_in(client)
        upstream.requests.clear()
        return client

    async def test_exactly_the_limit_is_fine(self, small):
        response = await small.post(UPLOAD, files={"file": ("a.pdf", b"x" * MB)})
        assert response.status_code == 202

    async def test_one_byte_more_is_not(self, small, upstream):
        response = await small.post(UPLOAD, files={"file": ("a.pdf", b"x" * (MB + 1))})
        detail = assert_error(response, 413, "file_too_large")
        assert "1 MB" in detail["message"]
        assert upstream.requests == []

    async def test_declared_length_is_refused_before_the_body_is_read(self, small, upstream):
        read = []

        async def body():
            read.append(True)
            yield b"x"

        headers = {
            "Content-Length": str(50 * MB),
            "Content-Type": "multipart/form-data; boundary=b",
        }
        response = await small.post(UPLOAD, content=body(), headers=headers)
        assert_error(response, 413, "file_too_large")
        assert not read and upstream.requests == []

    async def test_undeclared_length_is_cut_off_while_reading(self, small, upstream):
        sent = 0

        async def body():
            nonlocal sent
            yield b'--b\r\nContent-Disposition: form-data; name="file"; filename="a"\r\n\r\n'
            for _ in range(50):
                sent += 1
                yield b"x" * MB
            yield b"\r\n--b--\r\n"

        headers = {"Content-Type": "multipart/form-data; boundary=b"}
        response = await small.post(UPLOAD, content=body(), headers=headers)
        assert_error(response, 413, "file_too_large")
        assert sent <= 3 and upstream.requests == []


async def test_answer_without_a_task_id(client, upstream):
    for body in ("OK", {"task": 1}, None):
        upstream.respond(200, json=body)
        response = await client.post(UPLOAD, files={"file": ("a.pdf", b"x")})
        assert_error(response, 502, "paperless_error")
