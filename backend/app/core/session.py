"""The session: the user's own Paperless-ngx token, encrypted into a cookie.

There is no session store. Whoever holds the cookie can act as that user until it expires, but
cannot read the token out of it.
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass, field

from cryptography.fernet import InvalidToken
from starlette.responses import Response

from app.config import Settings
from app.core.encryption import derive_fernet

_PURPOSE = "simple-paperless/session/v1"


@dataclass(frozen=True, slots=True)
class Session:
    token: str = field(repr=False)
    username: str
    issued_at: int


class SessionCodec:
    """Turns a session into a cookie value and back."""

    def __init__(self, settings: Settings) -> None:
        self._fernet = derive_fernet(settings.secret_key, _PURPOSE)
        self._max_age = settings.session_max_age_seconds

    def encode(self, token: str, username: str, *, now: int | None = None) -> str:
        issued_at = int(time.time()) if now is None else now
        payload = json.dumps({"token": token, "username": username, "iat": issued_at})
        return self._fernet.encrypt_at_time(payload.encode(), issued_at).decode("ascii")

    def decode(self, value: str) -> Session | None:
        """The session, or ``None`` when the value is forged, damaged or too old.

        The cookie's ``Max-Age`` is only a request to the browser; the ``ttl`` here enforces it.
        """
        try:
            payload = json.loads(self._fernet.decrypt(value.encode(), ttl=self._max_age))
            return Session(payload["token"], payload["username"], payload["iat"])
        except (InvalidToken, ValueError, KeyError, TypeError):
            return None


def session_cookie_name(settings: Settings) -> str:
    """The name to set, read and delete the cookie by.

    Browsers take a ``__Host-`` cookie only from this very host over https, so another subdomain
    cannot plant a session here. They refuse the prefix without the ``Secure`` flag.
    """
    return "__Host-sp_session" if settings.cookie_secure else "sp_session"


def set_session_cookie(response: Response, value: str, settings: Settings) -> None:
    response.set_cookie(
        session_cookie_name(settings),
        value,
        max_age=settings.session_max_age_seconds,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
    )


def clear_session_cookie(response: Response, settings: Settings) -> None:
    """Delete the cookie, and the thumbnails and files the browser has cached for this user.

    ``Clear-Site-Data`` works on https and localhost only. Its ``"cache"`` is the HTTP cache; the
    installed app is in ``"storage"``, which must stay out of this header.
    """
    response.headers["Clear-Site-Data"] = '"cache"'
    response.delete_cookie(
        session_cookie_name(settings),
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
    )
