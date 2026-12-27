from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response

from app.api.v1.bootstrap import build_bootstrap
from app.core.dependencies import SettingsDep
from app.core.errors import ApiError
from app.core.rate_limit import limit_login
from app.core.session import clear_session_cookie, set_session_cookie
from app.schemas.auth import Bootstrap, PasswordLogin, TokenLogin
from app.services.paperless_client import PaperlessClient, obtain_token

router = APIRouter(prefix="/auth", tags=["session"])


@router.post("/login", dependencies=[Depends(limit_login)])
async def login(
    body: PasswordLogin | TokenLogin, request: Request, response: Response, settings: SettingsDep
) -> Bootstrap:
    """Sign in with a password (and a one-time code), or with an existing API token."""
    http = request.app.state.http
    if isinstance(body, TokenLogin):
        token = body.token
    else:
        token = await obtain_token(http, body.username, body.password, body.code)
    try:
        ui = await PaperlessClient(http, token).ui_settings()
    except ApiError as exc:
        if exc.code == "not_authenticated":
            raise ApiError(
                401, "invalid_credentials", "Paperless-ngx does not accept this token."
            ) from None
        raise
    result = build_bootstrap(ui, settings)
    cookie = request.app.state.session_codec.encode(token, result.user.username)
    set_session_cookie(response, cookie, settings)
    return result


@router.post("/logout", status_code=204)
async def logout(response: Response, settings: SettingsDep) -> None:
    """Forget the session in this browser. The Paperless-ngx token stays valid: other clients of
    the same user share it."""
    clear_session_cookie(response, settings)
