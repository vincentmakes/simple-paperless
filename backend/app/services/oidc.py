"""The only module that talks to the identity provider (OpenID Connect).

Its address comes from Paperless-ngx, whose provider it is, and never from a request.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import re
from dataclasses import dataclass, field
from http.cookiejar import CookieJar, DefaultCookiePolicy
from typing import Any
from urllib.parse import quote, urlencode, urlsplit

import httpx

from app.config import Settings
from app.core.errors import sso_unavailable
from app.core.sso_state import ClientAuth, SsoState

logger = logging.getLogger(__name__)

MAX_ANSWER_BYTES = 256 * 1024
_MAX_CONNECTIONS = 10
# The comparison of the groups is a courtesy, and nobody is to wait long for that.
_USERINFO_SECONDS = 10
# Where Paperless-ngx looks for groups, unless PAPERLESS_SOCIAL_ACCOUNT_SYNC_GROUPS_CLAIM says else.
GROUPS_CLAIM = "groups"
# What an address may consist of. `urlsplit` drops line breaks, and browsers read a backslash as a
# slash, so with either of them two readers could see two different hosts.
_ADDRESS_CHARACTERS = re.compile(r"[!-\[\]-~]+")
_ID_TOKEN = re.compile(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+")


def create_idp_client(
    settings: Settings, transport: httpx.AsyncBaseTransport | None = None
) -> httpx.AsyncClient:
    """A client of its own, so that nothing set for Paperless-ngx can go to another server.

    For the rest it follows ``create_http_client``: no proxy variables, no cookies, and no
    redirects, which would take the client secret to an address nobody configured.
    """
    return httpx.AsyncClient(
        timeout=settings.paperless_timeout_seconds,
        follow_redirects=False,
        verify=settings.idp_tls_verify(),
        limits=httpx.Limits(max_connections=_MAX_CONNECTIONS),
        trust_env=False,
        cookies=CookieJar(policy=DefaultCookiePolicy(allowed_domains=[])),
        headers={"User-Agent": "simple-paperless"},
        transport=transport,
    )


@dataclass(frozen=True, slots=True)
class Endpoints:
    authorization: str
    token: str
    auth: ClientAuth
    userinfo: str | None


@dataclass(frozen=True, slots=True)
class Tokens:
    id_token: str = field(repr=False)
    # For the userinfo endpoint and nothing else.
    access_token: str | None = field(repr=False)


class _UnusableAnswerError(Exception):
    """Why, in words that are safe to log."""


async def _fetch(
    http: httpx.AsyncClient,
    method: str,
    url: str,
    *,
    headers: dict[str, str] | None = None,
    **kwargs: Any,
) -> dict[str, Any]:
    """The JSON object at an address of the identity provider."""
    headers = {**(headers or {}), "Accept": "application/json", "Accept-Encoding": "identity"}
    body = bytearray()
    try:
        async with http.stream(method, url, headers=headers, **kwargs) as response:
            if response.status_code != 200:
                raise _UnusableAnswerError(f"HTTP {response.status_code}")
            # A provider that compresses all the same is refused, not unpacked: a few bytes can
            # become very many. So what is counted is what came over the wire.
            if response.headers.get("content-encoding", "identity").strip().lower() != "identity":
                raise _UnusableAnswerError("the answer is compressed")
            async for chunk in response.aiter_raw():
                body += chunk
                if len(body) > MAX_ANSWER_BYTES:
                    raise _UnusableAnswerError("the answer is too long")
    except httpx.RequestError as exc:
        raise _UnusableAnswerError(type(exc).__name__) from None
    try:
        answer = json.loads(body)
    except (ValueError, RecursionError):
        answer = None
    if not isinstance(answer, dict):
        raise _UnusableAnswerError("the answer is no JSON object")
    return answer


def endpoint_url(value: Any) -> str | None:
    """The value if it is an http(s) address that can be used as it is, or else ``None``.

    A query is allowed (RFC 6749, 3.1 and 3.2): some providers name a policy or tenant in it.
    """
    if not isinstance(value, str) or not _ADDRESS_CHARACTERS.fullmatch(value):
        return None
    try:
        parts = urlsplit(value)
        _ = parts.port  # raises on a port that is not a number
        httpx.URL(value)
    except (ValueError, httpx.InvalidURL):
        return None
    if parts.scheme not in ("http", "https") or not parts.hostname:
        return None
    return None if "@" in parts.netloc or "#" in value else value


def _is_https(url: str) -> bool:
    return urlsplit(url).scheme == "https"


def choose_client_auth(methods: Any, configured: str = "") -> ClientAuth:
    """How the client secret goes to the token endpoint.

    This is the rule of django-allauth, with which Paperless-ngx signs people in, its override
    ``token_auth_method`` included (``configured``). It has to be the same: the client is the same,
    and a provider may accept only the one way that is registered for it. So HTTP Basic is not the
    default, although OpenID Connect Discovery says so.
    """
    if configured:
        return "basic" if configured == "client_secret_basic" else "post"
    offered = methods if isinstance(methods, list) else []
    only_basic = "client_secret_basic" in offered and "client_secret_post" not in offered
    return "basic" if only_basic else "post"


async def discover(http: httpx.AsyncClient, url: str, auth_method: str = "") -> Endpoints:
    """Read the discovery document that Paperless-ngx names for the provider. ``auth_method`` is
    ``SSO_TOKEN_AUTH_METHOD``.

    Found over https, it may name https addresses only. A provider behind a proxy that it does not
    know of names http ones, and each sign-in would send the client secret and the code in clear.
    """
    try:
        if endpoint_url(url) is None:
            raise _UnusableAnswerError("its address is not valid")
        document = await _fetch(http, "GET", url)
        authorization = endpoint_url(document.get("authorization_endpoint"))
        token = endpoint_url(document.get("token_endpoint"))
        if authorization is None or token is None:
            raise _UnusableAnswerError("an endpoint is missing or not valid")
        # Not needed to sign in, so an address that is no good is as good as none.
        userinfo = endpoint_url(document.get("userinfo_endpoint"))
        if _is_https(url) and not all(
            _is_https(endpoint) for endpoint in (authorization, token, userinfo) if endpoint
        ):
            raise _UnusableAnswerError("it was read over https and names an http endpoint")
    except _UnusableAnswerError as exc:
        logger.warning("Single sign-on: the provider's discovery document is unusable: %s", exc)
        raise sso_unavailable("The identity provider could not be asked.") from None
    auth = choose_client_auth(document.get("token_endpoint_auth_methods_supported"), auth_method)
    return Endpoints(authorization, token, auth, userinfo)


def authorization_url(endpoint: str, state: SsoState, scope: str) -> str:
    """Where the browser goes to sign in."""
    challenge = hashlib.sha256(state.verifier.encode()).digest()
    params = {
        "response_type": "code",
        "client_id": state.client_id,
        "redirect_uri": state.redirect_uri,
        "scope": scope,
        "state": state.state,
        "nonce": state.nonce,
        "code_challenge": base64.urlsafe_b64encode(challenge).rstrip(b"=").decode(),
        "code_challenge_method": "S256",
    }
    separator = "&" if "?" in endpoint else "?"
    return f"{endpoint}{separator}{urlencode(params, quote_via=quote)}"


async def redeem(http: httpx.AsyncClient, state: SsoState, code: str, client_secret: str) -> Tokens:
    """Exchange the code for the ID token, and the access token if there is one.

    This is the one request that carries the client secret.
    """
    form = {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": state.redirect_uri,
        "code_verifier": state.verifier,
    }
    options: dict[str, Any] = {}
    if client_secret and state.auth == "basic":
        # As they are. RFC 6749, 2.3.1, wants both form-encoded first, but allauth does not do it,
        # and the provider has to accept from here what it accepts from Paperless-ngx. A client id
        # with a colon cannot work with Basic, as allauth remarks as well.
        options["auth"] = httpx.BasicAuth(state.client_id, client_secret)
    else:
        form["client_id"] = state.client_id
        if client_secret:
            form["client_secret"] = client_secret
    try:
        answer = await _fetch(http, "POST", state.token_endpoint, data=form, **options)
        id_token = answer.get("id_token")
        if not isinstance(id_token, str) or not _ID_TOKEN.fullmatch(id_token):
            raise _UnusableAnswerError("there is no ID token in it")
    except _UnusableAnswerError as exc:
        logger.warning("Single sign-on: the provider's token answer is unusable: %s", exc)
        raise sso_unavailable("The identity provider did not confirm the sign-in.") from None
    access_token = answer.get("access_token")
    if not isinstance(access_token, str) or not re.fullmatch(r"[!-~]+", access_token):
        access_token = None
    return Tokens(id_token, access_token)


async def userinfo(http: httpx.AsyncClient, url: str, access_token: str) -> dict[str, Any] | None:
    """What the identity provider says about the user beside the ID token, or ``None`` when that
    cannot be read. Some answer with a signed token instead of JSON."""
    headers = {"Authorization": f"Bearer {access_token}"}
    try:
        return await _fetch(http, "GET", url, headers=headers, timeout=_USERINFO_SECONDS)
    except _UnusableAnswerError as exc:
        logger.debug("Single sign-on: the provider's userinfo is unusable: %s", exc)
        return None


def _groups_in(claims: dict[str, Any]) -> set[str]:
    value = claims.get(GROUPS_CLAIM)
    names = value if isinstance(value, list) else [value]
    return {name for name in names if isinstance(name, str) and name}


def groups_differ(claims: dict[str, Any], info: dict[str, Any]) -> bool:
    """Whether userinfo (``info``) names other groups than the claims of the ID token.

    Not if it names none: then Paperless-ngx goes by the ID token in a sign-in of its own, too.
    """
    in_userinfo = _groups_in(info)
    return bool(in_userinfo) and in_userinfo != _groups_in(claims)


def claims_of(id_token: str) -> dict[str, Any]:
    """The claims in an ID token; none when it cannot be read.

    The signature is not checked here. The token came straight from the token endpoint, in exchange
    for a code that is bound to this browser by PKCE (OpenID Connect Core, 3.1.3.7, lets a client
    rely on TLS for that), and the verifier whose verdict counts is Paperless-ngx: it checks
    signature, issuer and audience before it hands out a token. What it does not check is the nonce.
    """
    try:
        payload = id_token.split(".")[1]
        padded = payload + "=" * (-len(payload) % 4)
        claims = json.loads(base64.b64decode(padded, altchars=b"-_", validate=True))
    except (IndexError, ValueError, RecursionError):
        return {}
    return claims if isinstance(claims, dict) else {}


def nonce_of(id_token: str) -> str | None:
    nonce = claims_of(id_token).get("nonce")
    return nonce if isinstance(nonce, str) else None
