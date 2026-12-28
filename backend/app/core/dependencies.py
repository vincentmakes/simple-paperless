"""FastAPI dependencies shared by the routes."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Path, Request

from app.config import Settings
from app.core.errors import not_authenticated
from app.core.session import Session, session_cookie_name
from app.schemas.common import MAX_ID
from app.services.paperless_client import PaperlessClient


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_session(request: Request) -> Session:
    cookie = request.cookies.get(session_cookie_name(request.app.state.settings))
    session = request.app.state.session_codec.decode(cookie) if cookie else None
    if session is None:
        raise not_authenticated()
    return session


def get_paperless(
    request: Request, session: Annotated[Session, Depends(get_session)]
) -> PaperlessClient:
    """Paperless-ngx with the signed-in user's own token. There is no other way to get a client,
    so a route that needs the server also needs a session."""
    return PaperlessClient(request.app.state.http, session.token)


SettingsDep = Annotated[Settings, Depends(get_settings)]
# Who is signed in. For a client of Paperless-ngx use `PaperlessDep`, never the token in here.
SessionDep = Annotated[Session, Depends(get_session)]
PaperlessDep = Annotated[PaperlessClient, Depends(get_paperless)]
PathId = Annotated[int, Path(ge=1, le=MAX_ID)]
