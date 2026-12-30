"""Documents, bulk edits, uploads and consumption tasks."""

from __future__ import annotations

import datetime as dt
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, StrictBool

from app.schemas.common import Id, Name, RequestModel

# ── Responses ────────────────────────────────────────────────────────────────


class DocumentRow(BaseModel):
    id: int
    title: str
    correspondent: int | None
    document_type: int | None
    storage_path: int | None
    tags: list[int]
    created: dt.date | None
    added: dt.datetime | None
    modified: dt.datetime | None
    archive_serial_number: int | None
    original_file_name: str | None
    archived_file_name: str | None
    page_count: int | None
    mime_type: str | None
    # The id of the version whose file is served. It changes with the file and with nothing else.
    file_version: int | None
    owner: int | None
    user_can_change: bool


class Note(BaseModel):
    id: int
    note: str
    created: dt.datetime | None
    user: str | None


class DocumentDetail(DocumentRow):
    content: str
    notes: list[Note]


class DocumentPage(BaseModel):
    count: int
    page: int
    page_size: int
    has_next: bool
    results: list[DocumentRow]


class DocumentCounts(BaseModel):
    """How many documents each item has, by its id. In JSON the ids are strings, as all keys are."""

    tags: dict[int, int]
    correspondents: dict[int, int]
    document_types: dict[int, int]
    storage_paths: dict[int, int]


class UploadAccepted(BaseModel):
    task_id: UUID


class BulkEditAccepted(BaseModel):
    """``task_id`` is null when the change is already done."""

    task_id: UUID | None


class Task(BaseModel):
    task_id: str
    status: Literal["pending", "started", "success", "failure"]
    message: str | None
    document_id: int | None
    file_name: str | None


# ── Requests ─────────────────────────────────────────────────────────────────


class DocumentPatch(RequestModel):
    """Only the fields that were sent are forwarded (``exclude_unset``).

    ``title``, ``tags`` and ``created`` are not nullable: their ``None`` default stands for
    "not sent" and is never validated, while an explicit ``null`` is refused.
    """

    title: Name = None  # type: ignore[assignment]
    correspondent: Id | None = None
    document_type: Id | None = None
    storage_path: Id | None = None
    tags: Annotated[list[Id], Field(max_length=500)] = None  # type: ignore[assignment]
    created: dt.date = None  # type: ignore[assignment]
    archive_serial_number: Annotated[int, Field(ge=0, le=0xFFFFFFFF)] | None = None
    # Strict, because it takes tags away: a "yes" or a 1 is a client's mistake, not a wish.
    remove_inbox_tags: StrictBool = False


class _BulkEdit(RequestModel):
    documents: list[Id] = Field(min_length=1, max_length=1000)


class ModifyTags(_BulkEdit):
    action: Literal["modify_tags"]
    add_tags: list[Id] = Field(default=[], max_length=500)
    remove_tags: list[Id] = Field(default=[], max_length=500)


class SetCorrespondent(_BulkEdit):
    action: Literal["set_correspondent"]
    correspondent: Id | None


class SetDocumentType(_BulkEdit):
    action: Literal["set_document_type"]
    document_type: Id | None


class SetStoragePath(_BulkEdit):
    action: Literal["set_storage_path"]
    storage_path: Id | None


class DeleteDocuments(_BulkEdit):
    action: Literal["delete"]


BulkEdit = Annotated[
    ModifyTags | SetCorrespondent | SetDocumentType | SetStoragePath | DeleteDocuments,
    Field(discriminator="action"),
]


class RotateDocument(RequestModel):
    """Clockwise, on top of how the pages stand now."""

    degrees: Literal[90, 180, 270]


class UploadMetadata(RequestModel):
    """The form fields that travel with an uploaded file."""

    title: Name | None = None
    created: dt.date | None = None
    correspondent: Id | None = None
    document_type: Id | None = None
    storage_path: Id | None = None
    tags: list[Id] = Field(default=[], max_length=500)
