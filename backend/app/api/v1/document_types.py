from __future__ import annotations

from fastapi import APIRouter

from app.core.dependencies import PaperlessDep, PathId
from app.schemas.metadata import DocumentType, ItemList, NameCreate, NamePatch
from app.services.paperless_client import DOCUMENT_TYPES

router = APIRouter(prefix="/document-types", tags=["document-types"])


@router.get("")
async def list_document_types(paperless: PaperlessDep) -> ItemList[DocumentType]:
    return ItemList(results=await paperless.list_items(DOCUMENT_TYPES))


@router.post("", status_code=201)
async def create_document_type(body: NameCreate, paperless: PaperlessDep) -> DocumentType:
    return await paperless.create_item(DOCUMENT_TYPES, body.model_dump(exclude_unset=True))


@router.patch("/{item_id}")
async def update_document_type(
    item_id: PathId, body: NamePatch, paperless: PaperlessDep
) -> DocumentType:
    return await paperless.update_item(DOCUMENT_TYPES, item_id, body.model_dump(exclude_unset=True))


@router.delete("/{item_id}", status_code=204)
async def delete_document_type(item_id: PathId, paperless: PaperlessDep) -> None:
    await paperless.delete_item(DOCUMENT_TYPES, item_id)
