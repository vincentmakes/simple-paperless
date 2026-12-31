"""Saved views: a name, the filters of the document list and an order."""

from __future__ import annotations

import datetime as dt
from typing import Annotated

from pydantic import AfterValidator, BaseModel, Field, StrictBool, StringConstraints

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


# Names of columns and groupings. The gateway bounds their form and does not know them: the client
# checks what it reads, and a new column needs no change here.
IDENTIFIER = r"[a-z][a-z0-9_]{0,31}"
MAX_IDENTIFIERS = 40


def _no_repetition(names: list[str]) -> list[str]:
    if len(set(names)) != len(names):
        raise ValueError("an entry is there twice")
    return names


Identifier = Annotated[str, Field(pattern=f"^{IDENTIFIER}$")]
Identifiers = Annotated[
    list[Identifier], Field(max_length=MAX_IDENTIFIERS), AfterValidator(_no_repetition)
]


class ViewDisplay(RequestModel):
    """How the list looks while a view is open, for one user. Everything has to be said."""

    group_by: Identifier | None = Field(description="Null: not grouped.")
    storage_path_folders: StrictBool
    nested_tags: StrictBool
    column_order: Identifiers
    hidden_columns: Identifiers


class StoredDisplay(BaseModel):
    """What can be read of a stored display. A part that cannot is not in the answer."""

    group_by: str | None = None
    storage_path_folders: bool = None  # type: ignore[assignment]
    nested_tags: bool = None  # type: ignore[assignment]
    column_order: list[str] = None  # type: ignore[assignment]
    hidden_columns: list[str] = None  # type: ignore[assignment]


class SavedView(BaseModel):
    id: int
    name: str
    filters: ViewFilters
    ordering: str | None = Field(description="Null when the view sorts in a way not offered here.")
    unsupported: int = Field(description="Rules of the view that have no counterpart here.")
    owner: int | None
    user_can_change: bool
    # Not in the answer when there is none, and never `null`. Only the list has it.
    display: StoredDisplay = None  # type: ignore[assignment]
    # The same: `true` for the view that this user opens the app with, and else not there.
    is_default: bool = None  # type: ignore[assignment]


class DefaultView(RequestModel):
    """The view that opens when the app starts, for one user."""

    view: Id | None = Field(description="Null: none, the app opens with all documents.")


class SavedViewCreate(RequestModel):
    name: Name
    filters: ViewFilters
    ordering: Ordering | None = None


class SavedViewPatch(RequestModel):
    """What is not sent stays. ``ordering: null`` counts as not sent."""

    name: Name = None  # type: ignore[assignment]
    filters: ViewFilters = None  # type: ignore[assignment]
    ordering: Ordering | None = None
