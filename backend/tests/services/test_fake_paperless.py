"""What the web client and its tests rely on in the demo archive, and the fake's switches."""

from __future__ import annotations

import io
import re
import time

import httpx
import pytest
from PIL import Image

from fake_paperless.app import UpstreamError, _check_template, create_app
from fake_paperless.files import original_file, turn_pdf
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
    # Only the document itself names it.
    [listed, *others] = after["results"][0].pop("versions")
    assert (listed["id"], others) == (version, documents["results"][0].pop("versions"))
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


async def _post_rotate(client, name="demo", **body):
    return await client.post("/api/documents/rotate/", json=body, headers=_headers(name))


async def test_rotate_makes_a_new_version_of_a_pdf(fake):
    clock = [0.0]
    store = Store(clock=lambda: clock[0], task_seconds=1)
    client, headers = fake(create_app(store)), _headers("demo")

    async def turn(*documents: int, degrees: int = 90) -> list[dict]:
        """The tasks that are new afterwards, all of them finished."""
        known = {*store.tasks}
        answer = await _post_rotate(client, documents=[*documents], degrees=degrees)
        assert answer.status_code == 200 and answer.json()["result"] == "OK"
        for _ in range(2):
            clock[0] += 2
            tasks = (await client.get("/api/tasks/", headers=headers)).json()
        assert tasks[len(known)]["task_id"] == answer.json()["task_id"]
        return tasks[len(known) :]

    async def image(number: int) -> Image.Image:
        thumb = await client.get(f"/api/documents/{number}/thumb/", headers=headers)
        return Image.open(io.BytesIO(thumb.content))

    count, upright = len(store.documents), await image(1)
    [operation, consumed] = await turn(1)
    assert (operation["task_name"], operation["status"]) == ("bulk_update", "SUCCESS")
    assert (consumed["task_name"], consumed["task_file_name"]) == ("consume_file", "1_rotated.pdf")
    [version] = store.versions[1]
    assert consumed["related_document"] == str(version.id)
    assert (version.tags, version.correspondent, len(store.documents)) == ([], None, count)
    # Clockwise: the coloured edge at the top is now on the right.
    turned = await image(1)
    assert turned.size == upright.size[::-1]
    side, top = turned.getpixel((turned.width - 5, 30)), upright.getpixel((30, 5))
    assert all(abs(a - b) < 12 for a, b in zip(side, top, strict=True))

    # Each time on top of how the pages stand.
    await turn(1, degrees=270)
    assert (await image(1)).size == upright.size
    assert len(store.versions[1]) == 2

    # Not a PDF, also with an archived one beside it: passed over, and still a success.
    photos = [d for d in store.documents.values() if d.mime_type == "image/jpeg"]
    scan = next(d for d in photos if d.archived_scan)
    [operation] = await turn(photos[0].id, scan.id)
    assert operation["status"] == "SUCCESS" and scan.id not in store.versions

    store.documents[2].upload = b"%PDF-1.4 damaged"
    [operation] = await turn(2)
    assert operation["status"] == "FAILURE"
    assert operation["result"].startswith("Rotation failed for document(s): [2]")


async def test_what_rotate_refuses(fake):
    app = create_app(Store())
    client = fake(app)
    for body in (
        {"degrees": 90}, {"documents": [1]}, {"documents": [1], "degrees": 45},
        {"documents": [1], "degrees": "x"}, {"documents": [999999], "degrees": 90},
        {"documents": [1, 1], "degrees": 90},
    ):  # fmt: skip
        assert (await _post_rotate(client, **body)).status_code == 400
    # Under the name of the field, together with what is wrong in the others.
    answer = await _post_rotate(client, documents=[1, 999999], degrees=45)
    assert answer.json() == {
        "documents": ["Some documents in documents don't exist or were specified twice."],
        "degrees": ["degrees must be a multiple of 90"],
    }
    for name, owner, status in (
        ("reader", 2, 403), ("demo", 2, 403), ("demo", 1, 200), ("demo", None, 200), ("mfa", 1, 200)
    ):  # fmt: skip
        app.state.store.documents[1].owner = owner
        answer = await _post_rotate(client, name, documents=[1], degrees=-90)
        assert answer.status_code == status
        assert status == 200 or answer.text == "Insufficient permissions"


async def test_a_document_that_is_not_shared_for_changes(fake):
    app = create_app(Store())
    client, document = fake(app), app.state.store.documents[1]
    url = "/api/documents/1/"
    for owner, shared, change, rotate in (
        (2, True, 200, 403), (2, False, 403, 403), (1, False, 200, 200), (None, False, 200, 200)
    ):  # fmt: skip
        document.owner, document.shared = owner, shared
        seen = (await client.get(url, headers=_headers("demo"))).json()
        assert seen["user_can_change"] is (change == 200)
        answer = await client.patch(url, json={"title": "x"}, headers=_headers("demo"))
        assert answer.status_code == change
        assert (await _post_rotate(client, documents=[1], degrees=90)).status_code == rotate
        assert (await _post_rotate(client, "reader", documents=[1], degrees=90)).status_code == 403
        assert (await _post_rotate(client, "mfa", documents=[1], degrees=90)).status_code == 200


def test_a_turned_pdf_can_be_turned_again():
    store = Store()
    data = original_file(store.documents[1])
    once = turn_pdf(data, 90)
    twice = turn_pdf(once, 180)
    assert once.startswith(data) and twice.startswith(once)
    assert b"/Rotate 270" in twice[len(once) :]
    # The index says where the new objects are.
    start = int(re.findall(rb"startxref\s+(\d+)", twice)[-1])
    assert twice[start:].startswith(b"xref\n")
    [(number, offset)] = re.findall(rb"\n(\d+) 1\n(\d{10}) 00000 n", twice[start:])[:1]
    assert twice[int(offset) :].startswith(number + b" 0 obj")
    with pytest.raises(ValueError):
        turn_pdf(b"%PDF-", 90)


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


@pytest.mark.parametrize("headers", [{}, {"Authorization": "Token wrong"}])
async def test_a_401_asks_for_a_token(fake, headers):
    """As in the source of 3.6.3. Apple's network code may lose the body of a 401 that asks."""
    response = await fake().get("/api/ui_settings/", headers=headers)
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Token"
    assert set(response.json()) == {"detail"}
