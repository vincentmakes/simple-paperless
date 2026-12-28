from __future__ import annotations

import asyncio

import httpx
import pytest

from app.core.errors import ApiError
from app.services import paperless_client
from app.services.file_slots import MAX_FILE_STREAMS, MAX_FILE_STREAMS_PER_USER, FileSlots
from tests.conftest import make_settings

LONG = 30.0


async def waiting(slots: FileSlots, user: str) -> asyncio.Task:
    """A request that has got as far as waiting for its slot."""
    task = asyncio.create_task(slots.acquire(user))
    await asyncio.sleep(0.01)
    assert not task.done()
    return task


async def test_limit_per_user():
    slots = FileSlots(0.01, total=10, per_user=2)
    for _ in range(2):
        await slots.acquire("a")
    with pytest.raises(ApiError) as error:
        await slots.acquire("a")
    assert (error.value.status_code, error.value.code) == (429, "rate_limited")
    # Somebody else is not held up.
    await slots.acquire("b")
    assert (slots.open_files("a"), slots.open_files("b"), slots.open_files()) == (2, 1, 3)


async def test_limit_in_total():
    slots = FileSlots(0.01, total=2, per_user=2)
    await slots.acquire("a")
    await slots.acquire("b")
    with pytest.raises(ApiError):
        await slots.acquire("c")
    assert slots.open_files() == 2


async def test_a_request_waits_until_a_slot_is_free():
    slots = FileSlots(LONG, total=10, per_user=1)
    first = await slots.acquire("a")
    task = await waiting(slots, "a")
    first.release()
    second = await asyncio.wait_for(task, 1)
    assert slots.open_files("a") == 1
    second.release()
    assert slots.open_files("a") == 0


async def test_who_came_first_goes_first_but_nobody_waits_for_a_user_at_their_limit():
    slots = FileSlots(LONG, total=2, per_user=1)
    slot_a, slot_b = await slots.acquire("a"), await slots.acquire("b")
    second_of_a = await waiting(slots, "a")
    first_of_c = await waiting(slots, "c")
    first_of_d = await waiting(slots, "d")
    slot_b.release()
    slot_c = await asyncio.wait_for(first_of_c, 1)
    assert not second_of_a.done() and not first_of_d.done()
    slot_a.release()
    await asyncio.wait_for(second_of_a, 1)
    slot_c.release()
    await asyncio.wait_for(first_of_d, 1)


async def test_waiting_that_was_in_vain_leaves_nothing_behind():
    slots = FileSlots(0.01, total=1, per_user=1)
    slot = await slots.acquire("a")
    for user in ("a", "b"):
        with pytest.raises(ApiError):
            await slots.acquire(user)
    slot.release()
    assert slots.open_files() == 0
    (await slots.acquire("c")).release()
    assert slots._open_by_user == {} and slots._waiting == []


@pytest.mark.parametrize("in_the_same_moment", [False, True])
async def test_a_cancelled_request_leaves_nothing_behind(in_the_same_moment):
    slots = FileSlots(LONG, total=1, per_user=1)
    slot = await slots.acquire("a")
    task = await waiting(slots, "b")
    if in_the_same_moment:
        # The slot is handed over, and the request is cancelled before it could take it.
        slot.release()
        assert slots.open_files("b") == 1
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    slot.release()
    assert slots.open_files() == 0
    assert slots._open_by_user == {} and slots._waiting == []


async def test_a_slot_given_back_twice_counts_once():
    slots = FileSlots(0.01, total=2, per_user=2)
    first = await slots.acquire("a")
    await slots.acquire("a")
    first.release()
    first.release()
    assert slots.open_files("a") == slots.open_files() == 1


async def test_users_without_open_files_are_forgotten():
    slots = FileSlots(LONG)
    for number in range(100):
        (await slots.acquire(f"user-{number}")).release()
    assert slots._open_by_user == {}


def test_files_leave_connections_for_everything_else(monkeypatch):
    """With as many files as connections, stalled downloads stop every call of every user."""
    assert MAX_FILE_STREAMS_PER_USER < MAX_FILE_STREAMS < paperless_client.MAX_CONNECTIONS
    used = {}
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kwargs: used.update(kwargs))
    paperless_client.create_http_client(make_settings())
    assert used["limits"].max_connections == paperless_client.MAX_CONNECTIONS
