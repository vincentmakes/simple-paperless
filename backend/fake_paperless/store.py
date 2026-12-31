"""The fake server's state: users, metadata, documents and consumption tasks."""

from __future__ import annotations

import datetime as dt
import hashlib
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from pathlib import PurePath
from typing import Any

from fake_paperless import seed
from fake_paperless.files import original_file, turn_pdf
from fake_paperless.seed import Document, SavedView
from fake_paperless.tag_tree import TagTree

_MODELS = ("document", "tag", "correspondent", "documenttype", "storagepath", "savedview")
_VIEW = [f"view_{model}" for model in _MODELS]
_WRITE = [f"{action}_{model}" for model in _MODELS for action in ("add", "change", "delete")]

# `view_uisettings` and `view_note` show that the gateway filters the list. `add_uisettings` is what
# the fake asks for before it stores settings, see `store_ui_settings` in `app.py`.
_OTHERS = ("view_uisettings", "add_uisettings", "view_note")


# Which attribute of a document refers to an item of the collection.
REFERENCES = {
    "correspondents": "correspondent",
    "document_types": "document_type",
    "storage_paths": "storage_path",
}
_MODEL_NAMES = {
    "tags": "Tag",
    "correspondents": "Correspondent",
    "document_types": "DocumentType",
    "storage_paths": "StoragePath",
}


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
        # As long as a real token, and derived so that a restart of the fake signs nobody out.
        return hashlib.sha256(f"fake:{self.username}".encode()).hexdigest()[:40]


USERS = (
    User(1, "demo", "demo", (*_VIEW, *_WRITE, *_OTHERS), "Dana", "Winter"),
    User(2, "reader", "reader", (*_VIEW, "view_uisettings")),
    User(3, "mfa", "mfa", (), "Robin", "Winter", is_superuser=True, code="123456"),
)


@dataclass
class Item:
    """A tag, correspondent, document type or storage path.

    Colour, inbox flag and parent are for tags only, the path for storage paths only. A private
    item is visible to its owner and to superusers; any other is shared with everybody, read-only.
    """

    id: int
    name: str
    color: str = "#a6cee3"
    is_inbox_tag: bool = False
    parent: int | None = None
    path: str = ""
    private: bool = False
    owner: int = 1

    def visible_to(self, user: User) -> bool:
        return not self.private or self.belongs_to(user)

    def belongs_to(self, user: User) -> bool:
        """Only then may the user change or delete it, if they may change such items at all."""
        return user.is_superuser or user.id == self.owner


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
    # A turned file: the document it is a new version of, and by how much its pages were turned.
    turns: tuple[int, int] | None = None


@dataclass
class BulkEditTask:
    """A queued bulk edit. ``apply`` makes the change; a ``RuntimeError`` is its failure."""

    id: int
    task_id: str
    apply: Callable[[], None]
    started_at: float
    created_at: dt.datetime
    status: str = "PENDING"
    result: str | None = None


@dataclass(frozen=True)
class AuthorizationCode:
    """A code of the fake identity provider, and what has to match when it is redeemed."""

    client_id: str
    redirect_uri: str
    code_challenge: str
    nonce: str | None
    subject: str
    expires_at: float


# The version whose rules it follows.
SERVER_VERSION = "3.6.3"

SSO_GROUPS_MODES = ("both", "userinfo", "none")


@dataclass
class Store:
    """``clock`` and ``task_seconds`` let tests walk through a task without waiting."""

    clock: Callable[[], float] = time.monotonic
    task_seconds: float = 1.5
    trouble: str = ""
    # Queue bulk edits as Paperless-ngx does from 3.5 on.
    bulk_async: bool = False
    # What it says it is. It behaves like `SERVER_VERSION` all the same.
    version: str = SERVER_VERSION
    items: dict[str, dict[int, Item]] = field(default_factory=dict)
    documents: dict[int, Document] = field(default_factory=dict)
    # The versions beside each document, by its id, oldest first. The real server has them in one
    # table with the documents (`root_document`) and leaves them out almost everywhere; apart,
    # nothing here can show one by mistake.
    versions: dict[int, list[Document]] = field(default_factory=dict)
    saved_views: dict[int, SavedView] = field(default_factory=dict)
    # By user id: whatever the clients of that user have stored.
    ui_settings: dict[int, dict[str, Any]] = field(default_factory=dict)
    tasks: dict[str, ConsumeTask | BulkEditTask] = field(default_factory=dict)
    # Codes the fake identity provider gave out and nobody has redeemed.
    authorization_codes: dict[str, AuthorizationCode] = field(default_factory=dict)
    # The `jti` of every ID token that was accepted: allauth accepts each once.
    used_id_tokens: set[str] = field(default_factory=set)
    # Sessions the token exchange opened and nobody has ended: session token to the user it is for.
    sso_sessions: dict[str, str] = field(default_factory=dict)
    # Access tokens of the fake identity provider, by the account they are for.
    access_tokens: dict[str, str] = field(default_factory=dict)
    # Where that names the groups of an account: `both` (ID token and userinfo), `userinfo`, `none`.
    sso_groups: str = "both"
    name_conflicts: int = 0
    _last_ids: dict[str, int] = field(default_factory=dict)
    # Unix time when `clock` stood at 0.
    _epoch: float = field(init=False, default=0.0)

    def __post_init__(self) -> None:
        self._epoch = time.time() - self.clock()
        tag_ids = {name: number for number, (name, _) in enumerate(seed.TAGS, start=1)}
        self.items = {
            "tags": {
                number: Item(
                    number,
                    name,
                    color,
                    is_inbox_tag=name == "Inbox",
                    parent=tag_ids.get(seed.TAG_PARENTS.get(name, "")),
                )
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
            "storage_paths": {
                number: Item(number, name, path=path, private=name in seed.PRIVATE_STORAGE_PATHS)
                for number, (name, path) in enumerate(seed.STORAGE_PATHS, start=1)
            },
        }
        self.documents = {document.id: document for document in seed.seed_documents()}
        self.saved_views = {view.id: view for view in seed.seed_saved_views()}
        collections = {
            **self.items, "documents": self.documents, "saved_views": self.saved_views,
        }  # fmt: skip
        self._last_ids = {name: max(rows) for name, rows in collections.items()}

    def next_id(self, collection: str) -> int:
        """As a database gives them out: never one that was used before, also after a delete.

        Someone may still hold the number of what was deleted, and would then change or delete
        something else with it.
        """
        self._last_ids[collection] += 1
        return self._last_ids[collection]

    def now(self) -> dt.datetime:
        """The demo's "now": later for every upload, but always on the fixed day."""
        return dt.datetime.combine(seed.TODAY, dt.time(22, 0), dt.UTC) + dt.timedelta(
            minutes=len(self.tasks)
        )

    def unix_time(self) -> float:
        """The real time, for ID tokens: whoever checks one compares it with a clock of their own.
        It moves with ``clock``, so that a test can let a token expire."""
        return self._epoch + self.clock()

    def documents_with(self, collection: str, item_id: int) -> list[Document]:
        """What the relation of the item leads to: the documents, and their old versions."""
        versions = [version for group in self.versions.values() for version in group]
        return [
            document
            for document in [*self.documents.values(), *versions]
            if self._refers(document, collection, item_id)
        ]

    @staticmethod
    def _refers(document: Document, collection: str, item_id: int) -> bool:
        if collection == "tags":
            return item_id in document.tags
        return getattr(document, REFERENCES[collection]) == item_id

    def selection_data(self, documents: list[Document]) -> dict[str, list[dict[str, int]]]:
        """How many of these documents each item has, for every item there is, 0 included. The
        real server does not leave out items that the user may not see."""
        data = {
            f"selected_{collection}": [
                {
                    "id": item_id,
                    "document_count": sum(
                        self._refers(document, collection, item_id) for document in documents
                    ),
                }
                for item_id in items
            ]
            for collection, items in self.items.items()
        }
        return {**data, "selected_custom_fields": []}

    def add_version(self, document: Document, values: dict[str, Any]) -> Document:
        """An old version of the document, with what the document has unless ``values`` say
        otherwise."""
        version = replace(
            document,
            **{"tags": [*document.tags], "archive_serial_number": None, **values},
            id=self.next_id("documents"),
        )
        self.versions.setdefault(document.id, []).append(version)
        return version

    def rotate(self, document_ids: list[int], degrees: int) -> None:
        """`bulk_edit.rotate`: it only queues the turned files, to be stored as new versions of
        their documents by tasks of their own. What is not a PDF is passed over without a word."""
        failed = []
        for number in document_ids:
            document = self.documents.get(number)
            if document is None or document.mime_type != "application/pdf":
                continue
            try:
                turned = turn_pdf(original_file(document), degrees)
            except ValueError:
                failed.append(number)
                continue
            task_id = self.enqueue(f"{number}_rotated.pdf", turned, {})
            self.tasks[task_id].turns = (number, degrees)
        if failed:
            raise RuntimeError(
                f"Rotation failed for document(s): {failed}. Check logs for details."
            )

    def _store_turned(self, document_id: int, degrees: int) -> Document | None:
        """`ConsumerPlugin._create_version_from_root`: a new version, which has the title and the
        dates of its document and none of its tags and the like. The document stays what it is,
        with the file of its newest version."""
        document = self.documents.get(document_id)
        if document is None:
            return None
        nothing = dict.fromkeys(REFERENCES.values())
        version = self.add_version(document, {**nothing, "tags": []})
        document.turned = (document.turned + degrees) % 360
        document.modified = version.added = version.modified = self.now()
        return version

    def delete_document(self, document_id: int) -> None:
        """Its old versions go with it."""
        del self.documents[document_id]
        self.versions.pop(document_id, None)

    def tag_tree(self) -> TagTree:
        """The nesting as it is now."""
        tags = self.items["tags"].values()
        return TagTree({tag.id: tag.parent for tag in tags})

    def delete_item(self, collection: str, item_id: int) -> None:
        if collection == "tags":
            # The foreign key to the parent cascades.
            for tag_id in self.tag_tree().with_below([item_id]):
                self._delete_one("tags", tag_id)
            for tag in self.items["tags"].values():
                if tag.parent == item_id:
                    tag.parent = None
        else:
            self._delete_one(collection, item_id)

    def _delete_one(self, collection: str, item_id: int) -> None:
        for document in self.documents_with(collection, item_id):
            if collection == "tags":
                document.tags.remove(item_id)
            else:
                setattr(document, REFERENCES[collection], None)
        del self.items[collection][item_id]

    # ── Background tasks ─────────────────────────────────────────────────────

    def enqueue(self, file_name: str, data: bytes, metadata: dict[str, Any]) -> str:
        number, task_id = self._next_task()
        self.tasks[task_id] = ConsumeTask(
            number, task_id, file_name, data, metadata, self.clock(), self.now()
        )
        return task_id

    def enqueue_bulk_edit(self, apply: Callable[[], None]) -> str:
        number, task_id = self._next_task()
        self.tasks[task_id] = BulkEditTask(number, task_id, apply, self.clock(), self.now())
        return task_id

    def _next_task(self) -> tuple[int, str]:
        number = len(self.tasks) + 1
        return number, str(uuid.uuid5(uuid.NAMESPACE_URL, f"fake-task-{number}"))

    def advance_tasks(self, *, reading: bool = False) -> None:
        """Move every task to where it should be by now. Called on each request.

        A bulk edit is finished only while the tasks are being read, however late that is. A
        client that shows new values without having waited for the task is so found out every
        time, and not only when it is fast.
        """
        # A list, because a task may queue another one.
        for task in [*self.tasks.values()]:
            if task.status in ("SUCCESS", "FAILURE"):
                continue
            elapsed = self.clock() - task.started_at
            is_bulk_edit = isinstance(task, BulkEditTask)
            if elapsed >= self.task_seconds and is_bulk_edit and reading:
                try:
                    task.apply()
                    task.status = "SUCCESS"
                except RuntimeError as exc:
                    task.status, task.result = "FAILURE", str(exc)
            elif elapsed >= self.task_seconds and not is_bulk_edit:
                self._finish(task)
            elif elapsed >= self.task_seconds * 0.3:
                task.status = "STARTED"

    def _finish(self, task: ConsumeTask) -> None:
        if task.turns:
            version = self._store_turned(*task.turns)
            if version is None:
                task.status = "FAILURE"
                task.result = f"{task.file_name}: Document matching query does not exist."
                return
            task.status, task.document_id = "SUCCESS", version.id
            task.result = f"Success. New document id {version.id} created"
            return
        if "fail" in task.file_name.lower():
            task.status = "FAILURE"
            task.result = f"{task.file_name}: Error occurred while consuming the document."
            return
        if missing := self._missing_reference(task.metadata):
            task.status = "FAILURE"
            task.result = (
                f"{task.file_name}: The following error occurred while storing document "
                f"{task.file_name} after parsing: {missing} matching query does not exist."
            )
            return
        path = PurePath(task.file_name)
        mime_type = {
            ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg", ".webp": "image/webp", ".txt": "text/plain",
        }.get(path.suffix.lower(), "application/octet-stream")  # fmt: skip
        document = Document(
            id=self.next_id("documents"),
            title=task.metadata.get("title") or path.stem,
            created=task.metadata.get("created") or seed.TODAY,
            added=task.created_at,
            modified=task.created_at,
            correspondent=task.metadata.get("correspondent"),
            document_type=task.metadata.get("document_type"),
            storage_path=task.metadata.get("storage_path"),
            # Paperless-ngx puts every inbox tag on a new document, and for each tag its parents
            # (`Document.add_nested_tags`).
            tags=sorted(
                self.tag_tree().with_above(
                    {*task.metadata.get("tags", [])}
                    | {tag.id for tag in self.items["tags"].values() if tag.is_inbox_tag}
                )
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

    def _missing_reference(self, metadata: dict[str, Any]) -> str | None:
        """What was chosen at the upload and deleted before the file's turn came.

        The real server looks each of them up again when it stores the document, and stores none
        when one is gone (`ConsumerPlugin.apply_overrides`).
        """
        chosen = [("tags", tag) for tag in metadata.get("tags", [])]
        chosen += [(name, metadata.get(attribute)) for name, attribute in REFERENCES.items()]
        for collection, item_id in chosen:
            if item_id is not None and item_id not in self.items[collection]:
                return _MODEL_NAMES[collection]
        return None
