"""Sign-in through the identity provider that Paperless-ngx uses (OpenID Connect).

The gateway runs the code flow with the same client as Paperless-ngx, and Paperless-ngx swaps the ID
token for the user's own API token. From there on it is the same session as after a password.
"""

from __future__ import annotations

import logging
import secrets
from enum import StrEnum
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import RedirectResponse

from app.api.v1.auth import open_session
from app.config import Settings
from app.core.dependencies import SettingsDep
from app.core.errors import ApiError, not_found, sso_unavailable
from app.core.rate_limit import count_sign_in, limit_login
from app.core.return_path import safe_return_path
from app.core.security import browser_origin
from app.core.sso_state import SsoState, clear_sso_cookie, set_sso_cookie, sso_cookie_name
from app.schemas.auth import SsoInfo, SsoProviderInfo, SsoStart, SsoStartRequest
from app.services import oidc
from app.services.paperless_client import SsoRefusedError, exchange_id_token

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth/sso", tags=["session"])

CALLBACK_PATH = "/api/v1/auth/sso/callback"
_MAX_CODE_LENGTH = 4096


class SsoResult(StrEnum):
    """How it ended, for the sign-in page (`?sso=`)."""

    DONE = "done"
    CANCELLED = "cancelled"
    EXPIRED = "expired"
    NO_ACCOUNT = "no_account"
    CODE_NEEDED = "code_needed"
    # Only whoever runs the identity provider can do something about it.
    MISCONFIGURED = "misconfigured"
    FAILED = "failed"


@router.get("")
async def info(request: Request, settings: SettingsDep) -> SsoInfo:
    """Whether to offer it. Never an error: the other ways to sign in do not depend on it."""
    if not settings.sso_provider_id:
        return SsoInfo(provider=None)
    try:
        provider = await request.app.state.sso_lookup.get(request.app.state.http)
    except ApiError:
        provider = None
    return SsoInfo(provider=SsoProviderInfo(name=provider.name) if provider else None)


@router.post("/start", dependencies=[Depends(limit_login)])
async def start(
    body: SsoStartRequest, request: Request, response: Response, settings: SettingsDep
) -> SsoStart:
    """Begin a sign-in. The client goes to the address it gets."""
    if not settings.sso_provider_id:
        raise not_found("Single sign-on is not switched on.")
    # The address the browser really uses, which the identity provider has to send it back to. No
    # `Host` or forwarded header is asked: `csrf_protect` has accepted this very header.
    origin = browser_origin(request)
    if origin is None:
        raise ApiError(422, "invalid_request", "The Origin header is missing.")
    provider = await request.app.state.sso_lookup.get(request.app.state.http)
    if provider is None:
        raise sso_unavailable("Paperless-ngx does not offer the configured provider.")
    endpoints = await oidc.discover(
        request.app.state.idp_http, provider.discovery_url, settings.sso_token_auth_method
    )
    state = SsoState(
        state=secrets.token_urlsafe(32),
        nonce=secrets.token_urlsafe(32),
        verifier=secrets.token_urlsafe(32),
        redirect_uri=f"{origin}{CALLBACK_PATH}",
        token_endpoint=endpoints.token,
        client_id=provider.client_id,
        auth=endpoints.auth,
        userinfo_endpoint=endpoints.userinfo,
        next=safe_return_path(body.next),
    )
    set_sso_cookie(response, request.app.state.sso_state_codec.encode(state), settings)
    return SsoStart(url=oidc.authorization_url(endpoints.authorization, state, settings.sso_scope))


@router.get("/callback", status_code=303, response_class=RedirectResponse)
async def callback(request: Request, settings: SettingsDep) -> Response:
    """Where the identity provider sends the browser back to.

    A person is looking at this address, so whatever happens they end on the sign-in page. The
    parameters are read by hand for the same reason: declared ones would be answered with a 422.
    """
    cookie = request.cookies.get(sso_cookie_name(settings))
    state = request.app.state.sso_state_codec.decode(cookie) if cookie else None
    if state is not None and not _same(request.query_params.get("state"), state.state):
        # Not the way back of the attempt that is under way, so that one goes on and keeps its
        # cookie. Any page can send a browser here, and a tab from before can come back late.
        return _to_sign_in(SsoResult.EXPIRED, state)
    try:
        response = await _finish(request, settings, state)
    except SsoRefusedError as exc:
        response = _to_sign_in(SsoResult(exc.reason), state)
    except ApiError as exc:
        # Its code is one of ours; its message may be from upstream.
        logger.warning("Single sign-on failed: %s", exc.code)
        response = _to_sign_in(SsoResult.FAILED, state)
    except Exception as exc:
        logger.error("Single sign-on failed: %s", type(exc).__name__)
        response = _to_sign_in(SsoResult.FAILED, state)
    # The attempt is over, whatever came of it, or the cookie was no good.
    clear_sso_cookie(response, settings)
    return response


async def _finish(request: Request, settings: Settings, state: SsoState | None) -> Response:
    """Everything after the check that this is the way back of ``state``."""
    if state is None:
        return _to_sign_in(SsoResult.EXPIRED, state)
    query = request.query_params
    if "error" in query:
        if query["error"] == "access_denied":
            return _to_sign_in(SsoResult.CANCELLED, state)
        # Not which one: anybody can write that parameter.
        logger.warning("Single sign-on: the identity provider sent an error back")
        return _to_sign_in(SsoResult.FAILED, state)
    code = query.get("code", "")
    if not settings.sso_provider_id or not 0 < len(code) <= _MAX_CODE_LENGTH:
        return _to_sign_in(SsoResult.FAILED, state)

    # Not before the state is checked. A page of another site can send a browser here, and could
    # otherwise use up the sign-in attempts of whoever looks at it.
    count_sign_in(request)
    idp_http = request.app.state.idp_http
    tokens = await oidc.redeem(idp_http, state, code, settings.sso_client_secret)
    if not _same(oidc.nonce_of(tokens.id_token), state.nonce):
        logger.warning("Single sign-on: the ID token belongs to another sign-in")
        return _to_sign_in(SsoResult.FAILED, state)
    if await _would_sync_other_groups(idp_http, state, tokens):
        logger.warning(
            "The identity provider names different groups in the ID token and in userinfo. "
            "Paperless-ngx would see only those in the ID token and, if it syncs groups, give the "
            "user other groups than in a sign-in of its own. Put the same groups claim into the ID "
            "token, or request its scope with SSO_SCOPE."
        )
        return _to_sign_in(SsoResult.MISCONFIGURED, state)
    token = await exchange_id_token(
        request.app.state.http, settings.sso_provider_id, state.client_id, tokens.id_token
    )
    response = _to_sign_in(SsoResult.DONE, state)
    await open_session(request, response, token)
    return response


async def _would_sync_other_groups(
    idp_http: httpx.AsyncClient, state: SsoState, tokens: oidc.Tokens
) -> bool:
    """Whether Paperless-ngx would see other groups here than in a sign-in of its own.

    There it takes them from userinfo first, in this exchange it sees the ID token only. With
    PAPERLESS_SOCIAL_ACCOUNT_SYNC_GROUPS the user would lose the groups that are missing in it, and
    get those that only it names. Whether that is on cannot be seen from here.

    Fails open: when userinfo cannot be read, the sign-in goes on. This is a courtesy for a mistake
    that can be seen, not a control.
    """
    if not state.userinfo_endpoint or not tokens.access_token:
        return False
    info = await oidc.userinfo(idp_http, state.userinfo_endpoint, tokens.access_token)
    return info is not None and oidc.groups_differ(oidc.claims_of(tokens.id_token), info)


def _same(value: str | None, expected: str) -> bool:
    # As bytes: `compare_digest` refuses text that is not ASCII.
    return value is not None and secrets.compare_digest(value.encode(), expected.encode())


def _to_sign_in(result: SsoResult, state: SsoState | None) -> Response:
    """To the web client, which goes on to ``next`` after a check of its own."""
    params = {"sso": result.value}
    if state and state.next:
        params["next"] = state.next
    return RedirectResponse(f"/login?{urlencode(params)}", 303)
