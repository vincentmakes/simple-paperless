from __future__ import annotations

from fastapi import APIRouter

from app.config import APP_VERSION

router = APIRouter(tags=["health"])


@router.get("/health")
async def health() -> dict[str, str]:
    """Whether the gateway itself runs. Paperless-ngx is not asked, so an outage there does not
    make an orchestrator restart the gateway."""
    return {"status": "ok", "version": APP_VERSION}
