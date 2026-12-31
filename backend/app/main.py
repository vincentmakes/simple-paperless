"""The application factory: ``uvicorn --factory app.main:create_app``."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI

from app.api.v1.router import api_router
from app.config import APP_VERSION, Settings, load_settings
from app.core.connection import ConnectionMiddleware
from app.core.errors import install_error_handlers, not_found
from app.core.rate_limit import create_limiter
from app.core.security import DOCS_PATH, BodyLimitMiddleware, SecurityHeadersMiddleware
from app.core.session import SessionCodec
from app.core.sso_state import SsoStateCodec
from app.services.file_slots import FileSlots
from app.services.oidc import create_idp_client
from app.services.paperless_client import create_http_client
from app.services.sso_lookup import SsoProviderLookup
from app.static import mount_spa


def create_app(
    settings: Settings | None = None, *, transport: httpx.AsyncBaseTransport | None = None
) -> FastAPI:
    """Build the gateway. ``transport`` replaces the network in tests."""
    settings = settings or load_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        async with (
            create_http_client(settings, transport) as http,
            create_idp_client(settings, transport) as idp_http,
        ):
            app.state.http = http
            app.state.idp_http = idp_http
            yield

    app = FastAPI(
        title="Simple Paperless",
        version=APP_VERSION,
        lifespan=lifespan,
        docs_url=DOCS_PATH if settings.is_development else None,
        openapi_url="/api/openapi.json" if settings.is_development else None,
        redoc_url=None,
        redirect_slashes=False,
    )
    app.state.settings = settings
    app.state.session_codec = SessionCodec(settings)
    app.state.sso_state_codec = SsoStateCodec(settings)
    app.state.sso_lookup = SsoProviderLookup(settings.sso_provider_id)
    app.state.limiter = create_limiter()
    app.state.file_slots = FileSlots(settings.paperless_timeout_seconds)

    install_error_handlers(app)
    # The one added last is the outermost.
    app.add_middleware(BodyLimitMiddleware, settings=settings)
    # Outside of the body limit, which wraps `receive`.
    app.add_middleware(ConnectionMiddleware)
    app.add_middleware(SecurityHeadersMiddleware, settings=settings)

    app.include_router(api_router)

    async def unknown_api_path() -> None:
        """Keeps unknown API paths out of the web client's catch-all route."""
        raise not_found("There is no such API route.")

    methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
    for path in ("/api", "/api/{path:path}"):
        app.add_api_route(path, unknown_api_path, methods=methods, include_in_schema=False)

    if settings.static_dir.is_dir():
        mount_spa(app, settings.static_dir)
    return app
