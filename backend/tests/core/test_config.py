from __future__ import annotations

import datetime as dt
import ssl

import httpx
import pytest
from cryptography import x509
from cryptography.hazmat.primitives.asymmetric.ec import SECP256R1, generate_private_key
from cryptography.hazmat.primitives.hashes import SHA256
from cryptography.hazmat.primitives.serialization import Encoding
from pydantic import ValidationError

from app.config import APP_VERSION, load_settings
from app.services.oidc import create_idp_client
from app.services.paperless_client import create_http_client
from tests.conftest import SECRET_KEY, make_settings


def test_defaults_match_the_documented_ones():
    settings = make_settings(login_rate_limit="10/minute")
    assert settings.environment == "production"
    assert settings.session_cookie_secure is True and settings.cookie_secure is True
    assert settings.session_max_age_days == 30
    assert settings.max_upload_mb == 100
    assert settings.max_documents == 10_000
    assert settings.paperless_timeout_seconds == 30
    assert settings.public_url == settings.paperless_url
    assert settings.extra_origins == ()
    assert settings.rescan_tag == ""
    assert (settings.sso_provider_id, settings.sso_client_secret) == ("", "")
    assert settings.sso_token_auth_method == ""
    assert settings.sso_scope == "openid profile email"


@pytest.mark.parametrize(
    ("value", "name"),
    [("  Analyse  again ", "Analyse  again"), ("   ", ""), ("x" * 128, "x" * 128)],
)
def test_the_rescan_tag_is_trimmed(value, name):
    assert make_settings(rescan_tag=value).rescan_tag == name


def test_version_comes_from_the_version_file():
    assert APP_VERSION[0].isdigit() and APP_VERSION != "0.0.0-dev"


@pytest.mark.parametrize(
    "url",
    ["", "paperless.local", "ftp://paperless", "http://", "javascript:alert(1)", "http://h:port",
     "http://user:pw@host", "http://host/?a=b"],
)  # fmt: skip
def test_refuses_a_bad_paperless_url(url):
    with pytest.raises(ValidationError):
        make_settings(paperless_url=url)


def test_refuses_a_public_url_that_is_not_http():
    with pytest.raises(ValidationError):
        make_settings(paperless_public_url="javascript:alert(1)")


def test_trailing_slash_is_dropped_and_path_prefix_kept():
    assert make_settings(paperless_url="https://host/docs/").paperless_url == "https://host/docs"


@pytest.mark.parametrize(
    "bad",
    [{"secret_key": "x" * 31}, {"login_rate_limit": "often"}, {"allowed_origins": "example.com"},
     {"environment": "staging"}, {"paperless_ca_bundle": "/no/such/file"}, {"max_upload_mb": 0},
     {"session_cookie_secure": "sometimes"}, {"rescan_tag": "x" * 129}],
)  # fmt: skip
def test_refuses_other_bad_values(bad):
    with pytest.raises(ValidationError):
        make_settings(**bad)


@pytest.mark.parametrize(
    ("environment", "flag", "secure"),
    [("production", "true", True), ("production", "false", False),
     ("development", "true", False), ("development", "false", False)],
)  # fmt: skip
def test_when_the_session_cookie_is_secure(environment, flag, secure):
    settings = make_settings(environment=environment, session_cookie_secure=flag)
    assert settings.cookie_secure is secure


def test_startup_stops_with_a_readable_message(monkeypatch):
    monkeypatch.delenv("PAPERLESS_URL", raising=False)
    monkeypatch.setenv("SECRET_KEY", "too-short-to-use")
    with pytest.raises(SystemExit) as error:
        load_settings()
    message = str(error.value)
    assert "PAPERLESS_URL: is required" in message
    assert "SECRET_KEY" in message and "32" in message
    assert "too-short-to-use" not in message


def test_reads_the_environment_and_treats_empty_as_unset(monkeypatch):
    monkeypatch.setenv("PAPERLESS_URL", "http://paperless:8000")
    monkeypatch.setenv("SECRET_KEY", SECRET_KEY)
    monkeypatch.setenv("MAX_UPLOAD_MB", "")
    monkeypatch.setenv("PAPERLESS_PUBLIC_URL", "")
    monkeypatch.setenv("ALLOWED_ORIGINS", "https://a.example, https://b.example/")
    settings = load_settings()
    assert settings.max_upload_mb == 100
    assert settings.public_url == "http://paperless:8000"
    assert settings.extra_origins == ("https://a.example", "https://b.example")
    assert SECRET_KEY not in repr(settings)


@pytest.mark.parametrize("provider_id", ["fake-sso", "Authentik_2.x", "a" * 64])
def test_an_id_of_a_provider(provider_id):
    settings = make_settings(sso_provider_id=provider_id, sso_client_secret="hush")
    assert settings.sso_provider_id == provider_id
    assert "hush" not in repr(settings)


@pytest.mark.parametrize("provider_id", ["a" * 65, "my sso", "sso/../x", "sso\n", "é"])
def test_refuses_an_id_no_provider_has(provider_id):
    with pytest.raises(ValidationError):
        make_settings(sso_provider_id=provider_id)


def test_a_secret_without_a_provider_stops_the_start_and_is_not_shown(monkeypatch):
    monkeypatch.setenv("PAPERLESS_URL", "http://paperless:8000")
    monkeypatch.setenv("SECRET_KEY", SECRET_KEY)
    monkeypatch.setenv("SSO_CLIENT_SECRET", "hush-hush")
    with pytest.raises(SystemExit) as error:
        load_settings()
    assert "SSO_CLIENT_SECRET needs SSO_PROVIDER_ID" in str(error.value)
    assert "hush-hush" not in str(error.value)


@pytest.mark.parametrize(
    ("value", "scope"),
    [
        ("openid", "openid"),
        ("  openid   groups ", "openid groups"),
        ("groups openid https://idp.example/x:y", "groups openid https://idp.example/x:y"),
        ("openid " + "x" * 249, "openid " + "x" * 249),
    ],
)
def test_the_scope_is_normalised(value, scope):
    assert make_settings(sso_scope=value).sso_scope == scope


@pytest.mark.parametrize(
    "value",
    ["", "profile email", "openidx", 'openid "x"', "openid a\\b", "openid é",
     "openid " + "x" * 250],
)  # fmt: skip
def test_refuses_a_scope_that_is_none_or_lacks_openid(value):
    with pytest.raises(ValidationError):
        make_settings(sso_scope=value)


@pytest.fixture
def ca_bundle(tmp_path):
    """A private CA, made up for this test."""
    key = generate_private_key(SECP256R1())
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "Invented CA")])
    now = dt.datetime.now(dt.UTC)
    certificate = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now)
        .not_valid_after(now + dt.timedelta(days=1))
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
        .sign(key, SHA256())
    )
    path = tmp_path / "ca.pem"
    path.write_bytes(certificate.public_bytes(Encoding.PEM))
    return path


def _subjects(context: ssl.SSLContext) -> set[str]:
    return {str(ca["subject"]) for ca in context.get_ca_certs()}


def test_the_ca_bundle_is_all_for_paperless_and_one_more_for_the_identity_provider(
    ca_bundle, monkeypatch
):
    settings = make_settings(paperless_ca_bundle=ca_bundle)
    private = _subjects(settings.tls_verify())
    assert len(private) == 1 and "Invented CA" in str(private)

    public = _subjects(httpx.create_ssl_context(trust_env=False))
    # The clients do not go by the environment, and neither does this.
    monkeypatch.setenv("SSL_CERT_FILE", str(ca_bundle))
    context = settings.idp_tls_verify()
    assert len(public) > 1 and _subjects(context) == public | private
    assert context.verify_mode == ssl.CERT_REQUIRED and context.check_hostname

    settings = make_settings()
    assert settings.tls_verify() is True and settings.idp_tls_verify() is True


def test_each_client_gets_its_own_trust(ca_bundle, monkeypatch):
    """Swapped, one of them would refuse a server that is set up well."""
    given = []

    class Client(httpx.AsyncClient):
        def __init__(self, **options):
            given.append(options["verify"])
            super().__init__(**options)

    monkeypatch.setattr(httpx, "AsyncClient", Client)
    settings = make_settings(paperless_ca_bundle=ca_bundle)
    create_http_client(settings)
    create_idp_client(settings)
    paperless, idp = (len(context.get_ca_certs()) for context in given)
    assert paperless == 1 and idp > 1


def test_how_the_client_secret_is_sent():
    for method in ("client_secret_basic", "client_secret_post"):
        # Without a secret it has nothing to say, which is no mistake.
        settings = make_settings(sso_provider_id="x", sso_token_auth_method=method)
        assert settings.sso_token_auth_method == method
        with pytest.raises(ValidationError, match="SSO_TOKEN_AUTH_METHOD needs SSO_PROVIDER_ID"):
            make_settings(sso_token_auth_method=method)
    with pytest.raises(ValidationError):
        make_settings(sso_provider_id="x", sso_token_auth_method="private_key_jwt")
