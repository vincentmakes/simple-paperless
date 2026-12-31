"""website/requirements.txt is the lock of website/requirements.in.

Cloudflare Pages installs from it at every publish. backend/tests/test_lockfile.py
asks the same of the backend's lockfiles; this one needs Python's own library only,
because the website's environment has no pytest.
"""

import re
import unittest
from pathlib import Path

WEBSITE = Path(__file__).resolve().parents[1]
PIN = re.compile(r"([A-Za-z0-9][A-Za-z0-9._-]*)==([0-9][A-Za-z0-9.+!]*)(?:\s*;.*)?")


def entries(text: str) -> list[tuple[str, list[str]]]:
    """Every requirement of a file, as it is written, with its hashes."""
    found = []
    for line in text.replace("\\\n", " ").splitlines():
        line = re.sub(r"(^|\s)#.*", "", line).strip()
        if line:
            requirement, *hashes = re.split(r"\s+--hash=", line)
            found.append((requirement, hashes))
    return found


def problems(declared: str, lock: str) -> list[str]:
    found = []
    locked: dict[str, set[str]] = {}
    for requirement, hashes in entries(lock):
        if pin := PIN.fullmatch(requirement):
            locked.setdefault(name(pin[1]), set()).add(pin[2])
        else:
            found.append(f"{requirement} has no exact version")
        if not hashes or not all(re.fullmatch(r"sha256:[0-9a-f]{64}", value) for value in hashes):
            found.append(f"{requirement} has no hash")
    for requirement, _ in entries(declared):
        pin = PIN.fullmatch(requirement)
        if not pin:
            found.append(f"{requirement} in requirements.in has no exact version")
        elif locked.get(name(pin[1])) != {pin[2]}:
            found.append(f"{requirement} is not what requirements.txt has: run 'make lock'")
    return found


def name(written: str) -> str:
    """One spelling for the names that pip takes for the same."""
    return re.sub(r"[-_.]+", "-", written).lower()


class Lockfile(unittest.TestCase):
    HASH = f"--hash=sha256:{'0' * 64}"

    def test_the_lock_has_every_package_with_version_and_hash(self):
        declared = (WEBSITE / "requirements.in").read_text(encoding="utf-8")
        lock = (WEBSITE / "requirements.txt").read_text(encoding="utf-8")
        self.assertTrue(entries(declared))
        self.assertEqual(problems(declared, lock), [])

    def test_accepts_a_marker_and_another_spelling(self):
        lock = f"a-b==1.0 ; python_version < '3.12' \\\n    {self.HASH} \\\n    {self.HASH}\n    # via x\n"
        self.assertEqual(problems("# why\nA_b==1.0\n", lock), [])

    def test_finds_what_does_not_fit(self):
        for declared, lock, problem in [
            ("a==1", "a==1", "a==1 has no hash"),
            ("", f"a>=1 {self.HASH}", "a>=1 has no exact version"),
            ("", f"a==1.* {self.HASH}", "has no exact version"),
            ("a==1", f"b==1 {self.HASH}", "a==1 is not what"),
            ("a==2", f"a==1 {self.HASH}", "a==2 is not what"),
            ("a>=1", f"a==1 {self.HASH}", "in requirements.in has no exact version"),
        ]:
            with self.subTest(problem):
                self.assertIn(problem, " | ".join(problems(declared, lock)))


if __name__ == "__main__":
    unittest.main()
