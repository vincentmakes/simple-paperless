"""How many files may pass through the gateway at the same time.

A file keeps its upstream connection until the browser has taken the last byte, and all users share
one pool of connections. Without a limit, one user whose downloads do not move could take the
whole pool, and no request of anybody would reach Paperless-ngx any more.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import anyio

from app.core.errors import ApiError

# Below the size of the pool (`MAX_CONNECTIONS` in `paperless_client.py`): the rest is for JSON.
MAX_FILE_STREAMS = 60
MAX_FILE_STREAMS_PER_USER = 16


class FileSlot:
    """The right to have one file open. Giving it back twice counts once."""

    def __init__(self, slots: FileSlots, user: str) -> None:
        self._slots = slots
        self._user = user
        self._released = False

    def release(self) -> None:
        if not self._released:
            self._released = True
            self._slots._give_back(self._user)


@dataclass(eq=False, slots=True)
class _Waiter:
    user: str
    slot: FileSlot | None = None
    ready: anyio.Event = field(default_factory=anyio.Event)


class FileSlots:
    """Counts open files in total and per user, in memory: the gateway runs as a single process.

    Above a limit a request waits instead of failing, since a list may ask for a hundred
    thumbnails at once. Whenever a slot is given back, everybody who can go on does, in the order
    of arrival. So a free slot never has somebody waiting for it, and a user at their own limit
    holds up nobody else.
    """

    def __init__(
        self,
        wait_seconds: float,
        *,
        total: int = MAX_FILE_STREAMS,
        per_user: int = MAX_FILE_STREAMS_PER_USER,
    ) -> None:
        self._wait_seconds = wait_seconds
        self._total = total
        self._per_user = per_user
        self._open = 0
        # Only users with an open file are in here, so it does not grow with the user names.
        self._open_by_user: dict[str, int] = {}
        self._waiting: list[_Waiter] = []

    def open_files(self, user: str | None = None) -> int:
        return self._open if user is None else self._open_by_user.get(user, 0)

    async def acquire(self, user: str) -> FileSlot:
        """A slot, which the caller must release. ``rate_limited`` when none becomes free."""
        if self._has_room(user):
            return self._take(user)
        waiter = _Waiter(user)
        self._waiting.append(waiter)
        try:
            with anyio.move_on_after(self._wait_seconds):
                await waiter.ready.wait()
        except BaseException:
            # Cancelled. The slot may have been handed over in the same moment.
            if waiter.slot is not None:
                waiter.slot.release()
            raise
        finally:
            if waiter.slot is None:
                self._waiting.remove(waiter)
        if waiter.slot is None:
            raise ApiError(
                429, "rate_limited", "Too many files are open at once. Please try again later."
            )
        return waiter.slot

    def _has_room(self, user: str) -> bool:
        return self._open < self._total and self.open_files(user) < self._per_user

    def _take(self, user: str) -> FileSlot:
        self._open += 1
        self._open_by_user[user] = self.open_files(user) + 1
        return FileSlot(self, user)

    def _give_back(self, user: str) -> None:
        self._open -= 1
        self._open_by_user[user] -= 1
        if not self._open_by_user[user]:
            del self._open_by_user[user]
        still_waiting = []
        for waiter in self._waiting:
            if self._has_room(waiter.user):
                waiter.slot = self._take(waiter.user)
                waiter.ready.set()
            else:
                still_waiting.append(waiter)
        self._waiting = still_waiting
