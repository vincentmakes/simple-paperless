"""The look of a view and the default view inside the user's settings: read leniently, written
without a side effect."""

from __future__ import annotations

import copy

import pytest

from app.schemas.saved_views import ViewDisplay
from app.services.view_displays import read_default, read_display, with_default, with_display

DISPLAY = {
    "group_by": "tags", "storage_path_folders": False, "nested_tags": True,
    "column_order": ["title"], "hidden_columns": [],
}  # fmt: skip


def read(entry: object) -> dict | None:
    display = read_display({"simple_paperless": {"views": {"7": entry}}}, 7)
    return display and display.model_dump(exclude_unset=True)


def test_what_was_written_can_be_read():
    settings = with_display({}, 7, ViewDisplay(**DISPLAY), [7])
    assert read_display(settings, 7).model_dump() == DISPLAY
    assert read_display(settings, 8) is None


@pytest.mark.parametrize(
    ("entry", "expected"),
    [
        (DISPLAY, DISPLAY),
        ({**DISPLAY, "later": 1}, DISPLAY),
        # Not grouped is something that was chosen, nothing said about it is not.
        ({"group_by": None}, {"group_by": None}),
        ({"group_by": 3, "nested_tags": True}, {"nested_tags": True}),
        ({"group_by": "Tags"}, None),
        ({"storage_path_folders": 1, "nested_tags": None}, None),
        ({"column_order": ["b", 1, "a", "b", None, "x-y"]}, {"column_order": ["b", "a"]}),
        ({"column_order": [f"c{i}" for i in range(50)]},
         {"column_order": [f"c{i}" for i in range(40)]}),
        ({"hidden_columns": []}, {"hidden_columns": []}),
        # Everything visible is not what this meant.
        ({"hidden_columns": [1]}, None),
        ({"hidden_columns": "added"}, None),
        ({}, None), (None, None), ("x", None), ([DISPLAY], None),
    ],
)  # fmt: skip
def test_a_part_that_is_not_valid_is_left_out(entry, expected):
    assert read(entry) == expected


@pytest.mark.parametrize("settings", [{}, {"simple_paperless": 1}, {"simple_paperless": {}}])
def test_settings_without_looks(settings):
    assert read_display(settings, 7) is None


def test_what_was_read_is_not_changed():
    settings = {"theme": {"a": [1]}, "simple_paperless": {"views": {"3": {"x": 1}, "4": {}}}}
    before = copy.deepcopy(settings)
    result = with_display(settings, 7, ViewDisplay(**DISPLAY), [3, 7])
    assert settings == before
    views = {"3": {"x": 1}, "7": DISPLAY}
    assert result == {"theme": {"a": [1]}, "simple_paperless": {"views": views}}


@pytest.mark.parametrize(
    ("existing", "kept"),
    [
        # Below the newest view an unknown id is one that is gone, above it one that is newer.
        ([3, 7], {"3", "7", "8", "12"}),
        ([7, 12], {"7", "12"}),
        ([], {"2", "3", "7", "8", "12"}),
    ],
)
def test_which_other_looks_stay(existing, kept):
    keys = ("2", "3", "8", "12", "x", "-9", "09", "9.5", "", "٩", "9" * 11)
    settings = {"simple_paperless": {"views": dict.fromkeys(keys, {})}}
    result = with_display(settings, 7, ViewDisplay(**DISPLAY), existing)
    assert set(result["simple_paperless"]["views"]) == kept


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (7, 7), (1, 1), (2**31 - 1, 2**31 - 1),
        (True, None), (False, None), (None, None), ("7", None), (7.0, None), ([7], None),
        ({"id": 7}, None), (0, None), (-7, None), (2**31, None),
    ],
)  # fmt: skip
def test_a_default_that_is_not_valid_is_none(value, expected):
    assert read_default({"simple_paperless": {"default_view": value}}) == expected


@pytest.mark.parametrize(
    "settings",
    [{}, {"default_view": 7}, {"simple_paperless": {}}, *(
        {"simple_paperless": ours} for ours in (None, 7, "x", [7])
    )],
)  # fmt: skip
def test_settings_without_a_default(settings):
    assert read_default(settings) is None


@pytest.mark.parametrize("before", [{}, {"default_view": 3}, {"default_view": "x"}])
@pytest.mark.parametrize(("view_id", "after"), [(7, {"default_view": 7}), (None, {})])
def test_a_default_changes_nothing_else(before, view_id, after):
    # Not even what cannot be read, or is of a view that is gone: that is for `with_display`.
    others = {"views": {"3": {"x": 1}, "x": 2}, "other": [1]}
    settings = {"default_view": "theirs", "simple_paperless": {**others, **before}, "last": None}
    copied = copy.deepcopy(settings)
    result = with_default(settings, view_id)
    assert settings == copied
    assert result == {**settings, "simple_paperless": {**others, **after}}


@pytest.mark.parametrize("ours", [None, 7, "x", [7]])
def test_a_default_replaces_what_is_no_object(ours):
    result = with_default({"theme": 1, "simple_paperless": ours}, 7)
    assert result == {"theme": 1, "simple_paperless": {"default_view": 7}}


@pytest.mark.parametrize(
    ("default", "existing", "stays"),
    [
        (3, [3, 7], True), (7, [3, 7], True), (5, [3, 7], False),
        # Newer than the list of views.
        (8, [3, 7], True), (5, [], True),
        ("x", [3, 7], False), (True, [1, 7], False),
    ],
)  # fmt: skip
def test_a_look_drops_a_default_that_is_gone(default, existing, stays):
    settings = {"simple_paperless": {"default_view": default, "other": 1}}
    result = with_display(settings, 7, ViewDisplay(**DISPLAY), existing)
    kept = {"default_view": default} if stays else {}
    assert result["simple_paperless"] == {"other": 1, "views": {"7": DISPLAY}, **kept}
