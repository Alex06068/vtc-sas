"""Compatibility API for the React GUI (Base44 export in ``web/``).

The React frontend was built against a small local backend that speaks
``/api/v1/*`` with camelCase JSON. This router keeps that contract but maps
every call onto the real models/database used by the rest of VTC-SAS, so the
React GUI shows the same data as the FastAPI pages.

Nothing here duplicates business rules: authentication reuses ``auth.py``
(password hashing, JWT), assignments are ``Task`` rows, attendance is
``Attendance`` rows, and the chatbot call is forwarded to the existing
``/api/chat/`` endpoint so the DeepSeek logic lives in one place only.
"""

from datetime import datetime, timedelta
from typing import List, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Attendance, CalendarEvent, Course, Enrollment, Task, User
from .auth import create_access_token, get_current_user, hash_password, verify_password

router = APIRouter(prefix="/api/v1", tags=["v1 (React GUI)"])

COURSE_COLORS = ["#0F766E", "#B45309", "#7C3AED", "#0369A1", "#BE123C", "#15803D"]
DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


# --------------------------------------------------------------------------
# payloads
# --------------------------------------------------------------------------
class LoginInput(BaseModel):
    username: Optional[str] = None
    email: Optional[str] = None
    password: str


class RegisterInput(BaseModel):
    username: Optional[str] = None
    email: str
    password: str
    full_name: Optional[str] = None
    student_id: Optional[str] = None
    class_name: Optional[str] = None


class PasswordResetRequest(BaseModel):
    email: str


class PasswordReset(BaseModel):
    token: str
    new_password: str


class ChatInput(BaseModel):
    question: str
    provider: str = "local"


class AssignmentInput(BaseModel):
    title: str
    courseId: Optional[int] = None
    type: Optional[str] = None
    weight: Optional[float] = None
    due: Optional[str] = None
    status: Optional[str] = None


class BulkInput(BaseModel):
    items: List[dict] = []


def api_role(role: str) -> str:
    return "admin" if role == "teacher" else "user"


def user_payload(user: User) -> dict:
    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "full_name": user.username,
        "role": api_role(user.role or "student"),
        "student_id": user.username,
        "class_name": "IT114115",
    }


def find_user(db: Session, username: Optional[str], email: Optional[str]) -> Optional[User]:
    if email:
        found = db.query(User).filter(User.email == str(email)).first()
        if found:
            return found
    if username:
        return db.query(User).filter(User.username == username).first()
    return None


def issue_token(user: User) -> dict:
    token = create_access_token({"sub": user.username})
    return {"access_token": token, "token_type": "bearer", "user": user_payload(user)}


def require_staff(user: User = Depends(get_current_user)) -> User:
    if user.role != "teacher":
        raise HTTPException(status_code=403, detail="Teacher access required")
    return user


# --------------------------------------------------------------------------
# auth
# --------------------------------------------------------------------------
@router.post("/students/login")
def student_login(data: LoginInput, db: Session = Depends(get_db)):
    user = find_user(db, data.username, str(data.email) if data.email else None)
    if not user or user.role == "teacher" or not verify_password(data.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    return issue_token(user)


@router.post("/staff/login")
def staff_login(data: LoginInput, db: Session = Depends(get_db)):
    user = find_user(db, data.username, str(data.email) if data.email else None)
    if not user or user.role != "teacher" or not verify_password(data.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    return issue_token(user)


def _register(data: RegisterInput, role: str, db: Session) -> dict:
    email = str(data.email)
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="Email already registered")
    username = (data.username or data.student_id or email.split("@")[0]).strip()
    if db.query(User).filter(User.username == username).first():
        raise HTTPException(status_code=400, detail="Username already registered")
    user = User(username=username, email=email, hashed_password=hash_password(data.password), role=role)
    db.add(user)
    db.commit()
    db.refresh(user)
    return {"ok": True, "user": user_payload(user)}


@router.post("/students/register")
def student_register(data: RegisterInput, db: Session = Depends(get_db)):
    return _register(data, "student", db)


@router.post("/staff/register")
def staff_register(data: RegisterInput, db: Session = Depends(get_db)):
    return _register(data, "teacher", db)


@router.get("/students/me")
def student_me(user: User = Depends(get_current_user)):
    return user_payload(user)


@router.get("/staff/me")
def staff_me(user: User = Depends(require_staff)):
    return user_payload(user)


@router.post("/auth/forgot-password")
def forgot_password(data: PasswordResetRequest):
    # No mail server in the demo build; keep the endpoint idempotent.
    return {"ok": True, "detail": "If the address exists, a reset link was sent."}


@router.post("/auth/reset-password")
def reset_password(data: PasswordReset):
    raise HTTPException(
        status_code=400,
        detail="Password reset by token is not available in the demo build. Ask a teacher to reset it.",
    )


# --------------------------------------------------------------------------
# courses / assignments / attendance / reminders
# --------------------------------------------------------------------------
def _course_ids_for(db: Session, user: User) -> set[int]:
    enrolled = {row.course_id for row in db.query(Enrollment).filter(Enrollment.user_id == user.id).all()}
    taught = {row[0] for row in db.query(Course.id).filter(Course.teacher_id == user.id).all()}
    return enrolled | taught


def _schedule_for(db: Session, course_id: int) -> dict:
    event = (
        db.query(CalendarEvent)
        .filter(CalendarEvent.course_id == course_id, CalendarEvent.type == "class")
        .order_by(CalendarEvent.start_at.asc())
        .first()
    )
    if not event or not event.start_at:
        return {"scheduleDay": "", "startTime": "", "endTime": "", "room": ""}
    return {
        "scheduleDay": DAY_NAMES[event.start_at.weekday()],
        "startTime": event.start_at.strftime("%H:%M"),
        "endTime": event.end_at.strftime("%H:%M") if event.end_at else "",
        "room": "",
    }


@router.get("/courses")
def list_courses(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role == "teacher":
        courses = db.query(Course).order_by(Course.code.asc()).all()
    else:
        ids = _course_ids_for(db, user)
        courses = db.query(Course).filter(Course.id.in_(ids)).order_by(Course.code.asc()).all() if ids else db.query(Course).all()

    payload = []
    for index, course in enumerate(courses):
        teacher = db.query(User).filter(User.id == course.teacher_id).first() if course.teacher_id else None
        payload.append(
            {
                "id": course.id,
                "code": course.code,
                "name": course.name,
                "credits": 3,
                "instructor": teacher.username if teacher else "VTC Lecturer",
                "color": COURSE_COLORS[index % len(COURSE_COLORS)],
                **_schedule_for(db, course.id),
            }
        )
    return payload


def _visible_tasks(db: Session, user: User) -> List[Task]:
    personal = db.query(Task).filter(Task.user_id == user.id).all()
    ids = _course_ids_for(db, user)
    shared = db.query(Task).filter(Task.course_id.in_(ids)).all() if ids else []
    return list({task.id: task for task in personal + shared}.values())


def _weight_number(value: Optional[str]) -> float:
    if not value:
        return 0.0
    digits = "".join(ch for ch in str(value) if ch.isdigit() or ch == ".")
    try:
        return float(digits) if digits else 0.0
    except ValueError:
        return 0.0


def assignment_payload(task: Task) -> dict:
    return {
        "id": task.id,
        "title": task.title,
        "courseId": task.course_id,
        "type": task.category or "Assignment",
        "weight": _weight_number(task.weighting),
        "due": task.due_date.isoformat() if task.due_date else None,
        "status": "Submitted" if task.is_completed else "Not Started",
        "grade": None,
    }


def _parse_due(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def _apply_task_fields(task: Task, data: dict) -> None:
    if data.get("title"):
        task.title = data["title"]
    if "courseId" in data:
        task.course_id = data.get("courseId") or None
    if "type" in data:
        task.category = data.get("type")
    if "weight" in data:
        weight = data.get("weight")
        task.weighting = f"{weight}%" if weight not in (None, "") else None
    if "due" in data:
        task.due_date = _parse_due(data.get("due"))
    if "status" in data:
        task.is_completed = str(data["status"]).lower() in ("submitted", "graded", "done", "completed")


@router.get("/assignments")
def list_assignments(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    tasks = sorted(_visible_tasks(db, user), key=lambda t: (t.due_date is None, t.due_date or datetime.max))
    return [assignment_payload(task) for task in tasks]


@router.post("/assignments")
def create_assignment(data: AssignmentInput, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = Task(user_id=user.id, title=data.title, source="api")
    _apply_task_fields(task, data.model_dump())
    db.add(task)
    db.commit()
    db.refresh(task)
    return assignment_payload(task)


@router.post("/assignments/bulk")
def bulk_create(data: BulkInput, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    created = []
    for item in data.items:
        task = Task(user_id=user.id, title=item.get("title") or "Untitled", source="api")
        _apply_task_fields(task, item)
        db.add(task)
        created.append(task)
    db.commit()
    for task in created:
        db.refresh(task)
    return [assignment_payload(task) for task in created]


def _owned_task(db: Session, task_id: int, user: User) -> Task:
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if task.user_id != user.id and user.role != "teacher":
        raise HTTPException(status_code=403, detail="Not your assignment")
    return task


@router.patch("/assignments/{task_id}")
def update_assignment(task_id: int, data: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = _owned_task(db, task_id, user)
    _apply_task_fields(task, data)
    db.commit()
    db.refresh(task)
    return assignment_payload(task)


@router.patch("/assignments/bulk")
def bulk_update(data: BulkInput, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    updated = []
    for item in data.items:
        task_id = item.get("id")
        if task_id is None:
            continue
        task = db.query(Task).filter(Task.id == int(task_id)).first()
        if task and (task.user_id == user.id or user.role == "teacher"):
            _apply_task_fields(task, item)
            updated.append(task)
    db.commit()
    return [assignment_payload(task) for task in updated]


@router.delete("/assignments/{task_id}")
def delete_assignment(task_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = _owned_task(db, task_id, user)
    db.delete(task)
    db.commit()
    return {"ok": True}


@router.delete("/assignments/bulk")
def bulk_delete(data: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    ids = [int(value) for value in (data.get("ids") or [])]
    for row in db.query(Task).filter(Task.id.in_(ids)).all():
        if row.user_id == user.id or user.role == "teacher":
            db.delete(row)
    db.commit()
    return {"ok": True}


def _status_label(value: Optional[str]) -> str:
    text = (value or "present").strip().lower()
    return {"present": "Present", "late": "Late", "excused": "Excused", "absent": "Absent"}.get(text, text.capitalize())


@router.get("/attendance")
def list_attendance(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    query = db.query(Attendance)
    if user.role != "teacher":
        query = query.filter(Attendance.user_id == user.id)
    rows = query.order_by(Attendance.date.desc()).all()
    course_codes = {course.id: course.code for course in db.query(Course).all()}
    return [
        {
            "id": row.id,
            "date": row.date,
            "status": _status_label(row.status),
            "courseId": row.course_id,
            "courseCode": course_codes.get(row.course_id, ""),
        }
        for row in rows
    ]


@router.get("/reminders")
def list_reminders(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    horizon = datetime.now() + timedelta(days=7)
    course_codes = {course.id: course.code for course in db.query(Course).all()}
    reminders = []
    for task in _visible_tasks(db, user):
        if task.is_completed or not task.due_date:
            continue
        due = task.due_date
        if due.tzinfo is not None:
            due = due.replace(tzinfo=None)
        if due <= horizon:
            reminders.append(
                {
                    "id": f"task-{task.id}",
                    "title": task.title,
                    "due": task.due_date.isoformat(),
                    "courseCode": course_codes.get(task.course_id, ""),
                    "leadTime": "1 day before" if (due - datetime.now()).days >= 1 else "2 hours before",
                }
            )
    return sorted(reminders, key=lambda item: item["due"])


# --------------------------------------------------------------------------
# users (teacher tools)
# --------------------------------------------------------------------------
@router.get("/users")
def list_users(user: User = Depends(require_staff), db: Session = Depends(get_db)):
    return [user_payload(row) for row in db.query(User).order_by(User.id.asc()).all()]


@router.post("/users/invite")
def invite_user(data: dict, user: User = Depends(require_staff), db: Session = Depends(get_db)):
    email = (data.get("email") or "").strip()
    if not email:
        raise HTTPException(status_code=422, detail="email is required")
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="Email already registered")
    username = email.split("@")[0]
    created = User(
        username=username,
        email=email,
        hashed_password=hash_password(data.get("password") or "vtc12345"),
        role="teacher" if data.get("role") in ("teacher", "admin") else "student",
    )
    db.add(created)
    db.commit()
    db.refresh(created)
    return {"ok": True, "user": user_payload(created)}


@router.post("/users/promote-teacher")
def promote_teacher(data: dict, user: User = Depends(require_staff), db: Session = Depends(get_db)):
    target = db.query(User).filter(User.id == data.get("user_id")).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    target.role = "teacher"
    db.commit()
    return {"ok": True, "user": user_payload(target)}


# --------------------------------------------------------------------------
# AI (delegates to the existing chatbot)
# --------------------------------------------------------------------------
@router.post("/ai/chat")
async def ai_chat(data: ChatInput, user: User = Depends(get_current_user)):
    text = (data.question or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="question is required")
    token = create_access_token({"sub": user.username})
    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            response = await client.post(
                "http://127.0.0.1:8000/api/chat/",
                headers={"Authorization": f"Bearer {token}"},
                json={"message": text},
            )
        if response.status_code >= 400:
            detail = response.json().get("detail", "Chatbot request failed")
            raise HTTPException(status_code=response.status_code, detail=detail)
        return {"answer": response.json().get("reply", ""), "provider": "deepseek"}
    except HTTPException:
        raise
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Chatbot unreachable: {exc.__class__.__name__}") from exc


@router.post("/ai/quiz")
def ai_quiz(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    courses = list_courses(user, db)
    names = [course["name"] for course in courses] or ["Cloud Computing"]
    return {
        "questions": [
            {
                "question": f"Which subject is part of your semester: {names[0]}?",
                "options": [names[0], "Underwater Basket Weaving", "Advanced Origami", "Medieval Poetry"],
                "answer": names[0],
            }
        ]
    }

