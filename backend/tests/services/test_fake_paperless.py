"""What the web client and its tests rely on in the demo archive, and the fake's switches."""

from __future__ import annotations

import httpx
import pytest

from fake_paperless.app import create_app
from fake_paperless.seed import seed_documents
from fake_paperless.store import USERS, Store


@pytest.fixture
def fake():
    def start(app=None):
        transport = httpx.ASGITransport(app or create_app(Store()))
        return httpx.AsyncClient(transport=transport, base_url="http://fake")

    return start


def test_every_storage_path_has_documents_and_some_documents_have_none():
    store = Store()
    names = {item.id: item.name for item in store.items["storage_paths"].values()}
    assert list(names.values()) == [
        "Finance/Bank", "Finance/Taxes", "Finance/Insurance", "Home/Utilities", "Home/Contracts",
        "Home", "Car", "Health", "Work/Invoices", "Work/Travel/Receipts",
    ]  # fmt: skip
    used = [document.storage_path for document in store.documents.values()]
    assert set(used) == {*names, None}
    assert len(used) == 319
    assert 0.1 < used.count(None) / len(used) < 0.2
    statement = next(d for d in store.documents.values() if d.title.startswith("Account statement"))
    assert names[statement.storage_path] == "Finance/Bank"
    assert seed_documents() == seed_documents()


async def test_one_storage_path_is_hidden_from_the_reader(fake):
    async def names(username: str) -> set[str]:
        token = next(user.token for user in USERS if user.username == username)
        headers = {"Authorization": f"Token {token}"}
        response = await fake().get("/api/storage_paths/", headers=headers)
        return {item["name"] for item in response.json()["results"]}

    assert await names("demo") - await names("reader") == {"Health"}
    assert await names("mfa") == await names("demo")


@pytest.mark.parametrize(("value", "expected"), [("1", True), ("0", False), (None, False)])
async def test_bulk_edits_can_be_queued(fake, monkeypatch, value, expected):
    monkeypatch.delenv("FAKE_BULK_ASYNC", raising=False)
    if value is not None:
        monkeypatch.setenv("FAKE_BULK_ASYNC", value)
    app = create_app()
    assert app.state.store.bulk_async is expected
    client = fake(app)
    for mode, queued in (("async", True), ("sync", False)):
        assert (await client.post(f"/__fake__/bulk/{mode}")).json() == {"bulk": mode}
        assert app.state.store.bulk_async is queued
    assert (await client.post("/__fake__/bulk/other")).status_code == 404
