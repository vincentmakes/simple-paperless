"""Tags, correspondents and document types."""

from __future__ import annotations

import datetime as dt
from typing import Annotated, Generic, TypeVar

from pydantic import BaseModel, StringConstraints

from app.schemas.common import Name, RequestModel

Color = Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")]


class Tag(BaseModel):
    id: int
    name: str
    color: str
    text_color: str
    is_inbox_tag: bool
    document_count: int
    user_can_change: bool


class Correspondent(BaseModel):
    id: int
    name: str
    document_count: int
    last_correspondence: dt.date | None
    user_can_change: bool


class DocumentType(BaseModel):
    id: int
    name: str
    document_count: int
    user_can_change: bool


Item = TypeVar("Item", Tag, Correspondent, DocumentType)


class ItemList(BaseModel, Generic[Item]):
    results: list[Item]


# In the patch models a `None` default stands for "not sent"; an explicit `null` is refused.


class TagCreate(RequestModel):
    name: Name
    color: Color = None  # type: ignore[assignment]
    is_inbox_tag: bool = False


class TagPatch(RequestModel):
    name: Name = None  # type: ignore[assignment]
    color: Color = None  # type: ignore[assignment]
    is_inbox_tag: bool = None  # type: ignore[assignment]


class NameCreate(RequestModel):
    name: Name


class NamePatch(RequestModel):
    name: Name = None  # type: ignore[assignment]
