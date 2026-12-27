from __future__ import annotations

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from app.core.dependencies import PaperlessDep, PathId
from app.services.file_proxy import ProxiedFileResponse, conditional_headers
from app.services.paperless_client import FileVariant

router = APIRouter(prefix="/documents/{document_id}", tags=["files"])

# A thumbnail practically never changes; the file behind a preview can be re-processed.
_THUMB_MAX_AGE = 24 * 60 * 60
_FILE_MAX_AGE = 5 * 60


@router.get("/thumb", response_class=StreamingResponse)
async def thumb(
    document_id: PathId, request: Request, paperless: PaperlessDep
) -> ProxiedFileResponse:
    upstream = await paperless.open_file(
        document_id, FileVariant.THUMB, headers=conditional_headers(request.headers)
    )
    return ProxiedFileResponse(
        upstream,
        disposition="inline",
        fallback_name=f"thumbnail-{document_id}",
        max_age=_THUMB_MAX_AGE,
    )


@router.get("/preview", response_class=StreamingResponse)
async def preview(
    document_id: PathId, request: Request, paperless: PaperlessDep
) -> ProxiedFileResponse:
    upstream = await paperless.open_file(
        document_id, FileVariant.PREVIEW, headers=conditional_headers(request.headers)
    )
    return ProxiedFileResponse(
        upstream,
        disposition="inline",
        fallback_name=f"document-{document_id}",
        max_age=_FILE_MAX_AGE,
    )


@router.get("/download", response_class=StreamingResponse)
async def download(
    document_id: PathId, request: Request, paperless: PaperlessDep, original: bool = False
) -> ProxiedFileResponse:
    upstream = await paperless.open_file(
        document_id,
        FileVariant.DOWNLOAD,
        original=original,
        headers=conditional_headers(request.headers),
    )
    return ProxiedFileResponse(
        upstream,
        disposition="attachment",
        fallback_name=f"document-{document_id}",
        max_age=_FILE_MAX_AGE,
    )
