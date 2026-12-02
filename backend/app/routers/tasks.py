from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from typing import List, Optional
from datetime import datetime
from ..database import get_db
from ..models import Task, User, Enrollment, Course
from ..schemas import TaskCreate, TaskResponse
from .auth import get_current_user

router = APIRouter()


class TaskUpdate(BaseModel):
    title: Optional[str] = None
    due_date: Optional[datetime] = None
    weighting: Optional[str] = None
    course_id: Optional[int] = None
    category: Optional[str] = None
    is_completed: Optional[bool] = None

@router.post("/", response_model=TaskResponse)
def create_task(task: TaskCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db_task = Task(
        user_id=current_user.id,
        title=task.title,
        due_date=task.due_date,
        weighting=task.weighting,
        course_id=getattr(task, "course_id", None),
        category=getattr(task, "category", None),
        source="manual",
    )
    db.add(db_task)
    db.commit()
    db.refresh(db_task)
    return db_task

@router.get("/", response_model=List[TaskResponse])
def get_tasks(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    personal = db.query(Task).filter(Task.user_id == current_user.id).all()

    enrollments = db.query(Enrollment).filter(Enrollment.user_id == current_user.id).all()
    course_ids = {e.course_id for e in enrollments}
    taught = db.query(Course.id).filter(Course.teacher_id == current_user.id).all()
    course_ids.update(row[0] for row in taught)

    course_tasks = []
    if course_ids:
        course_tasks = db.query(Task).filter(Task.course_id.in_(course_ids)).all()

    all_tasks = {t.id: t for t in personal + course_tasks}
    return list(all_tasks.values())


def _get_owned_task(db: Session, task_id: int, user: User) -> Task:
    """A task is editable by its creator, by any teacher, or by a student
    enrolled in the course the task belongs to (course-wide assignments)."""
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    if task.user_id == user.id or user.role == "teacher":
        return task
    if task.course_id is not None:
        enrolled = (
            db.query(Enrollment)
            .filter(Enrollment.user_id == user.id, Enrollment.course_id == task.course_id)
            .first()
        )
        if enrolled:
            return task
    raise HTTPException(status_code=403, detail="Not your task")


@router.patch("/{task_id}", response_model=TaskResponse)
def update_task(
    task_id: int,
    payload: TaskUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = _get_owned_task(db, task_id, current_user)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(task, field, value)
    db.commit()
    db.refresh(task)
    return task


@router.delete("/{task_id}")
def delete_task(
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = _get_owned_task(db, task_id, current_user)
    db.delete(task)
    db.commit()
    return {"ok": True}
