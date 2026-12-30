"""Serves the built web client: real files as they are, every other path as ``index.html``."""

from __future__ import annotations

import mimetypes
from pathlib import Path

from fastapi import FastAPI
from starlette.responses import FileResponse

from app.core.errors import not_found

# The type table comes from the operating system, and a slim image has none. With `nosniff` a
# browser refuses a module script that has the wrong type.
for _type, _extension in (
    ("text/javascript", ".js"),
    ("text/javascript", ".mjs"),
    ("text/css", ".css"),
    ("application/manifest+json", ".webmanifest"),
    ("image/svg+xml", ".svg"),
    ("image/webp", ".webp"),
    ("font/woff2", ".woff2"),
):
    mimetypes.add_type(_type, _extension)

_IMMUTABLE = "public, max-age=31536000, immutable"
_REVALIDATE = "no-cache"
_NO_COPY = "no-store"
_SHORT = "public, max-age=3600"
# These keep their name across releases, so a cached copy would pin users to an old version.
_ENTRY_POINTS = frozenset({"index.html", "manifest.webmanifest"})
# A browser takes every change of the service worker for a new version. A cache in front that hands
# out an old copy now and then makes the client announce one without end, so none may keep a copy.
# Not for the page: `no-store` would cost it the browser's back/forward cache.
_SERVICE_WORKER = "sw.js"


def _find_file(root: Path, path: str) -> Path | None:
    """The file ``path`` names below ``root``; never one outside it, symbolic links included."""
    try:
        candidate = (root / path).resolve()
        if candidate.is_relative_to(root) and candidate.is_file():
            return candidate
    except (OSError, ValueError):  # over-long names, null bytes
        pass
    return None


def _cache_control(path: str) -> str:
    if path.startswith("assets/"):
        return _IMMUTABLE
    if path == _SERVICE_WORKER:
        return _NO_COPY
    return _REVALIDATE if path in _ENTRY_POINTS else _SHORT


def mount_spa(app: FastAPI, directory: Path) -> None:
    """Add the catch-all route. It must come last: it matches every path."""
    root = directory.resolve()

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    async def spa(path: str) -> FileResponse:
        if file := _find_file(root, path):
            relative = file.relative_to(root).as_posix()
            return FileResponse(file, headers={"Cache-Control": _cache_control(relative)})
        index = root / "index.html"
        # A missing asset belongs to a release that is gone. Answering with the HTML page would
        # make the browser parse it as a script instead of reporting the missing file.
        if path.startswith("assets/") or not index.is_file():
            raise not_found()
        return FileResponse(index, headers={"Cache-Control": _REVALIDATE})
