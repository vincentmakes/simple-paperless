"""From Paperless-ngx objects to the gateway's own response models.

Paperless-ngx adds, renames and drops fields between versions. Everything that tolerates such a
difference lives here, so the rest of the gateway and the client see one shape.
"""

from __future__ import annotations

import datetime as dt
import re
from collections.abc import Mapping
from typing import Any

from app.schemas.documents import DocumentCounts, DocumentDetail, DocumentRow, Note, Task
from app.schemas.metadata import Correspondent, DocumentType, StoragePath, Tag
from app.schemas.saved_views import SavedView
from app.services.view_rules import read_ordering, read_rules

Raw = Mapping[str, Any]


def _date(value: Any) -> dt.date | None:
    """A date from ``YYYY-MM-DD`` or from an ISO timestamp, as older servers send."""
    return dt.date.fromisoformat(value[:10]) if isinstance(value, str) and value else None


def _row_fields(raw: Raw) -> dict[str, Any]:
    return {
        "id": raw["id"],
        "title": raw.get("title") or "",
        "correspondent": raw.get("correspondent"),
        "document_type": raw.get("document_type"),
        # May be the id of a storage path that the list does not contain: Paperless-ngx names it
        # on the document even when the user may not see the storage path itself.
        "storage_path": raw.get("storage_path"),
        "tags": raw.get("tags") or [],
        "created": _date(raw.get("created")),
        "added": raw.get("added"),
        "modified": raw.get("modified"),
        "archive_serial_number": raw.get("archive_serial_number"),
        "original_file_name": raw.get("original_file_name"),
        "archived_file_name": raw.get("archived_file_name"),
        "page_count": raw.get("page_count"),
        "mime_type": raw.get("mime_type"),
        "file_version": _file_version(raw.get("versions")),
        "owner": raw.get("owner"),
        # Absent on servers that do not compute it; Paperless-ngx still decides on every write.
        "user_can_change": raw.get("user_can_change", True),
    }


def _file_version(versions: Any) -> int | None:
    """The newest version, whose file the server sends. They come newest first, and the document
    itself is one of them. Not worth an error when it cannot be read: the file is shown anyway.
    """
    newest = versions[0] if isinstance(versions, list) and versions else None
    number = newest.get("id") if isinstance(newest, Mapping) else None
    return number if type(number) is int else None


def document_row(raw: Raw) -> DocumentRow:
    return DocumentRow(**_row_fields(raw))


def document_detail(raw: Raw) -> DocumentDetail:
    return DocumentDetail(
        **_row_fields(raw),
        content=raw.get("content") or "",
        notes=[_note(note) for note in raw.get("notes") or []],
    )


def document_counts(raw: Raw) -> DocumentCounts:
    """From the selection data of the documents list.

    A kind that is missing or is no list fails on purpose: without its counts, every item of it
    would look unused. A single entry that cannot be read is left out.
    """
    return DocumentCounts(
        tags=_counts(raw["selected_tags"]),
        correspondents=_counts(raw["selected_correspondents"]),
        document_types=_counts(raw["selected_document_types"]),
        storage_paths=_counts(raw["selected_storage_paths"]),
    )


def _counts(entries: Any) -> dict[int, int]:
    # A mapping or a text can be iterated as well, and would come out as no counts at all.
    if not isinstance(entries, list):
        raise TypeError("the counts of a kind are not a list")
    pairs = [
        (entry.get("id"), entry.get("document_count"))
        for entry in entries
        if isinstance(entry, Mapping)
    ]
    # `type`, because a boolean is an integer as well.
    return {key: n for key, n in pairs if type(key) is int and type(n) is int and n >= 0}


def _note(raw: Raw) -> Note:
    user = raw.get("user")
    return Note(
        id=raw["id"],
        note=raw.get("note") or "",
        created=raw.get("created"),
        # Older servers send the bare user id, which means nothing to a reader.
        user=user.get("username") if isinstance(user, Mapping) else None,
    )


_TASK_STATUS = {
    "pending": "pending",
    "started": "started",
    "success": "success",
    "failure": "failure",
    "revoked": "failure",
}


def task(raw: Raw) -> Task:
    """A consumption task, from either API generation.

    API 9 has flat fields (``result``, ``related_document``, ``task_file_name``) and upper-case
    states; API 10 nests them in ``result_data`` / ``input_data`` with lower-case states. A state
    this version does not know counts as still running, so the client keeps polling.
    """
    result = raw.get("result_data") or {}
    related = raw.get("related_document_ids") or []
    document_id = raw.get("related_document") or result.get("document_id")
    if document_id is None and related:
        document_id = related[0]
    message = raw.get("result") or result.get("reason") or result.get("error_message")
    return Task(
        task_id=str(raw["task_id"]),
        status=_TASK_STATUS.get(str(raw.get("status")).lower(), "pending"),  # type: ignore[arg-type]
        message=str(message) if message else None,
        document_id=document_id,
        file_name=raw.get("task_file_name") or (raw.get("input_data") or {}).get("filename"),
    )


_HEX_COLOR = re.compile(r"#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})")


def _color(value: Any, default: str) -> str:
    """A hex colour. The client puts it into a style sheet, so nothing else may pass."""
    return value if isinstance(value, str) and _HEX_COLOR.fullmatch(value) else default


def tag(raw: Raw) -> Tag:
    """``children`` is left out: the list has every child as an entry of its own."""
    return Tag(
        id=raw["id"],
        name=raw["name"],
        color=_color(raw.get("color"), "#a6cee3"),
        text_color=_color(raw.get("text_color"), "#000000"),
        is_inbox_tag=bool(raw.get("is_inbox_tag")),
        parent=raw.get("parent"),
        document_count=raw.get("document_count") or 0,
        user_can_change=raw.get("user_can_change", True),
    )


def correspondent(raw: Raw) -> Correspondent:
    return Correspondent(
        id=raw["id"],
        name=raw["name"],
        document_count=raw.get("document_count") or 0,
        last_correspondence=_date(raw.get("last_correspondence")),
        user_can_change=raw.get("user_can_change", True),
    )


def document_type(raw: Raw) -> DocumentType:
    return DocumentType(
        id=raw["id"],
        name=raw["name"],
        document_count=raw.get("document_count") or 0,
        user_can_change=raw.get("user_can_change", True),
    )


def storage_path(raw: Raw) -> StoragePath:
    return StoragePath(
        id=raw["id"],
        name=raw["name"],
        path=raw.get("path") or "",
        document_count=raw.get("document_count") or 0,
        user_can_change=raw.get("user_can_change", True),
    )


def saved_view(raw: Raw) -> SavedView:
    # Without the key this fails on purpose: a view that looks empty would be saved as empty.
    rules = read_rules(raw["filter_rules"])
    return SavedView(
        id=raw["id"],
        name=raw["name"],
        filters=rules.filters,
        ordering=read_ordering(raw.get("sort_field"), bool(raw.get("sort_reverse"))),
        unsupported=len(rules.carried),
        owner=raw.get("owner"),
        user_can_change=raw.get("user_can_change", True),
    )
