from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Request
from pydantic import ValidationError
from starlette.datastructures import FormData, UploadFile

from app.core.dependencies import PaperlessDep, SettingsDep
from app.core.errors import ApiError, file_too_large, first_validation_message
from app.schemas.documents import Task, UploadAccepted, UploadMetadata
from app.services.file_proxy import sanitize_file_name

router = APIRouter(tags=["upload"])


def _read_metadata(form: FormData) -> UploadMetadata:
    """The form's text fields. An empty one means "not set", as in any HTML form."""
    values: dict[str, object] = {}
    for name in form:
        if name == "file":
            continue
        texts = [value for value in form.getlist(name) if value != ""]
        if texts:
            values[name] = texts if name == "tags" else texts[-1]
    try:
        return UploadMetadata.model_validate(values)
    except ValidationError as exc:
        raise ApiError(422, "invalid_request", first_validation_message(exc.errors())) from None


@router.post("/documents/upload", status_code=202)
async def upload_document(
    request: Request, paperless: PaperlessDep, settings: SettingsDep
) -> UploadAccepted:
    """Pass a file to Paperless-ngx for consumption.

    The form is read here, not declared as ``File()`` / ``Form()`` parameters: FastAPI would
    store the whole body before it runs the session and CSRF dependencies. The parser spools
    anything above 1 MB to a temporary file, and ``BodyLimitMiddleware`` cuts off a body that is
    too large while it arrives.
    """
    if not request.headers.get("content-type", "").lower().startswith("multipart/form-data"):
        raise ApiError(422, "invalid_request", "The body must be multipart/form-data.")
    async with request.form(max_files=1) as form:
        file = form.get("file")
        if not isinstance(file, UploadFile):
            raise ApiError(422, "invalid_request", "file: Field required")
        if (file.size or 0) > settings.max_upload_bytes:
            raise file_too_large(settings.max_upload_mb)
        metadata = _read_metadata(form)
        fields = metadata.model_dump(mode="json", exclude_none=True)
        task_id = await paperless.upload_document(
            sanitize_file_name(file.filename or "", fallback="document"),
            file.file,
            {
                name: [str(item) for item in value] if isinstance(value, list) else str(value)
                for name, value in fields.items()
            },
        )
    return UploadAccepted(task_id=task_id)


@router.get("/tasks/{task_id}")
async def get_task(task_id: UUID, paperless: PaperlessDep) -> Task:
    """How far Paperless-ngx is with an uploaded file or a queued bulk edit."""
    return await paperless.get_task(task_id)
