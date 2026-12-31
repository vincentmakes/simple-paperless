"""Saved views: what the client sees, and above all what is sent to Paperless-ngx."""

from __future__ import annotations

import json

import httpx
import pytest

from fake_paperless.seed import SavedView
from fake_paperless.store import USERS
from tests.conftest import assert_error, sign_in

URL = "/api/v1/saved-views"
UPSTREAM = "/api/saved_views/"
SETTINGS = "/api/ui_settings/"
CUSTOM = '["Notice period", "exists", true]'


def sent(upstream) -> list[tuple[str, str]]:
    return [(request.method, request.url.path) for request in upstream.requests]


def body_of(request) -> dict:
    return json.loads(request.content)


def rules(*pairs) -> list[dict]:
    return [{"rule_type": kind, "value": value} for kind, value in pairs]


DEMO = [
    {"id": 4, "name": "Bank statements, oldest first",
     "filters": {"correspondents": [5], "document_types": [3]}, "ordering": "created",
     "unsupported": 0, "owner": 1, "user_can_change": True},
    {"id": 5, "name": "Contracts with a notice period (made in Paperless-ngx)",
     "filters": {"tags_all": [9]}, "ordering": "-created",
     "unsupported": 1, "owner": 1, "user_can_change": True},
    {"id": 3, "name": "Finance", "filters": {"storage_paths": [1, 2, 3, 11, 12, 13, 14]},
     "ordering": "-created", "unsupported": 0, "owner": 1, "user_can_change": True},
    {"id": 1, "name": "Inbox", "filters": {"tags_any": [1]}, "ordering": "-added",
     "unsupported": 0, "owner": 1, "user_can_change": True},
    {"id": 2, "name": "Invoices this year",
     "filters": {"document_types": [1], "created_from": "2026-01-01"}, "ordering": "-created",
     "unsupported": 0, "owner": 1, "user_can_change": True},
]  # fmt: skip


async def test_list(client, upstream):
    assert (await client.get(URL)).json() == {"results": DEMO}
    # Side by side, so in any order.
    assert sorted(sent(upstream)) == [("GET", UPSTREAM), ("GET", SETTINGS)]
    views = next(request for request in upstream.requests if request.url.path == UPSTREAM)
    # Never `full_perms`: older servers then leave out `user_can_change`.
    assert set(views.url.params) == {"page", "page_size"}


async def test_list_as_a_reader(reader):
    assert (await reader.get(URL)).json() == {"results": [{**DEMO[2], "user_can_change": False}]}


async def test_the_whole_list_in_the_order_of_the_server(client, upstream):
    def page(request):
        if request.url.path != UPSTREAM:
            return None
        number = int(request.url.params["page"])
        view = {"id": number, "name": "ba"[number - 1], "filter_rules": [], "sort_field": "score"}
        more = "http://unreachable.invalid/" if number == 1 else None
        return httpx.Response(200, json={"next": more, "results": [view]})

    upstream.override = page
    results = (await client.get(URL)).json()["results"]
    assert [view["name"] for view in results] == ["b", "a"]
    # Older servers say neither who owns a view nor whether it can be changed.
    assert results[0] == {
        "id": 1, "name": "b", "filters": {}, "ordering": None,
        "unsupported": 0, "owner": None, "user_can_change": True,
    }  # fmt: skip


async def test_create_sends_exactly_what_is_needed(client, upstream):
    response = await client.post(
        URL,
        json={
            "name": " Rent ",
            "filters": {"tags_all": [3, 5], "untagged": False, "query": " rent ",
                        "no_storage_path": True, "created_to": "2026-06-30"},
            "ordering": "-title",
        },
    )  # fmt: skip
    assert response.status_code == 201
    assert response.json() == {
        "id": 6, "name": "Rent",
        "filters": {"query": "rent", "tags_all": [3, 5], "no_storage_path": True,
                    "created_to": "2026-06-30"},
        "ordering": "-title", "unsupported": 0, "owner": 1, "user_can_change": True,
    }  # fmt: skip
    assert sent(upstream) == [("POST", UPSTREAM)]
    assert not upstream.last.url.query
    # No `owner`: null would make the view everybody's. Both `show_*`: 2.x servers require them.
    assert body_of(upstream.last) == {
        "name": "Rent",
        "show_on_dashboard": False,
        "show_in_sidebar": False,
        "sort_field": "title",
        "sort_reverse": True,
        "filter_rules": rules(
            (20, "rent"), (6, "3"), (6, "5"), (25, None), (43, "2026-06-30")
        ),
    }  # fmt: skip


async def test_create_without_an_order(client, upstream):
    created = (await client.post(URL, json={"name": "All", "filters": {}})).json()
    assert (created["filters"], created["ordering"]) == ({}, "-created")
    body = body_of(upstream.last)
    # Never null: Paperless-ngx takes it, but the web interface does not expect it.
    assert (body["sort_field"], body["sort_reverse"], body["filter_rules"]) == ("created", True, [])


async def test_rename_sends_the_name_only(client, upstream):
    response = await client.patch(f"{URL}/5", json={"name": "Contracts"})
    assert response.json() == {**DEMO[1], "name": "Contracts"}
    assert sent(upstream) == [("PATCH", f"{UPSTREAM}5/")]
    assert body_of(upstream.last) == {"name": "Contracts"}
    assert not upstream.last.url.query


async def test_new_filters_keep_the_rules_that_cannot_be_shown(client, upstream, store):
    response = await client.patch(f"{URL}/5", json={"filters": {"tags_all": [9, 11]}})
    assert response.status_code == 200
    assert response.json() == {**DEMO[1], "filters": {"tags_all": [9, 11]}}
    assert sent(upstream) == [("GET", f"{UPSTREAM}5/"), ("PATCH", f"{UPSTREAM}5/")]
    expected = rules((42, CUSTOM), (6, "9"), (6, "11"))
    assert body_of(upstream.last) == {"filter_rules": expected}
    assert not any(request.url.query for request in upstream.requests)
    assert store.saved_views[5].show_in_sidebar is True

    response = await client.patch(f"{URL}/5", json={"filters": {}})
    assert (response.json()["filters"], response.json()["unsupported"]) == ({}, 1)
    assert body_of(upstream.last) == {"filter_rules": rules((42, CUSTOM))}


async def test_order(client, upstream, store):
    response = await client.patch(f"{URL}/4", json={"ordering": "-correspondent__name"})
    assert response.json()["ordering"] == "-correspondent__name"
    assert body_of(upstream.last) == {"sort_field": "correspondent__name", "sort_reverse": True}

    # One that is not offered here is not lost by saving something else.
    store.saved_views[4].sort_field = "custom_field_3"
    response = await client.patch(f"{URL}/4", json={"filters": {}, "ordering": None})
    assert response.json()["ordering"] is None
    assert body_of(upstream.last) == {"filter_rules": []}
    assert store.saved_views[4].sort_field == "custom_field_3"


async def test_everything_at_once(client, upstream):
    changes = {"name": "Bank", "filters": {"storage_paths": [1]}, "ordering": "added"}
    response = await client.patch(f"{URL}/4", json=changes)
    assert changes.items() <= response.json().items()
    assert body_of(upstream.last) == {
        "name": "Bank", "sort_field": "added", "sort_reverse": False,
        "filter_rules": rules((30, "1")),
    }  # fmt: skip


async def test_the_inbox_is_saved_as_its_tags(client, upstream, store):
    store.items["tags"][14].is_inbox_tag = True
    body = {"name": "New mail", "filters": {"inbox": True}}
    response = await client.post(URL, json=body)
    assert response.json()["filters"] == {"tags_any": [1, 14]}
    assert sent(upstream) == [("GET", "/api/tags/"), ("POST", UPSTREAM)]
    assert body_of(upstream.last)["filter_rules"] == rules((22, "1"), (22, "14"))
    response = await client.patch(f"{URL}/4", json={"filters": {"inbox": True}})
    assert body_of(upstream.last)["filter_rules"] == rules((22, "1"), (22, "14"))


async def test_the_inbox_without_an_inbox_tag(client, upstream, store):
    store.items["tags"][1].is_inbox_tag = False
    for response in (
        await client.post(URL, json={"name": "x", "filters": {"inbox": True}}),
        await client.patch(f"{URL}/1", json={"filters": {"inbox": True}}),
    ):
        assert "inbox" in assert_error(response, 400, "validation_error")["fields"]
    assert {request.method for request in upstream.requests} == {"GET"}


@pytest.mark.parametrize(
    ("filters", "field"),
    [({"query": "x" * 256}, "query"), ({"inbox": True, "tags_any": [2]}, "inbox")],
)
async def test_filters_a_view_cannot_hold(client, upstream, filters, field):
    for response in (
        await client.post(URL, json={"name": "x", "filters": filters}),
        await client.patch(f"{URL}/1", json={"filters": filters}),
    ):
        detail = assert_error(response, 400, "validation_error")
        assert detail["fields"] == {field: [detail["message"]]}
    assert upstream.requests == []


async def test_delete(client, upstream):
    response = await client.delete(f"{URL}/1")
    assert response.status_code == 204 and response.content == b""
    assert sent(upstream) == [("DELETE", f"{UPSTREAM}1/")]
    assert 1 not in [view["id"] for view in (await client.get(URL)).json()["results"]]


async def test_unknown_view(client, upstream):
    for response in (
        await client.patch(f"{URL}/999", json={"name": "x"}),
        await client.patch(f"{URL}/999", json={"filters": {}}),
        await client.delete(f"{URL}/999"),
    ):
        assert_error(response, 404, "not_found")


async def test_a_reader_cannot_write(reader):
    for response in (
        await reader.post(URL, json={"name": "x", "filters": {}}),
        await reader.patch(f"{URL}/3", json={"name": "x"}),
        await reader.patch(f"{URL}/3", json={"filters": {}}),
        await reader.delete(f"{URL}/3"),
    ):
        assert_error(response, 403, "permission_denied")


async def test_a_view_shared_read_only(client, store):
    """`demo` may change saved views in general, but not this one."""
    store.saved_views[9] = SavedView(9, "Shared", [], owner=2, viewers=frozenset({1}))
    shared = (await client.get(URL)).json()["results"][-1]
    assert (shared["id"], shared["owner"], shared["user_can_change"]) == (9, 2, False)
    for changes in ({"name": "x"}, {"filters": {}}):
        response = await client.patch(f"{URL}/9", json=changes)
        assert_error(response, 403, "permission_denied")
    assert_error(await client.delete(f"{URL}/9"), 403, "permission_denied")


async def test_a_taken_name(client):
    for response in (
        await client.post(URL, json={"name": "Finance", "filters": {}}),
        await client.patch(f"{URL}/1", json={"name": "Finance"}),
    ):
        detail = assert_error(response, 400, "validation_error")
        assert detail["fields"] == {"name": ["This name is already in use."]}


async def test_the_list_may_be_refused(client, upstream):
    upstream.respond(403, text="Insufficient permissions")
    assert_error(await client.get(URL), 403, "permission_denied")


async def test_a_view_without_rules_in_the_answer_is_never_overwritten(client, upstream):
    upstream.respond(200, json={"id": 1, "name": "x"})
    response = await client.patch(f"{URL}/1", json={"filters": {}})
    assert_error(response, 502, "paperless_error")
    assert {request.method for request in upstream.requests} == {"GET"}


BAD_VALUES = [
    {"name": ""}, {"name": "x" * 129}, {"name": None}, {"ordering": "score"},
    {"ordering": "created,title"}, {"filters": None}, {"filters": {"tags_all": "3"}},
    {"filters": {"tags_all": [0]}}, {"filters": {"tags_all": [2**31]}},
    {"filters": {"tags_all": list(range(1, 1100))}}, {"filters": {"tags_all": None}},
    {"filters": {"created_from": "2026-02-30"}}, {"filters": {"query": "x" * 501}},
    {"filters": {"storage_paths_none": [1]}}, {"filters": {"page": 1}},
    {"filter_rules": []}, {"owner": None}, {"show_in_sidebar": True}, {"unsupported": 0},
]  # fmt: skip


@pytest.mark.parametrize("bad", BAD_VALUES)
async def test_rejected_input(client, upstream, bad):
    for response in (
        await client.post(URL, json={"name": "x", "filters": {}, **bad}),
        await client.patch(f"{URL}/1", json=bad),
    ):
        assert_error(response, 422, "invalid_request")
    assert upstream.requests == []


async def test_create_needs_a_name_and_filters(client, upstream):
    for body in ({}, {"name": "x"}, {"filters": {}}):
        assert_error(await client.post(URL, json=body), 422, "invalid_request")
    assert upstream.requests == []


@pytest.mark.parametrize("name", ["demo", "reader"])
async def test_every_seeded_view_opens_a_list_with_documents(gateway, name):
    """The filters of a view are parameters of the document list as they are."""
    client = await gateway()
    await sign_in(client, name)
    views = (await client.get(URL)).json()["results"]
    counts = {}
    for view in views:
        params = {
            key: ",".join(map(str, value)) if isinstance(value, list) else value
            for key, value in view["filters"].items()
        }
        response = await client.get(
            "/api/v1/documents", params={**params, "ordering": view["ordering"]}
        )
        counts[view["id"]] = response.json()["count"]
    assert counts == ({1: 8, 2: 34, 3: 101, 4: 52, 5: 8} if name == "demo" else {3: 101})


# ── How a view looks ─────────────────────────────────────────────────────────

DISPLAY = {
    "group_by": "storage_path", "storage_path_folders": True, "nested_tags": False,
    "column_order": ["title", "file_type"], "hidden_columns": ["added"],
}  # fmt: skip
# What other clients have stored: none of it is ours, whatever it looks like.
FOREIGN = {
    "theme": {"color": "#17541f", "dark_mode": {"enabled": False, "use_system": None}},
    "saved_views": {"warn_on_unsaved_change": True, "dashboard_views_sort_order": [4, 1]},
    "views": {"3": "not ours"},
    "empty": {}, "none": None, "zero": 0, "ratio": 1.5, "text": "Ünïcode ✓",
}  # fmt: skip


def answer_settings(upstream, *args, **kwargs) -> None:
    """Answer for the settings in the fake's place, and leave the views to it."""
    upstream.override = lambda request: (
        httpx.Response(*args, **kwargs) if request.url.path == SETTINGS else None
    )


async def displays(client) -> dict[int, object]:
    """Of each listed view what it says about its look, if it does."""
    response = await client.get(URL)
    assert response.status_code == 200
    return {v["id"]: v["display"] for v in response.json()["results"] if "display" in v}


async def test_the_list_has_the_stored_looks(client, store):
    ungrouped = {**DISPLAY, "group_by": None, "hidden_columns": []}
    views = {"1": DISPLAY, "2": ungrouped, "99": DISPLAY}
    store.ui_settings[1] = {**FOREIGN, "simple_paperless": {"views": views}}
    assert await displays(client) == {1: DISPLAY, 2: ungrouped}


async def test_a_look_is_listed_without_what_cannot_be_read(client, store):
    views = {
        "1": {**DISPLAY, "group_by": 7, "column_order": ["title", 3, "x y"], "later": "x"},
        "2": {"group_by": "x" * 33, "nested_tags": "yes"},
        "3": "grouped",
    }
    store.ui_settings[1] = {"simple_paperless": {"views": views}}
    expected = {**DISPLAY, "column_order": ["title"]}
    del expected["group_by"]
    assert await displays(client) == {1: expected}


@pytest.mark.parametrize(
    "answer",
    [
        {"status_code": 403, "text": "Insufficient permissions"},
        {"status_code": 500, "text": "<h1>Server Error</h1>"},
        {"status_code": 200, "text": "<html>"},
        {"status_code": 200, "json": []},
        {"status_code": 200, "json": {"settings": None}},
        {"status_code": 200, "json": {"settings": [1]}},
        {"status_code": 200, "json": {"settings": {"simple_paperless": [1]}}},
        {"status_code": 200, "json": {"settings": {"simple_paperless": {"views": "x"}}}},
    ],
)
async def test_the_list_does_not_need_the_settings(client, upstream, answer):
    answer_settings(upstream, **answer)
    assert (await client.get(URL)).json() == {"results": DEMO}


async def test_the_list_without_an_answer_about_the_settings(client, upstream):
    def fail(request):
        if request.url.path == SETTINGS:
            raise httpx.ReadTimeout("simulated", request=request)

    upstream.override = fail
    assert (await client.get(URL)).json() == {"results": DEMO}


async def test_storing_a_look_changes_nothing_else_in_the_settings(client, upstream, store):
    old = {"group_by": "tags", "from_a_later_version": [1]}
    ours = {"views": {"1": old, "2": old, "4": old, "x": old}, "other": {"a": 1}}
    del store.saved_views[2]
    store.ui_settings[1] = {**FOREIGN, "simple_paperless": ours, "last": True}
    response = await client.put(f"{URL}/4/display", json=DISPLAY)
    assert (response.status_code, response.json()) == (200, DISPLAY)

    assert sent(upstream) == [("GET", UPSTREAM), ("GET", SETTINGS), ("POST", SETTINGS)]
    assert body_of(upstream.last) == {
        "settings": {
            **FOREIGN,
            # Of the views, "2" is not there any more, and "x" never was.
            "simple_paperless": {"views": {"1": old, "4": DISPLAY}, "other": {"a": 1}},
            "last": True,
            # What the server says itself comes back to it, as from its own web interface.
            "version": "3.6.3",
            "app_title": None,
        }
    }
    assert not upstream.last.url.query
    tokens = {request.headers["authorization"] for request in upstream.requests}
    assert tokens == {f"Token {USERS[0].token}"}
    assert (await displays(client))[4] == DISPLAY


async def test_a_look_that_another_device_stores_meanwhile_stays(client, upstream, store):
    """View 12 and its look appear after the views were listed, before the settings are read."""

    def meanwhile(request):
        if (request.method, request.url.path) == ("GET", SETTINGS):
            store.saved_views[12] = SavedView(12, "From the phone", [])
            store.ui_settings[1] = {"simple_paperless": {"views": {"12": DISPLAY}}}

    upstream.override = meanwhile
    assert (await client.put(f"{URL}/4/display", json=DISPLAY)).status_code == 200
    upstream.override = None
    assert await displays(client) == {4: DISPLAY, 12: DISPLAY}


async def test_the_first_look_of_a_user(client, upstream, store):
    response = await client.put(f"{URL}/1/display", json={**DISPLAY, "group_by": None})
    assert response.json() == {**DISPLAY, "group_by": None}
    assert body_of(upstream.last)["settings"] == {
        "version": "3.6.3",
        "app_title": None,
        "simple_paperless": {"views": {"1": {**DISPLAY, "group_by": None}}},
    }
    # Another one is added to it.
    await client.put(f"{URL}/2/display", json=DISPLAY)
    assert set(store.ui_settings[1]["simple_paperless"]["views"]) == {"1", "2"}


@pytest.mark.parametrize(
    ("ours", "kept"),
    [(None, {}), ("x", {}), ([1], {}), ({"views": [1], "other": 1}, {"other": 1})],
)
async def test_a_part_of_ours_that_is_no_object_is_replaced(client, upstream, store, ours, kept):
    store.ui_settings[1] = {**FOREIGN, "simple_paperless": ours}
    assert (await client.put(f"{URL}/1/display", json=DISPLAY)).status_code == 200
    settings = body_of(upstream.last)["settings"]
    assert settings.pop("simple_paperless") == {**kept, "views": {"1": DISPLAY}}
    assert settings == {**FOREIGN, "version": "3.6.3", "app_title": None}


UNREADABLE = [
    ({"status_code": 200, "json": {"user": {}}}, 502, "paperless_error"),
    ({"status_code": 200, "json": {"settings": None}}, 502, "paperless_error"),
    ({"status_code": 200, "json": {"settings": []}}, 502, "paperless_error"),
    ({"status_code": 200, "json": {"settings": "{}"}}, 502, "paperless_error"),
    ({"status_code": 200, "json": [{"settings": {}}]}, 502, "paperless_error"),
    ({"status_code": 200, "text": "<html>"}, 502, "paperless_error"),
    ({"status_code": 200, "text": ""}, 502, "paperless_error"),
    ({"status_code": 302, "headers": {"Location": "/login"}}, 502, "paperless_error"),
    ({"status_code": 403, "text": "No"}, 403, "permission_denied"),
    # Not `not_found`: that would say that the view is gone.
    ({"status_code": 404, "text": "nginx"}, 502, "paperless_error"),
    ({"status_code": 500, "text": "x"}, 502, "paperless_error"),
]


@pytest.mark.parametrize(("answer", "status", "code"), UNREADABLE)
async def test_nothing_is_written_when_the_settings_cannot_be_read(
    client, upstream, store, answer, status, code
):
    store.ui_settings[1] = dict(FOREIGN)
    answer_settings(upstream, **answer)
    assert_error(await client.put(f"{URL}/1/display", json=DISPLAY), status, code)
    assert sent(upstream) == [("GET", UPSTREAM), ("GET", SETTINGS)]
    assert store.ui_settings[1] == FOREIGN


async def test_nothing_is_written_when_the_settings_do_not_arrive(client, upstream):
    def fail(request):
        if request.url.path == SETTINGS:
            raise httpx.ReadTimeout("simulated", request=request)

    upstream.override = fail
    response = await client.put(f"{URL}/1/display", json=DISPLAY)
    assert_error(response, 502, "paperless_unreachable")
    assert {request.method for request in upstream.requests} == {"GET"}


async def test_a_look_for_a_view_that_is_not_there(client, upstream, store):
    # Somebody else's, which `demo` may not see, and one that never was.
    store.saved_views[9] = SavedView(9, "Private", [], owner=2)
    for number in (9, 999):
        upstream.requests.clear()
        response = await client.put(f"{URL}/{number}/display", json=DISPLAY)
        assert_error(response, 404, "not_found")
        assert sent(upstream) == [("GET", UPSTREAM)]


async def test_a_look_when_the_views_cannot_be_listed(client, upstream):
    upstream.respond(500, text="x")
    response = await client.put(f"{URL}/1/display", json=DISPLAY)
    assert_error(response, 502, "paperless_error")
    assert sent(upstream) == [("GET", UPSTREAM)]


async def test_an_account_that_may_not_store_settings(reader, store):
    detail = assert_error(
        await reader.put(f"{URL}/3/display", json=DISPLAY), 403, "permission_denied"
    )
    # The sentence about viewing them is for the sign-in.
    assert "UI settings" not in detail["message"]
    assert store.ui_settings == {}


async def test_a_shared_view_has_a_look_for_each_user(client, reader, store):
    """The owner's is not shown to those who the view is shared with."""
    await client.put(f"{URL}/3/display", json=DISPLAY)
    assert await displays(client) == {3: DISPLAY}
    assert await displays(reader) == {}


async def test_the_other_routes_leave_the_settings_alone(client, upstream):
    created = await client.post(URL, json={"name": "x", "filters": {}})
    changed = await client.patch(f"{URL}/1", json={"name": "y", "filters": {}})
    assert "display" not in created.json() and "display" not in changed.json()
    await client.delete(f"{URL}/1")
    assert SETTINGS not in {request.url.path for request in upstream.requests}


@pytest.mark.parametrize("missing", DISPLAY)
async def test_a_look_has_to_be_complete(client, upstream, missing):
    body = {name: value for name, value in DISPLAY.items() if name != missing}
    assert_error(await client.put(f"{URL}/1/display", json=body), 422, "invalid_request")
    assert upstream.requests == []


@pytest.mark.parametrize(
    "bad",
    [
        {"widths": {"title": 100}}, {"group_by": ""}, {"group_by": "Tags"}, {"group_by": "tags\n"},
        {"group_by": "1tag"}, {"group_by": "x" * 33}, {"group_by": ["tags"]},
        {"storage_path_folders": None}, {"storage_path_folders": "true"}, {"nested_tags": 1},
        {"column_order": None}, {"column_order": "title"}, {"column_order": ["a b"]},
        {"column_order": ["title", "title"]}, {"column_order": [f"c{i}" for i in range(41)]},
        {"hidden_columns": [None]}, {"hidden_columns": [{"id": "title"}]},
    ],
)  # fmt: skip
async def test_a_look_that_is_refused(client, upstream, bad):
    response = await client.put(f"{URL}/1/display", json={**DISPLAY, **bad})
    assert_error(response, 422, "invalid_request")
    assert upstream.requests == []


async def test_a_refused_look_is_not_repeated_nor_logged(client, upstream, store, caplog):
    caplog.set_level("DEBUG")
    store.ui_settings[1] = {"theme": "secret-theme"}
    refused = await client.put(f"{URL}/1/display", json={**DISPLAY, "group_by": "Secret-axis"})
    assert "Secret-axis" not in refused.text
    await client.put(f"{URL}/1/display", json={**DISPLAY, "group_by": "secret_axis"})
    answer_settings(upstream, 200, json={"settings": ["secret-theme"]})
    await client.put(f"{URL}/1/display", json={**DISPLAY, "group_by": "secret_axis"})
    assert "secret" not in caplog.text.lower()


async def test_the_longest_look(client):
    body = {**DISPLAY, "group_by": "x" * 32, "column_order": [f"c{i}" for i in range(40)]}
    assert (await client.put(f"{URL}/1/display", json=body)).json() == body


# ── The view to start with ───────────────────────────────────────────────────

DEFAULT = f"{URL}/default"


async def marks(client) -> dict[int, object]:
    """Of each listed view what it says about being the default, if it does."""
    response = await client.get(URL)
    assert response.status_code == 200
    return {v["id"]: v["is_default"] for v in response.json()["results"] if "is_default" in v}


async def test_only_the_default_is_marked(client, store):
    store.ui_settings[1] = {"simple_paperless": {"default_view": 3, "views": {"3": DISPLAY}}}
    assert await marks(client) == {3: True}
    assert await displays(client) == {3: DISPLAY}


@pytest.mark.parametrize("stored", [99, "3", True, 0, None])
async def test_a_default_that_marks_nothing(client, store, stored):
    """The view is gone, or it is no id."""
    store.ui_settings[1] = {"simple_paperless": {"default_view": stored}}
    assert (await client.get(URL)).json() == {"results": DEMO}


async def test_storing_a_default_changes_nothing_else_in_the_settings(client, upstream, store):
    ours = {"views": {"1": DISPLAY, "99": DISPLAY}, "other": {"a": 1}}
    store.ui_settings[1] = {**FOREIGN, "simple_paperless": ours, "last": True}
    settings = {**FOREIGN, "last": True, "version": "3.6.3", "app_title": None}

    # The first one, and another in its place.
    for number in (3, 4):
        upstream.requests.clear()
        response = await client.put(DEFAULT, json={"view": number})
        assert (response.status_code, response.json()) == (200, {"view": number})
        assert sent(upstream) == [("GET", UPSTREAM), ("GET", SETTINGS), ("POST", SETTINGS)]
        expected = {**settings, "simple_paperless": {**ours, "default_view": number}}
        assert body_of(upstream.last) == {"settings": expected}
        assert not upstream.last.url.query
        tokens = {request.headers["authorization"] for request in upstream.requests}
        assert tokens == {f"Token {USERS[0].token}"}
        assert await marks(client) == {number: True}

    upstream.requests.clear()
    response = await client.put(DEFAULT, json={"view": None})
    assert (response.status_code, response.json()) == (200, {"view": None})
    assert sent(upstream) == [("GET", SETTINGS), ("POST", SETTINGS)]
    assert body_of(upstream.last) == {"settings": {**settings, "simple_paperless": ours}}
    assert await marks(client) == {}


async def test_a_look_and_the_default_leave_each_other(client):
    await client.put(DEFAULT, json={"view": 3})
    await client.put(f"{URL}/1/display", json=DISPLAY)
    assert (await marks(client), await displays(client)) == ({3: True}, {1: DISPLAY})
    await client.put(DEFAULT, json={"view": 4})
    assert (await marks(client), await displays(client)) == ({4: True}, {1: DISPLAY})


async def test_a_look_takes_out_a_default_that_is_gone(client, upstream, store):
    await client.put(DEFAULT, json={"view": 3})
    del store.saved_views[3]
    await client.put(f"{URL}/1/display", json=DISPLAY)
    assert body_of(upstream.last)["settings"]["simple_paperless"] == {"views": {"1": DISPLAY}}


async def test_a_default_that_is_not_there(client, upstream, store):
    store.saved_views[9] = SavedView(9, "Private", [], owner=2)
    for number in (9, 999):
        upstream.requests.clear()
        response = await client.put(DEFAULT, json={"view": number})
        assert_error(response, 404, "not_found")
        assert sent(upstream) == [("GET", UPSTREAM)]
    assert store.ui_settings == {}


@pytest.mark.parametrize("view", [1, None])
@pytest.mark.parametrize(("answer", "status", "code"), UNREADABLE)
async def test_no_default_is_written_when_the_settings_cannot_be_read(
    client, upstream, store, answer, status, code, view
):
    store.ui_settings[1] = dict(FOREIGN)
    answer_settings(upstream, **answer)
    assert_error(await client.put(DEFAULT, json={"view": view}), status, code)
    assert {request.method for request in upstream.requests} == {"GET"}
    assert store.ui_settings[1] == FOREIGN


async def test_an_account_that_may_not_store_a_default(reader, upstream, store):
    """It can read the settings; the server refuses the change."""
    for view in (3, None):
        detail = assert_error(
            await reader.put(DEFAULT, json={"view": view}), 403, "permission_denied"
        )
        assert sent(upstream)[-1] == ("POST", SETTINGS)
        assert "UI settings" not in detail["message"]
    assert store.ui_settings == {}


async def test_a_shared_view_is_the_default_of_one_user(client, reader):
    await client.put(DEFAULT, json={"view": 3})
    assert (await marks(client), await marks(reader)) == ({3: True}, {})


@pytest.mark.parametrize(
    "body",
    [
        {}, {"view": "x"}, {"view": 0}, {"view": -1}, {"view": 2**31}, {"view": [1]},
        {"view": 1, "views": {}}, {"default_view": 1}, None,
    ],
)  # fmt: skip
async def test_a_default_that_is_refused(client, upstream, body):
    assert_error(await client.put(DEFAULT, json=body), 422, "invalid_request")
    assert upstream.requests == []
