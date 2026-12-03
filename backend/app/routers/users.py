"""Teacher-facing user management.

The React GUI has an admin area that lists accounts, invites students/teachers
and promotes a student to teacher. These endpoints live on the same User model
and reuse the JWT auth from ``auth.py``.
"""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import User
from .auth import hash_password, require_role_email_domain, require_teacher

router = APIRouter()


def _payload(user: User) -> dict:
    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "role": "admin" if user.role == "teacher" else "user",
    }


class InviteInput(BaseModel):
    email: str
    role: Optional[str] = "student"  # student / teacher
    password: Optional[str] = None


class PromoteInput(BaseModel):
    user_id: int


@router.get("/")
def list_users(current_user: User = Depends(require_teacher), db: Session = Depends(get_db)):
    return [_payload(row) for row in db.query(User).order_by(User.id.asc()).all()]


@router.post("/invite")
def invite_user(
    body: InviteInput,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    email = (body.email or "").strip().lower()
    if "@" not in email:
        raise HTTPException(status_code=422, detail="A valid email is required")
    role = (body.role or "student").strip().lower()
    if role == "admin":
        role = "teacher"
    if role not in ("student", "teacher"):
        raise HTTPException(status_code=400, detail="Role must be student or teacher.")
    require_role_email_domain(email, role)
    if db.query(User).filter(func.lower(User.email) == email).first():
        raise HTTPException(status_code=400, detail="Email already registered")

    username = email
    if db.query(User).filter(User.username == username).first():
        raise HTTPException(status_code=400, detail="Username already taken")

    created = User(
        username=username,
        email=email,
        hashed_password=hash_password(body.password or "vtc12345"),
        role=role,
    )
    db.add(created)
    db.commit()
    db.refresh(created)
    return {"ok": True, "user": _payload(created)}


@router.post("/promote")
def promote_user(
    body: PromoteInput,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == body.user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    require_role_email_domain(target.email, "teacher")
    target.role = "teacher"
    db.commit()
    db.refresh(target)
    return {"ok": True, "user": _payload(target)}
