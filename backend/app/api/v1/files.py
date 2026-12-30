from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, Request
from fastapi.responses import StreamingResponse

from app.core.dependencies import PaperlessDep, PathId, SessionDep
from app.core.session import Session
from app.schemas.common import Id
from app.services.file_proxy import Disposition, ProxiedFileResponse, conditional_headers
from app.services.file_slots import FileSlots
from app.services.paperless_client import FileVariant, PaperlessClient

router = APIRouter(prefix="/documents/{document_id}", tags=["files"])

# The `file_version` of the document, for the browser's cache alone: with a new file the address is
# another one, so that the stored file is not shown again. Which file comes does not depend on it,
# and it does not go upstream. Declared, so that anything but an id is refused.
FileVersion = Annotated[Id | None, Query()]

# A new file has an address of its own (`v`). What is left is a file that Paperless-ngx processes
# again, which replaces the archived PDF of the same version: hence the short time for a preview.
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
    document_id: PathId,
    request: Request,
    session: SessionDep,
    paperless: PaperlessDep,
    v: FileVersion = None,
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
    document_id: PathId,
    request: Request,
    session: SessionDep,
    paperless: PaperlessDep,
    v: FileVersion = None,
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
    v: FileVersion = None,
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
