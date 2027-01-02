"""The recorder behind ``make contract``, whose cases the Swift gateway is tested with."""

import base64
import json

import httpx
import pytest

from tests import contract

pytest_plugins = ["pytester"]

TESTS = """
import asyncio
import gzip

import httpx
import pytest

from tests.conftest import browser, running_app, sign_in

UPLOAD = "/api/v1/documents/upload"


async def test_list(client):
    assert (await client.get("/api/v1/documents?page=1&query=a%20b")).status_code == 200


async def test_bodies(client, upstream):
    await client.post(UPLOAD, files={"file": ("a.pdf", b"x")})
    upstream.respond(200, content=gzip.compress(b"%PDF-"), headers={"Content-Encoding": "gzip"})
    await client.get("/api/v1/documents/1/preview")


async def test_failure(client, upstream):
    upstream.fail(httpx.ReadTimeout)
    assert (await client.get("/api/v1/tags")).status_code == 502


async def test_broken_off(client, upstream):
    class Body(httpx.AsyncByteStream):
        async def __aiter__(self):
            yield b"[1,"
            raise httpx.ReadError("simulated")

    upstream.respond(200, stream=Body(), headers={"Content-Type": "application/json"})
    assert (await client.get("/api/v1/tags")).status_code == 502


async def test_two_gateways(upstream):
    prefixed = {"paperless_url": "http://nas.local/paperless", "max_upload_mb": 1}
    async with running_app(upstream) as app, running_app(upstream, **prefixed) as other:
        async with browser(app) as one, browser(app) as two, browser(other) as three:
            upstream.respond(401, json={})
            for client in (two, three, one):
                await client.post("/api/v1/auth/login", json={"token": "x"})


async def test_at_once(client, upstream):
    await asyncio.gather(client.get("/api/v1/tags"), client.get("/api/v1/correspondents"))


async def test_outside(client, upstream):
    await upstream.handle_async_request(httpx.Request("GET", "http://elsewhere/"))


async def test_cookies(client):
    client.cookies.clear()
    assert (await client.get("/api/v1/tags")).status_code == 401


async def test_state(upstream):
    async with running_app(upstream) as app, browser(app) as client:
        app.state.file_slots = None
        await sign_in(client)


def test_patched(monkeypatch):
    pass


@pytest.mark.parametrize("value", ["a/b", "a b", "A b"])
async def test_names(anonymous, value):
    await anonymous.get("/api/v1/health")


def test_skipped():
    pytest.skip()


def test_failed():
    assert False


@pytest.fixture
def broken():
    yield
    raise RuntimeError


def test_broken_teardown(broken):
    pass
"""


@pytest.fixture
def project(pytester, monkeypatch):
    """A small suite of its own, with the real conftest."""
    # The run inside measures nothing and must not take the options of the one around it.
    monkeypatch.delenv("PYTEST_ADDOPTS", raising=False)
    pytester.makeini(
        "[pytest]\nasyncio_mode = auto\nasyncio_default_fixture_loop_scope = function\n"
    )
    for name, text in {
        "conftest.py": "from tests.conftest import *\n",
        "api/test_small.py": TESTS,
        "api/test_sso.py": "async def test_x(client): pass",
        "core/test_other.py": "async def test_x(client): pass",
    }.items():
        path = pytester.path / "tests" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
    return pytester


@pytest.fixture
def record(project):
    def run(directory: str, *args: str):
        project.runpytest_inprocess(f"--contract-dir={directory}", *args)
        return {path.stem: path.read_bytes() for path in (project.path / directory).iterdir()}

    return run


def load(files: dict[str, bytes], test: str) -> dict:
    return json.loads(files[f"test_small__{test}"])


def outline(case: dict) -> list:
    return [
        (step["request"]["url"], [exchange["request"]["url"] for exchange in step["upstream"]])
        for step in case["steps"]
    ]


def test_the_cases_of_a_suite(record):
    files = record("cases")

    case = load(files, "test_list")
    assert list(case) == ["name", "paperless_url", "gateways", "flags", "steps"]
    assert case["name"] == "tests/api/test_small.py::test_list"
    assert case["paperless_url"] == "http://paperless.internal:8000"
    assert case["gateways"] == [{"settings": {}}] and case["flags"] == []
    login, listing = case["steps"]
    assert login["request"]["body"] == {"json": {"username": "demo", "password": "demo"}}
    assert outline(case)[0] == ("/api/v1/auth/login", ["/api/token/", "/api/ui_settings/"])
    assert listing["request"]["url"] == "/api/v1/documents?page=1&query=a%20b"
    assert listing["request"]["body"] is None
    (exchange,) = listing["upstream"]
    assert exchange["request"]["url"].startswith("/api/documents/?")
    assert dict(exchange["request"]["headers"])["authorization"].startswith("Token ")
    assert exchange["response"]["status"] == 200
    assert set(exchange["response"]["body"]["json"]) >= {"count", "results"}
    assert set(listing["response"]["body"]["json"]) >= {"count", "results"}
    # The session is the client's, and a cookie would differ with every run.
    assert "cookie" not in dict(listing["request"]["headers"])
    assert "set-cookie" not in dict(login["response"]["headers"])

    _, upload, preview = load(files, "test_bodies")["steps"]
    sent = base64.b64decode(upload["request"]["body"]["base64"])
    headers = dict(upload["request"]["headers"])
    assert headers["content-type"] == f"multipart/form-data; boundary={contract.BOUNDARY}"
    assert sent.startswith(f"--{contract.BOUNDARY}\r\n".encode())
    assert len(sent) == int(headers["content-length"])
    (exchange,) = preview["upstream"]
    packed = base64.b64decode(exchange["response"]["body"]["base64"])
    assert packed[:8] == b"\x1f\x8b\x08\x00" + bytes(4)
    assert base64.b64decode(preview["response"]["body"]["base64"]) == b"%PDF-"

    (exchange,) = load(files, "test_failure")["steps"][1]["upstream"]
    assert exchange["error"] == "ReadTimeout" and "response" not in exchange

    (exchange,) = load(files, "test_broken_off")["steps"][1]["upstream"]
    assert exchange["error"] == "ReadError"
    assert base64.b64decode(exchange["response"]["body"]["base64"]) == b"[1,"

    case = load(files, "test_two_gateways")
    prefixed = {"paperless_url": "http://nas.local/paperless", "max_upload_mb": 1}
    assert case["gateways"] == [{"settings": {}}, {"settings": prefixed}]
    assert [(step["gateway"], step["client"]) for step in case["steps"]] == [(0, 1), (1, 2), (0, 0)]
    assert [urls for _, urls in outline(case)] == [
        ["/api/ui_settings/"],
        ["/paperless/api/ui_settings/"],
        ["/api/ui_settings/"],
    ]

    case = load(files, "test_at_once")
    assert case["flags"] == ["concurrent"]
    assert [url for url, _ in outline(case)[1:]] == ["/api/v1/tags", "/api/v1/correspondents"]
    for path, urls in outline(case)[1:]:
        kind = path.rsplit("/", 1)[1]
        assert urls and all(url.startswith(f"/api/{kind}/") for url in urls)

    case = load(files, "test_outside")
    assert case["flags"] == ["unattributed_upstream"] and len(case["steps"]) == 1
    assert load(files, "test_cookies")["flags"] == ["manual_cookies"]
    assert load(files, "test_state")["flags"] == ["partial"]
    assert load(files, "test_patched")["flags"] == ["partial"]

    # One file each, also where "A" and "a" are the same. None for the excluded module, for the
    # tests outside of tests/api/, and for those that did not pass.
    assert len({name.lower() for name in files if "test_names" in name}) == 3
    assert not [name for name in files if "sso" in name or "other" in name]
    assert not [name for name in files if name.endswith(("skipped", "failed", "teardown"))]


def test_two_runs_write_the_same(record):
    selection = ["-k", "test_list or test_bodies or test_names"]
    first = record("one", *selection)
    assert len(first) == 5
    assert record("two", *selection) == first


def test_old_cases_go(project, record):
    directory = project.path / "cases"
    directory.mkdir()
    (directory / "test_gone__test_x.json").write_text("{}")
    (directory / "notes.txt").write_text("")
    assert set(record("cases", "-k", "test_list")) == {"notes", "test_small__test_list"}


def test_nothing_is_written_without_the_option(project):
    before = {path for path in project.path.rglob("*") if "__pycache__" not in path.parts}
    result = project.runpytest_inprocess("-k", "test_list", "-p", "no:cacheprovider")
    result.assert_outcomes(passed=1, deselected=17)
    after = {path for path in project.path.rglob("*") if "__pycache__" not in path.parts}
    assert after == before


@pytest.mark.parametrize(
    ("content_type", "data", "expected"),
    [
        ("application/json", b"", None),
        ("application/json; charset=utf-8", b'{"b": 1, "a": null}', {"json": {"b": 1, "a": None}}),
        ("application/problem+json", b"null", {"json": None}),
        ("text/plain", "ä".encode(), {"text": "ä"}),
        ("application/x-www-form-urlencoded", b"a=1", {"text": "a=1"}),
        # What no JSON parser but Python's reads, what is broken, and what is not UTF-8.
        ("application/json", b"[NaN]", {"base64": "W05hTl0="}),
        ("application/json", b'"\\ud800"', {"base64": "Ilx1ZDgwMCI="}),
        ("application/json", b"{", {"base64": "ew=="}),
        ("text/plain", b"\xff", {"base64": "/w=="}),
        ("application/pdf", b"%PDF-", {"base64": "JVBERi0="}),
        ("", b"x", {"base64": "eA=="}),
    ],
)
def test_bodies_are_classified(content_type, data, expected):
    assert contract.classify(content_type, data) == expected


def test_the_start_of_a_single_sign_on_is_the_same_every_time():
    drawn = "A-_z" * 10 + "abc"
    url = f"https://idp/?state={drawn}&nonce={drawn}&code_challenge_method=S256&mystate={drawn}"
    sent = contract.message(
        httpx.Headers({"Content-Type": "application/json"}), json.dumps({"url": url}).encode()
    )
    zeros = "0" * 43
    assert sent["body"]["json"]["url"] == (
        f"https://idp/?state={zeros}&nonce={zeros}&code_challenge_method=S256&mystate={drawn}"
    )


def test_exclusions(monkeypatch):
    for module in ("test_sso.py", "test_static.py", "test_security.py"):
        assert contract.exclusion(f"tests/api/{module}::test_x[a]")
    assert contract.exclusion("tests/api/test_auth.py::test_x") is None

    table = {"test_a.py::test_one[x-1]": "one", "test_a.py::test_two": "all", "test_b*": "module"}
    monkeypatch.setattr(contract, "EXCLUDED", table)
    found = {
        name: contract.exclusion(f"tests/api/{name}")
        for name in (
            "test_a.py::test_one[x-1]",
            "test_a.py::test_one[x-2]",
            "test_a.py::test_two[y]",
            "test_b.py::TestX::test_y",
        )
    }
    assert list(found.values()) == ["one", None, "all", "module"]
    assert all(reason.strip() for reason in table.values())
