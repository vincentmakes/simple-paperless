"""Single sign-on: the headless API of django-allauth as Paperless-ngx mounts it, and a small
OpenID Connect identity provider for it to trust.

The headless part follows django-allauth 65.21.1, which Paperless-ngx 3.5 and later pin, with the
settings Paperless-ngx has by default. The identity provider lives under `/__fake__/idp/`, on the
same server: every address it names is made from the request, so it works on any port.
"""

from __future__ import annotations

import base64
import hashlib
import json
import secrets
import string
from functools import lru_cache
from html import escape
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.padding import PKCS1v15
from cryptography.hazmat.primitives.asymmetric.rsa import (
    RSAPrivateKey,
    RSAPublicKey,
    generate_private_key,
)
from cryptography.hazmat.primitives.hashes import SHA256
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response

from fake_paperless.common import StoreDep, UpstreamError
from fake_paperless.store import USERS, AuthorizationCode, Store

PROVIDER_ID = "fake-sso"
PROVIDER_NAME = "Fake SSO"
CLIENT_ID = "simple-paperless-fake"
CLIENT_SECRET = "fake-sso-secret"

# Somebody the identity provider knows and Paperless-ngx has no account for.
STRANGER = "stranger"
IDP_ACCOUNTS = (*(user.username for user in USERS), STRANGER)

HEADLESS_PATH = "/api/auth/headless/app/v1"
IDP_PATH = "/__fake__/idp"

GROUPS = ["household", "paper-shredders"]
# Unlike anything else that is handed out here, so that a test can look for it.
ACCESS_TOKEN_PREFIX = "fake-idp-access-"

CODE_SECONDS = 60
ID_TOKEN_SECONDS = 300


# ── JSON Web Tokens ──────────────────────────────────────────────────────────


@lru_cache(maxsize=1)
def signing_key() -> RSAPrivateKey:
    """The identity provider's key: another one after each start, as if it had been rotated."""
    return generate_private_key(public_exponent=65537, key_size=2048)


def _base64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _from_base64url(text: str) -> bytes:
    return base64.b64decode(text + "=" * (-len(text) % 4), altchars=b"-_", validate=True)


def public_jwk(key: RSAPublicKey) -> dict[str, str]:
    """The key as an entry of a JWK set. Its id is its thumbprint (RFC 7638)."""
    numbers = key.public_numbers()
    required = {
        "e": _base64url(numbers.e.to_bytes((numbers.e.bit_length() + 7) // 8, "big")),
        "kty": "RSA",
        "n": _base64url(numbers.n.to_bytes((numbers.n.bit_length() + 7) // 8, "big")),
    }
    canonical = json.dumps(required, separators=(",", ":"), sort_keys=True)
    kid = _base64url(hashlib.sha256(canonical.encode()).digest())
    return {**required, "kid": kid, "use": "sig", "alg": "RS256"}


def encode_jwt(claims: dict[str, Any], key: RSAPrivateKey) -> str:
    header = {"alg": "RS256", "typ": "JWT", "kid": public_jwk(key.public_key())["kid"]}
    signed = ".".join(_base64url(json.dumps(part).encode()) for part in (header, claims))
    return f"{signed}.{_base64url(key.sign(signed.encode(), PKCS1v15(), SHA256()))}"


def verify_jwt(
    token: str, key: RSAPublicKey, *, issuer: str, audience: str, now: float
) -> dict[str, Any]:
    """The claims, or a ``ValueError``.

    Checks what `allauth.socialaccount.internal.jwtkit` checks, which has PyJWT do it: signature,
    issuer and audience, and the times if there are any, without leeway. Never the nonce.
    """
    try:
        head, body, signature = token.split(".")
        header, claims = (json.loads(_from_base64url(part)) for part in (head, body))
        if header["alg"] != "RS256" or header["kid"] != public_jwk(key)["kid"]:
            raise ValueError("unknown key")
        key.verify(_from_base64url(signature), f"{head}.{body}".encode(), PKCS1v15(), SHA256())
        audiences = claims["aud"] if isinstance(claims["aud"], list) else [claims["aud"]]
        valid = (
            claims["iss"] == issuer
            and audience in audiences
            and isinstance(claims["sub"], str)
            and int(claims.get("iat", now)) <= now
            and int(claims.get("nbf", now)) <= now
            and ("exp" not in claims or int(claims["exp"]) > now)
        )
    except (InvalidSignature, KeyError, OverflowError, TypeError) as exc:
        raise ValueError("not a valid token") from exc
    if not valid:
        raise ValueError("not valid here or not valid now")
    return claims


# ── Paperless-ngx: the headless API ──────────────────────────────────────────


def _issuer(request: Request) -> str:
    return f"{str(request.base_url).rstrip('/')}{IDP_PATH}"


def _provider_json(request: Request) -> dict[str, Any]:
    return {
        "id": PROVIDER_ID,
        "name": PROVIDER_NAME,
        "flows": ["provider_redirect", "provider_token"],
        "client_id": CLIENT_ID,
        "openid_configuration_url": f"{_issuer(request)}/.well-known/openid-configuration",
    }


def _not_signed_in(
    status_code: int = 401,
    *,
    pending: dict[str, Any] | None = None,
    meta: dict[str, Any] | None = None,
) -> UpstreamError:
    """What somebody without a session gets: the ways to sign in, and the step that is open."""
    flows: list[dict[str, Any]] = [
        {"id": "login"},
        {"id": "provider_token", "providers": [PROVIDER_ID]},
    ]
    if pending:
        flows.append({**pending, "is_pending": True})
    body = {
        "status": status_code,
        "data": {"flows": flows},
        "meta": meta or {"is_authenticated": False},
    }
    return UpstreamError(status_code, body)


def _check_session_token(request: Request, store: Store) -> str | None:
    """Every address of the app client answers 410 to a session token that is unknown or ended."""
    token = request.headers.get("x-session-token")
    if token and token not in store.sso_sessions:
        # Null, not false: allauth passes on the user it does not have.
        raise _not_signed_in(410, meta={"is_authenticated": None})
    return token


def _open_session(store: Store, subject: str) -> str:
    """The token is the key of a Django session."""
    alphabet = string.ascii_lowercase + string.digits
    token = "".join(secrets.choice(alphabet) for _ in range(32))
    store.sso_sessions[token] = subject
    return token


def _input_error(code: str, param: str, message: str) -> dict[str, str]:
    return {"message": message, "code": code, "param": param}


_REQUIRED = ("required", "This field is required.")
_INVALID_TOKEN = _input_error("invalid_token", "token", "Invalid token.")


def _token_errors(body: dict[str, Any]) -> list[dict[str, str]]:
    """`ProviderTokenInput`: everything that can be said before the ID token itself is looked at."""
    code, message = _REQUIRED
    errors = []
    if not body.get("provider"):
        errors.append(_input_error(code, "provider", message))
    process = body.get("process")
    if not process:
        errors.append(_input_error(code, "process", message))
    elif process not in ("login", "connect"):
        message = f"Select a valid choice. {process} is not one of the available choices."
        errors.append(_input_error("invalid_choice", "process", message))
    token = body.get("token")
    if token in (None, "", [], {}):
        errors.append(_input_error(code, "token", _REQUIRED[1]))
    if not isinstance(token, dict):
        errors.append(_INVALID_TOKEN)
    elif body.get("provider") and token:
        client_id, id_token = token.get("client_id"), token.get("id_token")
        if not isinstance(client_id, str):
            message = "`client_id` required."
            errors.append(_input_error("client_id_required", "token", message))
        # The provider is looked up by both, so another client id is an unknown provider.
        elif body["provider"] != PROVIDER_ID or client_id != CLIENT_ID:
            errors.append(_INVALID_TOKEN)
        elif not isinstance(id_token or "", str) or not (id_token or token.get("access_token")):
            message = "`id_token` and/or `access_token` required."
            errors.append(_input_error("token_required", "token", message))
    return errors


def _accept_id_token(request: Request, store: Store, id_token: Any) -> dict[str, Any]:
    refused = UpstreamError(400, {"status": 400, "errors": [_INVALID_TOKEN]})
    # An access token alone gets as far as this.
    if not id_token:
        raise refused
    try:
        claims = verify_jwt(
            id_token,
            signing_key().public_key(),
            issuer=_issuer(request),
            audience=CLIENT_ID,
            now=store.unix_time(),
        )
    except ValueError:
        raise refused from None
    if jti := claims.get("jti"):
        if jti in store.used_id_tokens:
            raise refused
        store.used_id_tokens.add(jti)
    return claims


def _add_headless_routes(app: FastAPI) -> None:
    @app.get(f"{HEADLESS_PATH}/config")
    async def config(request: Request, store: StoreDep) -> dict[str, Any]:
        _check_session_token(request, store)
        return {
            "status": 200,
            "data": {
                "account": {
                    "login_methods": ["username"],
                    "is_open_for_signup": False,
                    "email_verification_by_code_enabled": False,
                    "login_by_code_enabled": False,
                    "password_reset_by_code_enabled": False,
                    "authentication_method": "username",
                },
                "socialaccount": {"providers": [_provider_json(request)]},
                "mfa": {
                    "supported_types": ["recovery_codes", "totp"],
                    "passkey_login_enabled": False,
                },
            },
        }

    @app.post(f"{HEADLESS_PATH}/auth/provider/token")
    async def provider_token(request: Request, store: StoreDep) -> dict[str, Any]:
        """Swaps an ID token for the API token of the user it is about."""
        _check_session_token(request, store)
        try:
            body = json.loads(await request.body() or b"{}")
        except ValueError:
            body = None
        if not isinstance(body, dict):
            raise UpstreamError(400, "")
        if errors := _token_errors(body):
            raise UpstreamError(400, {"status": 400, "errors": errors})
        claims = _accept_id_token(request, store, body["token"].get("id_token"))
        if body["process"] == "connect":
            # Only somebody who is signed in can connect an account. Django's own page, not JSON.
            raise UpstreamError(403, "403 Forbidden")

        subject = claims["sub"]
        user = next((user for user in USERS if user.username == subject), None)
        # A step that is still open has a session as well.
        meta = {"is_authenticated": False, "session_token": _open_session(store, subject)}
        if user is None:
            signup = {"id": "provider_signup", "provider": _provider_json(request)}
            raise _not_signed_in(pending=signup, meta=meta)
        if user.code:
            # Whoever turns the one-time codes on gets recovery codes with them.
            step = {"id": "mfa_authenticate", "types": ["recovery_codes", "totp"]}
            raise _not_signed_in(pending=step, meta=meta)
        return {
            "status": 200,
            "data": {
                # An email address would be here too, if the account had one.
                "user": {
                    "id": user.id,
                    "display": user.username,
                    "has_usable_password": True,
                    "username": user.username,
                },
                "methods": [
                    {
                        "method": "socialaccount",
                        "at": store.unix_time(),
                        "provider": PROVIDER_ID,
                        "uid": subject,
                    }
                ],
            },
            "meta": {**meta, "is_authenticated": True, "access_token": user.token},
        }

    @app.delete(f"{HEADLESS_PATH}/auth/session")
    async def end_session(request: Request, store: StoreDep) -> None:
        """Signs out. The answer to a success is 401: there is no session any more."""
        if token := _check_session_token(request, store):
            del store.sso_sessions[token]
        raise _not_signed_in()


# ── The identity provider ────────────────────────────────────────────────────


def _oauth_error(status_code: int, error: str) -> UpstreamError:
    return UpstreamError(status_code, {"error": error})


def _with_query(url: str, params: dict[str, str | None]) -> str:
    """The address with these parameters added to those it has, without the ones that are None."""
    parts = urlsplit(url)
    added = [(name, value) for name, value in params.items() if value is not None]
    query = urlencode([*parse_qsl(parts.query, keep_blank_values=True), *added])
    return parts._replace(query=query).geturl()


def _send_back(params: dict[str, str], answer: dict[str, str]) -> Response:
    url = _with_query(params["redirect_uri"], {**answer, "state": params.get("state")})
    return RedirectResponse(url, 302)


def _check_authorization(params: dict[str, str]) -> Response | None:
    """What is wrong with an authorization request, if anything is.

    Nobody is sent to an address that was not checked, so a bad client or address is answered here.
    The client learns of everything else through the address, as RFC 6749 has it.
    """
    try:
        target = urlsplit(params.get("redirect_uri", ""))
        is_web_address = target.scheme in ("http", "https") and bool(target.hostname)
    except ValueError:
        is_web_address = False
    if params.get("client_id") != CLIENT_ID or not is_web_address:
        raise _oauth_error(400, "invalid_request")
    if params.get("response_type") != "code":
        return _send_back(params, {"error": "unsupported_response_type"})
    if "openid" not in params.get("scope", "").split():
        return _send_back(params, {"error": "invalid_scope"})
    if not params.get("code_challenge") or params.get("code_challenge_method") != "S256":
        return _send_back(params, {"error": "invalid_request"})
    return None


def _send_back_with_code(store: Store, params: dict[str, str], account: str) -> Response:
    code = secrets.token_urlsafe(32)
    store.authorization_codes[code] = AuthorizationCode(
        client_id=params["client_id"],
        redirect_uri=params["redirect_uri"],
        code_challenge=params["code_challenge"],
        nonce=params.get("nonce"),
        subject=account,
        expires_at=store.clock() + CODE_SECONDS,
    )
    return _send_back(params, {"code": code})


def _account_page(params: dict[str, str]) -> str:
    def link(text: str, **choice: str) -> str:
        url = f"{IDP_PATH}/authorize/decide?{urlencode({**params, **choice})}"
        return f'<li><a href="{escape(url)}">{escape(text)}</a></li>'

    links = [link(f"Continue as {name}", account=name) for name in IDP_ACCOUNTS]
    items = "\n".join([*links, link("Cancel")])
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fake identity provider</title>
<style>
body {{ font: 1rem/1.5 sans-serif; margin: 2rem; }}
a {{ display: inline-block; padding: .6rem 0; }}
</style>
</head>
<body>
<h1>Fake identity provider</h1>
<ul>
{items}
</ul>
</body>
</html>
"""


def _authenticate_client(request: Request, form: dict[str, str]) -> None:
    """By HTTP Basic or in the body. Basic is compared as it was sent: allauth does not form-encode
    the parts first, as RFC 6749, 2.3.1, wants, and providers work with it."""
    client_id, secret = form.get("client_id"), form.get("client_secret")
    scheme, _, credentials = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() == "basic":
        if secret is not None:
            # One way at a time.
            raise _oauth_error(400, "invalid_request")
        try:
            name, _, password = base64.b64decode(credentials, validate=True).decode().partition(":")
        except ValueError:
            raise _oauth_error(401, "invalid_client") from None
        if client_id not in (None, name):
            raise _oauth_error(401, "invalid_client")
        client_id, secret = name, password
    if (client_id, secret) != (CLIENT_ID, CLIENT_SECRET):
        raise _oauth_error(401, "invalid_client")


def _redeem(store: Store, form: dict[str, str]) -> AuthorizationCode:
    if form.get("grant_type") != "authorization_code":
        raise _oauth_error(400, "unsupported_grant_type")
    if not all(form.get(name) for name in ("code", "redirect_uri", "code_verifier")):
        raise _oauth_error(400, "invalid_request")
    # Gone whatever comes of it: a code is good for one attempt.
    grant = store.authorization_codes.pop(form["code"], None)
    challenge = _base64url(hashlib.sha256(form["code_verifier"].encode()).digest())
    if (
        grant is None
        or grant.expires_at <= store.clock()
        or grant.client_id != CLIENT_ID
        or grant.redirect_uri != form["redirect_uri"]
        or grant.code_challenge != challenge
    ):
        raise _oauth_error(400, "invalid_grant")
    return grant


def _profile(subject: str) -> dict[str, Any]:
    return {
        "email": f"{subject}@example.org",
        "email_verified": True,
        "preferred_username": subject,
        "name": subject.capitalize(),
    }


def id_token_claims(store: Store, issuer: str, subject: str) -> dict[str, Any]:
    """What the ID token says about an account."""
    now = int(store.unix_time())
    claims = {
        "iss": issuer,
        "aud": CLIENT_ID,
        "sub": subject,
        "exp": now + ID_TOKEN_SECONDS,
        "iat": now,
        "jti": secrets.token_urlsafe(16),
        **_profile(subject),
    }
    return {**claims, "groups": GROUPS} if store.sso_groups == "both" else claims


def _add_idp_routes(app: FastAPI) -> None:
    @app.get(f"{IDP_PATH}/.well-known/openid-configuration")
    async def discovery(request: Request) -> dict[str, Any]:
        issuer = _issuer(request)
        return {
            "issuer": issuer,
            "authorization_endpoint": f"{issuer}/authorize",
            "token_endpoint": f"{issuer}/token",
            "userinfo_endpoint": f"{issuer}/userinfo",
            "jwks_uri": f"{issuer}/jwks",
            "response_types_supported": ["code"],
            "subject_types_supported": ["public"],
            "id_token_signing_alg_values_supported": ["RS256"],
            "scopes_supported": ["openid", "profile", "email"],
            "token_endpoint_auth_methods_supported": ["client_secret_basic", "client_secret_post"],
            "code_challenge_methods_supported": ["S256"],
        }

    @app.get(f"{IDP_PATH}/jwks")
    async def jwks() -> dict[str, Any]:
        return {"keys": [public_jwk(signing_key().public_key())]}

    @app.get(f"{IDP_PATH}/authorize")
    async def authorize(request: Request, store: StoreDep) -> Response:
        """The page where one picks an account. `login_hint=<account>` picks it, for tests without
        a browser."""
        params = dict(request.query_params)
        if refusal := _check_authorization(params):
            return refusal
        if (hint := params.get("login_hint")) in IDP_ACCOUNTS:
            return _send_back_with_code(store, params, hint)
        return HTMLResponse(_account_page(params))

    @app.get(f"{IDP_PATH}/authorize/decide")
    async def decide(request: Request, store: StoreDep) -> Response:
        """Where the links of the page lead: `account`, or none for "Cancel"."""
        params = dict(request.query_params)
        if refusal := _check_authorization(params):
            return refusal
        if (account := params.get("account")) in IDP_ACCOUNTS:
            return _send_back_with_code(store, params, account)
        return _send_back(params, {"error": "access_denied"})

    @app.post(f"{IDP_PATH}/token")
    async def redeem_code(request: Request, store: StoreDep) -> JSONResponse:
        form = {name: str(value) for name, value in (await request.form()).items()}
        _authenticate_client(request, form)
        grant = _redeem(store, form)
        claims = id_token_claims(store, _issuer(request), grant.subject)
        if grant.nonce is not None:
            claims["nonce"] = grant.nonce
        access_token = f"{ACCESS_TOKEN_PREFIX}{secrets.token_urlsafe(32)}"
        store.access_tokens[access_token] = grant.subject
        return JSONResponse(
            {
                "access_token": access_token,
                "token_type": "Bearer",
                "expires_in": ID_TOKEN_SECONDS,
                "id_token": encode_jwt(claims, signing_key()),
            },
            headers={"Cache-Control": "no-store"},
        )

    @app.get(f"{IDP_PATH}/userinfo")
    async def userinfo(request: Request, store: StoreDep) -> dict[str, Any]:
        """Paperless-ngx asks here in a sign-in of its own, and never in the exchange."""
        scheme, _, token = request.headers.get("authorization", "").partition(" ")
        subject = store.access_tokens.get(token) if scheme.lower() == "bearer" else None
        if subject is None:
            raise _oauth_error(401, "invalid_token")
        groups = {} if store.sso_groups == "none" else {"groups": GROUPS}
        return {"sub": subject, **_profile(subject), **groups}


def add_sso_routes(app: FastAPI) -> None:
    _add_headless_routes(app)
    _add_idp_routes(app)
