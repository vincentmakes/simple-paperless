from __future__ import annotations

import time

from app.core.encryption import derive_fernet
from app.core.session import SessionCodec
from tests.conftest import make_settings

DAY = 24 * 60 * 60


def test_round_trip_and_the_token_is_not_readable():
    codec = SessionCodec(make_settings())
    value = codec.encode("secret-token", "alex")
    assert "secret-token" not in value and "alex" not in value
    session = codec.decode(value)
    assert (session.token, session.username) == ("secret-token", "alex")
    assert abs(session.issued_at - time.time()) < 5
    assert "secret-token" not in repr(session)


def test_tampered_or_foreign_values_are_no_session():
    codec = SessionCodec(make_settings())
    value = codec.encode("token", "alex")
    middle = len(value) // 2
    flipped = value[:middle] + ("A" if value[middle] != "A" else "B") + value[middle + 1 :]
    other = SessionCodec(make_settings(secret_key="another-secret-key-another-secret-key"))
    for bad in (flipped, value[:-4], "", "nonsense", "ümlaut", other.encode("token", "alex")):
        assert codec.decode(bad) is None


def test_expires_after_the_configured_age():
    codec = SessionCodec(make_settings(session_max_age_days=2))
    now = int(time.time())
    assert codec.decode(codec.encode("t", "u", now=now - 2 * DAY + 60)) is not None
    assert codec.decode(codec.encode("t", "u", now=now - 2 * DAY - 60)) is None


def test_a_valid_token_with_another_payload_is_no_session():
    settings = make_settings()
    fernet = derive_fernet(settings.secret_key, "simple-paperless/session/v1")
    codec = SessionCodec(settings)
    assert codec.decode(fernet.encrypt(b"[]").decode()) is None
    assert codec.decode(fernet.encrypt(b"not json").decode()) is None


def test_keys_differ_by_purpose():
    value = derive_fernet("s" * 32, "one").encrypt(b"x")
    try:
        derive_fernet("s" * 32, "two").decrypt(value)
    except Exception as exc:
        assert type(exc).__name__ == "InvalidToken"
    else:
        raise AssertionError("a key for one purpose opened another purpose's value")
