from __future__ import annotations

from fastapi import APIRouter

from app.core.dependencies import PaperlessDep, PathId
from app.schemas.metadata import Correspondent, ItemList, NameCreate, NamePatch
from app.services.paperless_client import CORRESPONDENTS

router = APIRouter(prefix="/correspondents", tags=["correspondents"])


@router.get("")
async def list_correspondents(paperless: PaperlessDep) -> ItemList[Correspondent]:
    return ItemList(results=await paperless.list_items(CORRESPONDENTS))


@router.post("", status_code=201)
async def create_correspondent(body: NameCreate, paperless: PaperlessDep) -> Correspondent:
    return await paperless.create_item(CORRESPONDENTS, body.model_dump(exclude_unset=True))


@router.patch("/{item_id}")
async def update_correspondent(
    item_id: PathId, body: NamePatch, paperless: PaperlessDep
) -> Correspondent:
    return await paperless.update_item(CORRESPONDENTS, item_id, body.model_dump(exclude_unset=True))


@router.delete("/{item_id}", status_code=204)
async def delete_correspondent(item_id: PathId, paperless: PaperlessDep) -> None:
    await paperless.delete_item(CORRESPONDENTS, item_id)
