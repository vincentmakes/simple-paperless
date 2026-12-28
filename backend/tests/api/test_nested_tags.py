"""Tags with a parent, on a server that has them and on one that does not."""

from __future__ import annotations

import json

import httpx
import pytest

from tests.conftest import assert_error

URL = "/api/v1/tags"


def sent(upstream) -> dict:
    return json.loads(upstream.last.content)


@pytest.fixture
def ids(store) -> dict[str, int]:
    return {tag.name: tag.id for tag in store.items["tags"].values()}


async def tags(client) -> dict[str, dict]:
    results = (await client.get(URL)).json()["results"]
    names = [tag["name"] for tag in results]
    assert len(names) == len(set(names))
    return {tag["name"]: tag for tag in results}


async def test_every_tag_is_listed_once_with_its_parent(client, store, ids):
    found = await tags(client)
    assert len(found) == len(store.items["tags"])
    assert found["Tax 2024"] == {
        "id": ids["Tax 2024"], "name": "Tax 2024", "color": "#b15928", "text_color": "#ffffff",
        "is_inbox_tag": False, "parent": ids["Taxes"], "document_count": 23,
        "user_can_change": True,
    }  # fmt: skip
    assert found["Taxes"]["parent"] == ids["Money"]
    assert found["Money"]["parent"] is None
    # Documents have the parents of their tags, so the count of a parent covers what is below.
    assert found["Money"]["document_count"] == 141
    assert found["Taxes"]["document_count"] == 54


async def test_a_parent_the_user_may_not_see_is_still_named(reader, store, ids):
    store.items["tags"][ids["Money"]].private = True
    found = await tags(reader)
    assert "Money" not in found
    assert found["Bank"]["parent"] == ids["Money"]


async def test_create_below_another_tag(client, upstream, ids):
    body = {"name": "Tax 2026", "parent": ids["Taxes"]}
    response = await client.post(URL, json=body)
    assert response.status_code == 201
    assert response.json()["parent"] == ids["Taxes"]
    assert sent(upstream) == body


async def test_a_new_parent_and_none(client, upstream, store, ids):
    url = f"{URL}/{ids['Insurance']}"
    insured = store.documents_with("tags", ids["Insurance"])
    response = await client.patch(url, json={"parent": ids["Taxes"]})
    assert response.json()["parent"] == ids["Taxes"]
    assert sent(upstream) == {"parent": ids["Taxes"]}
    assert all({ids["Taxes"], ids["Money"]} <= set(document.tags) for document in insured)

    # Not sent is not null.
    response = await client.patch(url, json={"name": "Insurances"})
    assert response.json()["parent"] == ids["Taxes"]
    assert sent(upstream) == {"name": "Insurances"}

    response = await client.patch(url, json={"parent": None})
    assert response.json()["parent"] is None
    assert sent(upstream) == {"parent": None}
    # The documents keep the tags they got.
    assert all(ids["Money"] in document.tags for document in insured)


async def test_a_parent_the_server_refuses(client, ids):
    async def refusal(method: str, url: str, body: dict) -> list[str]:
        response = await client.request(method, url, json=body)
        detail = assert_error(response, 400, "validation_error")
        assert set(detail["fields"]) == {"parent"}
        assert detail["message"] == detail["fields"]["parent"][0]
        return detail["fields"]["parent"]

    money = f"{URL}/{ids['Money']}"
    assert await refusal("PATCH", money, {"parent": ids["Money"]}) == [
        "Cannot set itself as parent."
    ]
    assert await refusal("PATCH", money, {"parent": ids["Tax 2024"]}) == [
        "Cannot set parent to a descendant."
    ]
    # Money ─ Taxes ─ Tax 2024 ─ level 4 ─ level 5
    parent = ids["Tax 2024"]
    for level in (4, 5):
        body = {"name": f"Level {level}", "parent": parent}
        parent = (await client.post(URL, json=body)).json()["id"]
    too_deep = ["Maximum nesting depth exceeded."]
    assert await refusal("POST", URL, {"name": "Level 6", "parent": parent}) == too_deep
    # The tag itself would fit below "Home", but not what is below it.
    assert await refusal("PATCH", money, {"parent": ids["Home"]}) == too_deep
    unknown = await refusal("POST", URL, {"name": "x", "parent": 999})
    assert "does not exist" in unknown[0]


@pytest.mark.parametrize("parent", [0, -1, "x", 1.5, [1], 2_147_483_648])
async def test_rejected_parent(client, upstream, parent):
    for method, url in (("POST", URL), ("PATCH", f"{URL}/1")):
        response = await client.request(method, url, json={"name": "x", "parent": parent})
        assert_error(response, 422, "invalid_request")
    assert upstream.requests == []


async def test_deleting_a_tag_deletes_those_below_it(client, store, ids):
    documents = len(store.documents)
    assert (await client.delete(f"{URL}/{ids['Money']}")).status_code == 204
    gone = {
        "Money", "Bank", "Statements", "Cards", "Insurance", "Household", "Motor",
        "Taxes", "Tax 2024", "Tax 2025", "Deductions", "Prepayments",
    }  # fmt: skip
    assert set(ids) - set(await tags(client)) == gone
    assert len(store.documents) == documents
    left = {tag for document in store.documents.values() for tag in document.tags}
    assert not left & {ids[name] for name in gone}


async def test_deleting_needs_the_permission_for_every_tag_below(client, store, ids):
    store.items["tags"][ids["Tax 2024"]].owner = 3
    found = await tags(client)
    assert found["Money"]["user_can_change"] and not found["Tax 2024"]["user_can_change"]
    for name in ("Money", "Tax 2024"):
        response = await client.delete(f"{URL}/{ids[name]}")
        assert_error(response, 403, "permission_denied")
    response = await client.patch(f"{URL}/{ids['Tax 2024']}", json={"parent": None})
    assert_error(response, 403, "permission_denied")
    assert set(await tags(client)) == set(ids)


async def test_the_tags_of_a_document_follow_the_tree(client, ids):
    untagged = (await client.get("/api/v1/documents?untagged=true")).json()["results"][0]["id"]
    url = f"/api/v1/documents/{untagged}"

    async def patch(*names: str) -> set[int]:
        response = await client.patch(url, json={"tags": [ids[name] for name in names]})
        return set(response.json()["tags"])

    taxes = {ids["Money"], ids["Taxes"], ids["Tax 2024"]}
    assert await patch("Tax 2024") == taxes
    assert await patch("Tax 2024", "Taxes") == set()
    assert await patch("Money") == {ids["Money"]}
    assert await patch("Bank") == {ids["Money"], ids["Bank"]}


async def test_a_bulk_edit_follows_the_tree(client, store, ids):
    document = store.documents_with("tags", ids["Bank"])[0]
    before = set(document.tags)

    async def modify(**changes: list[int]) -> set[int]:
        body = {"documents": [document.id], "action": "modify_tags", **changes}
        assert (await client.post("/api/v1/documents/bulk-edit", json=body)).status_code == 200
        return set(document.tags)

    added = {ids["Tax 2024"], ids["Taxes"]}
    assert await modify(add_tags=[ids["Tax 2024"]]) == before | added
    removed = added | {ids["Money"], ids["Bank"], ids["Statements"]}
    assert await modify(remove_tags=[ids["Money"]]) == before - removed


async def test_an_uploaded_document_gets_the_parents_too(client, clock, ids):
    files = {"file": ("scan.pdf", b"%PDF-1.4", "application/pdf")}
    task = await client.post(
        "/api/v1/documents/upload", files=files, data={"tags": str(ids["Tax 2025"])}
    )
    clock.now += 20
    done = (await client.get(f"/api/v1/tasks/{task.json()['task_id']}")).json()
    document = (await client.get(f"/api/v1/documents/{done['document_id']}")).json()
    names = ("Inbox", "Tax 2025", "Taxes", "Money")
    assert set(document["tags"]) == {ids[name] for name in names}


async def test_a_parent_of_an_unknown_kind_is_the_servers_error(client, upstream):
    tag = {"id": 1, "name": "x", "parent": {"id": 2}}
    upstream.override = lambda _: httpx.Response(200, json={"next": None, "results": [tag]})
    assert_error(await client.get(URL), 502, "paperless_error")
