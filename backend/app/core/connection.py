"""Recognising a browser that has stopped reading, and ending its connection.

ASGI has no message for this. An application can only return or raise in the middle of a body, and
uvicorn then closes the connection politely: it first waits until everything it holds has been
sent. A browser that does not read never lets that happen, so the socket and its buffers would
stay for as long as the browser likes. Only the server's transport can cut the connection.
"""

from __future__ import annotations

import contextlib
import socket
import struct
import sys
from typing import Any

import anyio
from starlette.types import ASGIApp, Receive, Scope, Send

_TRANSPORT = "simple_paperless.transport"
# Linger on, for zero seconds: closing discards what is unsent and resets the connection. Without
# it the kernel would go on offering the browser the megabytes it still holds.
_DISCARD_UNSENT = struct.pack("ii", 1, 0)
# How much the kernel may hold that the browser has no room for yet.
_MAX_UNSENT_BYTES = 128 * 1024
# Not every build of Python has a name for the option. 25 is its number on Linux. ``None``: unknown.
_TCP_NOTSENT_LOWAT: int | None = getattr(
    socket, "TCP_NOTSENT_LOWAT", 25 if sys.platform == "linux" else None
)


class ConnectionMiddleware:
    """Keeps the server's transport within reach of a response, for the functions below.

    uvicorn passes ``receive`` as a method of the object that owns the transport. It has to be
    looked up out here, because the layers further in wrap ``receive`` in functions of their own.
    """

    def __init__(self, app: ASGIApp) -> None:
        self._app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        scope[_TRANSPORT] = getattr(getattr(receive, "__self__", None), "transport", None)
        await self._app(scope, receive, send)


def _set_option(scope: Scope, level: int, option: int, value: int | bytes) -> None:
    transport: Any = scope.get(_TRANSPORT)
    sock = None if transport is None else transport.get_extra_info("socket")
    # An OSError: the browser is gone and the socket closed, or it is no TCP socket.
    with contextlib.suppress(OSError):
        if sock is not None:
            sock.setsockopt(level, option, value)


def notice_slow_reading(scope: Scope) -> None:
    """Let ``send`` go on as soon as the browser has taken a little.

    The kernel otherwise takes in megabytes, and more only after a good part of them is gone. To
    a slow browser that is minutes in which ``send`` waits as if nothing were read at all.
    """
    if _TCP_NOTSENT_LOWAT is not None:
        _set_option(scope, socket.IPPROTO_TCP, _TCP_NOTSENT_LOWAT, _MAX_UNSENT_BYTES)


async def drop_connection(scope: Scope) -> None:
    """Cut the connection of this request at once, whatever has not been sent yet.

    Under a server whose transport is not known nothing happens here. The server then sees a
    response that ended too early, and closes the connection in its own way.
    """
    transport: Any = scope.get(_TRANSPORT)
    if transport is None:
        return
    _set_option(scope, socket.SOL_SOCKET, socket.SO_LINGER, _DISCARD_UNSENT)
    transport.abort()
    # The server hears of it in the next round of the event loop. If the response returned before
    # that, uvicorn would log an incomplete response as an error.
    await anyio.sleep(0)
