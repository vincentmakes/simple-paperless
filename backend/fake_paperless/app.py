"""The fake's HTTP surface: the part of the Paperless-ngx API that the gateway uses."""

from __future__ import annotations

import asyncio
import datetime as dt
import hashlib
import os
import re
from collections.abc import Awaitable, Callable
from typing import Annotated, Any
from urllib.parse import quote

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, PlainTextResponse, Response
from starlette.datastructures import UploadFile
from starlette.exceptions import HTTPException as StarletteHTTPException

from fake_paperless.common import StoreDep, UpstreamError, get_store
from fake_paperless.files import archived_file, original_file, thumbnail
from fake_paperless.seed import Document, SavedView
from fake_paperless.sso import add_sso_routes
from fake_paperless.store import (
    REFERENCES,
    SERVER_VERSION,
    SSO_GROUPS_MODES,
    USERS,
    BulkEditTask,
    ConsumeTask,
    Item,
    Store,
    User,
)

API_VERSION = 9
TROUBLES = ("", "down", "slow", "error", "revoked")
SLOW_SECONDS = 3.0

_PERMISSION_MODEL = {
    "tags": "tag",
    "correspondents": "correspondent",
    "document_types": "documenttype",
    "storage_paths": "storagepath",
}


def create_app(store: Store | None = None) -> FastAPI:
    app = FastAPI(title="Fake Paperless-ngx", openapi_url=None)
    app.state.store = store or Store(
        trouble=os.environ.get("FAKE_TROUBLE", ""),
        bulk_async=os.environ.get("FAKE_BULK_ASYNC") == "1",
        version=os.environ.get("FAKE_VERSION", SERVER_VERSION),
    )

    @app.exception_handler(UpstreamError)
    async def handle_error(_: Request, exc: UpstreamError) -> Response:
        if isinstance(exc.body, str):
            return PlainTextResponse(exc.body, exc.status_code, exc.headers)
        return JSONResponse(exc.body, exc.status_code, exc.headers)

    @app.exception_handler(StarletteHTTPException)
    async def handle_http(_: Request, exc: StarletteHTTPException) -> Response:
        return JSONResponse({"detail": str(exc.detail)}, exc.status_code)

    @app.middleware("http")
    async def surroundings(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        """Simulated trouble, API versioning and the background worker."""
        store: Store = app.state.store
        if request.url.path.startswith("/api/"):
            if store.trouble == "down":
                return _BrokenConnection()
            if store.trouble == "slow":
                await asyncio.sleep(SLOW_SECONDS)
            if store.trouble == "error":
                return Response("<h1>Server Error (500)</h1>", 500, media_type="text/html")
            version = re.search(r"version=(\d+)", request.headers.get("accept", ""))
            if version and int(version[1]) != API_VERSION:
                return JSONResponse({"detail": 'Invalid version in "Accept" header.'}, 406)
        store.advance_tasks()
        response = await call_next(request)
        if "authorization" in request.headers and response.status_code != 401:
            response.headers["X-Version"] = store.version
            response.headers["X-Api-Version"] = "10"
        return response

    @app.post("/__fake__/trouble/{mode}")
    async def set_trouble(mode: str) -> dict[str, str]:
        """`down`, `slow`, `error`, `revoked`, or `none` to recover."""
        mode = "" if mode == "none" else mode
        if mode not in TROUBLES:
            raise HTTPException(404)
        app.state.store.trouble = mode
        return {"trouble": mode}

    @app.post("/__fake__/bulk/{mode}")
    async def set_bulk_mode(mode: str) -> dict[str, str]:
        """`async` queues bulk edits like Paperless-ngx from 3.5 on, `sync` applies them at once."""
        if mode not in ("async", "sync"):
            raise HTTPException(404)
        app.state.store.bulk_async = mode == "async"
        return {"bulk": mode}

    @app.post("/__fake__/sso-groups/{mode}")
    async def set_sso_groups(mode: str) -> dict[str, str]:
        """Where the identity provider names groups: `both`, `userinfo` only, or `none`."""
        if mode not in SSO_GROUPS_MODES:
            raise HTTPException(404)
        app.state.store.sso_groups = mode
        return {"sso_groups": mode}

    @app.post("/__fake__/documents/{document_id}/versions", status_code=201)
    async def add_version(document_id: int, request: Request) -> dict[str, int]:
        """Give a document an old version, which goes when the document is deleted.

        It has what the document has, or what the JSON body says: `tags`, `correspondent`,
        `document_type`, `storage_path`.
        """
        store: Store = app.state.store
        try:
            values = await request.json() if await request.body() else {}
        except ValueError:
            raise HTTPException(400) from None
        if not _is_version(values):
            raise HTTPException(400)
        document = _find(store, document_id)
        _check_references(store, values)
        return {"id": store.add_version(document, values).id}

    _add_session_routes(app)
    add_sso_routes(app)
    _add_document_routes(app)
    _add_task_routes(app)
    for collection in _PERMISSION_MODEL:
        _add_collection_routes(app, collection)
    _add_saved_view_routes(app)
    return app


def _is_version(values: Any) -> bool:
    """Whether a JSON body says what an old version has: a list of tags, and an id or nothing for
    the others."""
    if not isinstance(values, dict) or values.keys() - {"tags", *REFERENCES.values()}:
        return False
    tags = values.get("tags", [])
    others = (value for name, value in values.items() if name != "tags" and value is not None)
    return isinstance(tags, list) and all(type(number) is int for number in (*tags, *others))


class _BrokenConnection(Response):
    """Promises a body and never sends it, so uvicorn drops the connection."""

    async def __call__(self, scope, receive, send) -> None:  # noqa: ANN001
        headers = [(b"content-length", b"10")]
        await send({"type": "http.response.start", "status": 200, "headers": headers})


# ── Users ────────────────────────────────────────────────────────────────────


def _get_user(request: Request) -> User:
    header = request.headers.get("authorization", "")
    revoked = get_store(request).trouble == "revoked"
    for user in USERS:
        if header == f"Token {user.token}" and not revoked:
            return user
    # `PaperlessBasicAuthentication.authenticate_header` in 3.6.3. It names Basic only to a request
    # that came with Basic, which this fake does not know. The 401s of the single sign-on have no
    # such header.
    raise UpstreamError(401, {"detail": "Invalid token."}, {"WWW-Authenticate": "Token"})


UserDep = Annotated[User, Depends(_get_user)]


def _require(user: User, permission: str) -> None:
    if not user.is_superuser and permission not in user.permissions:
        raise UpstreamError(403, "Insufficient permissions")


def _add_session_routes(app: FastAPI) -> None:
    @app.post("/api/token/")
    async def obtain_token(request: Request) -> dict[str, str]:
        body = await request.json()
        for user in USERS:
            if (user.username, user.password) == (body.get("username"), body.get("password")):
                if user.code and not body.get("code"):
                    raise UpstreamError(400, {"non_field_errors": ["MFA code is required"]})
                if user.code and body["code"] != user.code:
                    raise UpstreamError(400, {"non_field_errors": ["Invalid MFA code"]})
                return {"token": user.token}
        message = "Unable to log in with provided credentials."
        raise UpstreamError(400, {"non_field_errors": [message]})

    @app.get("/api/ui_settings/")
    async def ui_settings(store: StoreDep, user: UserDep) -> dict[str, Any]:
        info: dict[str, Any] = {
            "id": user.id,
            "username": user.username,
            "is_staff": user.is_superuser,
            "is_superuser": user.is_superuser,
            "groups": [],
        }
        if user.first_name:
            info |= {"first_name": user.first_name, "last_name": user.last_name}
        return {
            "user": info,
            # What the server says itself goes over what was stored.
            "settings": {
                **store.ui_settings.get(user.id, {}),
                "version": store.version,
                "app_title": None,
            },
            "permissions": list(user.permissions),
        }

    @app.post("/api/ui_settings/")
    async def store_ui_settings(
        request: Request, store: StoreDep, user: UserDep
    ) -> dict[str, bool]:
        """Replaces everything the user has stored; the real server does not merge either."""
        # The gateway does not know this name, only the 403.
        _require(user, "add_uisettings")
        settings = (await request.json()).get("settings")
        # Stricter than the real server, which stores null and then fails on every GET.
        if settings is None:
            raise UpstreamError(400, {"settings": ["This field may not be null."]})
        if not isinstance(settings, dict):
            message = f'Expected a dictionary of items but got type "{type(settings).__name__}".'
            raise UpstreamError(400, {"settings": [message]})
        store.ui_settings[user.id] = settings
        return {"success": True}


# ── Documents ────────────────────────────────────────────────────────────────


def _versions_json(store: Store, document: Document) -> list[dict[str, Any]]:
    """Newest first, the document itself last."""
    return [
        {
            "id": version.id,
            "added": version.added.isoformat(),
            "version_label": None,
            "checksum": hashlib.sha256(f"{version.id}".encode()).hexdigest(),
            "is_root": version is document,
        }
        for version in [*reversed(store.versions.get(document.id, [])), document]
    ]


def _may_change_document(document: Document, user: User) -> bool:
    if user.is_superuser:
        return True
    permitted = document.shared or document.owner in (None, user.id)
    return "change_document" in user.permissions and permitted


def _document_json(store: Store, document: Document, user: User) -> dict[str, Any]:
    return {
        "id": document.id,
        "correspondent": document.correspondent,
        "document_type": document.document_type,
        "storage_path": document.storage_path,
        "title": document.title,
        "content": document.content,
        "tags": document.tags,
        "created": document.created.isoformat(),
        "created_date": document.created.isoformat(),
        "modified": document.modified.isoformat(),
        "added": document.added.isoformat(),
        "archive_serial_number": document.archive_serial_number,
        "original_file_name": document.original_file_name,
        "archived_file_name": _public_name(document, archive=True)
        if _has_archive(document)
        else None,
        "owner": document.owner,
        "user_can_change": _may_change_document(document, user),
        "notes": document.notes,
        "page_count": document.page_count,
        "mime_type": document.mime_type,
        "versions": _versions_json(store, document),
    }


def _has_archive(document: Document) -> bool:
    return document.archived_scan or document.mime_type == "application/pdf"


def _public_name(document: Document, *, archive: bool = False) -> str:
    extension = "pdf" if archive else document.original_file_name.rpartition(".")[2]
    return f"{document.created} {document.title}.{extension}"


def _ids(value: str) -> set[int]:
    return {int(part) for part in value.split(",")}


def _filter_documents(store: Store, params: dict[str, str]) -> list[Document]:
    inbox = {tag.id for tag in store.items["tags"].values() if tag.is_inbox_tag}
    correspondents = store.items["correspondents"]

    def matches_text(document: Document, query: str) -> bool:
        sender = correspondents.get(document.correspondent or 0)
        text = f"{document.title} {document.content} {sender.name if sender else ''}".lower()
        return all(word in text for word in query.lower().split())

    def day(value: str) -> dt.date:
        return dt.date.fromisoformat(value)

    tests: dict[str, Callable[[Document, str], bool]] = {
        "query": matches_text,
        "tags__id__all": lambda d, v: _ids(v) <= set(d.tags),
        "tags__id__in": lambda d, v: bool(_ids(v) & set(d.tags)),
        "tags__id__none": lambda d, v: not _ids(v) & set(d.tags),
        "is_tagged": lambda d, v: bool(d.tags) == (v == "true"),
        "is_in_inbox": lambda d, v: bool(inbox & set(d.tags)) == (v == "true"),
        "correspondent__id__in": lambda d, v: d.correspondent in _ids(v),
        "correspondent__isnull": lambda d, v: (d.correspondent is None) == (v == "true"),
        "document_type__id__in": lambda d, v: d.document_type in _ids(v),
        "document_type__isnull": lambda d, v: (d.document_type is None) == (v == "true"),
        "storage_path__id__in": lambda d, v: d.storage_path in _ids(v),
        # Documents without a storage path are not excluded.
        "storage_path__id__none": lambda d, v: d.storage_path not in _ids(v),
        "storage_path__isnull": lambda d, v: (d.storage_path is None) == (v == "true"),
        "created__date__gte": lambda d, v: d.created >= day(v),
        "created__date__lte": lambda d, v: d.created <= day(v),
        "added__date__gte": lambda d, v: d.added.date() >= day(v),
        "added__date__lte": lambda d, v: d.added.date() <= day(v),
    }
    active = [(tests[name], value) for name, value in params.items() if name in tests]
    return [doc for doc in store.documents.values() if all(test(doc, v) for test, v in active)]


def _sort_documents(store: Store, documents: list[Document], ordering: str) -> list[Document]:
    """Sort like the database behind the real server: an empty value counts as the largest."""

    def sort_key(document: Document, name: str) -> tuple[bool, Any]:
        if name in ("correspondent__name", "document_type__name"):
            attribute = name.removesuffix("__name")
            item = store.items[f"{attribute}s"].get(getattr(document, attribute) or 0)
            value = item.name if item else None
        else:
            value = getattr(document, name)
        return value is None, value.casefold() if isinstance(value, str) else value

    # Python's sort is stable, so sorting by the least significant key first is enough.
    for key in reversed(ordering.split(",")):
        name = key.lstrip("-")
        documents = sorted(
            documents, key=lambda doc: sort_key(doc, name), reverse=key.startswith("-")
        )
    return documents


def _page(request: Request, items: list[Any], default_size: int = 25) -> tuple[list[Any], dict]:
    page = int(request.query_params.get("page", 1))
    size = int(request.query_params.get("page_size", default_size))
    start = (page - 1) * size
    if page > 1 and start >= len(items):
        raise UpstreamError(404, {"detail": "Invalid page."})
    # Deliberately a host the gateway cannot reach: it must not follow this URL.
    link = "http://unreachable.invalid/api/?page="
    envelope = {
        "count": len(items),
        "next": f"{link}{page + 1}" if start + size < len(items) else None,
        "previous": f"{link}{page - 1}" if page > 1 else None,
    }
    return items[start : start + size], envelope


def _find(store: Store, document_id: int) -> Document:
    document = store.documents.get(document_id)
    if document is None:
        raise UpstreamError(404, {"detail": "No Document matches the given query."})
    return document


def _check_references(store: Store, changes: dict[str, Any]) -> None:
    for collection, name in REFERENCES.items():
        value = changes.get(name)
        if value is not None and value not in store.items[collection]:
            message = f'Invalid pk "{value}" - object does not exist.'
            raise UpstreamError(400, {name: [message]})
    for tag in changes.get("tags", []):
        if tag not in store.items["tags"]:
            raise UpstreamError(400, {"tags": [f'Invalid pk "{tag}" - object does not exist.']})


def _add_document_routes(app: FastAPI) -> None:
    @app.get("/api/documents/")
    async def list_documents(request: Request, store: StoreDep, user: UserDep) -> dict[str, Any]:
        _require(user, "view_document")
        params = dict(request.query_params)
        documents = _filter_documents(store, params)
        documents = _sort_documents(store, documents, params.get("ordering", "-created"))
        rows, envelope = _page(request, documents)
        results = [_document_json(store, document, user) for document in rows]
        if fields := params.get("fields"):
            wanted = set(fields.split(","))
            results = [{k: v for k, v in row.items() if k in wanted} for row in results]
        if "query" in params:
            for rank, row in enumerate(results):
                row["__search_hit__"] = {"score": 1.0, "highlights": "", "rank": rank}
        if params.get("include_selection_data", "").lower() == "true":
            # Over all matches, whatever the page holds.
            envelope["selection_data"] = store.selection_data(documents)
        return {**envelope, "results": results}

    @app.post("/api/documents/post_document/")
    async def post_document(request: Request, store: StoreDep, user: UserDep) -> str:
        _require(user, "add_document")
        form = await request.form()
        file = form.get("document")
        if not isinstance(file, UploadFile):
            raise UpstreamError(400, {"document": ["No file was submitted."]})
        name = file.filename or "document"
        if name.lower().endswith((".exe", ".zip")):
            raise UpstreamError(400, {"document": ["File type application/zip not supported"]})
        metadata: dict[str, Any] = {"tags": [int(tag) for tag in form.getlist("tags")]}
        for key in REFERENCES.values():
            if form.get(key):
                metadata[key] = int(form[key])
        _check_references(store, metadata)
        metadata["title"] = form.get("title")
        if created := form.get("created"):
            metadata["created"] = dt.date.fromisoformat(str(created))
        return store.enqueue(name, await file.read(), metadata)

    @app.post("/api/documents/bulk_edit/")
    async def bulk_edit(request: Request, store: StoreDep, user: UserDep) -> dict[str, str]:
        body = await request.json()
        method, parameters = body["method"], body["parameters"]
        _require(user, "delete_document" if method == "delete" else "change_document")
        if any(number not in store.documents for number in body["documents"]):
            message = "Some documents in documents don't exist or were specified twice."
            raise UpstreamError(400, {"documents": [message]})
        _check_bulk_edit(store, method, parameters)

        def apply() -> None:
            for number in body["documents"]:
                # A document may be gone by the time a queued edit gets to it.
                if document := store.documents.get(number):
                    _bulk_edit_one(store, document, method, parameters)

        if store.bulk_async:
            return {"result": "OK", "task_id": store.enqueue_bulk_edit(apply)}
        apply()
        return {"result": "OK"}

    @app.post("/api/documents/rotate/")
    async def rotate(request: Request, store: StoreDep, user: UserDep) -> dict[str, str]:
        """`RotateDocumentsView`: always queued. The input is checked before the permission."""
        body = await request.json()
        documents, degrees = body.get("documents"), body.get("degrees")
        errors: dict[str, list[str]] = {}
        known = [store.documents[n] for n in {*(documents or [])} & store.documents.keys()]
        if len(known) != len(documents or []):
            message = "Some documents in documents don't exist or were specified twice."
            errors["documents"] = [message]
        if "degrees" not in body:
            errors["degrees"] = ["This field is required."]
        elif type(degrees) is not int:
            errors["degrees"] = ["A valid integer is required."]
        elif degrees % 90:
            errors["degrees"] = ["degrees must be a multiple of 90"]
        if errors:
            raise UpstreamError(400, errors)
        if documents is None:
            message = "documents is required unless all is true."
            raise UpstreamError(400, {"non_field_errors": [message]})
        may_change = all(_may_change_document(document, user) for document in known)
        # Stricter than for other changes: also with the right to change it, only the owner.
        owns = all(user.is_superuser or doc.owner in (None, user.id) for doc in known)
        if not (may_change and owns):
            raise UpstreamError(403, "Insufficient permissions")
        task_id = store.enqueue_bulk_edit(lambda: store.rotate(documents, degrees))
        return {"result": "OK", "task_id": task_id}

    @app.get("/api/documents/{document_id}/")
    async def get_document(document_id: int, store: StoreDep, user: UserDep) -> dict[str, Any]:
        _require(user, "view_document")
        return _document_json(store, _find(store, document_id), user)

    @app.patch("/api/documents/{document_id}/")
    async def update_document(
        document_id: int, request: Request, store: StoreDep, user: UserDep
    ) -> dict[str, Any]:
        document = _find(store, document_id)
        if not _may_change_document(document, user):
            raise UpstreamError(403, "Insufficient permissions")
        changes = await request.json()
        _check_references(store, changes)
        number = changes.get("archive_serial_number")
        if number is not None and any(
            other.archive_serial_number == number and other is not document
            for other in store.documents.values()
        ):
            message = "document with this archive serial number already exists."
            raise UpstreamError(400, {"archive_serial_number": [message]})
        if "created" in changes:
            changes["created"] = dt.date.fromisoformat(changes["created"])
        tree = store.tag_tree()
        if "tags" in changes:
            changes["tags"] = sorted(tree.replace(document.tags, changes["tags"]))
        # Write-only, so it must not end up on the document. It works on the outcome of `tags`.
        if changes.pop("remove_inbox_tags", False):
            tags = set(changes.get("tags", document.tags))
            # What this very request adds stays, and so does an inbox tag above it.
            added = tree.with_above(tags - set(document.tags))
            inbox = {tag.id for tag in store.items["tags"].values() if tag.is_inbox_tag} - added
            changes["tags"] = sorted(tags - tree.with_below(inbox))
        for name, value in changes.items():
            setattr(document, name, value)
        document.modified = store.now()
        return _document_json(store, document, user)

    @app.delete("/api/documents/{document_id}/", status_code=204)
    async def delete_document(document_id: int, store: StoreDep, user: UserDep) -> None:
        _require(user, "delete_document")
        store.delete_document(_find(store, document_id).id)

    @app.get("/api/documents/{document_id}/thumb/")
    async def thumb(document_id: int, request: Request, store: StoreDep, user: UserDep) -> Response:
        _require(user, "view_document")
        return _serve(request, thumbnail(_find(store, document_id)), "image/webp", "")

    @app.get("/api/documents/{document_id}/preview/")
    async def preview(
        document_id: int, request: Request, store: StoreDep, user: UserDep
    ) -> Response:
        return _serve_file(request, _find(store, document_id), user, "inline")

    @app.get("/api/documents/{document_id}/download/")
    async def download(
        document_id: int, request: Request, store: StoreDep, user: UserDep
    ) -> Response:
        return _serve_file(request, _find(store, document_id), user, "attachment")


_BULK_REFERENCES = {f"set_{name}": (name, collection) for collection, name in REFERENCES.items()}


def _check_bulk_edit(store: Store, method: str, parameters: dict) -> None:
    """The real server refuses wrong parameters at once, also when it then queues the edit."""
    if method == "delete":
        return
    if method == "modify_tags":
        if not {"add_tags", "remove_tags"} <= parameters.keys():
            raise UpstreamError(400, {"non_field_errors": ["add_tags not specified"]})
        return
    if method not in _BULK_REFERENCES:
        raise UpstreamError(400, {"method": ["Unsupported method."]})
    name, collection = _BULK_REFERENCES[method]
    label = name.replace("_", " ")
    if name not in parameters:
        raise UpstreamError(400, {"non_field_errors": [f"{label} not specified"]})
    if parameters[name] is not None and parameters[name] not in store.items[collection]:
        raise UpstreamError(400, {"non_field_errors": [f"{label.capitalize()} does not exist"]})


def _bulk_edit_one(store: Store, document: Document, method: str, parameters: dict) -> None:
    if method == "delete":
        store.delete_document(document.id)
        return
    if method == "modify_tags":
        document.tags = sorted(
            store.tag_tree().modify(
                document.tags, add=parameters["add_tags"], remove=parameters["remove_tags"]
            )
        )
    else:
        name, _ = _BULK_REFERENCES[method]
        setattr(document, name, parameters[name])
    document.modified = store.now()


def _serve_file(request: Request, document: Document, user: User, disposition: str) -> Response:
    _require(user, "view_document")
    # There is one version of a demo PDF, so only the name shows whether the original was asked for.
    archive = _has_archive(document) and request.query_params.get("original") != "true"
    name = _public_name(document, archive=archive)
    ascii_name = name.encode("ascii", "ignore").decode().replace('"', "")
    header = f"{disposition}; filename=\"{ascii_name}\"; filename*=utf-8''{quote(name)}"
    if archive:
        return _serve(request, archived_file(document), "application/pdf", header)
    return _serve(request, original_file(document), document.mime_type, header)


def _serve(request: Request, data: bytes, media_type: str, disposition: str) -> Response:
    """A file with an ETag and support for a single byte range."""
    headers = {"ETag": f'"{hashlib.md5(data).hexdigest()}"', "Accept-Ranges": "bytes"}
    if request.headers.get("if-none-match") == headers["ETag"]:
        return Response(status_code=304, headers=headers)
    if disposition:
        headers["Content-Disposition"] = disposition
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", request.headers.get("range", ""))
    if not match or match.group(0) == "bytes=-":
        return Response(data, media_type=media_type, headers=headers)
    if match[1]:
        start, end = int(match[1]), min(int(match[2] or len(data) - 1), len(data) - 1)
    else:
        start, end = max(len(data) - int(match[2]), 0), len(data) - 1
    if start > end:
        return Response(status_code=416, headers={"Content-Range": f"bytes */{len(data)}"})
    headers["Content-Range"] = f"bytes {start}-{end}/{len(data)}"
    return Response(data[start : end + 1], 206, media_type=media_type, headers=headers)


# ── Tasks ────────────────────────────────────────────────────────────────────


def _task_json(task: ConsumeTask | BulkEditTask) -> dict[str, Any]:
    done = task.status in ("SUCCESS", "FAILURE")
    bulk_edit = isinstance(task, BulkEditTask)
    document_id = None if bulk_edit else task.document_id
    return {
        "id": task.id,
        "task_id": task.task_id,
        "task_name": "bulk_update" if bulk_edit else "consume_file",
        "task_file_name": None if bulk_edit else task.file_name,
        "date_created": task.created_at.isoformat(),
        "date_done": task.created_at.isoformat() if done else None,
        "type": "manual_task",
        "status": task.status,
        "result": task.result,
        "acknowledged": False,
        "related_document": str(document_id) if document_id else None,
    }


def _add_task_routes(app: FastAPI) -> None:
    @app.get("/api/tasks/")
    async def list_tasks(store: StoreDep, _: UserDep, task_id: str = "") -> list[dict[str, Any]]:
        store.advance_tasks(reading=True)
        return [
            _task_json(task)
            for task in store.tasks.values()
            if not task_id or task.task_id == task_id
        ]


# ── Tags, correspondents, document types, storage paths ──────────────────────


_DATE_PARTS = ("", "_year", "_year_short", "_month", "_month_name", "_month_name_short", "_day")
_TEMPLATE_VARIABLES = {
    "title", "correspondent", "document_type", "asn", "owner_username", "original_name", "doc_pk",
    "tag_list", "tag_name_list", "custom_fields", "document",
    *(f"{date}{part}" for date in ("created", "added") for part in _DATE_PARTS),
}  # fmt: skip


def _check_template(path: Any) -> str:
    """The template as it is stored. The real server renders it with Jinja; this knows only plain
    ``{{ variable }}`` expressions, with or without filters."""
    if not isinstance(path, str) or not path.strip():
        raise UpstreamError(400, {"path": ["This field may not be blank."]})
    path = re.sub(r"(?<!\{)\{(\w*)\}(?!\})", r"{{ \1 }}", path.strip())
    # Not a regex: one that looks for the closing braces scans to the end of the text from every
    # opening pair without them, which takes minutes for a long hostile template.
    expressions = [piece.partition("}}") for piece in path.split("{{")[1:]]
    roots = {re.split(r"[|.\[(\s]", text.strip(), maxsplit=1)[0] for text, _, _ in expressions}
    # An expression has to end before the next one begins, and on the line it began on.
    malformed = any(not end or "\n" in text for text, end, _ in expressions)
    unsafe = path.startswith("/") or ".." in path.split("/")
    if roots - _TEMPLATE_VARIABLES or unsafe or malformed:
        raise UpstreamError(400, {"path": ["Invalid variable detected."]})
    return path


def _text_color(color: str) -> str:
    red, green, blue = (int(color[start : start + 2], 16) for start in (1, 3, 5))
    return "#000000" if red * 299 + green * 587 + blue * 114 > 128_000 else "#ffffff"


def _item_json(
    store: Store, collection: str, item: Item, user: User, *, with_last: bool = False
) -> dict[str, Any]:
    documents = store.documents_with(collection, item.id)
    change = f"change_{_PERMISSION_MODEL[collection]}"
    result: dict[str, Any] = {
        "id": item.id,
        "slug": item.name.lower().replace(" ", "-").replace("/", ""),
        "name": item.name,
        "match": "",
        "matching_algorithm": 6,
        "is_insensitive": True,
        "document_count": len(documents),
        "owner": item.owner,
        "user_can_change": user.is_superuser
        or (change in user.permissions and item.belongs_to(user)),
    }
    if collection == "tags":
        result |= {
            "color": item.color,
            "text_color": _text_color(item.color),
            "is_inbox_tag": item.is_inbox_tag,
        }
        children = [tag for tag in store.items["tags"].values() if tag.parent == item.id]
        children.sort(key=lambda tag: tag.name.lower())
        result |= {
            # Also the id of a tag that this user may not see.
            "parent": item.parent,
            # Whole tags once more, although the list has each of them at the top level too.
            "children": [
                _item_json(store, collection, tag, user) for tag in children if tag.visible_to(user)
            ],
        }
    if collection == "storage_paths":
        result["path"] = item.path
    if with_last:
        last = max((document.created for document in documents), default=None)
        result["last_correspondence"] = last.isoformat() if last else None
    return result


def _check_name(store: Store, collection: str, name: str, own_id: int | None = None) -> None:
    """The real server reports a taken name in different shapes; take turns with them."""
    taken = any(
        item.name == name and item.id != own_id for item in store.items[collection].values()
    )
    if not taken:
        return
    shapes: list[dict[str, Any]] = [
        {"error": "Object violates owner / name unique constraint"},
        {"name": ["tag with this name already exists: names must be unique."]},
        {"non_field_errors": ["The fields owner, name must make a unique set."]},
    ]
    store.name_conflicts += 1
    raise UpstreamError(400, shapes[(store.name_conflicts - 1) % len(shapes)])


def _check_parent(store: Store, body: dict[str, Any], tag: Item | None) -> None:
    """`TagSerializer`: first whether the parent exists, then `validate` with `Tag.clean`."""
    parent = body.get("parent")
    if parent is not None and parent not in store.items["tags"]:
        message = f'Invalid pk "{parent}" - object does not exist.'
        raise UpstreamError(400, {"parent": [message]})
    if message := store.tag_tree().refusal(tag.id if tag else None, parent):
        raise UpstreamError(400, {"parent": [message]})


def _writable(body: dict[str, Any]) -> dict[str, Any]:
    """The real server ignores every other field, `id` above all: a tag that took the number of its
    parent would be above itself."""
    fields = ("name", "color", "is_inbox_tag", "parent", "path", "owner")
    return {name: body[name] for name in fields if name in body}


def _add_collection_routes(app: FastAPI, collection: str) -> None:
    model = _PERMISSION_MODEL[collection]
    path = f"/api/{collection}/"

    def find(store: Store, item_id: int, user: User, *, to_change: bool = False) -> Item:
        item = store.items[collection].get(item_id)
        if item is None or not item.visible_to(user):
            raise UpstreamError(404, {"detail": "Not found."})
        if to_change and not item.belongs_to(user):
            message = "You do not have permission to perform this action."
            raise UpstreamError(403, {"detail": message})
        return item

    @app.get(path)
    async def list_items(request: Request, store: StoreDep, user: UserDep) -> dict[str, Any]:
        _require(user, f"view_{model}")
        # As on the real server, the date is computed only when it is asked for.
        with_last = collection == "correspondents" and "last_correspondence" in request.query_params
        visible = [item for item in store.items[collection].values() if item.visible_to(user)]
        items, envelope = _page(request, visible)
        results = [_item_json(store, collection, i, user, with_last=with_last) for i in items]
        if collection == "tags":
            # `TagViewSet.list` counts and names all tags here, whatever the page holds.
            envelope |= {"all": [tag.id for tag in visible], "display_count": len(visible)}
        return {**envelope, "results": results}

    @app.post(path, status_code=201)
    async def create_item(request: Request, store: StoreDep, user: UserDep) -> dict[str, Any]:
        _require(user, f"add_{model}")
        body = await request.json()
        if collection == "storage_paths":
            if "path" not in body:
                raise UpstreamError(400, {"path": ["This field is required."]})
            body["path"] = _check_template(body["path"])
        if collection == "tags":
            _check_parent(store, body, None)
        _check_name(store, collection, body["name"])
        item = Item(id=store.next_id(collection), **_writable(body))
        store.items[collection][item.id] = item
        return _item_json(store, collection, item, user)

    @app.patch(path + "{item_id}/")
    async def update_item(
        item_id: int, request: Request, store: StoreDep, user: UserDep
    ) -> dict[str, Any]:
        _require(user, f"change_{model}")
        item = find(store, item_id, user, to_change=True)
        body = await request.json()
        if "path" in body:
            body["path"] = _check_template(body["path"])
        if collection == "tags":
            _check_parent(store, body, item)
        if "name" in body:
            _check_name(store, collection, body["name"], own_id=item_id)
        old_parent = item.parent
        for name, value in _writable(body).items():
            setattr(item, name, value)
        if item.parent not in (None, old_parent):
            # `TagViewSet.perform_update`: the documents of the tag get the new parents and keep
            # the old ones. A tag that only loses its parent changes no document.
            above = store.tag_tree().above(item.id)
            for document in store.documents_with("tags", item.id):
                document.tags = sorted({*document.tags, *above})
        return _item_json(store, collection, item, user)

    @app.delete(path + "{item_id}/", status_code=204)
    async def delete_item(item_id: int, store: StoreDep, user: UserDep) -> None:
        _require(user, f"delete_{model}")
        item = find(store, item_id, user, to_change=True)
        if collection == "tags":
            # `TagViewSet.perform_destroy`.
            below = store.tag_tree().below(item.id)
            if not all(store.items["tags"][tag].belongs_to(user) for tag in below):
                raise UpstreamError(403, {"detail": "Insufficient permissions."})
        store.delete_item(collection, item.id)


# ── Saved views ──────────────────────────────────────────────────────────────


def _may_change(view: SavedView, user: User) -> bool:
    """Seeing a shared view is not changing it. One without an owner is everybody's."""
    return user.is_superuser or view.owner in (None, user.id)


def _saved_view_json(view: SavedView, user: User) -> dict[str, Any]:
    return {
        "id": view.id,
        "name": view.name,
        "show_on_dashboard": view.show_on_dashboard,
        "show_in_sidebar": view.show_in_sidebar,
        "sort_field": view.sort_field,
        "sort_reverse": view.sort_reverse,
        "filter_rules": [{"rule_type": kind, "value": value} for kind, value in view.rules],
        "page_size": None,
        "display_mode": None,
        "display_fields": None,
        "owner": view.owner,
        "user_can_change": _may_change(view, user)
        and (user.is_superuser or "change_savedview" in user.permissions),
    }


def _check_filter_rules(rules: Any) -> list[tuple[int, str | None]]:
    if not isinstance(rules, list):
        message = 'Expected a list of items but got type "dict".'
        raise UpstreamError(400, {"filter_rules": {"non_field_errors": [message]}})
    errors: list[dict[str, list[str]]] = []
    for rule in rules:
        kind, value = rule.get("rule_type"), rule.get("value")
        error: dict[str, list[str]] = {}
        if "rule_type" not in rule:
            error["rule_type"] = ["This field is required."]
        elif type(kind) is not int or not 0 <= kind <= 50:
            error["rule_type"] = [f'"{kind}" is not a valid choice.']
        if value is not None and not isinstance(value, str):
            error["value"] = ["Not a valid string."]
        elif value is not None and len(value) > 255:
            error["value"] = ["Ensure this field has no more than 255 characters."]
        errors.append(error)
    if any(errors):
        raise UpstreamError(400, {"filter_rules": errors})
    return [(rule["rule_type"], rule.get("value")) for rule in rules]


# `show_*` is required up to 2.20 and optional from 3.0 on; the fake is the stricter one.
_REQUIRED = ("name", "show_on_dashboard", "show_in_sidebar", "filter_rules")
_SAVED_VIEW_FIELDS = (
    "name", "show_on_dashboard", "show_in_sidebar", "sort_field", "sort_reverse", "owner",
)  # fmt: skip


def _saved_view_values(
    store: Store, body: dict[str, Any], *, owner: int | None, own_id: int | None = None
) -> dict[str, Any]:
    """The checked fields of a request. Fields the real server does not know are ignored there."""
    values = {name: body[name] for name in _SAVED_VIEW_FIELDS if name in body}
    if "name" in values:
        name = values["name"]
        if not isinstance(name, str) or not name.strip():
            raise UpstreamError(400, {"name": ["This field may not be blank."]})
        if len(name) > 128:
            message = "Ensure this field has no more than 128 characters."
            raise UpstreamError(400, {"name": [message]})
        if any(
            (view.owner, view.name) == (values.get("owner", owner), name) and view.id != own_id
            for view in store.saved_views.values()
        ):
            message = "Object violates owner / name unique constraint"
            raise UpstreamError(400, {"error": [message]})
    if "filter_rules" in body:
        values["rules"] = _check_filter_rules(body["filter_rules"])
    return values


def _add_saved_view_routes(app: FastAPI) -> None:
    path = "/api/saved_views/"

    def visible(store: Store, user: User) -> list[SavedView]:
        """Own, shared and ownerless views, as from 3.0 on. Before, only the own ones are listed."""
        views = [
            view
            for view in store.saved_views.values()
            if _may_change(view, user) or user.id in view.viewers
        ]
        return sorted(views, key=lambda view: view.name)

    def find(store: Store, view_id: int, user: User, *, to_change: bool = False) -> SavedView:
        view = next((view for view in visible(store, user) if view.id == view_id), None)
        if view is None:
            raise UpstreamError(404, {"detail": "No SavedView matches the given query."})
        if to_change and not _may_change(view, user):
            message = "You do not have permission to perform this action."
            raise UpstreamError(403, {"detail": message})
        return view

    @app.get(path)
    async def list_views(request: Request, store: StoreDep, user: UserDep) -> dict[str, Any]:
        _require(user, "view_savedview")
        views, envelope = _page(request, visible(store, user))
        return {**envelope, "results": [_saved_view_json(view, user) for view in views]}

    @app.get(path + "{view_id}/")
    async def get_view(view_id: int, store: StoreDep, user: UserDep) -> dict[str, Any]:
        _require(user, "view_savedview")
        return _saved_view_json(find(store, view_id, user), user)

    @app.post(path, status_code=201)
    async def create_view(request: Request, store: StoreDep, user: UserDep) -> dict[str, Any]:
        _require(user, "add_savedview")
        body = await request.json()
        if missing := [name for name in _REQUIRED if name not in body]:
            raise UpstreamError(400, {name: ["This field is required."] for name in missing})
        values = {"owner": user.id, **_saved_view_values(store, body, owner=user.id)}
        number = store.next_id("saved_views")
        defaults = {"sort_field": None, "sort_reverse": False}
        view = store.saved_views[number] = SavedView(id=number, **{**defaults, **values})
        return _saved_view_json(view, user)

    @app.patch(path + "{view_id}/")
    async def update_view(
        view_id: int, request: Request, store: StoreDep, user: UserDep
    ) -> dict[str, Any]:
        _require(user, "change_savedview")
        view = find(store, view_id, user, to_change=True)
        body = await request.json()
        for name, value in _saved_view_values(
            store, body, owner=view.owner, own_id=view.id
        ).items():
            setattr(view, name, value)
        return _saved_view_json(view, user)

    @app.delete(path + "{view_id}/", status_code=204)
    async def delete_view(view_id: int, store: StoreDep, user: UserDep) -> None:
        _require(user, "delete_savedview")
        del store.saved_views[find(store, view_id, user, to_change=True).id]
