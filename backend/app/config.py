"""Configuration, read once from environment variables when the process starts."""

from __future__ import annotations

import re
import ssl
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

import httpx
from limits import parse as parse_rate_limit
from pydantic import Field, ValidationError, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

MIN_SECRET_KEY_LENGTH = 32


def _read_version() -> str:
    """Read the VERSION file from the repository root, or from the image's /app."""
    here = Path(__file__).resolve().parent
    for candidate in (here.parent.parent / "VERSION", here.parent / "VERSION"):
        if candidate.is_file():
            return candidate.read_text().strip()
    return "0.0.0-dev"


APP_VERSION = _read_version()


def _http_url(value: str) -> str:
    """Validate a base URL and drop its trailing slash."""
    value = value.strip().rstrip("/")
    try:
        parts = urlsplit(value)
        valid = parts.scheme in ("http", "https") and bool(parts.hostname)
        _ = parts.port  # raises on a port that is not a number
    except ValueError:
        valid = False
    if not valid:
        raise ValueError("must be an http:// or https:// URL")
    if "@" in parts.netloc or parts.query or parts.fragment:
        raise ValueError("must not contain credentials, a query string or a fragment")
    return value


class Settings(BaseSettings):
    # `hide_input_in_errors`: a start-up error must not print the secret key.
    # `env_ignore_empty`: `NAME=` in an .env file means "use the default".
    model_config = SettingsConfigDict(
        extra="ignore", hide_input_in_errors=True, env_ignore_empty=True, frozen=True
    )

    paperless_url: str
    paperless_public_url: str = ""
    secret_key: str = Field(min_length=MIN_SECRET_KEY_LENGTH, repr=False)
    environment: Literal["production", "development"] = "production"
    session_cookie_secure: bool = True
    session_max_age_days: int = Field(default=30, ge=1, le=3650)
    max_upload_mb: int = Field(default=100, ge=1)
    max_documents: int = Field(default=10_000, ge=1)
    allowed_origins: str = ""
    login_rate_limit: str = "10/minute"
    paperless_timeout_seconds: float = Field(default=30, gt=0)
    paperless_ca_bundle: Path | None = None
    # The name of a tag. 128 characters is the length of that column in Paperless-ngx.
    rescan_tag: str = Field(default="", max_length=128)
    # Empty: no single sign-on. The id is the one Paperless-ngx has for the provider.
    sso_provider_id: str = Field(default="", pattern=r"^[A-Za-z0-9._-]{0,64}$")
    sso_client_secret: str = Field(default="", repr=False)
    # Empty: allauth's rule, in the form body unless the provider offers `client_secret_basic` and
    # not `client_secret_post`. The names are those of OpenID Connect, and of allauth's setting.
    sso_token_auth_method: Literal["", "client_secret_basic", "client_secret_post"] = ""
    sso_scope: str = "openid profile email"
    static_dir: Path = Path("/app/static")

    @field_validator("paperless_url")
    @classmethod
    def _check_paperless_url(cls, value: str) -> str:
        return _http_url(value)

    @field_validator("paperless_public_url")
    @classmethod
    def _check_public_url(cls, value: str) -> str:
        # The browser renders this as a link, so it must never be e.g. `javascript:`.
        return _http_url(value) if value.strip() else ""

    @field_validator("allowed_origins")
    @classmethod
    def _check_allowed_origins(cls, value: str) -> str:
        return ",".join(_http_url(origin) for origin in value.split(",") if origin.strip())

    @field_validator("rescan_tag", mode="before")
    @classmethod
    def _trim_rescan_tag(cls, value: object) -> object:
        # Before the length is checked. Paperless-ngx trims the names of tags as well.
        return value.strip() if isinstance(value, str) else value

    @field_validator("login_rate_limit")
    @classmethod
    def _check_login_rate_limit(cls, value: str) -> str:
        try:
            parse_rate_limit(value)
        except ValueError:
            raise ValueError('must be a rate such as "10/minute"') from None
        return value

    @field_validator("sso_scope")
    @classmethod
    def _check_sso_scope(cls, value: str) -> str:
        scopes = value.split()
        value = " ".join(scopes)
        # What a scope may consist of: RFC 6749, 3.3.
        if len(value) > 256 or not all(re.fullmatch(r"[!#-\[\]-~]+", scope) for scope in scopes):
            raise ValueError("must be scopes separated by spaces, at most 256 characters")
        if "openid" not in scopes:
            raise ValueError('must contain the scope "openid"')
        return value

    @model_validator(mode="after")
    def _check_ca_bundle(self) -> Settings:
        if self.paperless_ca_bundle and not self.paperless_ca_bundle.is_file():
            raise ValueError(f"PAPERLESS_CA_BUNDLE: no such file: {self.paperless_ca_bundle}")
        return self

    @model_validator(mode="after")
    def _check_sso(self) -> Settings:
        for name in ("sso_client_secret", "sso_token_auth_method"):
            if getattr(self, name) and not self.sso_provider_id:
                raise ValueError(f"{name.upper()} needs SSO_PROVIDER_ID")
        return self

    @property
    def is_development(self) -> bool:
        return self.environment == "development"

    @property
    def cookie_secure(self) -> bool:
        """Whether browsers may keep and send the session cookie over https only.

        Never derived from the request: a TLS proxy that does not announce itself looks like
        plain http here.
        """
        return self.session_cookie_secure and not self.is_development

    @property
    def public_url(self) -> str:
        return self.paperless_public_url or self.paperless_url

    @property
    def extra_origins(self) -> tuple[str, ...]:
        return tuple(origin for origin in self.allowed_origins.split(",") if origin)

    @property
    def session_max_age_seconds(self) -> int:
        return self.session_max_age_days * 24 * 60 * 60

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    def tls_verify(self) -> ssl.SSLContext | bool:
        """The CA bundle for Paperless-ngx, or the default trust store."""
        if self.paperless_ca_bundle is None:
            return True
        return ssl.create_default_context(cafile=str(self.paperless_ca_bundle))

    def idp_tls_verify(self) -> ssl.SSLContext | bool:
        """The same for the identity provider: the default trust store, and the CA bundle as well.

        The bundle alone is right for Paperless-ngx, the one server it is for. The identity
        provider may be behind the same private CA, or be a public service.
        """
        if self.paperless_ca_bundle is None:
            return True
        # No `SSL_CERT_FILE` and the like, just as without a bundle: the clients ignore them.
        context = httpx.create_ssl_context(trust_env=False)
        context.load_verify_locations(cafile=str(self.paperless_ca_bundle))
        return context


def load_settings() -> Settings:
    """Read the environment, or stop the process with a message an operator can act on."""
    try:
        return Settings()  # type: ignore[call-arg]
    except ValidationError as exc:
        problems = [
            f"  - {'.'.join(str(part) for part in error['loc']).upper() or 'configuration'}: "
            f"{'is required' if error['type'] == 'missing' else error['msg']}"
            for error in exc.errors(include_input=False, include_url=False)
        ]
        raise SystemExit("Invalid configuration:\n" + "\n".join(problems)) from None
