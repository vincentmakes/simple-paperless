"""Turns a failed Paperless-ngx response into one of the gateway's errors.

Its error bodies are JSON of several shapes, plain text, or a reverse proxy's HTML page.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import httpx

from app.core.errors import (
    ApiError,
    FieldErrors,
    not_authenticated,
    not_found,
    paperless_error,
)

_MAX_MESSAGE_LENGTH = 300
# Keys Paperless-ngx uses for errors that belong to no particular field.
_GENERAL_KEYS = frozenset({"non_field_errors", "error", "detail", "__all__"})
# Fields that have another name in the gateway's API.
_FIELD_NAMES = {"document": "file", "filter_rules": "filters", "sort_field": "ordering"}


def json_body(response: httpx.Response) -> Any:
    """The parsed body, or ``None`` when it is not JSON, or nested too deeply to be read."""
    try:
        return response.json()
    except (ValueError, RecursionError):
        return None


def _messages(value: Any) -> Iterator[str]:
    """Every string in an arbitrarily nested error value."""
    if isinstance(value, str):
        yield value[:_MAX_MESSAGE_LENGTH]
    elif isinstance(value, dict):
        for item in value.values():
            yield from _messages(item)
    elif isinstance(value, list):
        for item in value:
            yield from _messages(item)


def _is_duplicate_name(message: str) -> bool:
    text = message.lower()
    return "unique" in text and "name" in text


def validation_error(body: Any) -> ApiError:
    """Normalise a 400. A name that is taken arrives in at least three shapes, depending on
    whether the serializer or the database constraint noticed it first."""
    fields: FieldErrors = {}
    general: list[str] = []
    for key, value in (body if isinstance(body, dict) else {"error": body}).items():
        messages = list(_messages(value))
        if not messages:
            continue
        if any(_is_duplicate_name(message) for message in messages):
            fields["name"] = ["This name is already in use."]
        elif key in _GENERAL_KEYS:
            general += messages
        else:
            fields[_FIELD_NAMES.get(key, key)] = messages
    first = next(iter(general), None) or next((m[0] for m in fields.values()), None)
    return ApiError(
        400, "validation_error", first or "Paperless-ngx refused the input.", fields or None
    )


def error_from(response: httpx.Response) -> ApiError:
    """The gateway error for a non-2xx upstream response whose body has been read."""
    status = response.status_code
    if status == 400:
        return validation_error(json_body(response))
    if status == 401:
        return not_authenticated("Paperless-ngx no longer accepts this session.")
    if status == 403:
        return ApiError(403, "permission_denied", "You do not have permission to do this.")
    if status == 404:
        return not_found()
    if status == 406:
        return paperless_error("This Paperless-ngx version is not supported.")
    if status == 413:
        return ApiError(413, "file_too_large", "Paperless-ngx refused the file: it is too large.")
    if status == 429:
        return ApiError(429, "rate_limited", "Paperless-ngx is limiting requests. Try again later.")
    if 300 <= status < 400:
        return paperless_error("Paperless-ngx answered with a redirect. Check PAPERLESS_URL.")
    return paperless_error(f"Paperless-ngx answered with an unexpected error (HTTP {status}).")
