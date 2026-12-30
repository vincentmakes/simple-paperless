from __future__ import annotations

import datetime as dt

import pytest

from app.services import mappers

DOCUMENT = {
    "id": 5,
    "title": "Bill",
    "correspondent": None,
    "document_type": 2,
    "tags": [1],
    "created": "2026-03-04",
    "added": "2026-03-06T09:12:44+00:00",
    "modified": "2026-03-06T09:13:02+00:00",
    "archive_serial_number": None,
    "original_file_name": "scan.pdf",
    "page_count": 2,
    "mime_type": "application/pdf",
    "user_can_change": False,
    "__search_hit__": {"score": 1},
}


def test_document_row_drops_what_the_contract_does_not_name():
    row = mappers.document_row(DOCUMENT).model_dump()
    assert "__search_hit__" not in row
    assert row["user_can_change"] is False
    assert row["page_count"] == 2
    assert row["storage_path"] is None and row["archived_file_name"] is None


def test_storage_path_and_archived_file_of_a_row():
    row = mappers.document_row({**DOCUMENT, "storage_path": 9, "archived_file_name": "a.pdf"})
    assert (row.storage_path, row.archived_file_name) == (9, "a.pdf")


@pytest.mark.parametrize(
    "created", ["2026-03-04", "2026-03-04T00:00:00+01:00", "2026-03-04T23:59:59Z"]
)
def test_created_is_cut_to_the_date(created):
    row = mappers.document_row({**DOCUMENT, "created": created})
    assert row.created == dt.date(2026, 3, 4)


def test_fields_an_older_server_does_not_send():
    old = {k: v for k, v in DOCUMENT.items() if k not in ("page_count", "mime_type")}
    del old["user_can_change"]
    row = mappers.document_row(old)
    assert row.page_count is None and row.mime_type is None
    assert row.user_can_change is True


@pytest.mark.parametrize(
    ("versions", "expected"),
    [
        ([{"id": 9, "is_root": False}, {"id": 7}, {"id": 5, "is_root": True}], 9),
        ([{"id": 5, "is_root": True}], 5),
        (None, None), ([], None), ({}, None), (["9"], None), ([{}], None), ([{"id": "9"}], None),
        ([{"id": True}], None),
    ],
)  # fmt: skip
def test_the_file_is_that_of_the_newest_version(versions, expected):
    assert mappers.document_row({**DOCUMENT, "versions": versions}).file_version == expected
    assert mappers.document_row(DOCUMENT).file_version is None


def test_note_author_is_a_name_or_nothing():
    note = {"id": 1, "note": "Hi", "created": "2026-03-04T10:00:00Z"}
    users = [{"id": 3, "username": "alex", "first_name": "", "last_name": ""}, None, 3]
    detail = mappers.document_detail(
        {**DOCUMENT, "notes": [{**note, "user": user} for user in users]}
    )
    assert [n.user for n in detail.notes] == ["alex", None, None]


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ({"status": "PENDING", "result": None, "related_document": None}, ("pending", None, None)),
        ({"status": "STARTED"}, ("started", None, None)),
        (
            {"status": "SUCCESS", "result": "Success.", "related_document": "57"},
            ("success", "Success.", 57),
        ),
        ({"status": "FAILURE", "result": "Duplicate"}, ("failure", "Duplicate", None)),
        ({"status": "REVOKED"}, ("failure", None, None)),
        ({"status": "RETRY"}, ("pending", None, None)),
    ],
)
def test_task_api_version_9(raw, expected):
    task = mappers.task({"task_id": "abc", "task_file_name": "scan.pdf", **raw})
    assert (task.status, task.message, task.document_id) == expected
    assert task.file_name == "scan.pdf"


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ({"status": "pending", "result_data": None}, ("pending", None, None)),
        ({"status": "success", "result_data": {"document_id": 57}}, ("success", None, 57)),
        ({"status": "success", "related_document_ids": [58]}, ("success", None, 58)),
        (
            {"status": "failure", "result_data": {"error_message": "Broken"}},
            ("failure", "Broken", None),
        ),
        ({"status": "revoked"}, ("failure", None, None)),
    ],
)
def test_task_api_version_10(raw, expected):
    task = mappers.task({"task_id": "abc", "input_data": {"filename": "scan.pdf"}, **raw})
    assert (task.status, task.message, task.document_id) == expected
    assert task.file_name == "scan.pdf"


def test_correspondent_date_from_a_timestamp():
    raw = {"id": 1, "name": "X", "last_correspondence": "2026-03-04T00:00:00Z"}
    result = mappers.correspondent(raw)
    assert result.last_correspondence == dt.date(2026, 3, 4)
    assert result.document_count == 0


@pytest.mark.parametrize(
    ("sent", "given"),
    [("#1F3a5f", "#1F3a5f"), ("#abc", "#abc"), ("red", None), ("#12345", None), ("", None),
     (None, None), (7, None), ("#1f3a5f\n", None), ("url(https://evil.example/x)", None)],
)  # fmt: skip
def test_only_hex_colours_pass(sent, given):
    tag = mappers.tag({"id": 1, "name": "x", "color": sent, "text_color": sent})
    assert (tag.color, tag.text_color) == (given or "#a6cee3", given or "#000000")


def test_storage_path_drops_what_the_contract_does_not_name():
    raw = {
        "id": 1, "slug": "bank", "name": "Bank", "path": "bank/{{ title }}", "match": "x",
        "matching_algorithm": 6, "is_insensitive": True, "document_count": 4, "owner": 1,
        "user_can_change": False, "something_new": {},
    }  # fmt: skip
    assert mappers.storage_path(raw).model_dump() == {
        "id": 1, "name": "Bank", "path": "bank/{{ title }}", "document_count": 4,
        "user_can_change": False,
    }  # fmt: skip


@pytest.mark.parametrize("extra", [{}, {"path": None, "document_count": None}])
def test_storage_path_with_missing_or_null_fields(extra):
    path = mappers.storage_path({"id": 1, "name": "Bank", **extra})
    assert (path.path, path.document_count, path.user_can_change) == ("", 0, True)


@pytest.mark.parametrize(
    ("extra", "parent"),
    [
        ({}, None),
        ({"parent": None, "children": []}, None),
        ({"parent": 7, "children": [{"id": 3, "name": "z", "parent": 1, "children": []}]}, 7),
    ],
)
def test_tag_parent(extra, parent):
    tag = mappers.tag({"id": 1, "name": "x", **extra}).model_dump()
    assert tag["parent"] == parent
    assert "children" not in tag


def test_document_counts_leave_out_what_cannot_be_read():
    raw = {
        "selected_tags": [
            {"id": 1, "document_count": 3, "new": "field"},
            {"id": 2, "document_count": 0},
            {"id": 3},
            {"id": 4, "document_count": None},
            {"id": "5", "document_count": 1},
            {"id": 6, "document_count": True},
            {"id": 7, "document_count": -1},
            {"document_count": 1},
            None,
            8,
        ],
        "selected_correspondents": [],
        "selected_document_types": [{"id": 9, "document_count": 1}],
        "selected_storage_paths": [],
        "selected_custom_fields": [{"id": 1, "document_count": 1}],
    }
    assert mappers.document_counts(raw).model_dump() == {
        "tags": {1: 3, 2: 0},
        "correspondents": {},
        "document_types": {9: 1},
        "storage_paths": {},
    }


@pytest.mark.parametrize("entries", [None, 3, "abc", {"1": 3}, {}])
def test_document_counts_that_are_no_list_are_an_error(entries):
    raw = {
        f"selected_{kind}": []
        for kind in ("tags", "correspondents", "document_types", "storage_paths")
    }
    assert mappers.document_counts(raw).tags == {}
    with pytest.raises(TypeError):
        mappers.document_counts({**raw, "selected_tags": entries})
