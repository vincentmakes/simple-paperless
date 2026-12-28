"""Passes document files from Paperless-ngx to the browser.

A document is whatever somebody once uploaded, and it is served from the origin that holds the
session. So the browser is only allowed to display types that cannot run script, and everything
else is a download, whatever Paperless-ngx says about it.
"""

from __future__ import annotations

import logging
import re
import unicodedata
from collections.abc import AsyncIterator, Callable
from typing import Literal
from urllib.parse import quote, unquote

import anyio
import httpx
from starlette.responses import StreamingResponse
from starlette.types import Message, Receive, Scope, Send

from app.core.connection import drop_connection, notice_slow_reading

logger = logging.getLogger(__name__)

Disposition = Literal["inline", "attachment"]

# `image/svg+xml` is missing on purpose: an SVG is a document that can contain script.
_INLINE_EXTENSIONS = {
    "application/pdf": ".pdf",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "image/tiff": ".tiff",
    "image/bmp": ".bmp",
}
_REQUEST_HEADERS = ("range", "if-range", "if-none-match")
_RESPONSE_HEADERS = ("content-range", "accept-ranges", "etag")
_MAX_FILE_NAME_LENGTH = 150
# How long a browser may take nothing of a file before it is dropped. Generous, because a phone can
# lose its connection for a while; it only has to end at some time.
STALL_SECONDS = 60


def conditional_headers(request_headers: httpx.Headers | dict[str, str]) -> dict[str, str]:
    """The request headers Paperless-ngx may see: ranges and cache validation, nothing else."""
    return {name: request_headers[name] for name in _REQUEST_HEADERS if name in request_headers}


def sanitize_file_name(name: str, fallback: str) -> str:
    """A name that is safe in a header, in a multipart field and on any file system."""
    # Unicode category "C": control characters, and the bidi marks that can disguise "exe.pdf".
    name = "".join(char for char in name if unicodedata.category(char)[0] != "C")
    name = re.sub(r'[/\\:*?"<>|]', "_", name).strip(" .")
    if len(name) > _MAX_FILE_NAME_LENGTH:
        stem, dot, extension = name.rpartition(".")
        if dot and len(extension) <= 10:
            name = f"{stem[: _MAX_FILE_NAME_LENGTH - len(extension) - 1]}.{extension}"
        else:
            name = name[:_MAX_FILE_NAME_LENGTH]
    return name or fallback


def content_disposition(disposition: Disposition, file_name: str) -> str:
    """RFC 6266: a plain ASCII name for old clients, the real one in RFC 5987 encoding."""
    ascii_name = unicodedata.normalize("NFKD", file_name).encode("ascii", "ignore").decode()
    ascii_name = re.sub(r'["\\%;]', "_", ascii_name).strip(" .") or "document"
    encoded = quote(file_name, safe="")
    return f"{disposition}; filename=\"{ascii_name}\"; filename*=UTF-8''{encoded}"


def upstream_file_name(header: str) -> str:
    """The file name in an upstream ``Content-Disposition``, unsanitised, or ``""``."""
    if match := re.search(r"filename\*\s*=\s*[\w-]+'[^']*'([^;\s]+)", header, re.IGNORECASE):
        return unquote(match[1], errors="replace")
    if match := re.search(r'filename\s*=\s*"((?:[^"\\]|\\.)*)"', header, re.IGNORECASE):
        return re.sub(r"\\(.)", r"\1", match[1])
    if match := re.search(r"filename\s*=\s*([^;\s]+)", header, re.IGNORECASE):
        return match[1]
    return ""


class ProxiedFileResponse(StreamingResponse):
    """Streams an open upstream response and always closes it.

    The close belongs here rather than in the body iterator: when the browser goes away, or
    before the first byte is read, nothing would run the iterator's clean-up, and the upstream
    connection would stay checked out of the pool. ``release`` is called at the same point; it
    gives back the slot this file has (``file_slots.py``).

    A browser that stays but stops reading never ends the response by itself: the server's
    ``send`` waits for it without a limit. It is dropped after ``STALL_SECONDS``.
    """

    def __init__(
        self,
        upstream: httpx.Response,
        *,
        disposition: Disposition,
        fallback_name: str,
        max_age: int,
        release: Callable[[], None] | None = None,
    ) -> None:
        self._upstream = upstream
        self._release = release
        media_type = upstream.headers.get("content-type", "").split(";")[0].strip().lower()
        extension = _INLINE_EXTENSIONS.get(media_type, "")
        if not extension:
            media_type, disposition = "application/octet-stream", "attachment"

        headers = {
            # `Vary`: on a shared computer the next user must not be served from this cache.
            "Cache-Control": f"private, max-age={max_age}",
            "Vary": "Cookie",
            "Content-Security-Policy": "sandbox",
            "X-Content-Type-Options": "nosniff",
        }
        for name in _RESPONSE_HEADERS:
            if name in upstream.headers:
                headers[name] = upstream.headers[name]

        has_file = upstream.status_code in (200, 206)
        if has_file:
            name = sanitize_file_name(
                upstream_file_name(upstream.headers.get("content-disposition", "")),
                fallback=f"{fallback_name}{extension}",
            )
            headers["Content-Disposition"] = content_disposition(disposition, name)
            # A length of encoded bytes would be wrong: the body is decoded on the way through.
            if "content-encoding" not in upstream.headers and "content-length" in upstream.headers:
                headers["Content-Length"] = upstream.headers["content-length"]
        super().__init__(
            self._body() if has_file else _no_body(),
            status_code=upstream.status_code,
            headers=headers,
            media_type=media_type if has_file else None,
        )

    async def _body(self) -> AsyncIterator[bytes]:
        async for chunk in self._upstream.aiter_bytes():
            yield chunk

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        # Cancelled, not ended by an exception: that would have to pass through Starlette, which
        # wraps it in different ways depending on the server's ASGI version.
        transfer = anyio.CancelScope()

        async def send_or_give_up(message: Message) -> None:
            with anyio.move_on_after(STALL_SECONDS) as limit:
                await send(message)
            if limit.cancelled_caught:
                transfer.cancel()
                await anyio.sleep_forever()  # Ends at once, by the cancellation.

        try:
            notice_slow_reading(scope)
            with transfer:
                await super().__call__(scope, receive, send_or_give_up)
            if transfer.cancel_called:
                logger.warning(
                    "A browser took nothing of a file for %s seconds and was dropped.",
                    STALL_SECONDS,
                )
                await drop_connection(scope)
        finally:
            try:
                # Shielded: after a disconnect this task is being cancelled.
                with anyio.CancelScope(shield=True):
                    await self._upstream.aclose()
            finally:
                if self._release is not None:
                    self._release()


async def _no_body() -> AsyncIterator[bytes]:
    return
    yield b""
