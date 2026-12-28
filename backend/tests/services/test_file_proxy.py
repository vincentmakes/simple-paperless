from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from urllib.parse import unquote

import anyio
import httpx
import pytest

from app.services import file_proxy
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
    released = []
    response = ProxiedFileResponse(
        upstream,
        disposition="inline",
        fallback_name="x",
        max_age=1,
        release=lambda: released.append(stream.closed),
    )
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
    assert released == [True]


@pytest.mark.parametrize("spec_version", ["2.3", "2.4"])
@pytest.mark.parametrize("stuck_at", [1, 3])
async def test_a_browser_that_stops_reading_is_dropped(monkeypatch, caplog, spec_version, stuck_at):
    monkeypatch.setattr(file_proxy, "STALL_SECONDS", 0.05)
    stream = _TrackedStream()
    upstream = httpx.Response(200, headers={"content-type": "application/pdf"}, stream=stream)
    released = []
    response = ProxiedFileResponse(
        upstream,
        disposition="inline",
        fallback_name="secret-name",
        max_age=1,
        release=lambda: released.append(stream.closed),
    )
    sent = 0

    async def receive():
        await anyio.sleep_forever()

    async def send(message):
        nonlocal sent
        sent += 1
        if sent == stuck_at:
            await anyio.sleep_forever()

    scope = {"type": "http", "asgi": {"spec_version": spec_version}, "path": "/secret-path"}
    with anyio.fail_after(5), caplog.at_level(logging.DEBUG):
        await response(scope, receive, send)
    assert sent == stuck_at
    assert released == [True]
    [record] = caplog.records
    assert record.levelno == logging.WARNING and "secret" not in record.getMessage()


async def test_a_slow_browser_is_not_dropped(monkeypatch, caplog):
    """The limit is for one chunk, not for the file."""
    monkeypatch.setattr(file_proxy, "STALL_SECONDS", 0.2)
    upstream = httpx.Response(200, stream=_TrackedStream())
    response = ProxiedFileResponse(upstream, disposition="inline", fallback_name="x", max_age=1)
    started, received = anyio.current_time(), 0

    async def receive():
        await anyio.sleep_forever()

    async def send(message):
        nonlocal received
        received += len(message.get("body", b""))
        await anyio.sleep(0.005)

    await response({"type": "http", "asgi": {"spec_version": "2.3"}}, receive, send)
    assert anyio.current_time() - started > 0.2
    assert received == 100_000
    assert not caplog.records


@pytest.mark.parametrize("status", [200, 206, 304, 416])
async def test_the_slot_is_given_back_after_the_response(status):
    stream = _TrackedStream()
    released, sent = [], []
    response = ProxiedFileResponse(
        httpx.Response(status, stream=stream),
        disposition="inline",
        fallback_name="x",
        max_age=1,
        release=lambda: released.append(stream.closed),
    )

    async def receive():
        await anyio.sleep_forever()

    async def send(message):
        assert not released
        sent.append(message)

    await response({"type": "http", "asgi": {"spec_version": "2.3"}}, receive, send)
    assert sent[-1]["more_body"] is False
    assert released == [True]


async def test_the_slot_is_given_back_when_closing_fails():
    class Broken(_TrackedStream):
        async def aclose(self) -> None:
            raise httpx.CloseError("simulated")

    released = []
    response = ProxiedFileResponse(
        httpx.Response(304, stream=Broken()),
        disposition="inline",
        fallback_name="x",
        max_age=1,
        release=lambda: released.append(True),
    )

    async def receive():
        await anyio.sleep_forever()

    async def send(message):
        pass

    with pytest.raises(httpx.CloseError):
        await response({"type": "http", "asgi": {"spec_version": "2.4"}}, receive, send)
    assert released == [True]
