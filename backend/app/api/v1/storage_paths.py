"""Storage paths: named templates for where Paperless-ngx keeps the files of a document.

Only the name and the template are handled. Matching rules and the owner are neither read nor sent,
so an edit here leaves them as they are.
"""

from __future__ import annotations

from fastapi import APIRouter

from app.core.dependencies import PaperlessDep, PathId
from app.schemas.metadata import ItemList, StoragePath, StoragePathCreate, StoragePathPatch
from app.services.paperless_client import STORAGE_PATHS

router = APIRouter(prefix="/storage-paths", tags=["storage-paths"])


@router.get("")
async def list_storage_paths(paperless: PaperlessDep) -> ItemList[StoragePath]:
    """The storage paths this user may see. A document can carry the id of another one."""
    return ItemList(results=await paperless.list_items(STORAGE_PATHS))


@router.post("", status_code=201)
async def create_storage_path(body: StoragePathCreate, paperless: PaperlessDep) -> StoragePath:
    """The template in the answer can differ from the one sent: Paperless-ngx rewrites its old
    ``{title}`` style to ``{{ title }}``."""
    return await paperless.create_item(STORAGE_PATHS, body.model_dump(exclude_unset=True))


@router.patch("/{item_id}")
async def update_storage_path(
    item_id: PathId, body: StoragePathPatch, paperless: PaperlessDep
) -> StoragePath:
    return await paperless.update_item(STORAGE_PATHS, item_id, body.model_dump(exclude_unset=True))


@router.delete("/{item_id}", status_code=204)
async def delete_storage_path(item_id: PathId, paperless: PaperlessDep) -> None:
    """Its documents stay, without a storage path. Paperless-ngx moves their files later."""
    await paperless.delete_item(STORAGE_PATHS, item_id)
