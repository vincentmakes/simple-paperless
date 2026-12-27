from __future__ import annotations

from fastapi import APIRouter

from app.core.dependencies import PaperlessDep, PathId
from app.schemas.metadata import ItemList, Tag, TagCreate, TagPatch
from app.services.paperless_client import TAGS

router = APIRouter(prefix="/tags", tags=["tags"])


@router.get("")
async def list_tags(paperless: PaperlessDep) -> ItemList[Tag]:
    return ItemList(results=await paperless.list_items(TAGS))


@router.post("", status_code=201)
async def create_tag(body: TagCreate, paperless: PaperlessDep) -> Tag:
    return await paperless.create_item(TAGS, body.model_dump(exclude_unset=True))


@router.patch("/{item_id}")
async def update_tag(item_id: PathId, body: TagPatch, paperless: PaperlessDep) -> Tag:
    return await paperless.update_item(TAGS, item_id, body.model_dump(exclude_unset=True))


@router.delete("/{item_id}", status_code=204)
async def delete_tag(item_id: PathId, paperless: PaperlessDep) -> None:
    await paperless.delete_item(TAGS, item_id)
