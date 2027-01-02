"""Records what the API tests do, as the contract for the gateway of the Apple app.

With ``--contract-dir=PATH`` every test of ``tests/api/`` leaves one JSON file there: what the
browser sent and got, and what went upstream meanwhile. The Swift gateway has to do the same with
the same requests. The format is described in ``apple/contract/README.md``; its tests rely on it.

Without the option nothing records: ``browser_transport`` returns the transport as it is, and the
other hooks in ``conftest.py`` return at once.
"""

from __future__ import annotations

import base64
import hashlib
import json
import re
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator
from contextvars import ContextVar
from fnmatch import fnmatchcase
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI

RECORDED = "tests/api/"

# What the Apple app does not have. By module, or "module::test"; a * stands for anything. Both the
# name with its parameters and the one without are compared.
EXCLUDED = {
    "test_sso.py": "the app has no single sign-on",
    "test_static.py": "the shell of the app serves the files of the client, not the gateway",
    "test_security.py": "cookies, origins and headers of a deployment on the web",
    "test_auth.py::test_login_is_rate_limited_*": "the app does not limit sign-in",
    "test_auth.py::test_a_forged_request_uses_up_no_attempt": "Origin check, rate limit and SSO",
}

# What is drawn at random or depends on the time is replaced by something of the same length, so
# that every run writes the same files and Content-Length stays true. httpx draws this one:
_RANDOM_BOUNDARY = re.compile(r"boundary=([0-9a-f]{32})$")
BOUNDARY = "contract-boundary-00000000000000"
# The start of a single sign-on, which also a test outside of test_sso.py asks for.
_RANDOM_PARAMETER = re.compile(rb"\b(state|nonce|code_challenge)=[\w-]{43}(?![\w-])")
# Four bytes in the head of a gzip file say when it was made.
_GZIP = b"\x1f\x8b\x08"

Headers = list[list[str]]
Answer = Callable[[httpx.Request], Awaitable[httpx.Response]]


def exclusion(nodeid: str) -> str | None:
    """Why this test is not part of the contract, or None if it is."""
    name = nodeid.removeprefix(RECORDED)
    names = (name, name.split("[")[0], name.split("::")[0])
    for pattern, reason in EXCLUDED.items():
        # Equal first: in a pattern, the brackets around parameters would be a set of characters.
        if any(name == pattern or fnmatchcase(name, pattern) for name in names):
            return reason
    return None


def classify(content_type: str, data: bytes) -> dict[str, Any] | None:
    """The body in the form that is easiest to read and still says all of it."""
    if not data:
        return None
    kind = content_type.split(";")[0].strip().lower()
    try:
        if kind == "application/json" or kind.endswith("+json"):
            value = json.loads(data)
            # Python reads more than JSON has: NaN, and half of a surrogate pair.
            json.dumps(value, ensure_ascii=False, allow_nan=False).encode()
            return {"json": value}
        if kind.startswith("text/") or kind == "application/x-www-form-urlencoded":
            return {"text": data.decode()}
    except (ValueError, RecursionError):
        pass
    return {"base64": base64.b64encode(data).decode("ascii")}


def message(headers: httpx.Headers, data: bytes, *leave_out: str) -> dict[str, Any]:
    """Headers and body, with nothing in them that differs from run to run."""
    content_type = headers.get("content-type", "")
    if found := _RANDOM_BOUNDARY.search(content_type):
        data = data.replace(found[1].encode(), BOUNDARY.encode())
        content_type = content_type.replace(found[1], BOUNDARY)
    data = _RANDOM_PARAMETER.sub(lambda found: found[1] + b"=" + b"0" * 43, data)
    if data.startswith(_GZIP):
        data = data[:4] + bytes(4) + data[8:]
    listed: Headers = [
        [name, content_type if name == "content-type" else value]
        for name, value in headers.multi_items()
        if name not in leave_out
    ]
    return {"headers": listed, "body": classify(content_type, data)}


class Tee(httpx.AsyncByteStream):
    """Keeps what is read from a stream, and how the reading ended."""

    def __init__(self, stream: Any) -> None:
        self._stream = stream
        self._parts: list[bytes] = []
        self.complete = False
        self.error: str | None = None

    async def __aiter__(self) -> AsyncIterator[bytes]:
        try:
            async for part in self._stream:
                self._parts.append(part)
                yield part
            self.complete = True
        except httpx.HTTPError as error:
            self.error = type(error).__name__
            raise

    async def aclose(self) -> None:
        await self._stream.aclose()

    @property
    def data(self) -> bytes:
        return b"".join(self._parts)


class Exchange:
    """One request and its answer. Written out at the end, when the streams have been read."""

    def __init__(self, request: httpx.Request, url: str, body: Callable[[], bytes]) -> None:
        self.request, self.url, self.body = request, url, body
        self.response: tuple[int, httpx.Headers, Tee] | None = None
        self.error: str | None = None

    def answered(self, response: httpx.Response) -> httpx.Response:
        response.stream = tee = Tee(response.stream)
        self.response = (response.status_code, response.headers, tee)
        return response

    def as_json(self, *, request_without: str = "", response_without: str = "") -> dict[str, Any]:
        sent = message(self.request.headers, self.body(), request_without)
        result: dict[str, Any] = {
            "request": {"method": self.request.method, "url": self.url, **sent}
        }
        if self.response:
            status, headers, tee = self.response
            result["response"] = {
                "status": status,
                **message(headers, tee.data, response_without),
            }
        if error := self.error or (self.response and self.response[2].error):
            result["error"] = error
        return result


class Step(Exchange):
    """A request of a browser, with what the gateway asked upstream for it."""

    def __init__(
        self, gateway: int, client: int, request: httpx.Request, body: Callable[[], bytes]
    ) -> None:
        super().__init__(request, request.url.raw_path.decode("ascii"), body)
        self.gateway, self.client = gateway, client
        self.upstream: list[Exchange] = []
        self.running = True

    def as_json(self, **_: Any) -> dict[str, Any]:
        own = super().as_json(request_without="cookie", response_without="set-cookie")
        return {
            "gateway": self.gateway,
            "client": self.client,
            "request": own["request"],
            "upstream": [exchange.as_json() for exchange in self.upstream],
            "response": own.get("response"),
        }


class Gateway:
    def __init__(self, app: FastAPI, settings: dict[str, Any], paperless_url: str) -> None:
        self.app, self.settings = app, settings
        self.origin = httpx.URL(settings.get("paperless_url") or paperless_url).copy_with(path="/")
        self.state = dict(app.state._state)

    def changed(self) -> bool:
        """Whether the test has put something of its own into the running gateway."""
        now = self.app.state._state
        return any(now.get(name) is not value for name, value in self.state.items())


class Recorder:
    """Everything that one test sends and gets."""

    def __init__(self, name: str) -> None:
        self.name = name
        self.paperless_url = ""
        self.gateways: list[Gateway] = []
        self.steps: list[Step] = []
        self.flags: set[str] = set()
        self._clients = 0

    def add_gateway(self, app: FastAPI, settings: dict[str, Any]) -> None:
        self.gateways.append(Gateway(app, settings, self.paperless_url))

    def gateway_of(self, app: FastAPI) -> int:
        for number, gateway in enumerate(self.gateways):
            if gateway.app is app:
                return number
        # Started without running_app(), so nobody knows with which settings.
        self.flags.add("partial")
        self.add_gateway(app, {})
        return len(self.gateways) - 1

    def add_client(self) -> int:
        self._clients += 1
        return self._clients - 1

    def as_json(self) -> dict[str, Any]:
        # Also a test that reached a gateway in a way not seen here, or none at all.
        incomplete = not self.steps or any(step.response is None for step in self.steps)
        return {
            "name": self.name,
            "paperless_url": self.paperless_url,
            "gateways": [{"settings": gateway.settings} for gateway in self.gateways],
            "flags": sorted(self.flags | ({"partial"} if incomplete else set())),
            "steps": [step.as_json() for step in self.steps],
        }


active: Recorder | None = None
_step: ContextVar[Step | None] = ContextVar("contract_step", default=None)


def gateway_started(app: FastAPI, settings: dict[str, Any], paperless_url: str) -> None:
    if active:
        active.paperless_url = paperless_url
        active.add_gateway(app, settings)


def browser_transport(transport: httpx.ASGITransport, app: FastAPI) -> httpx.AsyncBaseTransport:
    return BrowserTransport(transport, app, active) if active else transport


class BrowserTransport(httpx.AsyncBaseTransport):
    """Between a browser and its gateway."""

    def __init__(self, transport: httpx.ASGITransport, app: FastAPI, recorder: Recorder) -> None:
        self._transport, self._recorder = transport, recorder
        self._gateway, self._client = recorder.gateway_of(app), recorder.add_client()
        # The cookies as a replay has them, which knows only what the gateway has set.
        self._cookies: dict[str, str] = {}

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        recorder = self._recorder
        unread: Tee | None = None
        if isinstance(request.stream, httpx.SyncByteStream):
            # All of it is there already, and a gateway that refuses it early may not read it.
            data = await request.aread()
            step = Step(self._gateway, self._client, request, lambda: data)
        else:
            # A generator of the test, which may check how much of it was asked for.
            request.stream = unread = Tee(request.stream)
            step = Step(self._gateway, self._client, request, lambda: unread.data)

        if any(other.running for other in recorder.steps):
            recorder.flags.add("concurrent")
        if _sent_cookies(request) != self._cookies:
            recorder.flags.add("manual_cookies")
        if recorder.gateways[self._gateway].changed():
            recorder.flags.add("partial")
        recorder.steps.append(step)

        token = _step.set(step)
        try:
            response = await self._transport.handle_async_request(request)
        finally:
            _step.reset(token)
            step.running = False
            if unread and not unread.complete:
                recorder.flags.add("partial")
        self._keep_cookies(response)
        return step.answered(response)

    def _keep_cookies(self, response: httpx.Response) -> None:
        for header in response.headers.get_list("set-cookie"):
            pair, *attributes = (part.strip() for part in header.split(";"))
            name, _, value = pair.partition("=")
            if "max-age=0" in (attribute.lower() for attribute in attributes):
                self._cookies.pop(name, None)
            else:
                self._cookies[name] = value

    async def aclose(self) -> None:
        await self._transport.aclose()


def _sent_cookies(request: httpx.Request) -> dict[str, str]:
    pairs = (part.strip().partition("=") for part in request.headers.get("cookie", "").split(";"))
    return {name: value for name, _, value in pairs if name}


async def upstream_exchange(request: httpx.Request, answer: Answer) -> httpx.Response:
    """Answer a request of the gateway, and add both to the step it was made for."""
    if active is None:
        return await answer(request)
    step = _step.get()
    if step is None or not step.running:
        active.flags.add("unattributed_upstream")
        return await answer(request)
    data = await request.aread()
    origin = active.gateways[step.gateway].origin
    here = request.url.copy_with(raw_path=b"/") == origin
    url = request.url.raw_path.decode("ascii") if here else str(request.url)
    exchange = Exchange(request, url, lambda: data)
    step.upstream.append(exchange)
    try:
        return exchange.answered(await answer(request))
    except BaseException as error:
        exchange.error = type(error).__name__
        if not isinstance(error, httpx.HTTPError):
            # A cancelled request, or a mistake in the test: no failure of a network.
            active.flags.add("partial")
        raise


def _plain(value: Any) -> str:
    if isinstance(value, Path):
        return value.as_posix()
    raise TypeError(f"The contract cannot hold a setting of type {type(value).__name__}")


class Plugin:
    """Writes the cases. Registered by conftest.py, with ``--contract-dir`` only."""

    def __init__(self, directory: Path) -> None:
        self._directory = directory
        self._written: set[str] = set()
        self._passed: list[bool] = []

    def pytest_sessionstart(self) -> None:
        # A case of a test that is gone or renamed would be replayed for ever.
        self._directory.mkdir(parents=True, exist_ok=True)
        for old in self._directory.glob("*.json"):
            old.unlink()

    def pytest_runtest_logreport(self, report: pytest.TestReport) -> None:
        self._passed.append(report.passed)

    @pytest.hookimpl(wrapper=True)
    def pytest_runtest_protocol(self, item: pytest.Item) -> Iterator[None]:
        global active
        if not item.nodeid.startswith(RECORDED) or exclusion(item.nodeid):
            return (yield)
        self._passed.clear()
        active = recorder = Recorder(item.nodeid)
        if "monkeypatch" in getattr(item, "fixturenames", ()):
            # The test changes the code of this gateway, which no other one can repeat.
            recorder.flags.add("partial")
        try:
            result = yield
        finally:
            active = None
        # Setup, the test and teardown.
        if len(self._passed) == 3 and all(self._passed):
            self._write(recorder)
        return result

    def _write(self, recorder: Recorder) -> None:
        text = json.dumps(
            recorder.as_json(), ensure_ascii=False, allow_nan=False, indent=1, default=_plain
        )
        path = self._directory / f"{self._file_name(recorder.name)}.json"
        path.write_text(text + "\n", encoding="utf-8", newline="\n")

    def _file_name(self, nodeid: str) -> str:
        module, _, test = nodeid.removeprefix(RECORDED).partition("::")
        plain = f"{module.removesuffix('.py')}__{test.replace('::', '.')}"
        name = re.sub(r"[^A-Za-z0-9_.-]", "_", plain)
        # File systems end at 255 bytes, and those of Apple take "A" and "a" for the same name.
        if len(name) > 200 or name.lower() in self._written:
            name = f"{name[:200]}-{hashlib.sha256(nodeid.encode()).hexdigest()[:8]}"
        self._written.add(name.lower())
        return name
