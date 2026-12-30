"""How the list looks with a saved view, inside the user's settings in Paperless-ngx.

Pure functions. A saved view has no field for a grouping, so its look is kept where Paperless-ngx
keeps the settings of a user: a JSON object of which one key is ours,

    "simple_paperless": {"views": {"7": {"group_by": "storage_path", ...}}}

Reading is lenient: what is not valid is left out. For writing, everything else in the settings
belongs to somebody else, and comes out exactly as it went in.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from typing import Any

from app.schemas.saved_views import IDENTIFIER, MAX_IDENTIFIERS, StoredDisplay, ViewDisplay

SETTINGS_KEY = "simple_paperless"
_VIEWS = "views"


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


def with_display(
    settings: Mapping[str, Any], view_id: int, display: ViewDisplay, existing: Iterable[int]
) -> dict[str, Any]:
    """The complete settings with this display in them, and without those of views that are gone.

    ``existing`` was read before the settings, so an id above all of these may be a view that
    another device has saved in between: ids only grow. Its entry stays. Without any view to
    compare with, that is every entry whose key is an id.
    """
    ours = _object(settings.get(SETTINGS_KEY))
    ids = set(existing)
    newest = max(ids, default=0)
    kept = {
        key: entry
        for key, entry in _object(ours.get(_VIEWS)).items()
        if re.fullmatch(r"[1-9][0-9]{0,9}", key) and (int(key) in ids or int(key) > newest)
    }
    views = {**kept, str(view_id): display.model_dump()}
    return {**settings, SETTINGS_KEY: {**ours, _VIEWS: views}}


def _object(value: Any) -> Mapping[str, Any]:
    return value if isinstance(value, Mapping) else {}


def _is_identifier(value: Any) -> bool:
    return isinstance(value, str) and re.fullmatch(IDENTIFIER, value) is not None
