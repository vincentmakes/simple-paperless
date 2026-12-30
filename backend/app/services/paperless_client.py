"""The only module that talks to Paperless-ngx.

Every upstream path is written out here and relative to ``PAPERLESS_URL``; callers pass typed
ids and allow-listed parameters, never a path or a URL.
"""

from __future__ import annotations

import asyncio
import logging
import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from enum import StrEnum
from http.cookiejar import CookieJar, DefaultCookiePolicy
from typing import Any, BinaryIO, Generic, TypeVar
from uuid import UUID

import httpx

from app.config import Settings
from app.core.errors import ApiError, not_found, paperless_error
from app.schemas.documents import DocumentCounts, DocumentDetail, DocumentPage, Task
from app.schemas.metadata import Correspondent, DocumentType, StoragePath, Tag
from app.schemas.saved_views import SavedView, ViewDisplay, ViewFilters
from app.services import mappers
from app.services.upstream_errors import error_from, json_body
from app.services.view_displays import read_display, with_display
from app.services.view_rules import (
    DEFAULT_ORDERING,
    check_filters,
    read_rules,
    write_ordering,
    write_rules,
)

ItemT = TypeVar("ItemT", Tag, Correspondent, DocumentType, StoragePath, SavedView)
T = TypeVar("T")

logger = logging.getLogger(__name__)

API_VERSION = 9
# Connections to Paperless-ngx, for all users together. Files may take only a part of them
# (`MAX_FILE_STREAMS` in `file_slots.py`): a file holds its connection for as long as the browser
# takes, and the JSON calls of everybody else must always find one.
MAX_CONNECTIONS = 100
_MAX_IDLE_CONNECTIONS = 20
# The oldest Paperless-ngx this app works with; anything older is refused at sign-in.
MIN_SERVER_VERSION = (3, 5)
_ACCEPT_JSON = f"application/json; version={API_VERSION}"

# What a grid row needs. `content` (the full text) is by far the largest field and stays out.
_ROW_FIELDS = (
    "id,title,correspondent,document_type,storage_path,tags,created,added,modified,"
    "archive_serial_number,original_file_name,archived_file_name,page_count,mime_type,"
    "versions,owner,user_can_change"
)
_LIST_PAGE_SIZE = 1000
_MAX_LIST_PAGES = 1000


@dataclass(frozen=True, slots=True)
class Collection(Generic[ItemT]):
    """One kind of metadata. Paperless-ngx exposes all of them in the same way."""

    path: str
    mapper: Callable[[Mapping[str, Any]], ItemT]
    list_params: Mapping[str, str] = field(default_factory=dict)
    # Otherwise the list keeps the order of the server.
    sort_by_name: bool = True


TAGS = Collection("tags", mappers.tag)
# The last correspondence is computed only on request.
CORRESPONDENTS = Collection(
    "correspondents", mappers.correspondent, {"last_correspondence": "true"}
)
DOCUMENT_TYPES = Collection("document_types", mappers.document_type)
# Never with `full_perms`, not even `false`: servers of the 2.16 line take any value for true and
# then leave out `user_can_change`.
STORAGE_PATHS = Collection("storage_paths", mappers.storage_path)
SAVED_VIEWS = Collection("saved_views", mappers.saved_view, sort_by_name=False)


class FileVariant(StrEnum):
    THUMB = "thumb"
    PREVIEW = "preview"
    DOWNLOAD = "download"


@dataclass(frozen=True, slots=True)
class UiSettings:
    """Who the token belongs to, and what the server says about itself."""

    user: dict[str, Any]
    permissions: list[str]
    version: str | None


def create_http_client(
    settings: Settings, transport: httpx.AsyncBaseTransport | None = None
) -> httpx.AsyncClient:
    """The one connection pool, shared by all users.

    Shared means it must not remember anything about a user: the cookie jar refuses every
    cookie, or one user's Paperless-ngx session cookie would be sent with the next user's
    request. ``trust_env`` is off so that a proxy variable meant for something else cannot
    redirect tokens.
    """
    return httpx.AsyncClient(
        base_url=settings.paperless_url,
        timeout=settings.paperless_timeout_seconds,
        follow_redirects=False,
        verify=settings.tls_verify(),
        limits=httpx.Limits(
            max_connections=MAX_CONNECTIONS, max_keepalive_connections=_MAX_IDLE_CONNECTIONS
        ),
        trust_env=False,
        cookies=CookieJar(policy=DefaultCookiePolicy(allowed_domains=[])),
        headers={"User-Agent": "simple-paperless"},
        transport=transport,
    )


async def obtain_token(
    http: httpx.AsyncClient, username: str, password: str, code: str | None
) -> str:
    """Exchange credentials for the user's API token."""
    body = {"username": username, "password": password}
    if code:
        body["code"] = code
    request = http.build_request("POST", "/api/token/", json=body, headers={"Accept": _ACCEPT_JSON})
    response = await _send(http, request)
    if response.status_code == 400:
        reasons = str(json_body(response)).lower()
        if "mfa code" in reasons:
            raise ApiError(401, "mfa_required", "A valid one-time code is required.")
        raise ApiError(401, "invalid_credentials", "Wrong username or password.")
    if response.status_code in (401, 403):
        raise ApiError(401, "invalid_credentials", "Wrong username or password.")
    if response.status_code == 404:
        raise paperless_error("No Paperless-ngx server answers at PAPERLESS_URL.")
    answer = _json(_checked(response))
    token = answer.get("token") if isinstance(answer, dict) else None
    if not isinstance(token, str) or not token:
        raise paperless_error("Paperless-ngx did not return a token.")
    return token


class PaperlessClient:
    """Paperless-ngx as one user sees it. Answers come back as the gateway's own models."""

    def __init__(self, http: httpx.AsyncClient, token: str) -> None:
        self._http = http
        self._auth = {"Authorization": f"Token {token}"}

    async def ui_settings(self) -> UiSettings:
        try:
            response = await self._request_ui_settings("GET")
        except ApiError as exc:
            if exc.code == "permission_denied":
                # Paperless-ngx's own web client cannot start without this permission either.
                raise ApiError(
                    403,
                    "permission_denied",
                    "Your Paperless-ngx account needs the permission to view UI settings.",
                ) from None
            raise
        body = _json(response)
        if not isinstance(body, dict) or not isinstance(body.get("user"), dict):
            raise paperless_error("Paperless-ngx did not say who is signed in.")
        version = (body.get("settings") or {}).get("version") or response.headers.get("x-version")
        _check_version(version)
        return UiSettings(body["user"], body.get("permissions") or [], version)

    async def _request_ui_settings(self, method: str, **kwargs: Any) -> httpx.Response:
        """Every server has this address, so a 404 is not about anything the user asked for."""
        try:
            return await self._request(method, "/api/ui_settings/", **kwargs)
        except ApiError as exc:
            if exc.code == "not_found":
                raise paperless_error("No Paperless-ngx server answers at PAPERLESS_URL.") from None
            raise

    async def _stored_settings(self) -> dict[str, Any]:
        """The user's own settings, of all clients. Raises unless they were read as an object: what
        is built from this is written back, and in place of an error it would erase them."""
        body = _json(await self._request_ui_settings("GET"))
        stored = body.get("settings") if isinstance(body, dict) else None
        if not isinstance(stored, dict):
            raise paperless_error("Paperless-ngx sent settings the gateway cannot read.")
        return stored

    # ── Documents ────────────────────────────────────────────────────────────

    async def list_documents(
        self, filters: dict[str, str], *, page: int, page_size: int
    ) -> DocumentPage:
        """One page of documents. ``filters`` has upstream names, built from validated input."""
        params = {**filters, "page": page, "page_size": page_size, "fields": _ROW_FIELDS}
        body = _json(await self._request("GET", "/api/documents/", params=params))
        return _mapped(
            lambda raw: DocumentPage(
                count=raw["count"],
                page=page,
                page_size=page_size,
                has_next=bool(raw["next"]),
                results=[mappers.document_row(row) for row in raw["results"]],
            ),
            body,
        )

    async def count_documents(self) -> DocumentCounts:
        """Documents per tag, correspondent, document type and storage path, over all of them.

        Not from `document_count` of those lists: it counts every row, old versions of a document
        included, which the documents list never shows. The "selection data" beside that list counts
        what the list has. It is about all matches, so the page may be as small as it gets.
        """
        params = {"page_size": 1, "fields": "id", "include_selection_data": "true"}
        body = _json(await self._request("GET", "/api/documents/", params=params))
        return _mapped(lambda raw: mappers.document_counts(raw["selection_data"]), body)

    async def get_document(self, document_id: int) -> DocumentDetail:
        response = await self._request("GET", f"/api/documents/{document_id:d}/")
        return _mapped(mappers.document_detail, _json(response))

    async def update_document(self, document_id: int, changes: dict[str, Any]) -> DocumentDetail:
        response = await self._request("PATCH", f"/api/documents/{document_id:d}/", json=changes)
        return _mapped(mappers.document_detail, _json(response))

    async def delete_document(self, document_id: int) -> None:
        await self._request("DELETE", f"/api/documents/{document_id:d}/")

    async def bulk_edit(
        self, documents: list[int], method: str, parameters: dict[str, Any]
    ) -> UUID | None:
        """Change many documents at once.

        Up to 3.4, Paperless-ngx has applied the change when it answers. From 3.5 on it queues
        every bulk edit and answers with the id of the task.
        """
        body = {"documents": documents, "method": method, "parameters": parameters}
        response = await self._request("POST", "/api/documents/bulk_edit/", json=body)
        return _queued_task(response)

    async def rotate_document(self, document_id: int, degrees: int) -> UUID | None:
        """Turn all pages of a PDF clockwise.

        The task that is returned only starts the work: it queues another one, which stores the
        turned file as a new version of the document. Of anything but a PDF, Paperless-ngx makes
        no new version and says nothing.
        """
        body = {"documents": [document_id], "degrees": degrees}
        response = await self._request("POST", "/api/documents/rotate/", json=body)
        return _queued_task(response)

    async def open_file(
        self,
        document_id: int,
        variant: FileVariant,
        *,
        original: bool = False,
        headers: dict[str, str] | None = None,
    ) -> httpx.Response:
        """Start a file download. The caller must close the returned response.

        Success also means 304 (not modified) and 416 (range not satisfiable): both are answers
        to a conditional header the browser sent, not failures.
        """
        request = self._http.build_request(
            "GET",
            f"/api/documents/{document_id:d}/{variant}/",
            params={"original": "true"} if original else None,
            # `identity`: ranges and lengths must refer to the bytes the browser will get.
            headers={
                **(headers or {}),
                **self._auth,
                "Accept": "*/*",
                "Accept-Encoding": "identity",
            },
        )
        response = await _send(self._http, request, stream=True)
        if response.is_success or response.status_code in (304, 416):
            return response
        try:
            await response.aread()
        except httpx.RequestError as exc:
            raise _unreachable(exc) from exc
        finally:
            await response.aclose()
        raise error_from(response)

    # ── Upload ───────────────────────────────────────────────────────────────

    async def upload_document(
        self, file_name: str, file: BinaryIO, metadata: dict[str, str | list[str]]
    ) -> UUID:
        """Hand a file to the consumer. Returns the id of the task that processes it."""
        response = await self._request(
            "POST",
            "/api/documents/post_document/",
            data=metadata,
            # Paperless-ngx looks at the content itself; the browser's guess is not passed on.
            files={"document": (file_name, file, "application/octet-stream")},
        )
        return _task_id(_json(response))

    async def get_task(self, task_id: UUID) -> Task:
        body = _json(await self._request("GET", "/api/tasks/", params={"task_id": str(task_id)}))
        # A bare list up to API version 9, a page object from 10 on.
        tasks = body.get("results") if isinstance(body, dict) else body
        if not tasks:
            raise not_found("Paperless-ngx does not know this task (yet).")
        return _mapped(lambda raw: mappers.task(raw[0]), tasks)

    # ── Tags, correspondents, document types, storage paths, saved views ─────

    async def list_items(self, collection: Collection[ItemT]) -> list[ItemT]:
        """The whole collection, page by page.

        ``next`` only tells whether there is another page. Its URL is never fetched: the
        upstream server builds it from a host name that need not be ``PAPERLESS_URL``.
        """
        items: list[ItemT] = []
        for page in range(1, _MAX_LIST_PAGES + 1):
            params = {**collection.list_params, "page": page, "page_size": _LIST_PAGE_SIZE}
            response = await self._request("GET", f"/api/{collection.path}/", params=params)
            results, has_next = _mapped(
                lambda raw: ([collection.mapper(item) for item in raw["results"]], raw.get("next")),
                _json(response),
            )
            items += results
            if not has_next:
                break
        if not collection.sort_by_name:
            return items
        return sorted(items, key=lambda item: (item.name.casefold(), item.id))

    async def create_item(self, collection: Collection[ItemT], values: dict[str, Any]) -> ItemT:
        response = await self._request("POST", f"/api/{collection.path}/", json=values)
        return _mapped(collection.mapper, _json(response))

    async def update_item(
        self, collection: Collection[ItemT], item_id: int, values: dict[str, Any]
    ) -> ItemT:
        response = await self._request("PATCH", f"/api/{collection.path}/{item_id:d}/", json=values)
        return _mapped(collection.mapper, _json(response))

    async def delete_item(self, collection: Collection[Any], item_id: int) -> None:
        await self._request("DELETE", f"/api/{collection.path}/{item_id:d}/")

    async def list_saved_views(self) -> list[SavedView]:
        """The views, each with the look this user gave it. Without the looks if those cannot be
        read: they are no reason to have no views."""
        reading = asyncio.create_task(self._settings_if_readable())
        try:
            views = await self.list_items(SAVED_VIEWS)
            stored = await reading
        finally:
            reading.cancel()
        for view in views:
            if display := read_display(stored, view.id):
                view.display = display
        return views

    async def _settings_if_readable(self) -> dict[str, Any]:
        """For reading only. Never write what is built from this: see ``_stored_settings``."""
        try:
            return await self._stored_settings()
        except ApiError:
            return {}

    async def store_view_display(self, view_id: int, display: ViewDisplay) -> ViewDisplay:
        """Keep how a view looks in the user's settings.

        Paperless-ngx has no way to change one setting: it replaces them all with what is sent. So
        they are read immediately before, and go back with nothing changed but our own key. If they
        cannot be read, nothing is written.
        """
        ids = [view.id for view in await self.list_items(SAVED_VIEWS)]
        if view_id not in ids:
            raise not_found()
        settings = with_display(await self._stored_settings(), view_id, display, ids)
        await self._request_ui_settings("POST", json={"settings": settings})
        return display

    async def create_saved_view(
        self, name: str, filters: ViewFilters, ordering: str | None
    ) -> SavedView:
        """A private view of the user. No ``owner``: sent as null, it makes a view for everybody."""
        check_filters(filters)
        values = {
            "name": name,
            # Required by servers of the 2.x line. Both belong to Paperless-ngx's own interface.
            "show_on_dashboard": False,
            "show_in_sidebar": False,
            # Always an order: without one, the web interface of Paperless-ngx trips over its own
            # error handling when a request of the view fails, and shows no message.
            **write_ordering(ordering or DEFAULT_ORDERING),
            "filter_rules": write_rules(filters, inbox_tags=await self._inbox_tags(filters)),
        }
        return await self.create_item(SAVED_VIEWS, values)

    async def update_saved_view(
        self, view_id: int, *, name: str | None, filters: ViewFilters | None, ordering: str | None
    ) -> SavedView:
        """Change what is not ``None``.

        Paperless-ngx replaces all rules of a view at once. Those that have no counterpart here are
        therefore read first and sent back with the new ones.
        """
        values: dict[str, Any] = {}
        if name is not None:
            values["name"] = name
        if ordering is not None:
            values |= write_ordering(ordering)
        if filters is not None:
            check_filters(filters)
            response = await self._request("GET", f"/api/{SAVED_VIEWS.path}/{view_id:d}/")
            current = _mapped(lambda raw: read_rules(raw["filter_rules"]), _json(response))
            values["filter_rules"] = write_rules(
                filters, carried=current.carried, inbox_tags=await self._inbox_tags(filters)
            )
        return await self.update_item(SAVED_VIEWS, view_id, values)

    async def _inbox_tags(self, filters: ViewFilters) -> list[int]:
        """The inbox tags, when the filters need them."""
        if not filters.inbox:
            return []
        return [tag.id for tag in await self.list_items(TAGS) if tag.is_inbox_tag]

    async def _request(self, method: str, path: str, **kwargs: Any) -> httpx.Response:
        request = self._http.build_request(
            method, path, headers={**self._auth, "Accept": _ACCEPT_JSON}, **kwargs
        )
        return _checked(await _send(self._http, request))


async def _send(
    http: httpx.AsyncClient, request: httpx.Request, *, stream: bool = False
) -> httpx.Response:
    try:
        return await http.send(request, stream=stream)
    except httpx.RequestError as exc:
        raise _unreachable(exc) from exc


def _check_version(version: Any) -> None:
    """Refuse a server that says it is too old.

    One that does not say, or not in a way that can be read, is let through: a proxy may hide
    it, and nobody is to be locked out for that.
    """
    found = re.match(r"v?(\d+)\.(\d+)[\d.]*", version) if isinstance(version, str) else None
    if found is None or (int(found[1]), int(found[2])) >= MIN_SERVER_VERSION:
        return
    required, actual = ".".join(map(str, MIN_SERVER_VERSION)), found[0].lstrip("v").rstrip(".")
    raise ApiError(
        502,
        "paperless_too_old",
        f"This app needs Paperless-ngx {required} or later. This server has version {actual}.",
        params={"required": required, "version": actual},
    )


def _unreachable(exc: httpx.RequestError) -> ApiError:
    logger.warning("Paperless-ngx did not answer: %s", type(exc).__name__)
    return ApiError(502, "paperless_unreachable", "The Paperless-ngx server did not answer.")


def _checked(response: httpx.Response) -> httpx.Response:
    if response.is_success:
        return response
    if response.status_code >= 500:
        logger.warning(
            "Paperless-ngx answered %s %s with HTTP %s",
            response.request.method,
            response.request.url.path,
            response.status_code,
        )
    raise error_from(response)


def _json(response: httpx.Response) -> Any:
    body = json_body(response)
    if body is None:
        raise paperless_error("Paperless-ngx did not answer with JSON. Check PAPERLESS_URL.")
    return body


def _queued_task(response: httpx.Response) -> UUID | None:
    """The task of a change that was accepted.

    A success without a readable task id is still a success: calling it a failure would invite a
    second attempt at a change that is made.
    """
    answer = json_body(response)
    task_id = answer.get("task_id") if isinstance(answer, dict) else None
    return None if task_id is None else _task_id(task_id)


def _task_id(value: Any) -> UUID:
    try:
        return UUID(value)
    except (ValueError, TypeError, AttributeError):
        raise paperless_error("Paperless-ngx did not return a task id.") from None


def _mapped(mapper: Callable[[Any], T], raw: Any) -> T:
    """Apply a mapper; an answer it cannot read is the server's error, not a crash of ours."""
    try:
        return mapper(raw)
    except (KeyError, IndexError, TypeError, ValueError, AttributeError) as exc:
        logger.warning("Paperless-ngx sent an answer of an unknown shape: %s", type(exc).__name__)
        raise paperless_error("Paperless-ngx sent an answer the gateway cannot read.") from None
