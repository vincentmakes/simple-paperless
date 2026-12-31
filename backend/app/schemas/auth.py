"""Sign-in and the data the client needs before it can draw anything."""

from __future__ import annotations

from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from app.schemas.common import RequestModel

# The pattern keeps line breaks and other header syntax out of `Authorization`.
API_TOKEN_PATTERN = r"^[A-Za-z0-9._~+/=-]+$"
MAX_API_TOKEN_LENGTH = 512


class PasswordLogin(RequestModel):
    username: str = Field(min_length=1, max_length=150)
    password: str = Field(min_length=1, max_length=4096, repr=False)
    code: str | None = Field(default=None, max_length=32, repr=False)


class TokenLogin(RequestModel):
    token: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, max_length=MAX_API_TOKEN_LENGTH, pattern=API_TOKEN_PATTERN
        ),
    ] = Field(repr=False)


class SsoProviderInfo(BaseModel):
    name: str


class SsoInfo(BaseModel):
    # None: single sign-on is off, or cannot be offered now.
    provider: SsoProviderInfo | None


class SsoStartRequest(RequestModel):
    # Where to go after the sign-in. One that cannot be used is left out, not refused.
    next: str | None = None


class SsoStart(BaseModel):
    url: str


class User(BaseModel):
    id: int
    username: str
    display_name: str
    is_superuser: bool


class PaperlessInfo(BaseModel):
    url: str
    host: str
    version: str | None


class Limits(BaseModel):
    max_upload_mb: int
    max_documents: int


class Bootstrap(BaseModel):
    version: str
    user: User
    permissions: list[str]
    paperless: PaperlessInfo
    limits: Limits
    # The tag that asks an AI tool to analyse a document again, by name; empty when there is none.
    rescan_tag: str
    # The saved view to open the app with, by id. It may be gone; the list of views tells.
    default_view: int | None
