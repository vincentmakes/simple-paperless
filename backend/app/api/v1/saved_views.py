"""Saved views of the document list. They are kept in Paperless-ngx and shared with its own web
interface, so a view can contain more than this app can show; see ``app/services/view_rules.py``."""

from __future__ import annotations

from fastapi import APIRouter

from app.core.dependencies import PaperlessDep, PathId
from app.schemas.metadata import ItemList
from app.schemas.saved_views import (
    DefaultView,
    SavedView,
    SavedViewCreate,
    SavedViewPatch,
    ViewDisplay,
)
from app.services.paperless_client import SAVED_VIEWS

router = APIRouter(prefix="/saved-views", tags=["saved-views"])


# `exclude_unset` keeps filters that are not set out of the answer.
@router.get("", response_model_exclude_unset=True)
async def list_saved_views(paperless: PaperlessDep) -> ItemList[SavedView]:
    """The user's own views and, on servers that share views, those shared with the user."""
    return ItemList(results=await paperless.list_saved_views())


@router.post("", status_code=201, response_model_exclude_unset=True)
async def create_saved_view(body: SavedViewCreate, paperless: PaperlessDep) -> SavedView:
    return await paperless.create_saved_view(body.name, body.filters, body.ordering)


# Before the routes with an id, which "default" is not.
@router.put("/default")
async def store_default_view(body: DefaultView, paperless: PaperlessDep) -> DefaultView:
    """Which view opens when the app starts, for this user on every device."""
    return DefaultView(view=await paperless.store_default_view(body.view))


@router.patch("/{item_id}", response_model_exclude_unset=True)
async def update_saved_view(
    item_id: PathId, body: SavedViewPatch, paperless: PaperlessDep
) -> SavedView:
    """New ``filters`` replace all that this app can show and leave the other rules in place."""
    return await paperless.update_saved_view(
        item_id, name=body.name, filters=body.filters, ordering=body.ordering
    )


@router.put("/{item_id}/display")
async def store_view_display(
    item_id: PathId, body: ViewDisplay, paperless: PaperlessDep
) -> ViewDisplay:
    """How the list looks with this view, for this user on every device. A view shared with others
    has a look of its own for each of them."""
    return await paperless.store_view_display(item_id, body)


@router.delete("/{item_id}", status_code=204)
async def delete_saved_view(item_id: PathId, paperless: PaperlessDep) -> None:
    await paperless.delete_item(SAVED_VIEWS, item_id)
