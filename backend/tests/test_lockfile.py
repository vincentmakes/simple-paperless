"""The lockfiles belong to `pyproject.toml` and to each other.

The image, CI and the dev container install from them, and Dependabot reads the versions there.
`make lock` writes both.
"""

import re
import tomllib
from collections import defaultdict
from pathlib import Path

import pytest
from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

BACKEND = Path(__file__).resolve().parents[1]
PROJECT = tomllib.loads((BACKEND / "pyproject.toml").read_text())["project"]
RUNTIME = PROJECT["dependencies"]
DEV = RUNTIME + PROJECT["optional-dependencies"]["dev"]

LOCKS = ["requirements.txt", "requirements-dev.txt"]


def read_lock(name: str) -> list[tuple[Requirement, list[str]]]:
    """Every requirement of a lockfile with its hashes."""
    text = (BACKEND / name).read_text().replace("\\\n", " ")
    entries = []
    for line in text.splitlines():
        line = line.split(" #")[0].strip()
        if line and not line.startswith("#"):
            requirement, *options = re.split(r"\s+--hash=", line)
            entries.append((Requirement(requirement), options))
    return entries


def pins(name: str) -> dict[str, dict[str, str]]:
    """Package → marker → version. Two Python versions can need two versions of one package."""
    found: dict[str, dict[str, str]] = defaultdict(dict)
    for requirement, _ in read_lock(name):
        (specifier,) = requirement.specifier
        found[canonicalize_name(requirement.name)][str(requirement.marker or "")] = (
            specifier.version
        )
    return found


@pytest.mark.parametrize("name", LOCKS)
def test_every_package_is_pinned_with_a_hash(name):
    entries = read_lock(name)
    assert entries
    for requirement, hashes in entries:
        assert [s.operator for s in requirement.specifier] == ["=="], str(requirement)
        assert "*" not in str(requirement.specifier), str(requirement)
        assert hashes, f"{requirement} has no hash"
        assert all(re.fullmatch(r"sha256:[0-9a-f]{64}", value) for value in hashes), requirement


@pytest.mark.parametrize(("name", "declared"), [(LOCKS[0], RUNTIME), (LOCKS[1], DEV)])
def test_every_declared_dependency_is_locked_inside_its_range(name, declared):
    locked = pins(name)
    for dependency in map(Requirement, declared):
        versions = locked.get(canonicalize_name(dependency.name), {}).values()
        assert versions, f"{dependency.name} is not in {name}: run 'make lock'"
        for version in versions:
            assert dependency.specifier.contains(version, prereleases=True), (
                f"{dependency.name} {version} in {name} is outside {dependency.specifier}: "
                "run 'make lock'"
            )


def test_what_is_tested_is_what_the_image_installs():
    runtime, dev = pins(LOCKS[0]), pins(LOCKS[1])
    assert {name: dev.get(name) for name in runtime} == runtime
