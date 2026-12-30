"""What the web client and its tests rely on in the demo archive, and the fake's switches."""

from __future__ import annotations

import re
import time

import httpx
import pytest

from fake_paperless.app import UpstreamError, _check_template, create_app
from fake_paperless.seed import TAG_PARENTS, seed_documents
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
        "Finance/Bank/Cards", "Finance/Taxes/2024", "Finance/Taxes/2025",
        "Finance/Taxes/2025/Receipts", "Home/Utilities/Power", "Home/Utilities/Water",
        "Home/Devices", "Home/Devices/Manuals", "Work/Clients/Brightside Studio",
        "Work/Clients/Brightside Studio/Invoices", "Work/Clients/Orchard & Finch/Invoices",
        "Work/Clients/Meridian Publishing/Invoices", "Car/Service", "Car/Parking",
    ]  # fmt: skip
    used = [document.storage_path for document in store.documents.values()]
    assert set(used) == {*names, None}
    assert len(used) == 375
    assert 0.1 < used.count(None) / len(used) < 0.2
    statement = next(d for d in store.documents.values() if d.title.startswith("Account statement"))
    assert names[statement.storage_path] == "Finance/Bank"
    assert seed_documents() == seed_documents()
    # Folders inside each other, four deep. Several are a storage path as well.
    assert max(name.count("/") for name in names.values()) == 3
    folders = {name.rsplit("/", 1)[0] for name in names.values() if "/" in name}
    assert folders & set(names.values()) == {
        "Car", "Finance/Bank", "Finance/Taxes", "Finance/Taxes/2025", "Home", "Home/Devices",
        "Home/Utilities", "Work/Clients/Brightside Studio",
    }  # fmt: skip
    # The deep ones look used as well.
    assert min(used.count(number) for number in list(names)[10:]) >= 5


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


def _headers(username: str) -> dict[str, str]:
    token = next(user.token for user in USERS if user.username == username)
    return {"Authorization": f"Token {token}"}


VIEW = {"name": "x", "show_on_dashboard": False, "show_in_sidebar": False, "filter_rules": []}


async def test_who_sees_which_saved_view(fake):
    async def seen(username: str) -> dict[int, bool]:
        response = await fake().get("/api/saved_views/", headers=_headers(username))
        return {view["id"]: view["user_can_change"] for view in response.json()["results"]}

    assert await seen("demo") == dict.fromkeys([4, 5, 3, 1, 2], True)
    assert await seen("mfa") == await seen("demo")
    assert await seen("reader") == {3: False}
    response = await fake().get("/api/saved_views/1/", headers=_headers("reader"))
    assert response.status_code == 404


async def test_a_saved_view_without_an_owner_is_everybodys(fake):
    client = fake()
    for body, owner, status in ((VIEW, 1, 404), ({**VIEW, "name": "y", "owner": None}, None, 200)):
        view = await client.post("/api/saved_views/", json=body, headers=_headers("demo"))
        assert (view.status_code, view.json()["owner"]) == (201, owner)
        response = await client.get(
            f"/api/saved_views/{view.json()['id']}/", headers=_headers("reader")
        )
        assert response.status_code == status


@pytest.mark.parametrize("field", VIEW)
async def test_a_new_saved_view_needs_all_of_these(fake, field):
    body = {name: value for name, value in VIEW.items() if name != field}
    response = await fake().post("/api/saved_views/", json=body, headers=_headers("demo"))
    assert response.status_code == 400
    assert response.json() == {field: ["This field is required."]}


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"name": "x" * 129}, "name"),
        ({"name": ""}, "name"),
        ({"name": "Finance"}, "error"),
        ({"filter_rules": {}}, "filter_rules"),
        ({"filter_rules": [{"value": "1"}]}, "filter_rules"),
        ({"filter_rules": [{"rule_type": 51, "value": "1"}]}, "filter_rules"),
        ({"filter_rules": [{"rule_type": 7, "value": False}]}, "filter_rules"),
        ({"filter_rules": [{"rule_type": 20, "value": "x" * 256}]}, "filter_rules"),
    ],
)
async def test_a_saved_view_the_server_refuses(fake, changes, field):
    client = fake()
    for response in (
        await client.post("/api/saved_views/", json={**VIEW, **changes}, headers=_headers("demo")),
        await client.patch("/api/saved_views/1/", json=changes, headers=_headers("demo")),
    ):
        assert response.status_code == 400
        assert set(response.json()) == {field}


async def test_new_rules_replace_all_and_a_rename_none(fake):
    async def patch(body: dict) -> list[dict]:
        url = "/api/saved_views/5/"
        response = await client.patch(url, json=body, headers=_headers("demo"))
        return response.json()["filter_rules"]

    client = fake()
    assert len(await patch({"name": "Contracts"})) == 2
    rule = {"rule_type": 3, "value": None}
    assert await patch({"filter_rules": [rule]}) == [rule]


def test_the_tags_form_four_branches_and_documents_have_the_parents():
    store = Store()
    tags = store.items["tags"]
    names = {tag.id: tag.name for tag in tags.values()}
    parents = {tag.name: names[tag.parent] for tag in tags.values() if tag.parent}
    assert parents == TAG_PARENTS
    tree = store.tag_tree()
    assert [names[tag] for tag in tree.above(4)] == ["Taxes", "Money"]
    assert set(parents.values()) - set(parents) == {"Car", "Home", "Money", "Work"}
    # One less than the server allows, so that nesting can be tried by hand below any tag.
    deepest = {parents[names[tag]] for tag in names if len(tree.above(tag)) == 3}
    assert deepest == {"Tax 2025", "Brightside Studio"}
    assert max(len(tree.above(tag)) for tag in names) == 3
    for document in store.documents.values():
        assert tree.with_above(document.tags) == set(document.tags)
    counts = {names[tag]: len(store.documents_with("tags", tag)) for tag in names}
    # "Home" has documents that are in none of the tags below it; "Money" has none.
    assert counts["Home"] > counts["Utilities"] + counts["Devices"]
    below = {tag for tag in names if parents.get(names[tag]) == "Money"}
    in_money = [document for document in store.documents.values() if below & set(document.tags)]
    assert counts["Money"] == len(in_money) == 141
    # Every tag of the branches has more than a token document.
    assert min(counts[name] for name in parents) >= 4


async def test_the_list_has_every_tag_at_the_top_and_children_once_more(fake):
    body = (await fake().get("/api/tags/?page_size=5", headers=_headers("demo"))).json()
    assert len(body["results"]) == 5
    assert body["count"] == body["display_count"] == len(body["all"]) == 36
    money = (await fake().get("/api/tags/?page_size=99", headers=_headers("demo"))).json()
    money = next(tag for tag in money["results"] if tag["name"] == "Money")
    assert [tag["name"] for tag in money["children"]] == ["Bank", "Insurance", "Taxes"]
    taxes = money["children"][2]["children"]
    assert [tag["name"] for tag in taxes] == ["Tax 2024", "Tax 2025"]
    assert [tag["name"] for tag in taxes[1]["children"]] == ["Deductions", "Prepayments"]


@pytest.mark.parametrize("version", [None, "3.4.2"])
async def test_the_version_it_reports(fake, monkeypatch, version):
    monkeypatch.delenv("FAKE_VERSION", raising=False)
    if version:
        monkeypatch.setenv("FAKE_VERSION", version)
    response = await fake(create_app()).get("/api/ui_settings/", headers=_headers("demo"))
    expected = version or "3.6.3"
    assert response.headers["X-Version"] == expected
    assert response.json()["settings"]["version"] == expected


STORAGE_PATH = {"name": "x", "path": "x/{{ title }}"}


@pytest.mark.parametrize(
    ("collection", "body"),
    [
        ("tags", {"name": "x"}),
        ("correspondents", {"name": "x"}),
        ("storage_paths", STORAGE_PATH),
        ("saved_views", VIEW),
    ],
)
async def test_an_id_is_never_given_twice(fake, collection, body):
    client = fake()
    ids = []
    for _ in range(3):
        answer = await client.post(f"/api/{collection}/", json=body, headers=_headers("demo"))
        assert answer.status_code == 201
        ids.append(answer.json()["id"])
        url = f"/api/{collection}/{ids[-1]}/"
        assert (await client.delete(url, headers=_headers("demo"))).status_code == 204
        # A second delete with the same number hits nothing, whatever was created meanwhile.
        assert (await client.delete(url, headers=_headers("demo"))).status_code == 404
    assert ids == [ids[0], ids[0] + 1, ids[0] + 2]


async def test_a_tag_cannot_get_above_itself(fake):
    client = fake()

    async def send(method: str, url: str, body: dict) -> httpx.Response:
        return await client.request(method, url, json=body, headers=_headers("demo"))

    top = (await send("POST", "/api/tags/", {"name": "top"})).json()["id"]
    below = (await send("POST", "/api/tags/", {"name": "below", "parent": top})).json()["id"]
    for tag, parent in ((top, top), (top, below)):
        answer = await send("PATCH", f"/api/tags/{tag}/", {"parent": parent})
        assert (answer.status_code, set(answer.json())) == (400, {"parent"})
    # The id is not a field that can be written.
    answer = await send("PATCH", f"/api/tags/{below}/", {"id": top})
    assert (answer.status_code, answer.json()["id"], answer.json()["parent"]) == (200, below, top)
    answer = await send("POST", "/api/tags/", {"name": "other", "id": top})
    assert (answer.status_code, answer.json()["id"]) == (201, below + 1)


def test_each_user_has_a_token_that_looks_real():
    tokens = [user.token for user in USERS]
    assert all(re.fullmatch("[0-9a-f]{40}", token) for token in tokens)
    assert len(set(tokens)) == len(USERS)


@pytest.mark.parametrize(
    ("template", "stored"),
    [
        ("plain/folder", "plain/folder"),
        (" travel/{{ title }} ", "travel/{{ title }}"),
        ("car/{{ created_year }}/{{ title }}", "car/{{ created_year }}/{{ title }}"),
        ("{{title}}{{asn}}", "{{title}}{{asn}}"),
        ("{{ title }} / {{ asn|upper }}", "{{ title }} / {{ asn|upper }}"),
        ("{{ document.title }}", "{{ document.title }}"),
        ("{{ tag_list[0] }}", "{{ tag_list[0] }}"),
        # A line break may surround the template, but not stand inside an expression.
        ("\n{{ title }}\n", "{{ title }}"),
        ("{{ title }}\n{{ asn }}", "{{ title }}\n{{ asn }}"),
        ("{{ title\r}}", "{{ title\r}}"),
        # The old style.
        ("{created_year}/{title}", "{{ created_year }}/{{ title }}"),
        ("{title}/{{ asn }}", "{{ title }}/{{ asn }}"),
        # Braces that belong to no expression are text.
        ("{{title}}}}", "{{title}}}}"),
        ("{{title}}}", "{{title}}}"),
        ("}}{{ title }}", "}}{{ title }}"),
        ("{ title }", "{ title }"),
        ("{", "{"),
        ("}}", "}}"),
        ("{{ title }}{", "{{ title }}{"),
        ("a/..b", "a/..b"),
    ],
)
def test_a_template_that_is_accepted(template, stored):
    assert _check_template(template) == stored


@pytest.mark.parametrize(
    "template",
    [
        "{{ nonsense }}/x", "{nonsense}", "{{ title }} / {{ b|upper }}",
        "{{}}", "{{ }}", "{}", "{{ |upper }}",
        "{{", "{{ title", "{{ title }", "{{ title }}/{{ asn", "{{ title {{ asn }}",
        "{{{{title}}}}", "{{{{ title }}", "{{{title}}", "{{{title}}}", "{{{{}}", "{{{",
        "{{ title\n}}", "{{\ntitle }}", "{{ title\n{{ asn }}", "{{ title }}{{ asn\n}}",
        "/etc/{{ title }}", "../{{ title }}", "{{ title }}/../x", "..",
    ],
)  # fmt: skip
def test_a_template_that_is_refused(template):
    with pytest.raises(UpstreamError) as refusal:
        _check_template(template)
    assert refusal.value.status_code == 400
    assert refusal.value.body == {"path": ["Invalid variable detected."]}


def test_a_hostile_template_is_refused_quickly():
    """Looking for the end again at every opening brace took minutes for this one."""
    started = time.perf_counter()
    with pytest.raises(UpstreamError):
        _check_template("{{{{a" * 40_000)
    # Milliseconds are normal. The bound leaves room for a slow machine.
    assert time.perf_counter() - started < 2


async def test_selection_data_is_about_all_matches(fake):
    client, headers = fake(), _headers("reader")
    params = {"page_size": 1, "fields": "id", "is_in_inbox": "true"}
    page = (await client.get("/api/documents/", params=params, headers=headers)).json()
    assert "selection_data" not in page
    params["include_selection_data"] = "true"
    page = (await client.get("/api/documents/", params=params, headers=headers)).json()
    assert page["count"] > len(page["results"]) == 1
    data = page["selection_data"]
    store = Store()
    assert data.keys() == {f"selected_{kind}" for kind in (*store.items, "custom_fields")}
    for kind, items in store.items.items():
        # Every item, also one without documents and the storage path `reader` may not see.
        assert [entry["id"] for entry in data[f"selected_{kind}"]] == list(items)
    tags = {entry["id"]: entry["document_count"] for entry in data["selected_tags"]}
    inbox = next(tag.id for tag in store.items["tags"].values() if tag.is_inbox_tag)
    assert tags[inbox] == page["count"]
    assert 0 in tags.values()


async def test_old_versions_are_counted_by_the_lists_and_shown_nowhere(fake):
    client, headers = fake(), _headers("demo")
    kinds = ("tags", "correspondents", "document_types", "storage_paths")

    async def state() -> tuple[dict, dict[str, int]]:
        params = {"page_size": 1000, "include_selection_data": "true"}
        documents = (await client.get("/api/documents/", params=params, headers=headers)).json()
        counts = {}
        for kind in kinds:
            url = f"/api/{kind}/?page_size=1000"
            for item in (await client.get(url, headers=headers)).json()["results"]:
                counts[kind, item["id"]] = item["document_count"]
        return documents, counts

    documents, counts = await state()
    values = {"tags": [1, 2], "correspondent": 3, "document_type": 4, "storage_path": 5}
    url = f"/__fake__/documents/{documents['results'][0]['id']}/versions"
    created = await client.post(url, json=values)
    assert created.status_code == 201
    version = created.json()["id"]

    after, more = await state()
    assert after == documents
    changed = {key for key in counts if more[key] != counts[key]}
    assert changed == {
        ("tags", 1), ("tags", 2), ("correspondents", 3), ("document_types", 4), ("storage_paths", 5)
    }  # fmt: skip
    assert all(more[key] == counts[key] + 1 for key in changed)
    assert (await client.get(f"/api/documents/{version}/", headers=headers)).status_code == 404

    # The versions go with the document, and nothing else is counted for them any more.
    document = documents["results"][0]
    await client.delete(f"/api/documents/{document['id']}/", headers=headers)
    _, left = await state()
    assert all(
        left["tags", tag] == counts["tags", tag] - (tag in document["tags"]) for tag in (1, 2)
    )


async def test_an_old_version_has_what_the_document_has_unless_told_otherwise(fake):
    app = create_app(Store())
    client, store = fake(app), app.state.store
    await client.post("/__fake__/documents/1/versions")
    await client.post("/__fake__/documents/1/versions", json={"tags": []})
    [same, bare] = store.versions[1]
    assert (same.tags, bare.tags) == (store.documents[1].tags, [])
    assert same.correspondent == bare.correspondent == store.documents[1].correspondent
    assert (await client.post("/__fake__/documents/999999/versions")).status_code == 404
    for values in ({"title": "x"}, {"tags": [999]}):
        answer = await client.post("/__fake__/documents/1/versions", json=values)
        assert answer.status_code == 400


@pytest.mark.parametrize(
    "body",
    [
        "[]", "5", "null", '"tags"', "{", "\udcff", '{"tags": null}', '{"tags": 5}',
        '{"tags": "12"}', '{"tags": [[1]]}', '{"tags": [true]}', '{"correspondent": [1]}',
        '{"storage_path": "1"}',
    ],
)  # fmt: skip
async def test_an_old_version_that_cannot_be_read_is_refused(fake, body):
    app = create_app(Store())
    content = body.encode("utf-8", "surrogateescape")
    answer = await fake(app).post("/__fake__/documents/1/versions", content=content)
    assert answer.status_code == 400
    assert app.state.store.versions == {}


async def test_stored_settings_replace_the_ones_before(fake):
    client, url = fake(), "/api/ui_settings/"

    async def store(name: str, body: dict) -> int:
        return (await client.post(url, json=body, headers=_headers(name))).status_code

    async def settings(name: str) -> dict:
        return (await client.get(url, headers=_headers(name))).json()["settings"]

    own = {"version": "3.6.3", "app_title": None}
    assert await store("demo", {"settings": {"a": {"b": 1}, "version": "9"}}) == 200
    assert await settings("demo") == {"a": {"b": 1}, **own}
    assert await store("demo", {"settings": {"c": 2}}) == 200
    # Not merged: whoever leaves something out deletes it.
    assert await settings("demo") == {"c": 2, **own}
    for refused in ({}, {"settings": None}, {"settings": [1]}):
        assert await store("demo", refused) == 400
    assert await settings("mfa") == own
    assert await store("reader", {"settings": {"a": 1}}) == 403
    assert await settings("reader") == own
