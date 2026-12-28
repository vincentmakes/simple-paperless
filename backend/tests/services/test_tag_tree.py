"""The fake's rules for nested tags, on a tree of their own.

1 ─ 2 ─ 3 ─ 4 ─ 5      6 ─ 7      8
"""

from __future__ import annotations

import pytest

from fake_paperless.tag_tree import TagTree

TREE = TagTree({1: None, 2: 1, 3: 2, 4: 3, 5: 4, 6: None, 7: 6, 8: None})


def test_relatives():
    assert TREE.above(4) == [3, 2, 1]
    assert TREE.below(3) == {4, 5}
    assert TREE.with_above([3, 7]) == {1, 2, 3, 6, 7}
    assert TREE.with_below([4, 6]) == {4, 5, 6, 7}


@pytest.mark.parametrize(
    ("tag", "parent", "reason"),
    [
        (None, None, None),
        (None, 4, None),
        (None, 5, "Maximum nesting depth exceeded."),
        (3, 3, "Cannot set itself as parent."),
        (2, 5, "Cannot set parent to a descendant."),
        # What is below the tag moves along and counts: 6 ─ 7 fits below 3, but not below 4.
        (6, 3, None),
        (6, 4, "Maximum nesting depth exceeded."),
        (1, 8, "Maximum nesting depth exceeded."),
        (5, None, None),
    ],
)
def test_which_parent_is_refused(tag, parent, reason):
    assert TREE.refusal(tag, parent) == reason


@pytest.mark.parametrize(
    ("current", "requested", "expected"),
    [
        ([], [3], {1, 2, 3}),
        ([1, 2, 3, 8], [1, 2, 8], {1, 2, 8}),
        # Without its parent a tag cannot stay.
        ([1, 2, 3], [1, 3], {1}),
        ([1, 2, 3, 8], [2, 3, 8], {8}),
        # A parent goes and a tag below it comes: the new one needs the parent.
        ([1], [2], {1, 2}),
        ([1, 2, 3], [7], {6, 7}),
        ([1, 2, 3], [], set()),
        ([1, 2], [2, 1], {1, 2}),
    ],
)
def test_the_tags_of_a_document_are_sent_anew(current, requested, expected):
    assert TREE.replace(current, requested) == expected


@pytest.mark.parametrize(
    ("current", "add", "remove", "expected"),
    [
        ([8], [3], [], {1, 2, 3, 8}),
        ([1, 2, 3, 4, 8], [], [2], {1, 8}),
        # Removed first, then added.
        ([1, 2, 3, 4], [3], [1], {1, 2, 3}),
    ],
)
def test_a_bulk_edit(current, add, remove, expected):
    assert TREE.modify(current, add, remove) == expected
