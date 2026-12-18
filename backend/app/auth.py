"""Authentication, password hashing (PBKDF2-SHA256), JWT, and RBAC dependencies."""

from datetime import datetime, timedelta, timezone
from functools import lru_cache
import hashlib
import hmac
import secrets

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import User

bearer_scheme = HTTPBearer(auto_error=False)
# OWASP's 2023 recommendation for PBKDF2-HMAC-SHA256. Each hash stores its own count, so raising
# this later does not break existing hashes.
PBKDF2_ITERATIONS = 600_000
# Pinned (never read from the token header), so a forged "alg": "none" token is rejected.
JWT_ALGORITHM = "HS256"


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, iters_str, salt, expected_hex = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), int(iters_str))
        return hmac.compare_digest(dk.hex(), expected_hex)
    except (ValueError, TypeError):
        return False


@lru_cache(maxsize=1)
def _dummy_hash() -> str:
    return hash_password(secrets.token_urlsafe(16))


def authenticate(db_user: User | None, password: str) -> bool:
    """Check a password in constant-ish time whether or not the user exists.

    Without the dummy hash, an unknown email returns ~20x faster than a wrong password, which lets
    anyone probe which emails have accounts.
    """
    if db_user is None:
        verify_password(password, _dummy_hash())
        return False
    return verify_password(password, db_user.password_hash)


def create_access_token(user: User) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user.id,
        "ver": user.token_version,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.jwt_expire_minutes)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=JWT_ALGORITHM)


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[JWT_ALGORITHM],
            options={"require": ["exp", "iat", "sub", "ver"]},
        )
    except jwt.PyJWTError as exc:
        raise _unauthorized("Invalid or expired access token") from exc


def user_from_token(db: Session, token: str) -> User:
    """The active user a token belongs to; raises 401 otherwise. Shared by HTTP and WebSocket auth."""
    payload = decode_token(token)
    user = db.get(User, payload.get("sub"))
    if not user or not user.is_active:
        raise _unauthorized("User inactive or not found")
    if payload.get("ver") != user.token_version:
        raise _unauthorized("Token has been revoked")
    return user


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None or not credentials.credentials:
        raise _unauthorized("Missing bearer token")
    return user_from_token(db, credentials.credentials)


def require_roles(*allowed_roles: str):
    def _checker(user: User = Depends(get_current_user)) -> User:
        if user.role not in allowed_roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
        return user

    return _checker


# QA and admins: review sessions, acknowledge alerts, see every agent's data, get live alerts.
SUPERVISOR_ROLES = ("qa", "admin")
require_supervisor = require_roles(*SUPERVISOR_ROLES)
require_admin = require_roles("admin")
