"""How the list looks with a saved view, and which view opens when the app starts, inside the
user's settings in Paperless-ngx.

Pure functions. A saved view has no field for either, so they are kept where Paperless-ngx keeps
the settings of a user: a JSON object of which one key is ours,

    "simple_paperless": {"views": {"7": {"group_by": "storage_path", ...}}, "default_view": 7}

Reading is lenient: what is not valid is left out. For writing, everything else in the settings
belongs to somebody else, and comes out exactly as it went in.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from typing import Any

from app.schemas.common import MAX_ID
from app.schemas.saved_views import IDENTIFIER, MAX_IDENTIFIERS, StoredDisplay, ViewDisplay

SETTINGS_KEY = "simple_paperless"
_VIEWS = "views"
_DEFAULT = "default_view"


def read_display(settings: Mapping[str, Any], view_id: int) -> StoredDisplay | None:
    """What is stored for this view, or ``None`` when nothing of it can be used."""
    raw = _object(_object(_object(settings.get(SETTINGS_KEY)).get(_VIEWS)).get(str(view_id)))
    values: dict[str, Any] = {}
    # `null` is a choice, not to group; a missing name is none.
    if "group_by" in raw and (raw["group_by"] is None or _is_identifier(raw["group_by"])):
        values["group_by"] = raw["group_by"]
    for name in ("storage_path_folders", "nested_tags"):
        if isinstance(raw.get(name), bool):
            values[name] = raw[name]
    for name in ("column_order", "hidden_columns"):
        if isinstance(raw.get(name), list):
            valid = dict.fromkeys(entry for entry in raw[name] if _is_identifier(entry))
            # An empty list says something only if it was stored as one.
            if valid or not raw[name]:
                values[name] = list(valid)[:MAX_IDENTIFIERS]
    return StoredDisplay(**values) if values else None


def read_default(settings: Mapping[str, Any]) -> int | None:
    """The view that opens when the app starts. It may be one that is gone."""
    value = _object(settings.get(SETTINGS_KEY)).get(_DEFAULT)
    # `true` is an int in Python.
    valid = isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= MAX_ID
    return value if valid else None


def with_default(settings: Mapping[str, Any], view_id: int | None) -> dict[str, Any]:
    """The complete settings with this view as the default, or with none."""
    ours = _without_default(_object(settings.get(SETTINGS_KEY)))
    if view_id is not None:
        ours[_DEFAULT] = view_id
    return {**settings, SETTINGS_KEY: ours}


def with_display(
    settings: Mapping[str, Any], view_id: int, display: ViewDisplay, existing: Iterable[int]
) -> dict[str, Any]:
    """The complete settings with this display in them, and without what is said of views that are
    gone: their displays, and the default if it is one of them.

    ``existing`` was read before the settings, so an id above all of these may be a view that
    another device has saved in between: ids only grow. What is said of it stays. Without any
    view to compare with, that is everything with a valid id.
    """
    ours = _object(settings.get(SETTINGS_KEY))
    ids = set(existing)
    newest = max(ids, default=0)

    def may_exist(number: int) -> bool:
        return number in ids or number > newest

    kept = {
        key: entry
        for key, entry in _object(ours.get(_VIEWS)).items()
        if re.fullmatch(r"[1-9][0-9]{0,9}", key) and may_exist(int(key))
    }
    views = {**kept, str(view_id): display.model_dump()}
    default = read_default(settings)
    if default is None or not may_exist(default):
        ours = _without_default(ours)
    return {**settings, SETTINGS_KEY: {**ours, _VIEWS: views}}


def _without_default(ours: Mapping[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in ours.items() if key != _DEFAULT}


def _object(value: Any) -> Mapping[str, Any]:
    return value if isinstance(value, Mapping) else {}


def _is_identifier(value: Any) -> bool:
    return isinstance(value, str) and re.fullmatch(IDENTIFIER, value) is not None
