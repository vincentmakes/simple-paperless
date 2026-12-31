from __future__ import annotations

import time
from dataclasses import replace

import pytest
from starlette.responses import Response

from app.core.encryption import derive_fernet
from app.core.errors import ApiError
from app.core.session import SessionCodec
from app.core.sso_state import (
    MAX_STATE_LENGTH,
    SsoState,
    SsoStateCodec,
    clear_sso_cookie,
    set_sso_cookie,
    sso_cookie_name,
)
from tests.conftest import make_settings

STATE = SsoState(
    state="the-state",
    nonce="the-nonce",
    verifier="the-verifier",
    redirect_uri="https://gateway.test/api/v1/auth/sso/callback",
    token_endpoint="https://idp.example/token",
    client_id="paperless",
    auth="basic",
    userinfo_endpoint="https://idp.example/userinfo",
    next="/documents/41",
)


@pytest.mark.parametrize("state", [STATE, replace(STATE, next=None, userinfo_endpoint=None)])
def test_round_trip_and_nothing_of_it_is_readable(state):
    codec = SsoStateCodec(make_settings())
    value = codec.encode(state)
    assert codec.decode(value) == state
    for secret in ("the-state", "the-nonce", "the-verifier"):
        assert secret not in value
        assert secret not in repr(state)


def test_tampered_or_foreign_values_are_no_state():
    settings = make_settings()
    codec = SsoStateCodec(settings)
    value = codec.encode(STATE)
    middle = len(value) // 2
    flipped = value[:middle] + ("A" if value[middle] != "A" else "B") + value[middle + 1 :]
    other = SsoStateCodec(make_settings(secret_key="another-secret-key-another-secret-key"))
    session = SessionCodec(settings).encode("token", "alex")
    for bad in (flipped, value[:-4], "", "nonsense", "ümlaut", other.encode(STATE), session):
        assert codec.decode(bad) is None
    # Nor is a state a session.
    assert SessionCodec(settings).decode(value) is None


def test_a_valid_value_with_another_payload_is_no_state():
    settings = make_settings()
    fernet = derive_fernet(settings.secret_key, "simple-paperless/sso-state/v1")
    for payload in (b"[]", b"not json", b"{}", b'{"state": "x"}'):
        assert SsoStateCodec(settings).decode(fernet.encrypt(payload).decode()) is None


def test_expires_after_ten_minutes():
    codec = SsoStateCodec(make_settings())
    now = int(time.time())
    assert codec.decode(codec.encode(STATE, now=now - 590)) == STATE
    assert codec.decode(codec.encode(STATE, now=now - 610)) is None


def test_a_state_that_is_too_long_for_a_cookie_goes_without_next():
    codec = SsoStateCodec(make_settings())
    # Six characters of JSON for each.
    long = replace(STATE, next="/" + "ü" * 1000)
    value = codec.encode(long)
    assert len(value) <= MAX_STATE_LENGTH
    assert codec.decode(value) == replace(STATE, next=None)

    # What the sign-in needs is never left out.
    with pytest.raises(ApiError) as error:
        codec.encode(replace(STATE, token_endpoint="https://idp.example/" + "x" * 3000))
    assert error.value.code == "sso_unavailable"


@pytest.mark.parametrize(
    ("settings", "name", "secure"),
    [({}, "__Host-sp_sso", {"secure"}), ({"session_cookie_secure": False}, "sp_sso", set())],
)
def test_the_cookie(settings, name, secure):
    settings = make_settings(**settings)
    assert sso_cookie_name(settings) == name
    for change, expected in (
        (lambda response: set_sso_cookie(response, "x", settings), "max-age=600"),
        (lambda response: clear_sso_cookie(response, settings), "max-age=0"),
    ):
        response = Response()
        change(response)
        first, *attributes = response.headers["set-cookie"].lower().split("; ")
        assert first.startswith(f"{name.lower()}=")
        attributes = {part for part in attributes if not part.startswith("expires=")}
        assert attributes == {"httponly", "samesite=lax", "path=/", expected, *secure}
