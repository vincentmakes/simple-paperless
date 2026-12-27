"""Rate limit for sign-in attempts.

The key is the client address as uvicorn reports it. uvicorn replaces the socket peer with
``X-Forwarded-For`` only when the peer is listed in ``FORWARDED_ALLOW_IPS``; the header is never
read here, because a client could otherwise send a new address with every attempt. Behind a
reverse proxy that is not listed, all users share the proxy's bucket.
"""

from __future__ import annotations

from fastapi import Request
from limits import parse
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.core.errors import ApiError


def create_limiter() -> Limiter:
    """One in-memory limiter per application: the gateway runs as a single process."""
    return Limiter(key_func=get_remote_address)


async def limit_login(request: Request) -> None:
    """Dependency for ``POST /auth/login``; counts failed and successful attempts alike.

    A dependency instead of slowapi's decorator, so that the limit comes from this
    application's settings and not from a module-level global.
    """
    limiter: Limiter = request.app.state.limiter
    limit = parse(request.app.state.settings.login_rate_limit)
    if not limiter.limiter.hit(limit, "login", get_remote_address(request)):
        raise ApiError(429, "rate_limited", "Too many sign-in attempts. Please try again later.")
