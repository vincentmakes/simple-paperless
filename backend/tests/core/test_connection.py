"""With a real uvicorn: what becomes of the connection when a browser does not take its file."""

from __future__ import annotations

import asyncio
import logging
import socket
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager

import httpx
import pytest
import uvicorn

from app.core import connection
from app.main import create_app
from app.services import file_proxy
from app.services.file_slots import FileSlots
from tests.conftest import CSRF, Upstream, make_settings, sign_in


class _LargeFile(httpx.AsyncByteStream):
    """Larger than all the buffers between the gateway and the browser."""

    async def __aiter__(self) -> AsyncIterator[bytes]:
        for _ in range(1000):
            yield b"x" * 65536


class _Gateway:
    def __init__(self, upstream: Upstream) -> None:
        self.app = create_app(make_settings(session_cookie_secure=False), transport=upstream)
        self.server = uvicorn.Server(
            uvicorn.Config(self.app, log_config=None, timeout_graceful_shutdown=1)
        )
        self._listener = socket.create_server(("127.0.0.1", 0))
        self._address = self._listener.getsockname()
        self._cookie = ""

    @asynccontextmanager
    async def running(self) -> AsyncIterator[None]:
        serving = asyncio.create_task(self.server.serve(sockets=[self._listener]))
        try:
            await self.until(lambda: self.server.started)
            host, port = self._address
            async with httpx.AsyncClient(
                base_url=f"http://{host}:{port}", headers=CSRF, trust_env=False
            ) as client:
                await sign_in(client)
                self._cookie = client.cookies["sp_session"]
            yield
        finally:
            self.server.should_exit = True
            await serving
            self._listener.close()

    async def ask_for_a_file(self) -> tuple[asyncio.StreamReader, asyncio.StreamWriter]:
        reader, writer = await asyncio.open_connection(*self._address)
        writer.write(
            b"GET /api/v1/documents/1/download HTTP/1.1\r\nHost: x\r\n"
            b"Cookie: sp_session=" + self._cookie.encode() + b"\r\n\r\n"
        )
        return reader, writer

    @staticmethod
    async def until(condition: Callable[[], bool]) -> None:
        async with asyncio.timeout(10):
            while not condition():
                await asyncio.sleep(0.01)


@pytest.fixture
def gateway(upstream) -> _Gateway:
    return _Gateway(upstream)


def problems(caplog) -> list[str]:
    return [record.name for record in caplog.records if record.levelno >= logging.WARNING]


async def test_the_connection_of_a_stalled_download_is_cut(monkeypatch, caplog, gateway, upstream):
    """uvicorn alone would keep it: it closes only after everything has been sent."""
    monkeypatch.setattr(file_proxy, "STALL_SECONDS", 0.2)
    slots: FileSlots = gateway.app.state.file_slots
    connections = gateway.server.server_state.connections
    async with gateway.running():
        upstream.respond(200, stream=_LargeFile(), headers={"Content-Length": "65536000"})
        reader, writer = await gateway.ask_for_a_file()
        assert b"200 OK" in await reader.readline()
        assert slots.open_files("demo") == 1
        # From here on nothing is read, and the stream's own buffer fills up soon.
        await gateway.until(lambda: not slots.open_files() and not connections)
        with pytest.raises(ConnectionResetError):
            await reader.read()
        writer.close()
    assert problems(caplog) == ["app.services.file_proxy"]


async def test_a_browser_that_leaves_before_its_turn(caplog, gateway):
    """The gateway notices only when the file is open, and then has a closed socket."""
    gateway.app.state.file_slots = slots = FileSlots(30, total=1, per_user=1)
    async with gateway.running():
        slot = await slots.acquire("somebody")
        _, writer = await gateway.ask_for_a_file()
        await gateway.until(lambda: len(slots._waiting) == 1)
        writer.close()
        await gateway.until(lambda: not gateway.server.server_state.connections)
        slot.release()
        assert slots.open_files("demo") == 1
        await gateway.until(lambda: not slots.open_files())
    assert problems(caplog) == []


@pytest.mark.skipif(connection._TCP_NOTSENT_LOWAT is None, reason="The option is not known here.")
async def test_the_kernel_holds_little_of_a_file(gateway, upstream):
    """With megabytes in there, a slow browser looks like one that does not read."""
    async with gateway.running():
        upstream.respond(200, stream=_LargeFile())
        reader, writer = await gateway.ask_for_a_file()
        assert b"200 OK" in await reader.readline()
        [protocol] = gateway.server.server_state.connections
        sock = protocol.transport.get_extra_info("socket")
        limit = sock.getsockopt(socket.IPPROTO_TCP, connection._TCP_NOTSENT_LOWAT)
        assert limit == connection._MAX_UNSENT_BYTES
        writer.close()
