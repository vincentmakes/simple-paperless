"""What the fake's route modules share: its error answers and the way to its state."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import Depends, Request

from fake_paperless.store import Store


class UpstreamError(Exception):
    """An error answer in one of the shapes the real server uses."""

    def __init__(self, status_code: int, body: Any, headers: dict[str, str] | None = None) -> None:
        self.status_code = status_code
        self.body = body
        self.headers = headers


def get_store(request: Request) -> Store:
    return request.app.state.store


StoreDep = Annotated[Store, Depends(get_store)]
