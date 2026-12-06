"""Create or refresh date rows extracted from a week/topic title and description."""
from __future__ import annotations

from datetime import datetime
from typing import List, Optional

from dateutil import parser as date_parser
from sqlalchemy.orm import Session

from .extract import HK, extract_from_section
from .extract_schema import auto_publish_eligible
from .models import FileExtraction, Task, User


def _parse_due(value) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=HK)
    if not value:
        return None
    try:
        parsed = date_parser.isoparse(str(value))
    except (TypeError, ValueError):
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=HK)
    return parsed


def _maybe_publish(db: Session, row: FileExtraction, teacher: Optional[User]) -> None:
    """Auto-publish high-confidence, conflict-free items when a teacher context exists."""
    item = {
        "due_at": row.due_at.isoformat() if row.due_at else None,
        "conflict_type": row.conflict_type,
        "confidence": float(row.confidence) if row.confidence not in (None, "") else 0.0,
    }
    if not auto_publish_eligible(item):
        return
    if row.status in {"confirmed", "dismissed"}:
        return
    row.status = "confirmed"
    if teacher is not None:
        row.confirmed_by = teacher.id
        row.confirmed_at = datetime.now(tz=HK)
        category = "exam" if row.kind == "exam" else "assignment"
        if row.published_task_id:
            task = db.query(Task).filter(Task.id == row.published_task_id).first()
            if task:
                task.title = row.title
                task.due_date = row.due_at
                task.category = category
                task.location = row.location
                return
        task = Task(
            user_id=teacher.id,
            course_id=row.course_id,
            title=row.title,
            due_date=row.due_at,
            category=category,
            source="file_extract",
            location=row.location,
            is_completed=False,
        )
        db.add(task)
        db.flush()
        row.published_task_id = task.id


def upsert_section_extractions(
    db: Session,
    course_id: int,
    module_id: int,
    title: str,
    content: str = "",
    teacher: Optional[User] = None,
) -> List[FileExtraction]:
    """Extract dates from section title + description and store rows.

    Existing rows for the same title on this module are left alone if a
    teacher has already confirmed or dismissed them. New or still-pending
    rows pick up conflict flags when the text disagrees with itself.
    High-confidence items with no conflict may auto-publish.
    """
    result = extract_from_section(title or "", content or "")
    saved: List[FileExtraction] = []
    for item in result["items"]:
        due = _parse_due(item.get("due_at"))
        if not due:
            continue
        name = (item.get("title") or item.get("name") or title or "Dated item").strip()
        existing = (
            db.query(FileExtraction)
            .filter(
                FileExtraction.course_id == course_id,
                FileExtraction.module_id == module_id,
                FileExtraction.file_id.is_(None),
                FileExtraction.title == name,
            )
            .first()
        )
        if existing is None and due is not None:
            candidates = (
                db.query(FileExtraction)
                .filter(
                    FileExtraction.course_id == course_id,
                    FileExtraction.module_id == module_id,
                    FileExtraction.file_id.is_(None),
                )
                .all()
            )
            for row in candidates:
                if row.due_at and row.due_at.replace(microsecond=0) == due.replace(microsecond=0):
                    existing = row
                    break
        conf = item.get("confidence")
        conf_s = str(conf) if conf is not None else None
        if existing:
            if existing.status in {"confirmed", "dismissed"}:
                saved.append(existing)
                continue
            existing.kind = item.get("kind") or existing.kind
            existing.due_at = due
            existing.location = item.get("location") or item.get("venue") or existing.location
            existing.snippet = item.get("snippet") or existing.snippet
            existing.source = item.get("source") or existing.source or "section_title"
            existing.confidence = conf_s or existing.confidence
            if item.get("conflict_type"):
                existing.conflict_type = item.get("conflict_type")
                existing.conflict_note = item.get("conflict_note")
                existing.alternate_value = item.get("alternate_value")
            _maybe_publish(db, existing, teacher)
            saved.append(existing)
            continue
        row = FileExtraction(
            file_id=None,
            course_id=course_id,
            module_id=module_id,
            kind=item.get("kind") or "assignment",
            title=name,
            due_at=due,
            location=item.get("location") or item.get("venue") or None,
            snippet=item.get("snippet"),
            status="pending",
            source=item.get("source") or "section_title",
            conflict_type=item.get("conflict_type"),
            conflict_note=item.get("conflict_note"),
            alternate_value=item.get("alternate_value"),
            confidence=conf_s,
        )
        db.add(row)
        db.flush()
        _maybe_publish(db, row, teacher)
        saved.append(row)
    return saved
