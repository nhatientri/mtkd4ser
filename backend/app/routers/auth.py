"""Authentication and user management (RBAC) endpoints."""

import math

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import and_, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import (authenticate, create_access_token, get_current_user, hash_password, require_admin,
                      verify_password)
from app.config import settings
from app.database import get_db
from app.limits import login_throttle
from app.models import User
from app.schemas import LoginRequest, PasswordChange, TokenResponse, UserCreate, UserOut, UserUpdate
from app.seed import has_public_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _throttle(account: str, request: Request) -> str:
    """Refuse with 429 when this account/client has failed too often; returns the client address."""
    client = request.client.host if request.client else "unknown"
    wait_s = login_throttle.begin(account, client)
    if wait_s:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many failed attempts. Try again in {math.ceil(wait_s / 60)} min.",
            headers={"Retry-After": str(wait_s)},
        )
    return client


@router.post("/login", response_model=TokenResponse)
def login(body: LoginRequest, request: Request, db: Session = Depends(get_db)):
    client = _throttle(body.email, request)
    user = db.scalar(select(User).where(User.email == body.email))
    # A disabled account gets the same answer as a wrong password, so a leaked password of a former
    # employee cannot be confirmed here.
    if not authenticate(user, body.password) or user is None or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    login_throttle.succeeded(body.email, client)
    return TokenResponse(access_token=create_access_token(user), user=UserOut.model_validate(user))


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Revoke every token of this account, so a copied token stops working at once.

    Tokens carry no per-device id, so this signs the user out on every device (dashboard and
    extension alike).
    """
    db.refresh(user, with_for_update=True)  # same lock as change_password, so no bump is lost
    user.token_version += 1
    db.commit()


@router.get("/me", response_model=UserOut)
def get_me(user: User = Depends(get_current_user)):
    return UserOut.model_validate(user)


@router.post("/me/password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    body: PasswordChange,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Change your own password (for example the seeded demo passwords). Logs out every session."""
    # Throttled like login, so a stolen token cannot be used to guess the current password.
    client = _throttle(f"user:{user.id}", request)
    # Re-read the row under a lock, so a concurrent role change cannot make us write back a stale
    # token_version (which would leave a token issued with the old password valid).
    db.refresh(user, with_for_update=True)
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Current password is incorrect")
    login_throttle.succeeded(f"user:{user.id}", client)
    user.password_hash = hash_password(body.new_password)
    user.token_version += 1  # log out every existing session, including this one
    db.commit()


@router.get("/users", response_model=list[UserOut])
def list_users(
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),  # only the Admin page needs the user directory
):
    users = db.scalars(select(User).order_by(User.created_at.asc())).all()
    return [UserOut.model_validate(u) for u in users]


@router.post("/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(
    body: UserCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    # Checked first so a duplicate does not cost a password hash; the IntegrityError below still
    # catches two requests racing for the same email.
    if db.scalar(select(User).where(User.email == body.email)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered")
    user = User(
        email=body.email,
        full_name=body.full_name,
        password_hash=hash_password(body.password),
        role=body.role,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:  # two concurrent requests for the same email
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered") from exc
    db.refresh(user)
    return UserOut.model_validate(user)


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(
    user_id: str,
    body: UserUpdate,
    db: Session = Depends(get_db),
    actor: User = Depends(require_admin),
):
    # Lock the target and every active admin, always in id order, so two admins demoting each other
    # at the same time wait for one another (one gets 409) instead of deadlocking.
    locked = db.scalars(
        select(User)
        .where(or_(User.id.in_((user_id, actor.id)), and_(User.role == "admin", User.is_active.is_(True))))
        .order_by(User.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).all()
    # Re-check the caller under the lock: an admin demoted by a concurrent request loses the right.
    me = next((u for u in locked if u.id == actor.id), None)
    if not me or me.role != "admin" or not me.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
    user = next((u for u in locked if u.id == user_id), None)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    if body.password is not None and user.id == actor.id:
        # Your own password changes only with the current one (POST /me/password): otherwise a
        # stolen admin token could set a new password and keep the account for good.
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="Change your own password with your current password (Change password page)")

    loses_admin = user.role == "admin" and user.is_active and (
        (body.role is not None and body.role != "admin") or body.is_active is False
    )
    other_admins = [u for u in locked if u.id != user.id and u.role == "admin" and u.is_active]
    if loses_admin and not other_admins:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot demote or deactivate the last active admin",
        )

    if (body.is_active and not user.is_active and body.password is None
            and not settings.seed_demo_data and has_public_password(user)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail="This demo account still has its public password. Reset its password, then enable it.")

    if body.full_name is not None:
        user.full_name = body.full_name
    if (body.role is not None and body.role != user.role) or (
        body.is_active is not None and body.is_active != user.is_active
    ):
        user.token_version += 1  # access changed: existing tokens must be re-issued
    if body.role is not None:
        user.role = body.role
    if body.is_active is not None:
        user.is_active = body.is_active
    if body.password is not None:
        user.password_hash = hash_password(body.password)
        user.token_version += 1  # signs the user out everywhere, like a password change
    db.commit()
    db.refresh(user)
    return UserOut.model_validate(user)
