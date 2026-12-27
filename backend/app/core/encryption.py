"""Authenticated encryption for values that leave the server (the session cookie)."""

from __future__ import annotations

import base64

from cryptography.fernet import Fernet
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF


def derive_fernet(secret_key: str, purpose: str) -> Fernet:
    """Derive a key for one purpose from ``SECRET_KEY``.

    ``purpose`` binds the key to its use, so a second use of the same secret could never read
    the first one's values. It carries a version: changing the format means a new version, and
    values written under the old one simply stop decrypting.
    """
    key = HKDF(
        algorithm=hashes.SHA256(), length=32, salt=None, info=purpose.encode("ascii")
    ).derive(secret_key.encode("utf-8"))
    return Fernet(base64.urlsafe_b64encode(key))
