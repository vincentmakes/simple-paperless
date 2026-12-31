"""The one error shape every response uses: ``{"detail": {"code", "message", "fields"?}}``."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import HTTPException, RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.session import clear_session_cookie, session_cookie_name

FieldErrors = dict[str, list[str]]


class ApiError(HTTPException):
    """An error with a machine-readable code.

    It extends ``HTTPException`` because FastAPI lets that class through while it reads a
    request body; any other exception raised there is turned into an anonymous 400.
    """

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        fields: FieldErrors | None = None,
        params: Mapping[str, str] | None = None,
    ) -> None:
        super().__init__(status_code, detail=error_detail(code, message, fields, params))
        self.code = code
        self.message = message
        self.fields = fields


def error_detail(
    code: str,
    message: str,
    fields: FieldErrors | None = None,
    params: Mapping[str, str] | None = None,
) -> dict[str, Any]:
    """``params`` are the values that the client puts into its own sentence for the code."""
    detail: dict[str, Any] = {"code": code, "message": message}
    if fields:
        detail["fields"] = fields
    if params:
        detail["params"] = dict(params)
    return detail


def error_response(status_code: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"detail": error_detail(code, message)}, status_code)


def not_authenticated(message: str = "Please sign in.") -> ApiError:
    return ApiError(401, "not_authenticated", message)


def not_found(message: str = "Not found.") -> ApiError:
    return ApiError(404, "not_found", message)


def file_too_large(max_upload_mb: int) -> ApiError:
    return ApiError(413, "file_too_large", f"The file is larger than {max_upload_mb} MB.")


def paperless_error(message: str) -> ApiError:
    return ApiError(502, "paperless_error", message)


def sso_unavailable(message: str) -> ApiError:
    return ApiError(502, "sso_unavailable", message)


def first_validation_message(errors: Sequence[Mapping[str, Any]]) -> str:
    """One sentence out of Pydantic's error list.

    Only the location and the message: Pydantic also reports the rejected input, which at
    sign-in is a password.
    """
    if not errors:
        return "The request is not valid."
    error = errors[0]
    loc = error["loc"]
    # FastAPI puts the source of the value first; a query parameter may itself be named `query`.
    if loc and loc[0] in ("body", "query", "path"):
        loc = loc[1:]
    location = ".".join(str(part) for part in loc)
    return f"{location}: {error['msg']}" if location else str(error["msg"])


async def _handle_api_error(request: Request, exc: ApiError) -> JSONResponse:
    response = JSONResponse({"detail": exc.detail}, exc.status_code)
    settings = request.app.state.settings
    if exc.code == "not_authenticated" and session_cookie_name(settings) in request.cookies:
        clear_session_cookie(response, settings)
    return response


async def _handle_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    return error_response(422, "invalid_request", first_validation_message(exc.errors()))


async def _handle_http_exception(_: Request, exc: StarletteHTTPException) -> JSONResponse:
    """Errors the framework raises itself."""
    if exc.status_code == 404:
        return error_response(404, "not_found", "Not found.")
    if exc.status_code == 405:
        return error_response(405, "method_not_allowed", "Method not allowed.")
    # A body that cannot be parsed at all; the contract knows only one "bad request".
    return error_response(422, "invalid_request", str(exc.detail))


def install_error_handlers(app: FastAPI) -> None:
    # Unhandled exceptions are turned into a 500 by SecurityHeadersMiddleware, so that
    # answer carries the security headers as well.
    app.add_exception_handler(ApiError, _handle_api_error)  # type: ignore[arg-type]
    app.add_exception_handler(RequestValidationError, _handle_validation_error)  # type: ignore[arg-type]
    app.add_exception_handler(StarletteHTTPException, _handle_http_exception)  # type: ignore[arg-type]
