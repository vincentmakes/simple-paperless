from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.config import APP_VERSION, load_settings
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
