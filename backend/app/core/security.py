"""CSRF protection, response headers and request size limits."""

from __future__ import annotations

import logging
from urllib.parse import urlsplit

from fastapi import Request
from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.config import Settings
from app.core.errors import ApiError, error_response, file_too_large

logger = logging.getLogger(__name__)

API_PREFIX = "/api"
DOCS_PATH = "/api/docs"
UPLOAD_PATH = "/api/v1/documents/upload"

# ── CSRF ─────────────────────────────────────────────────────────────────────

CSRF_HEADER = "X-Requested-With"
CSRF_HEADER_VALUE = "SimplePaperless"
_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
_DEFAULT_PORTS = {"http": 80, "https": 443}


def _split_origin(value: str) -> tuple[str, str, int] | None:
    """``(scheme, host, port)`` with the default port filled in, or ``None``."""
    try:
        parts = urlsplit(value)
        port = parts.port
    except ValueError:
        return None
    if parts.scheme not in _DEFAULT_PORTS or not parts.hostname:
        return None
    return parts.scheme, parts.hostname, port or _DEFAULT_PORTS[parts.scheme]


def _is_own_origin(request: Request, origin: tuple[str, str, int]) -> bool:
    """Whether ``origin`` is the address this request was sent to.

    ``Host``, ``X-Forwarded-Host`` and ``X-Forwarded-Proto`` are believed from any peer. That is
    safe for this check and only for this check: CSRF is an attack through a victim's browser,
    and a page on another site cannot make a browser send a chosen ``Host`` or, without a CORS
    preflight that the gateway never answers, an ``X-Forwarded-*`` header. A client that can
    forge them is not a browser and has no victim's cookie to abuse.

    The https origin of the own host is accepted whatever the request looks like, because a
    TLS-terminating proxy may not send ``X-Forwarded-Proto``. Behind such a proxy the request
    looks like plain http, so the http origin of the same host is accepted as well; it is refused
    only when the request is known to be https. That is safe because this check is the second
    barrier: a page on the http origin cannot send the custom header, which ``csrf_protect`` asks
    for first, without a CORS preflight that is never answered.
    """

    def forwarded(name: str) -> str:
        return request.headers.get(name, "").split(",")[0].strip()

    scheme = forwarded("x-forwarded-proto") or request.url.scheme
    for host in (request.headers.get("host", ""), forwarded("x-forwarded-host")):
        if host and origin in (
            _split_origin(f"{scheme}://{host}"),
            _split_origin(f"https://{host}"),
        ):
            return True
    return False


async def csrf_protect(request: Request) -> None:
    """Dependency on the whole API router, so that no new route can forget it.

    A browser sends the custom header across origins only after a CORS preflight, which the
    gateway never answers. The ``Origin`` check is a second, independent barrier.
    """
    if request.method in _SAFE_METHODS:
        return
    if request.headers.get(CSRF_HEADER) != CSRF_HEADER_VALUE:
        raise ApiError(403, "csrf_failed", f"The {CSRF_HEADER} header is missing.")
    header = request.headers.get("origin")
    if header is None:
        return
    settings: Settings = request.app.state.settings
    origin = _split_origin(header)
    if origin is None or not (
        _is_own_origin(request, origin)
        or origin in {_split_origin(allowed) for allowed in settings.extra_origins}
    ):
        raise ApiError(403, "csrf_failed", "The request comes from another origin.")


def browser_origin(request: Request) -> str | None:
    """The address at which the browser has this app open, or ``None`` when it does not say.

    Only for a route of an unsafe method: there ``csrf_protect`` has found the ``Origin`` to be
    this app's own or in ``ALLOWED_ORIGINS``. It is put together anew from the parts that were
    compared, so that nothing else in the header gets any further.
    """
    origin = _split_origin(request.headers.get("origin", ""))
    if origin is None:
        return None
    scheme, host, port = origin
    if ":" in host:
        host = f"[{host}]"
    return f"{scheme}://{host}" + ("" if port == _DEFAULT_PORTS[scheme] else f":{port}")


# ── Response headers ─────────────────────────────────────────────────────────

# `data:` images are the icons in AG Grid's style sheet, and `unsafe-inline` styles are those that
# MUI and AG Grid inject. The end-to-end tests fail on any violation.
CONTENT_SECURITY_POLICY = (
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data:; font-src 'self'; connect-src 'self'; "
    "worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; "
    "frame-ancestors 'none'"
)
# FastAPI's API docs page loads Swagger UI from a CDN and starts it with an inline script.
# The page exists in development only.
_DOCS_CONTENT_SECURITY_POLICY = (
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
    "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: https:; "
    "frame-ancestors 'none'"
)
_SECURITY_HEADERS = {
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Permissions-Policy": (
        "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()"
    ),
    # A sibling subdomain is the same site, so `SameSite=Strict` sends the cookie with its requests.
    # A page there could load a thumbnail in an `<img>` to learn whether a document exists.
    "Cross-Origin-Resource-Policy": "same-origin",
}


class SecurityHeadersMiddleware:
    """Outermost layer: headers on every response, and a clean 500 for unhandled exceptions.

    Written as plain ASGI because Starlette's ``BaseHTTPMiddleware`` relays streamed bodies
    through a queue and hides client disconnects from them. Headers a route has set itself win.
    """

    def __init__(self, app: ASGIApp, settings: Settings) -> None:
        self._app = app
        self._development = settings.is_development
        self._headers = dict(_SECURITY_HEADERS)
        # Without the Secure flag people use plain http, and HSTS would lock them out.
        if settings.cookie_secure:
            self._headers["Strict-Transport-Security"] = "max-age=31536000"
            # A page that opened this app keeps no handle on its window. Over plain http browsers
            # ignore the header and report an error on every page.
            self._headers["Cross-Origin-Opener-Policy"] = "same-origin"

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self._app(scope, receive, send)
            return
        path: str = scope["path"]
        started = False

        async def send_with_headers(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
                headers = MutableHeaders(scope=message)
                if self._development and path == DOCS_PATH:
                    headers["Content-Security-Policy"] = _DOCS_CONTENT_SECURITY_POLICY
                for name, value in self._headers.items():
                    headers.setdefault(name, value)
                if path == API_PREFIX or path.startswith(f"{API_PREFIX}/"):
                    headers.setdefault("Cache-Control", "no-store")
            await send(message)

        try:
            await self._app(scope, receive, send_with_headers)
        except Exception:
            if started:
                raise
            logger.exception("Unhandled error in %s %s", scope["method"], path)
            response = error_response(500, "internal_error", "Something went wrong.")
            await response(scope, receive, send_with_headers)


# ── Request size ─────────────────────────────────────────────────────────────

MAX_JSON_BODY_BYTES = 1024 * 1024
# Multipart framing and the metadata fields that travel with an uploaded file.
_UPLOAD_OVERHEAD_BYTES = 1024 * 1024


class BodyLimitMiddleware:
    """Refuses request bodies that are too large before they are held in memory or on disk.

    ``Content-Length`` is checked first so a client learns early; the bytes are counted as well
    because the header is absent from a chunked request.
    """

    def __init__(self, app: ASGIApp, settings: Settings) -> None:
        self._app = app
        self._max_upload_mb = settings.max_upload_mb
        self._upload_limit = settings.max_upload_bytes + _UPLOAD_OVERHEAD_BYTES

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self._app(scope, receive, send)
            return
        if scope["path"] == UPLOAD_PATH:
            limit, error = self._upload_limit, file_too_large(self._max_upload_mb)
        else:
            limit = MAX_JSON_BODY_BYTES
            error = ApiError(413, "file_too_large", "The request body is too large.")

        declared = Headers(scope=scope).get("content-length", "")
        if declared.isdigit() and int(declared) > limit:
            response = error_response(error.status_code, error.code, error.message)
            await response(scope, receive, send)
            return

        received = 0

        async def counted_receive() -> Message:
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    raise error
            return message

        await self._app(scope, counted_receive, send)
