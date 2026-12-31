"""All routes of API version 1. A new resource file is registered here."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.api.v1 import (
    auth,
    bootstrap,
    correspondents,
    document_types,
    documents,
    files,
    health,
    saved_views,
    sso,
    storage_paths,
    tags,
    uploads,
)
from app.core.security import csrf_protect

api_router = APIRouter(prefix="/api/v1", dependencies=[Depends(csrf_protect)])

api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(sso.router)
api_router.include_router(bootstrap.router)
api_router.include_router(uploads.router)
api_router.include_router(documents.router)
api_router.include_router(files.router)
api_router.include_router(tags.router)
api_router.include_router(correspondents.router)
api_router.include_router(document_types.router)
api_router.include_router(storage_paths.router)
api_router.include_router(saved_views.router)
