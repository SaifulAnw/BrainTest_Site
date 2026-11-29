"""
Milestone 1 scaffold smoke tests.
Verifies that core modules import without errors and
security utilities work correctly.
"""

from app.core.security import hash_password, hash_token, verify_password


def test_password_hashing():
    plain = "TestPassword123!"
    hashed = hash_password(plain)
    assert hashed != plain
    assert verify_password(plain, hashed)


def test_password_wrong():
    hashed = hash_password("correct")
    assert not verify_password("wrong", hashed)


def test_token_hashing_deterministic():
    token = "some-random-session-token"
    assert hash_token(token) == hash_token(token)


def test_token_hashing_unique():
    assert hash_token("token-a") != hash_token("token-b")


def test_token_hash_length():
    # SHA-256 hex digest is always 64 characters
    assert len(hash_token("any-token")) == 64


def test_imports():
    """Ensure all model and core modules import without error."""
    import app.core.dependencies  # noqa: F401
    import app.core.exceptions  # noqa: F401
    import app.core.limiter  # noqa: F401
    import app.models  # noqa: F401
    import app.routers.health  # noqa: F401
