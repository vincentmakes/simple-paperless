from __future__ import annotations

import pytest

from app.core.return_path import safe_return_path


@pytest.mark.parametrize(
    "path",
    ["/documents", "/documents/41?tab=notes#top", "/documents?q=a//b", "/loginfoo", "/a/../b",
     "/manage/tags/", "/documents?q=ümlaut", "/x?to=https://evil.example", "/" + "x" * 1023],
)  # fmt: skip
def test_a_path_of_the_app_stays_as_it_is(path):
    assert safe_return_path(path) == path


@pytest.mark.parametrize(
    "value",
    [
        None,
        "",
        "documents",
        "https://evil.example",
        "javascript:alert(1)",
        "//evil.example",
        "/\\evil.example",
        "/documents\\x",
        "/\t/evil.example",
        "/documents\r\nSet-Cookie: x",
        "/documents\x7f",
        # `//evil.example` once the dots are resolved.
        "/x/..//evil.example",
        "/x/%2e%2E//evil.example",
        "/.//evil.example",
        # The start page and the sign-in page are where one ends up anyway.
        "/",
        "/?a=b",
        "/x/..",
        "/login",
        "/login?next=/documents",
        "/login#x",
        "/login/x",
        "/x/../login",
        "/documents/\ud800",
        "/" + "x" * 1024,
    ],
)
def test_anything_else_is_dropped(value):
    assert safe_return_path(value) is None
