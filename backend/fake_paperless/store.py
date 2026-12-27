"""The fake server's state: users, metadata, documents and consumption tasks."""

from __future__ import annotations

import datetime as dt
import hashlib
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import PurePath
from typing import Any

from fake_paperless import seed
from fake_paperless.seed import Document

_MODELS = ("document", "tag", "correspondent", "documenttype")
_VIEW = [f"view_{model}" for model in _MODELS]
_WRITE = [f"{action}_{model}" for model in _MODELS for action in ("add", "change", "delete")]


@dataclass(frozen=True)
class User:
    id: int
    username: str
    password: str
    permissions: tuple[str, ...]
    first_name: str = ""
    last_name: str = ""
    is_superuser: bool = False
    code: str | None = None

    @property
    def token(self) -> str:
        return hashlib.sha1(f"fake:{self.username}".encode()).hexdigest()


USERS = (
    # `view_uisettings` and `view_note` show that the gateway filters the list.
    User(1, "demo", "demo", (*_VIEW, *_WRITE, "view_uisettings", "view_note"), "Dana", "Winter"),
    User(2, "reader", "reader", (*_VIEW, "view_uisettings")),
    User(3, "mfa", "mfa", (), "Robin", "Winter", is_superuser=True, code="123456"),
)


@dataclass
class Item:
    """A tag, correspondent or document type; colour and inbox flag are for tags only."""

    id: int
    name: str
    color: str = "#a6cee3"
    is_inbox_tag: bool = False


@dataclass
class ConsumeTask:
    id: int
    task_id: str
    file_name: str
    data: bytes
    metadata: dict[str, Any]
    started_at: float
    created_at: dt.datetime
    status: str = "PENDING"
    result: str | None = None
    document_id: int | None = None


@dataclass
class Store:
    """``clock`` and ``task_seconds`` let tests walk through a task without waiting."""

    clock: Callable[[], float] = time.monotonic
    task_seconds: float = 1.5
    trouble: str = ""
    items: dict[str, dict[int, Item]] = field(default_factory=dict)
    documents: dict[int, Document] = field(default_factory=dict)
    tasks: dict[str, ConsumeTask] = field(default_factory=dict)
    name_conflicts: int = 0
    _last_document_id: int = 0

    def __post_init__(self) -> None:
        self.items = {
            "tags": {
                number: Item(number, name, color, is_inbox_tag=name == "Inbox")
                for number, (name, color) in enumerate(seed.TAGS, start=1)
            },
            "correspondents": {
                number: Item(number, name)
                for number, name in enumerate(seed.CORRESPONDENTS, start=1)
            },
            "document_types": {
                number: Item(number, name)
                for number, name in enumerate(seed.DOCUMENT_TYPES, start=1)
            },
        }
        self.documents = {document.id: document for document in seed.seed_documents()}
        self._last_document_id = max(self.documents)

    def now(self) -> dt.datetime:
        """The demo's "now": later for every upload, but always on the fixed day."""
        return dt.datetime.combine(seed.TODAY, dt.time(22, 0), dt.UTC) + dt.timedelta(
            minutes=len(self.tasks)
        )

    def documents_with(self, collection: str, item_id: int) -> list[Document]:
        if collection == "tags":
            return [doc for doc in self.documents.values() if item_id in doc.tags]
        attribute = "correspondent" if collection == "correspondents" else "document_type"
        return [doc for doc in self.documents.values() if getattr(doc, attribute) == item_id]

    def delete_item(self, collection: str, item_id: int) -> None:
        for document in self.documents_with(collection, item_id):
            if collection == "tags":
                document.tags.remove(item_id)
            elif collection == "correspondents":
                document.correspondent = None
            else:
                document.document_type = None
        del self.items[collection][item_id]

    # ── Consumption ──────────────────────────────────────────────────────────

    def enqueue(self, file_name: str, data: bytes, metadata: dict[str, Any]) -> str:
        number = len(self.tasks) + 1
        task_id = str(uuid.uuid5(uuid.NAMESPACE_URL, f"fake-task-{number}"))
        self.tasks[task_id] = ConsumeTask(
            number, task_id, file_name, data, metadata, self.clock(), self.now()
        )
        return task_id

    def advance_tasks(self) -> None:
        """Move every task to where it should be by now. Called on each request."""
        for task in self.tasks.values():
            if task.status in ("SUCCESS", "FAILURE"):
                continue
            elapsed = self.clock() - task.started_at
            if elapsed >= self.task_seconds:
                self._finish(task)
            elif elapsed >= self.task_seconds * 0.3:
                task.status = "STARTED"

    def _finish(self, task: ConsumeTask) -> None:
        if "fail" in task.file_name.lower():
            task.status = "FAILURE"
            task.result = f"{task.file_name}: Error occurred while consuming the document."
            return
        path = PurePath(task.file_name)
        mime_type = {
            ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg", ".webp": "image/webp", ".txt": "text/plain",
        }.get(path.suffix.lower(), "application/octet-stream")  # fmt: skip
        self._last_document_id += 1
        document = Document(
            id=self._last_document_id,
            title=task.metadata.get("title") or path.stem,
            created=task.metadata.get("created") or seed.TODAY,
            added=task.created_at,
            modified=task.created_at,
            correspondent=task.metadata.get("correspondent"),
            document_type=task.metadata.get("document_type"),
            # Paperless-ngx puts every inbox tag on a new document.
            tags=sorted(
                {*task.metadata.get("tags", [])}
                | {tag.id for tag in self.items["tags"].values() if tag.is_inbox_tag}
            ),
            content=f"{path.stem}\n\nText recognised in the uploaded file.",
            original_file_name=task.file_name,
            mime_type=mime_type,
            page_count=max(task.data.count(b"/Type /Page\n"), 1)
            if mime_type == "application/pdf"
            else None,
            upload=task.data,
        )
        self.documents[document.id] = document
        task.status = "SUCCESS"
        task.document_id = document.id
        task.result = f"Success. New document id {document.id} created"
