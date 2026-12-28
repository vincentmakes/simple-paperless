"""Tags, correspondents, document types and storage paths."""

from __future__ import annotations

import datetime as dt
from typing import Annotated, Generic, TypeVar

from pydantic import BaseModel, StringConstraints

from app.schemas.common import Id, Name, RequestModel
from app.schemas.saved_views import SavedView

Color = Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")]
# A template of Paperless-ngx, which alone knows whether it is valid. It has no limit there.
PathTemplate = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=4000, pattern=r"^[^\x00]*$"),
]


class Tag(BaseModel):
    id: int
    name: str
    color: str
    text_color: str
    is_inbox_tag: bool
    # May be the id of a tag that the list does not contain, when the user may not see it.
    parent: int | None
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


class StoragePath(BaseModel):
    id: int
    name: str
    path: str
    document_count: int
    user_can_change: bool


Item = TypeVar("Item", Tag, Correspondent, DocumentType, StoragePath, SavedView)


class ItemList(BaseModel, Generic[Item]):
    results: list[Item]


# In the patch models a `None` default stands for "not sent"; an explicit `null` is refused.


class TagCreate(RequestModel):
    name: Name
    color: Color = None  # type: ignore[assignment]
    is_inbox_tag: bool = False
    parent: Id | None = None


class TagPatch(RequestModel):
    name: Name = None  # type: ignore[assignment]
    color: Color = None  # type: ignore[assignment]
    is_inbox_tag: bool = None  # type: ignore[assignment]
    # The exception: `null` is a value here and makes it a tag without a parent.
    parent: Id | None = None


class NameCreate(RequestModel):
    name: Name


class NamePatch(RequestModel):
    name: Name = None  # type: ignore[assignment]


class StoragePathCreate(RequestModel):
    name: Name
    path: PathTemplate


class StoragePathPatch(RequestModel):
    name: Name = None  # type: ignore[assignment]
    path: PathTemplate = None  # type: ignore[assignment]
