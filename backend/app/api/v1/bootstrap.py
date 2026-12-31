from __future__ import annotations

from urllib.parse import urlsplit

from fastapi import APIRouter

from app.config import APP_VERSION, Settings
from app.core.dependencies import PaperlessDep, SettingsDep
from app.schemas.auth import Bootstrap, Limits, PaperlessInfo, User
from app.services.paperless_client import UiSettings

router = APIRouter(tags=["session"])

_PERMISSIONS = [
    f"{action}_{model}"
    for model in (
        "document",
        "tag",
        "correspondent",
        "documenttype",
        "storagepath",
        "savedview",
    )  # fmt: skip
    for action in ("view", "add", "change", "delete")
]


def build_bootstrap(ui: UiSettings, settings: Settings) -> Bootstrap:
    username = ui.user.get("username") or ""
    full_name = f"{ui.user.get('first_name') or ''} {ui.user.get('last_name') or ''}".strip()
    is_superuser = bool(ui.user.get("is_superuser"))
    granted = set(ui.permissions)
    return Bootstrap(
        version=APP_VERSION,
        user=User(
            id=ui.user["id"],
            username=username,
            display_name=full_name or username,
            is_superuser=is_superuser,
        ),
        permissions=[name for name in _PERMISSIONS if is_superuser or name in granted],
        paperless=PaperlessInfo(
            url=settings.public_url,
            host=urlsplit(settings.public_url).netloc,
            version=ui.version,
        ),
        limits=Limits(max_upload_mb=settings.max_upload_mb, max_documents=settings.max_documents),
        rescan_tag=settings.rescan_tag,
        default_view=ui.default_view,
    )


@router.get("/bootstrap")
async def bootstrap(paperless: PaperlessDep, settings: SettingsDep) -> Bootstrap:
    """Everything the client needs to start: who is signed in, what they may do, the limits."""
    return build_bootstrap(await paperless.ui_settings(), settings)
