"""Saved views: a name, the filters of the document list and an order."""

from __future__ import annotations

import datetime as dt
from typing import Annotated

from pydantic import AfterValidator, BaseModel, Field, StringConstraints

from app.schemas.common import (
    MAX_ID_LIST_LENGTH,
    MAX_QUERY_LENGTH,
    Id,
    Name,
    Ordering,
    RequestModel,
)


def _distinct_ids(ids: list[int]) -> list[int]:
    """Without repetitions, and no longer than ``GET /documents`` accepts as a parameter."""
    ids = list(dict.fromkeys(ids))
    if len(",".join(map(str, ids))) > MAX_ID_LIST_LENGTH:
        raise ValueError("too many ids")
    return ids


Ids = Annotated[list[Id], AfterValidator(_distinct_ids)]
Query = Annotated[str, StringConstraints(strip_whitespace=True, max_length=MAX_QUERY_LENGTH)]


class ViewFilters(RequestModel):
    """The filters of ``GET /documents``, under the same names, for requests and responses.

    A `None` default stands for "not set" and an explicit `null` is refused. An empty list, an
    empty text and `false` mean "not set" as well. A response contains only what is set.
    """

    query: Query = None  # type: ignore[assignment]
    tags_all: Ids = None  # type: ignore[assignment]
    tags_any: Ids = None  # type: ignore[assignment]
    tags_none: Ids = None  # type: ignore[assignment]
    untagged: bool = None  # type: ignore[assignment]
    correspondents: Ids = None  # type: ignore[assignment]
    document_types: Ids = None  # type: ignore[assignment]
    storage_paths: Ids = None  # type: ignore[assignment]
    no_correspondent: bool = None  # type: ignore[assignment]
    no_document_type: bool = None  # type: ignore[assignment]
    no_storage_path: bool = None  # type: ignore[assignment]
    created_from: dt.date = None  # type: ignore[assignment]
    created_to: dt.date = None  # type: ignore[assignment]
    added_from: dt.date = None  # type: ignore[assignment]
    added_to: dt.date = None  # type: ignore[assignment]
    inbox: bool = None  # type: ignore[assignment]


class SavedView(BaseModel):
    id: int
    name: str
    filters: ViewFilters
    ordering: str | None = Field(description="Null when the view sorts in a way not offered here.")
    unsupported: int = Field(description="Rules of the view that have no counterpart here.")
    owner: int | None
    user_can_change: bool


class SavedViewCreate(RequestModel):
    name: Name
    filters: ViewFilters
    ordering: Ordering | None = None


class SavedViewPatch(RequestModel):
    """What is not sent stays. ``ordering: null`` counts as not sent."""

    name: Name = None  # type: ignore[assignment]
    filters: ViewFilters = None  # type: ignore[assignment]
    ordering: Ordering | None = None
