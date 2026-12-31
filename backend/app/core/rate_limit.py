"""Rate limit for sign-in attempts.

The key is the client address as uvicorn reports it. uvicorn replaces the socket peer with
``X-Forwarded-For`` only when the peer is listed in ``FORWARDED_ALLOW_IPS``; the header is never
read here, because a client could otherwise send a new address with every attempt. Behind a
reverse proxy that is not listed, all users share the proxy's bucket.

An IPv6 client counts by its /64 network. That is the smallest block a provider gives to a customer,
so one client can take a new address out of it for every attempt.
"""

from __future__ import annotations

from ipaddress import IPv6Network, ip_address

from fastapi import Request
from limits import parse
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.core.errors import ApiError


def client_key(address: str) -> str:
    """What the attempts from this address are counted under."""
    try:
        ip = ip_address(address)
    except ValueError:
        # Not an address: the name of a test client, or the peer of a Unix socket.
        return address
    if ip.version == 4:
        return str(ip)
    # How a socket for both protocols reports an IPv4 client. They all are in one /64.
    if ip.ipv4_mapped:
        return str(ip.ipv4_mapped)
    return str(IPv6Network((int(ip), 64), strict=False))


def _key_of_request(request: Request) -> str:
    return client_key(get_remote_address(request))


def create_limiter() -> Limiter:
    """One in-memory limiter per application: the gateway runs as a single process."""
    return Limiter(key_func=_key_of_request)


def count_sign_in(request: Request) -> None:
    """Count one attempt to sign in, whichever way it is made and however it ends, or refuse it."""
    limiter: Limiter = request.app.state.limiter
    limit = parse(request.app.state.settings.login_rate_limit)
    if not limiter.limiter.hit(limit, "login", _key_of_request(request)):
        raise ApiError(429, "rate_limited", "Too many sign-in attempts. Please try again later.")


async def limit_login(request: Request) -> None:
    """The same as a dependency of a route.

    A dependency instead of slowapi's decorator, so that the limit comes from this
    application's settings and not from a module-level global.
    """
    count_sign_in(request)
