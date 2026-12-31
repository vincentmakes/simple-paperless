"""Keeps what Paperless-ngx said about the provider for a while.

The sign-in page asks for it without a session, so without this anybody could make the gateway send
one request after another to Paperless-ngx.
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Callable

import httpx

from app.core.errors import ApiError
from app.services.paperless_client import SsoProvider, sso_provider

logger = logging.getLogger(__name__)

FOUND_SECONDS = 300
# Short, so that a server that comes back, or is set up right now, is noticed soon.
NOT_FOUND_SECONDS = 30


class SsoProviderLookup:
    def __init__(self, provider_id: str, clock: Callable[[], float] = time.monotonic) -> None:
        self._provider_id = provider_id
        self._clock = clock
        self._lock = asyncio.Lock()
        self._answer: SsoProvider | ApiError | None = None
        self._good_until: float | None = None

    async def get(self, http: httpx.AsyncClient) -> SsoProvider | None:
        """The configured provider, or ``None`` when Paperless-ngx does not offer it. Raises what
        the last request to Paperless-ngx raised."""
        # One at a time: those who come meanwhile get the answer to the first one's question.
        async with self._lock:
            if self._good_until is None or self._clock() >= self._good_until:
                await self._ask(http)
        if isinstance(self._answer, ApiError):
            # The same exception again; without this, its traceback grows each time.
            raise self._answer.with_traceback(None)
        return self._answer

    async def _ask(self, http: httpx.AsyncClient) -> None:
        try:
            self._answer = await sso_provider(http, self._provider_id)
        except ApiError as exc:
            self._answer = exc
        found = isinstance(self._answer, SsoProvider)
        self._good_until = self._clock() + (FOUND_SECONDS if found else NOT_FOUND_SECONDS)
        if self._answer is None:
            logger.warning(
                "Single sign-on: Paperless-ngx offers no provider with the id %s "
                "(SSO_PROVIDER_ID) that takes an ID token",
                self._provider_id,
            )
