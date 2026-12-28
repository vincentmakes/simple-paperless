from __future__ import annotations

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from app.core.dependencies import PaperlessDep, PathId, SessionDep
from app.core.session import Session
from app.services.file_proxy import Disposition, ProxiedFileResponse, conditional_headers
from app.services.file_slots import FileSlots
from app.services.paperless_client import FileVariant, PaperlessClient

router = APIRouter(prefix="/documents/{document_id}", tags=["files"])

# A thumbnail practically never changes; the file behind a preview can be re-processed.
_THUMB_MAX_AGE = 24 * 60 * 60
_FILE_MAX_AGE = 5 * 60


async def _file(
    request: Request,
    session: Session,
    paperless: PaperlessClient,
    document_id: int,
    variant: FileVariant,
    *,
    disposition: Disposition,
    fallback_name: str,
    max_age: int,
    original: bool = False,
) -> ProxiedFileResponse:
    """Open a file under a slot of this user. The response gives the slot back when it ends."""
    slots: FileSlots = request.app.state.file_slots
    slot = await slots.acquire(session.username)
    try:
        upstream = await paperless.open_file(
            document_id, variant, original=original, headers=conditional_headers(request.headers)
        )
        return ProxiedFileResponse(
            upstream,
            disposition=disposition,
            fallback_name=fallback_name,
            max_age=max_age,
            release=slot.release,
        )
    except BaseException:
        # Cancellation as well: without a response nobody else would give the slot back.
        slot.release()
        raise


@router.get("/thumb", response_class=StreamingResponse)
async def thumb(
    document_id: PathId, request: Request, session: SessionDep, paperless: PaperlessDep
) -> ProxiedFileResponse:
    return await _file(
        request,
        session,
        paperless,
        document_id,
        FileVariant.THUMB,
        disposition="inline",
        fallback_name=f"thumbnail-{document_id}",
        max_age=_THUMB_MAX_AGE,
    )


@router.get("/preview", response_class=StreamingResponse)
async def preview(
    document_id: PathId, request: Request, session: SessionDep, paperless: PaperlessDep
) -> ProxiedFileResponse:
    return await _file(
        request,
        session,
        paperless,
        document_id,
        FileVariant.PREVIEW,
        disposition="inline",
        fallback_name=f"document-{document_id}",
        max_age=_FILE_MAX_AGE,
    )


@router.get("/download", response_class=StreamingResponse)
async def download(
    document_id: PathId,
    request: Request,
    session: SessionDep,
    paperless: PaperlessDep,
    original: bool = False,
) -> ProxiedFileResponse:
    return await _file(
        request,
        session,
        paperless,
        document_id,
        FileVariant.DOWNLOAD,
        disposition="attachment",
        fallback_name=f"document-{document_id}",
        max_age=_FILE_MAX_AGE,
        original=original,
    )
