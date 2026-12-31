"""A single sign-on that has begun: what the way back from the identity provider has to fit.

It is encrypted into a cookie of the browser that began it, for ten minutes. So there is nothing
to keep on the server, and nobody can finish a sign-in that another browser began.
"""

from __future__ import annotations

import json
import time
from dataclasses import asdict, dataclass, field, replace
from typing import Literal

from cryptography.fernet import InvalidToken
from starlette.responses import Response

from app.config import Settings
from app.core.encryption import derive_fernet
from app.core.errors import sso_unavailable

_PURPOSE = "simple-paperless/sso-state/v1"
STATE_MAX_AGE_SECONDS = 600
# Browsers drop a cookie above 4096 bytes without a word, its name and attributes included.
MAX_STATE_LENGTH = 3800

ClientAuth = Literal["basic", "post"]


@dataclass(frozen=True, slots=True)
class SsoState:
    state: str = field(repr=False)
    nonce: str = field(repr=False)
    # Of PKCE: only its hash goes through the browser's address bar.
    verifier: str = field(repr=False)
    redirect_uri: str
    token_endpoint: str
    client_id: str
    # How the identity provider wants the client secret. Never the secret itself.
    auth: ClientAuth
    userinfo_endpoint: str | None = None
    next: str | None = None


class SsoStateCodec:
    """Turns the state into a cookie value and back."""

    def __init__(self, settings: Settings) -> None:
        self._fernet = derive_fernet(settings.secret_key, _PURPOSE)

    def encode(self, state: SsoState, *, now: int | None = None) -> str:
        """The value, without ``next`` when it would be too long for a cookie with it."""
        issued_at = int(time.time()) if now is None else now
        for candidate in (state, replace(state, next=None)):
            payload = json.dumps(asdict(candidate)).encode()
            value = self._fernet.encrypt_at_time(payload, issued_at).decode("ascii")
            if len(value) <= MAX_STATE_LENGTH:
                return value
        raise sso_unavailable("The addresses of the identity provider are too long.")

    def decode(self, value: str) -> SsoState | None:
        """The state, or ``None`` when the value is forged, damaged or too old. The age is checked
        here because the cookie's ``Max-Age`` is only a request to the browser."""
        try:
            payload = self._fernet.decrypt(value.encode(), ttl=STATE_MAX_AGE_SECONDS)
            return SsoState(**json.loads(payload))
        except (InvalidToken, ValueError, TypeError):
            return None


def sso_cookie_name(settings: Settings) -> str:
    """Named as the session cookie is, for the reasons in ``session_cookie_name``."""
    return "__Host-sp_sso" if settings.cookie_secure else "sp_sso"


def set_sso_cookie(response: Response, value: str, settings: Settings) -> None:
    response.set_cookie(
        sso_cookie_name(settings),
        value,
        max_age=STATE_MAX_AGE_SECONDS,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        # Not "strict" as for the session: the way back is a navigation that the identity
        # provider's site starts, and a browser leaves strict cookies out of that.
        samesite="lax",
    )


def clear_sso_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        sso_cookie_name(settings),
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
    )
