"""The translation between filters and the rules of a saved view, in both directions."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.core.errors import ApiError
from app.schemas.common import SORT_FIELDS
from app.schemas.saved_views import ViewFilters
from app.services.view_rules import read_ordering, read_rules, write_ordering, write_rules


def rules(*pairs: tuple[int, object]) -> list[dict]:
    return [{"rule_type": kind, "value": value} for kind, value in pairs]


def read(*pairs: tuple[int, object]) -> tuple[dict, list[dict]]:
    result = read_rules(rules(*pairs))
    return result.filters.model_dump(mode="json", exclude_unset=True), result.carried


def write(filters: dict, **kwargs) -> list[dict]:
    return write_rules(ViewFilters(**filters), **kwargs)


# Every filter but `inbox`, with the rules it is written as.
EXACT = [
    ({"tags_all": [3, 5]}, [(6, "3"), (6, "5")]),
    ({"tags_any": [3, 5]}, [(22, "3"), (22, "5")]),
    ({"tags_none": [3, 5]}, [(17, "3"), (17, "5")]),
    ({"untagged": True}, [(7, "false")]),
    ({"correspondents": [7, 2]}, [(26, "7"), (26, "2")]),
    ({"document_types": [7]}, [(28, "7")]),
    ({"storage_paths": [7]}, [(30, "7")]),
    ({"no_correspondent": True}, [(3, None)]),
    ({"no_document_type": True}, [(4, None)]),
    ({"no_storage_path": True}, [(25, None)]),
    ({"created_from": "2026-01-01"}, [(44, "2026-01-01")]),
    ({"created_to": "2026-01-31"}, [(43, "2026-01-31")]),
    ({"added_from": "2026-01-01"}, [(46, "2026-01-01")]),
    ({"added_to": "2026-01-31"}, [(45, "2026-01-31")]),
    ({"query": "rent created:[-1 week to now]"}, [(20, "rent created:[-1 week to now]")]),
]


@pytest.mark.parametrize(("filters", "pairs"), EXACT)
def test_each_filter_in_both_directions(filters, pairs):
    assert write(filters) == rules(*pairs)
    assert read(*pairs) == (filters, [])


def test_the_list_above_has_every_filter():
    assert {name for filters, _ in EXACT for name in filters} == (
        ViewFilters.model_fields.keys() - {"inbox"}
    )


def test_all_filters_together_survive_a_round_trip():
    everything = {name: value for filters, _ in EXACT for name, value in filters.items()}
    written = write(everything)
    assert len(written) == sum(len(pairs) for _, pairs in EXACT)
    result = read_rules(written)
    assert result.filters.model_dump(mode="json", exclude_unset=True) == everything
    assert result.carried == []
    assert write_rules(result.filters) == written


@pytest.mark.parametrize(
    "filters",
    [{}, {"tags_all": []}, {"untagged": False, "inbox": False}, {"query": "  "}],
)
def test_what_is_not_set_gives_no_rule(filters):
    assert write(filters) == []


@pytest.mark.parametrize(
    ("pairs", "filters"),
    [
        ([], {}),
        ([(6, "3,5"), (6, "9")], {"tags_all": [3, 5, 9]}),
        ([(22, "3,3"), (22, "3")], {"tags_any": [3]}),
        ([(3, "7")], {"correspondents": [7]}),
        ([(4, "7")], {"document_types": [7]}),
        ([(25, "7")], {"storage_paths": [7]}),
        ([(3, "")], {"no_correspondent": True}),
        ([(4, "")], {"no_document_type": True}),
        ([(25, "")], {"no_storage_path": True}),
        ([(3, None), (3, "7")], {"correspondents": [7], "no_correspondent": True}),
        ([(7, "0")], {"untagged": True}),
        ([(5, "true")], {"inbox": True}),
        ([(20, " rent ")], {"query": "rent"}),
        # The old rules exclude the day itself.
        ([(8, "2026-03-01")], {"created_to": "2026-02-28"}),
        ([(9, "2024-02-28")], {"created_from": "2024-02-29"}),
        ([(13, "2026-01-01")], {"added_to": "2025-12-31"}),
        ([(14, "2025-12-31")], {"added_from": "2026-01-01"}),
        # Both kinds apply, so the narrower limit counts, in any order.
        ([(44, "2026-01-05"), (9, "2026-01-01")], {"created_from": "2026-01-05"}),
        ([(9, "2026-01-05"), (44, "2026-01-01")], {"created_from": "2026-01-06"}),
        ([(43, "2026-01-05"), (8, "2026-01-05")], {"created_to": "2026-01-04"}),
        ([(13, "2026-02-01"), (45, "2026-01-05")], {"added_to": "2026-01-05"}),
    ],
)
def test_other_ways_to_say_the_same(pairs, filters):
    assert read(*pairs) == (filters, [])


KNOWN = {3, 4, 5, 6, 7, 8, 9, 13, 14, 17, 20, 22, 25, 26, 28, 30, 43, 44, 45, 46}


@pytest.mark.parametrize("kind", [*sorted(set(range(51)) - KNOWN), 51, 999])
def test_a_rule_without_counterpart_is_carried(kind):
    pairs = [(kind, "1"), (6, "3"), (kind, None)]
    filters, carried = read(*pairs)
    assert filters == {"tags_all": [3]}
    assert carried == rules((kind, "1"), (kind, None))


@pytest.mark.parametrize(
    ("kind", "value"),
    [
        *((kind, "-1") for kind in (3, 4, 25)),
        *((kind, value) for kind in (3, 4, 25) for value in ("x", "0", "1,2", "4294967296")),
        *((kind, value) for kind in (6, 17, 22, 26, 28, 30)
          for value in (None, "", "x", "3,x", "3,", "-1", "0", " 3", "٣", "2147483648")),
        *((7, value) for value in ("true", "1", None, "")),
        *((5, value) for value in ("false", "1", None, "")),
        *((kind, value) for kind in (8, 9, 13, 14, 43, 44, 45, 46)
          for value in (None, "", "x", "2026-02-30", "20260101", "2026-01-01T00:00:00Z")),
        (8, "0001-01-01"),
        (9, "9999-12-31"),
        *((20, value) for value in (None, "", "  ", "x" * 501)),
    ],
)  # fmt: skip
def test_a_value_that_cannot_be_read_is_carried(kind, value):
    assert read((kind, value)) == ({}, rules((kind, value)))


def test_a_list_too_long_for_the_document_list_is_carried():
    pairs = [(26, str(2_000_000_000 + number)) for number in range(400)]
    assert read(*pairs) == ({}, rules(*pairs))
    assert read(*pairs, (3, "7")) == ({}, rules(*pairs, (3, "7")))


def test_a_single_value_next_to_a_list_is_carried():
    """Both have to hold. Merged into the list, the view would show more than before."""
    assert read((3, "5"), (26, "7")) == ({"correspondents": [7]}, rules((3, "5")))
    assert read((4, "5"), (28, "x")) == ({}, rules((4, "5"), (28, "x")))


@pytest.mark.parametrize(
    ("pairs", "filters", "carried"),
    [
        ([(20, "a"), (20, "b")], {"query": "b"}, []),
        ([(44, "2025-01-01"), (44, "2024-01-01")], {"created_from": "2024-01-01"}, []),
        ([(3, "5"), (3, "6")], {"correspondents": [6]}, []),
        ([(7, "true"), (7, "false")], {"untagged": True}, []),
        ([(3, "-1"), (3, None)], {"no_correspondent": True}, []),
        ([(44, "x"), (44, "2024-01-01")], {"created_from": "2024-01-01"}, []),
        # The last one also wins when it is the one that cannot be shown.
        ([(3, None), (3, "-1")], {}, [(3, "-1")]),
        ([(5, "true"), (5, "false")], {}, [(5, "false")]),
    ],
)
def test_of_a_type_with_one_value_the_last_rule_wins(pairs, filters, carried):
    """The others have no effect, and must not come back when the filter is removed."""
    assert read(*pairs) == (filters, rules(*carried))


def test_carried_rules_are_written_back_untouched():
    before = rules(
        (0, "Rent"), (42, '["AND", [[1, "exists", true]]]'), (6, "3"), (3, "-1"), (18, None),
        (36, ""), (999, " odd "), (17, "3,x"),
    )  # fmt: skip
    result = read_rules(before)
    kept = [rule for rule in before if rule["rule_type"] != 6]
    assert result.carried == kept
    assert write_rules(result.filters, carried=result.carried) == [*kept, *rules((6, "3"))]
    assert write_rules(ViewFilters(), carried=result.carried) == kept


def test_a_new_filter_wins_over_a_carried_rule_of_its_type():
    carried = read_rules(rules((3, "-1"))).carried
    written = write({"no_correspondent": True}, carried=carried)
    assert written == rules((3, "-1"), (3, None))
    assert read_rules(written).filters.no_correspondent is True


def test_the_inbox_is_written_as_its_tags():
    written = write({"inbox": True, "tags_all": [3]}, inbox_tags=[1, 9])
    assert written == rules((6, "3"), (22, "1"), (22, "9"))
    assert 5 not in [rule["rule_type"] for rule in written]
    assert read_rules(written).filters.tags_any == [1, 9]


@pytest.mark.parametrize(
    ("filters", "tags", "field"),
    [
        ({"inbox": True, "tags_any": [3]}, [1], "inbox"),
        ({"inbox": True}, [], "inbox"),
        ({"query": "x" * 256}, [], "query"),
    ],
)
def test_filters_no_rules_can_express(filters, tags, field):
    with pytest.raises(ApiError) as error:
        write(filters, inbox_tags=tags)
    assert (error.value.status_code, error.value.code) == (400, "validation_error")
    assert error.value.fields == {field: [error.value.message]}


def test_the_longest_query():
    assert write({"query": f" {'x' * 255} "}) == rules((20, "x" * 255))


def test_ids_are_distinct_and_limited():
    assert ViewFilters(tags_all=[5, 3, 5]).tags_all == [5, 3]
    assert ViewFilters(tags_all=[1] * 5000).tags_all == [1]
    with pytest.raises(ValidationError):
        ViewFilters(tags_all=range(1, 1100))


@pytest.mark.parametrize("field", SORT_FIELDS)
def test_ordering_in_both_directions(field):
    for ordering, reverse in ((field, False), (f"-{field}", True)):
        assert write_ordering(ordering) == {"sort_field": field, "sort_reverse": reverse}
        assert read_ordering(field, reverse) == ordering


@pytest.mark.parametrize("field", [None, "", "score", "custom_field_3", "num_notes", "-created"])
def test_an_order_not_offered_here(field):
    assert read_ordering(field, True) is None


def test_no_order_is_the_default_of_the_server():
    assert write_ordering(None) == {"sort_field": None, "sort_reverse": False}
