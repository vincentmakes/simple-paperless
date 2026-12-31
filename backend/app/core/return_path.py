"""Where somebody was heading before they had to sign in."""

from __future__ import annotations

import re

MAX_RETURN_PATH_LENGTH = 1024
_CONTROL_CHARACTERS = re.compile(r"[\x00-\x1f\x7f]")


def _resolved_segments(path: str) -> list[str]:
    """The segments of a rooted path as a browser resolves its dots, `%2e` included."""
    segments: list[str] = []
    for segment in path.split("/")[1:]:
        dots = re.sub("%2e", ".", segment, flags=re.IGNORECASE)
        if dots == "..":
            del segments[-1:]
        elif dots != ".":
            segments.append(segment)
    return segments


def safe_return_path(value: str | None) -> str | None:
    """The value if it is a path of a page inside this app, or else ``None``.

    Whoever made the link chose this value, so `safeReturnPath` in `frontend/src/lib/returnPath.ts`
    checks it once more before it goes there. This one refuses all that that one does, and more:
    above 1024 characters (there 2048), because it has to fit into a cookie, and everything under
    `/login/`.
    """
    if not value or len(value) > MAX_RETURN_PATH_LENGTH:
        return None
    # No scheme and no `//host`. Browsers read a backslash as a slash, and drop control characters.
    if not value.startswith("/") or value.startswith("//") or "\\" in value:
        return None
    if _CONTROL_CHARACTERS.search(value):
        return None
    try:
        value.encode()
    except UnicodeEncodeError:
        # Half a surrogate pair, which JSON can spell and no address can hold.
        return None
    segments = _resolved_segments(re.split(r"[?#]", value, maxsplit=1)[0])
    # An empty first segment is the start page, or `//host` once the dots of `/x/..//host` are gone.
    if not segments or segments[0] in ("", "login"):
        return None
    return value
