"""The error codes in the code and in the documented table are the same.

The frontend compares its own list with that table in ``apiErrorMessage.test.ts``.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


def test_every_error_code_is_documented_and_every_documented_one_is_used():
    code = "\n".join(path.read_text() for path in (ROOT / "backend/app").rglob("*.py"))
    used = re.findall(r'(?:ApiError|error_response)\(\s*(\d{3}),\s*"(\w+)"', code)
    table = re.findall(
        r"^\| (\d{3}) \| `(\w+)` \|", (ROOT / "dev/ARCHITECTURE.md").read_text(), re.M
    )
    assert len(table) > 10
    assert set(used) == set(table)
