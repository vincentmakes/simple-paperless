"""Sign-in and the data the client needs before it can draw anything."""

from __future__ import annotations

from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from app.schemas.common import RequestModel


class PasswordLogin(RequestModel):
    username: str = Field(min_length=1, max_length=150)
    password: str = Field(min_length=1, max_length=4096, repr=False)
    code: str | None = Field(default=None, max_length=32, repr=False)


class TokenLogin(RequestModel):
    # The pattern keeps line breaks and other header syntax out of `Authorization`.
    token: Annotated[
        str,
        StringConstraints(strip_whitespace=True, max_length=512, pattern=r"^[A-Za-z0-9._~+/=-]+$"),
    ] = Field(repr=False)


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
