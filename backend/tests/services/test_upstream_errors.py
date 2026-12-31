from __future__ import annotations

import httpx
import pytest

from app.services.upstream_errors import error_from, json_body


@pytest.mark.parametrize(
    ("body", "fields"),
    [
        ({"title": ["Too long.", "Bad."]}, {"title": ["Too long.", "Bad."]}),
        ({"title": "Too long."}, {"title": ["Too long."]}),
        ({"tags": {"0": ["Not a number."]}}, {"tags": ["Not a number."]}),
        ({"document": ["Unsupported type."]}, {"file": ["Unsupported type."]}),
        ({"filter_rules": [{}, {"value": ["Too long."]}]}, {"filters": ["Too long."]}),
        ({"sort_field": ["Too long."]}, {"ordering": ["Too long."]}),
        ({"parent": ["Too deep."]}, {"parent": ["Too deep."]}),
        ({"non_field_errors": ["Nope."]}, None),
        (["Nope."], None),
        ("Nope.", None),
        ({}, None),
        (None, None),
    ],
)
def test_validation_errors_of_any_shape(body, fields):
    error = error_from(httpx.Response(400, json=body))
    assert (error.status_code, error.code, error.fields) == (400, "validation_error", fields)
    assert error.message


@pytest.mark.parametrize(
    "body",
    [
        {"name": ["tag with this name already exists: must be unique."]},
        {"error": "Object violates owner / name unique constraint"},
        {"error": ["Object violates owner / name unique constraint"]},
        {"non_field_errors": ["The fields owner, name must make a unique set."]},
    ],
)
def test_a_taken_name_always_looks_the_same(body):
    error = error_from(httpx.Response(400, json=body))
    assert error.fields == {"name": ["This name is already in use."]}
    assert error.message == "This name is already in use."


@pytest.mark.parametrize(
    ("status", "expected"),
    [
        (400, (400, "validation_error")),
        (401, (401, "not_authenticated")),
        (403, (403, "permission_denied")),
        (404, (404, "not_found")),
        (406, (502, "paperless_error")),
        (413, (413, "file_too_large")),
        (418, (502, "paperless_error")),
        (429, (429, "rate_limited")),
        (302, (502, "paperless_error")),
        (500, (502, "paperless_error")),
        (503, (502, "paperless_error")),
    ],
)
def test_no_error_body_needs_to_be_json(status, expected):
    error = error_from(httpx.Response(status, text="<h1>Secret internals</h1>"))
    assert (error.status_code, error.code) == expected
    assert "Secret internals" not in error.message


@pytest.mark.parametrize(
    "content", [b"", b"<html>", b"\xff\xfe", b"[" * 100_000, b'{"a":' * 100_000]
)
def test_a_body_that_cannot_be_read_is_none(content):
    assert json_body(httpx.Response(200, content=content)) is None
