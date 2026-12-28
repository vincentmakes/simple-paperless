"""Between the filters of this app and the filter rules of a Paperless-ngx saved view.

Pure functions. A rule is ``{"rule_type": int, "value": str | None}``. A client turns the rules
into the parameters of a document list: rules of different types all apply, several rules of a tag
type or an "is one of" type form one list, and of any other type the last rule wins.

A rule without an exact counterpart is *carried*: it is counted, and written back untouched with
every change of the filters, because Paperless-ngx replaces all rules at once. A rule that a later
one of its type overrides has no effect. It is left out, and so gone after the next change of the
filters: kept, it would come to life as soon as somebody removes the filter that overrides it.
"""

from __future__ import annotations

import datetime as dt
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from enum import IntEnum
from typing import Any

from app.core.errors import ApiError
from app.schemas.common import MAX_ID, MAX_ID_LIST_LENGTH, MAX_QUERY_LENGTH, SORT_FIELDS
from app.schemas.saved_views import ViewFilters

Rule = dict[str, Any]

# The length of the column in Paperless-ngx.
MAX_RULE_VALUE = 255
# What the web interface of Paperless-ngx starts with, and what its server does without an order.
DEFAULT_ORDERING = "-created"


class RuleType(IntEnum):
    """The rule types of Paperless-ngx that have a counterpart here. It has about fifty."""

    CORRESPONDENT = 3
    DOCUMENT_TYPE = 4
    IN_INBOX = 5
    TAGS_ALL = 6
    IS_TAGGED = 7
    CREATED_BEFORE = 8
    CREATED_AFTER = 9
    ADDED_BEFORE = 13
    ADDED_AFTER = 14
    TAGS_NONE = 17
    QUERY = 20
    TAGS_ANY = 22
    STORAGE_PATH = 25
    CORRESPONDENTS = 26
    DOCUMENT_TYPES = 28
    STORAGE_PATHS = 30
    CREATED_TO = 43
    CREATED_FROM = 44
    ADDED_TO = 45
    ADDED_FROM = 46


_LISTS = {
    RuleType.TAGS_ALL: "tags_all",
    RuleType.TAGS_ANY: "tags_any",
    RuleType.TAGS_NONE: "tags_none",
    RuleType.CORRESPONDENTS: "correspondents",
    RuleType.DOCUMENT_TYPES: "document_types",
    RuleType.STORAGE_PATHS: "storage_paths",
}
# "Is this one", or without a value "is not set": the list filter and the flag.
_SINGLES = {
    RuleType.CORRESPONDENT: ("correspondents", "no_correspondent"),
    RuleType.DOCUMENT_TYPE: ("document_types", "no_document_type"),
    RuleType.STORAGE_PATH: ("storage_paths", "no_storage_path"),
}
# The filter, and how many days its inclusive limit is from the value of the rule.
_DATES = {
    RuleType.CREATED_FROM: ("created_from", 0),
    RuleType.CREATED_AFTER: ("created_from", 1),
    RuleType.CREATED_TO: ("created_to", 0),
    RuleType.CREATED_BEFORE: ("created_to", -1),
    RuleType.ADDED_FROM: ("added_from", 0),
    RuleType.ADDED_AFTER: ("added_from", 1),
    RuleType.ADDED_TO: ("added_to", 0),
    RuleType.ADDED_BEFORE: ("added_to", -1),
}
_FLAGS = {
    RuleType.IS_TAGGED: ("untagged", ("false", "0")),
    # Paperless-ngx understands only this spelling here; any other leaves the list unfiltered.
    RuleType.IN_INBOX: ("inbox", ("true",)),
}
# "Is set, whatever it is."
_ANY_VALUE = "-1"


@dataclass(frozen=True, slots=True)
class ReadRules:
    filters: ViewFilters
    carried: list[Rule]


def read_rules(raw_rules: Iterable[Mapping[str, Any]]) -> ReadRules:
    """The filters these rules stand for, and the rules that no filter here stands for."""
    rules: list[Rule] = [{"rule_type": r["rule_type"], "value": r["value"]} for r in raw_rules]
    last = {_slot(rule): index for index, rule in enumerate(rules)}
    values: dict[str, Any] = {}
    carried: set[int] = set()
    lists: set[str] = set()

    for rule_type, name in _LISTS.items():
        found = {i: _ids(r["value"]) for i, r in enumerate(rules) if r["rule_type"] == rule_type}
        if found:
            lists.add(name)
        ids = list(dict.fromkeys(number for part in found.values() for number in part or ()))
        if len(",".join(map(str, ids))) > MAX_ID_LIST_LENGTH:
            carried |= found.keys()
            continue
        carried |= {index for index, part in found.items() if part is None}
        if ids:
            values[name] = ids

    for index, rule in enumerate(rules):
        rule_type, value = rule["rule_type"], rule["value"]
        if rule_type in _LISTS:
            continue
        if (slot := _slot(rule)) is not None and last[slot] != index:
            continue
        if not _read_single(rule_type, value, values, lists):
            carried.add(index)
    return ReadRules(ViewFilters(**values), [rules[index] for index in sorted(carried)])


def _slot(rule: Rule) -> tuple[int, bool] | None:
    """What the last rule wins. ``None`` for a type where this module does not decide that."""
    rule_type = rule["rule_type"]
    if rule_type in _SINGLES:
        # "Is this one" and "is (not) set" are two parameters, and both apply.
        return rule_type, rule["value"] in (None, "", _ANY_VALUE)
    if rule_type in _DATES or rule_type in _FLAGS or rule_type == RuleType.QUERY:
        return rule_type, False
    return None


def _read_single(rule_type: int, value: Any, values: dict[str, Any], lists: set[str]) -> bool:
    """Add the filter of one rule to ``values``; false when there is none.

    ``lists`` names the filters for which the view has list rules, readable or not.
    """
    if rule_type in _SINGLES:
        list_name, flag = _SINGLES[rule_type]
        if value in (None, ""):
            values[flag] = True
            return True
        ids = _ids(value)
        # Next to an "is one of" list both would have to hold, which one list cannot say.
        if ids is None or len(ids) != 1 or list_name in lists:
            return False
        values[list_name] = ids
        return True
    if rule_type in _FLAGS:
        name, spellings = _FLAGS[rule_type]
        if value not in spellings:
            return False
        values[name] = True
        return True
    if rule_type in _DATES:
        name, days = _DATES[rule_type]
        day = _day(value, days)
        if day is None:
            return False
        # The old exclusive and the new inclusive rule can both be there: the narrower one counts.
        narrower = max if name.endswith("_from") else min
        values[name] = narrower(day, values.get(name, day))
        return True
    if rule_type == RuleType.QUERY and isinstance(value, str):
        query = value.strip()
        if 0 < len(query) <= MAX_QUERY_LENGTH:
            values["query"] = query
            return True
    return False


def _ids(value: Any) -> list[int] | None:
    """The ids in a value, which can hold several; ``None`` unless every one is a valid id."""
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{1,10}(,[0-9]{1,10})*", value):
        return None
    ids = [int(part) for part in value.split(",")]
    return ids if all(1 <= number <= MAX_ID for number in ids) else None


def _day(value: Any, days: int) -> dt.date | None:
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return None
    try:
        return dt.date.fromisoformat(value) + dt.timedelta(days=days)
    except (ValueError, OverflowError):
        return None


def check_filters(filters: ViewFilters) -> None:
    """Refuse what no rules can express, before anything is asked of Paperless-ngx."""
    if len(filters.query or "") > MAX_RULE_VALUE:
        raise _refused("query", f"A saved search can have at most {MAX_RULE_VALUE} characters.")
    if filters.inbox and filters.tags_any:
        raise _refused("inbox", "The inbox filter cannot be saved together with 'any of' tags.")


def write_rules(
    filters: ViewFilters, *, carried: Iterable[Rule] = (), inbox_tags: Iterable[int] = ()
) -> list[Rule]:
    """The complete rules of a view. ``inbox_tags`` is needed when ``filters.inbox`` is set.

    The inbox is written as "any of the inbox tags". Paperless-ngx has a rule of its own for it, but
    its web interface sends that in a form its server ignores, and would show every document.
    """
    check_filters(filters)
    rules: list[Rule] = []

    def add(rule_type: RuleType, value: object) -> None:
        rules.append({"rule_type": int(rule_type), "value": None if value is None else str(value)})

    if filters.query:
        add(RuleType.QUERY, filters.query)
    for rule_type, name in _LISTS.items():
        for number in getattr(filters, name) or ():
            add(rule_type, number)
    if filters.inbox:
        tags = list(inbox_tags)
        if not tags:
            raise _refused("inbox", "There is no inbox tag, so this filter cannot be saved.")
        for number in tags:
            add(RuleType.TAGS_ANY, number)
    if filters.untagged:
        add(RuleType.IS_TAGGED, "false")
    for rule_type, (_, flag) in _SINGLES.items():
        if getattr(filters, flag):
            add(rule_type, None)
    for rule_type, (name, days) in _DATES.items():
        if days == 0 and (day := getattr(filters, name)):
            add(rule_type, day.isoformat())
    # The carried ones first: where a type has two rules, the last wins, and that is the new one.
    return [*carried, *rules]


def _refused(field: str, message: str) -> ApiError:
    return ApiError(400, "validation_error", message, {field: [message]})


def read_ordering(sort_field: str | None, sort_reverse: bool) -> str | None:
    """``None`` for the server's default order and for one that is not offered here."""
    if sort_field not in SORT_FIELDS:
        return None
    return f"-{sort_field}" if sort_reverse else sort_field


def write_ordering(ordering: str) -> dict[str, Any]:
    return {"sort_field": ordering.removeprefix("-"), "sort_reverse": ordering.startswith("-")}
