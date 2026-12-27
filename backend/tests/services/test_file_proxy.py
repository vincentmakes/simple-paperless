from __future__ import annotations

from collections.abc import AsyncIterator
from urllib.parse import unquote

import anyio
import httpx
import pytest

from app.services.file_proxy import (
    ProxiedFileResponse,
    content_disposition,
    sanitize_file_name,
    upstream_file_name,
)


@pytest.mark.parametrize(
    ("raw", "clean"),
    [
        ("Rechnung März.pdf", "Rechnung März.pdf"),
        ('a"b\r\nSet-Cookie: x=1.pdf', "a_bSet-Cookie_ x=1.pdf"),
        ("../../etc/passwd", "_.._etc_passwd"),
        ("C:\\temp\\x.pdf", "C__temp_x.pdf"),
        ("invoice\u202efdp.exe", "invoicefdp.exe"),
        ("...", "fallback"),
        ("", "fallback"),
    ],
)
def test_sanitize_file_name(raw, clean):
    assert sanitize_file_name(raw, "fallback") == clean


def test_a_long_name_keeps_its_extension():
    name = sanitize_file_name("x" * 400 + ".pdf", "fallback")
    assert len(name) == 150 and name.endswith("x.pdf")


def test_content_disposition_has_an_ascii_and_an_encoded_name():
    header = content_disposition("attachment", "Rechnung März 日本.pdf")
    assert header.startswith('attachment; filename="Rechnung Marz .pdf"; ')
    assert unquote(header.split("filename*=UTF-8''")[1]) == "Rechnung März 日本.pdf"
    assert header.isascii()


@pytest.mark.parametrize(
    ("header", "name"),
    [
        ("inline; filename=\"a.pdf\"; filename*=utf-8''M%C3%A4rz.pdf", "März.pdf"),
        ('attachment; filename="a \\"b\\".pdf"', 'a "b".pdf'),
        ("attachment; filename=plain.pdf; size=3", "plain.pdf"),
        ("attachment", ""),
        ("", ""),
    ],
)
def test_upstream_file_name(header, name):
    assert upstream_file_name(header) == name


class _TrackedStream(httpx.AsyncByteStream):
    def __init__(self) -> None:
        self.closed = False

    async def __aiter__(self) -> AsyncIterator[bytes]:
        for _ in range(100):
            yield b"x" * 1000

    async def aclose(self) -> None:
        self.closed = True


@pytest.mark.parametrize("spec_version", ["2.3", "2.4"])
async def test_upstream_is_closed_when_the_browser_goes_away(spec_version):
    """Servers report a disconnect through `receive` or, from ASGI 2.4 on, by failing `send`."""
    stream = _TrackedStream()
    upstream = httpx.Response(200, headers={"content-type": "application/pdf"}, stream=stream)
    response = ProxiedFileResponse(upstream, disposition="inline", fallback_name="x", max_age=1)
    sent = 0

    async def receive():
        return {"type": "http.disconnect"}

    async def send(message):
        nonlocal sent
        sent += 1
        await anyio.sleep(0)
        if spec_version == "2.4" and sent == 3:
            raise OSError("client disconnected")

    scope = {"type": "http", "asgi": {"spec_version": spec_version}}
    try:
        await response(scope, receive, send)
    except Exception as exc:
        assert type(exc).__name__ == "ClientDisconnect"
    assert sent < 100
    assert stream.closed
