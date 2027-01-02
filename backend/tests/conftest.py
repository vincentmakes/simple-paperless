"""The gateway, driven in-process, with the fake Paperless-ngx mounted as its upstream."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from contextlib import AsyncExitStack, asynccontextmanager
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI

from app.config import Settings
from app.main import create_app
from fake_paperless.app import create_app as create_fake
from fake_paperless.store import Store
from tests import contract

PAPERLESS_URL = "http://paperless.internal:8000"
SECRET_KEY = "test-secret-key-test-secret-key-0123456789"
CSRF = {"X-Requested-With": "SimplePaperless"}


def pytest_addoption(parser: pytest.Parser) -> None:
    parser.addoption(
        "--contract-dir",
        type=Path,
        metavar="PATH",
        help="record the tests in tests/api/ as cases for the gateway of the Apple app; "
        "empties PATH of *.json first",
    )


def pytest_configure(config: pytest.Config) -> None:
    if directory := config.getoption("--contract-dir"):
        config.pluginmanager.register(contract.Plugin(directory), "contract")


class Clock:
    """A clock the test moves by hand."""

    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def as_sent(response: httpx.Response) -> httpx.Response:
    """A response made from its content counts as read already. This one is as it comes from a
    network, so that the bytes on the wire can be read."""
    if not response.is_stream_consumed:
        return response
    return httpx.Response(response.status_code, headers=response.headers, stream=response.stream)


class Upstream(httpx.AsyncBaseTransport):
    """The network behind the gateway: records requests, and can answer in the fake's place."""

    def __init__(self, store: Store) -> None:
        self._fake = httpx.ASGITransport(create_fake(store))
        self.requests: list[httpx.Request] = []
        self.override: Callable[[httpx.Request], httpx.Response | None] | None = None

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        return await contract.upstream_exchange(request, self._answer)

    async def _answer(self, request: httpx.Request) -> httpx.Response:
        await request.aread()
        self.requests.append(request)
        if self.override and (response := self.override(request)) is not None:
            return as_sent(response)
        return await self._fake.handle_async_request(request)

    def respond(self, *args: Any, **kwargs: Any) -> None:
        """Answer every following request with this response."""
        self.override = lambda _: httpx.Response(*args, **kwargs)

    def fail(self, error: type[httpx.RequestError] = httpx.ConnectError) -> None:
        def raise_error(request: httpx.Request) -> httpx.Response:
            raise error("simulated", request=request)

        self.override = raise_error

    @property
    def last(self) -> httpx.Request:
        return self.requests[-1]


def make_settings(**overrides: Any) -> Settings:
    values = {
        "paperless_url": PAPERLESS_URL,
        "secret_key": SECRET_KEY,
        "login_rate_limit": "1000/minute",
        "static_dir": Path("/nonexistent"),
    }
    return Settings(**{**values, **overrides})


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def store(clock: Clock) -> Store:
    return Store(clock=clock, task_seconds=10)


@pytest.fixture
def upstream(store: Store) -> Upstream:
    return Upstream(store)


@asynccontextmanager
async def running_app(
    upstream: httpx.AsyncBaseTransport, **settings: Any
) -> AsyncIterator[FastAPI]:
    app = create_app(make_settings(**settings), transport=upstream)
    async with app.router.lifespan_context(app):
        contract.gateway_started(app, settings, PAPERLESS_URL)
        yield app


def browser(
    app: FastAPI, address: str = "127.0.0.1", base_url: str = "https://gateway.test"
) -> httpx.AsyncClient:
    """A browser with cookies of its own. Several can use one gateway."""
    transport = httpx.ASGITransport(app, client=(address, 123))
    return httpx.AsyncClient(
        transport=contract.browser_transport(transport, app), base_url=base_url, headers=CSRF
    )


@asynccontextmanager
async def running_gateway(
    upstream: httpx.AsyncBaseTransport, base_url: str = "https://gateway.test", **settings: Any
) -> AsyncIterator[httpx.AsyncClient]:
    async with (
        running_app(upstream, **settings) as app,
        browser(app, base_url=base_url) as client,
    ):
        yield client


@pytest.fixture
async def gateway(upstream: Upstream) -> AsyncIterator[Callable[..., Any]]:
    """Start a gateway with other settings than the default: ``await gateway(max_upload_mb=1)``."""
    async with AsyncExitStack() as stack:

        async def start(**settings: Any) -> httpx.AsyncClient:
            return await stack.enter_async_context(running_gateway(upstream, **settings))

        yield start


@pytest.fixture
async def anonymous(gateway: Callable[..., Any]) -> httpx.AsyncClient:
    return await gateway()


async def sign_in(client: httpx.AsyncClient, name: str = "demo", **extra: str) -> httpx.Response:
    body = {"username": name, "password": name, **extra}
    response = await client.post("/api/v1/auth/login", json=body)
    assert response.status_code == 200, response.text
    return response


@pytest.fixture
async def client(anonymous: httpx.AsyncClient, upstream: Upstream) -> httpx.AsyncClient:
    """Signed in as `demo`, who may do everything."""
    await sign_in(anonymous)
    upstream.requests.clear()
    return anonymous


@pytest.fixture
async def reader(gateway: Callable[..., Any]) -> httpx.AsyncClient:
    """Signed in as `reader`, who may only look."""
    client = await gateway()
    await sign_in(client, "reader")
    return client


def assert_error(response: httpx.Response, status: int, code: str) -> dict[str, Any]:
    """Check the one error shape and return its ``detail``."""
    assert response.status_code == status, response.text
    body = response.json()
    assert set(body) == {"detail"}
    detail = body["detail"]
    assert detail["code"] == code
    assert isinstance(detail["message"], str) and detail["message"]
    assert set(detail) - {"params"} <= {"code", "message", "fields"}
    assert ("params" in detail) == (code == "paperless_too_old")
    return detail
