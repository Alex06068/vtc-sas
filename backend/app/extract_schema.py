"""Unified JSON contract for week-file / section date extraction.

Schema version 1.0 — used by local heuristics, optional DeepSeek enhancement,
teacher confirm, and (later) chatbot hooks. Never include student rosters or
personal data in payloads sent to an external model.
"""
from __future__ import annotations

import re
from typing import Any, Dict, List, Optional

SCHEMA_VERSION = "1.0"

# Item kinds stored on FileExtraction.kind
KIND_ASSIGNMENT = "assignment"
KIND_EXAM = "exam"
KIND_NOTES = "notes"

# File / section classification (WeekFile.classified_type)
CLASS_NOTES = "notes"
CLASS_ASSIGNMENT = "assignment_brief"
CLASS_EXAM = "exam_schedule"

HIGH_CONFIDENCE = 0.85

# Patterns that suggest a roster / personal data line — strip before DeepSeek.
_ROSTER_HINT = re.compile(
    r"(student\s*(id|no|number|list|name)|class\s*list|attendance\s*list|"
    r"學號|姓名|同學名單|班級名單)",
    re.I,
)
_STUDENT_ID_LINE = re.compile(r"^\s*\d{7,12}\s*[,|\t ].{2,40}$")
_EMAIL_LINE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_GOOGLE_DOC = re.compile(
    r"https?://(?:docs|drive)\.google\.com/\S+|forms\.gle/\S+",
    re.I,
)
_EXTERNAL_LINK_ONLY = re.compile(
    r"https?://\S+",
    re.I,
)


def scrub_for_model(text: str, max_chars: int = 12000) -> str:
    """Drop roster-like lines and cap size before sending text to DeepSeek."""
    if not text:
        return ""
    kept: List[str] = []
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if _ROSTER_HINT.search(stripped):
            continue
        if _STUDENT_ID_LINE.match(stripped):
            continue
        if _EMAIL_LINE.search(stripped) and len(stripped) < 80:
            # Likely a contact row, not teaching material.
            continue
        kept.append(stripped)
    cleaned = "\n".join(kept)
    if len(cleaned) > max_chars:
        cleaned = cleaned[:max_chars] + "\n…[truncated]"
    return cleaned


def find_google_or_external_links(text: str) -> List[str]:
    links = []
    for match in _GOOGLE_DOC.finditer(text or ""):
        links.append(match.group(0))
    return links[:10]


def looks_like_scanned_pdf(filename: str, text: str) -> bool:
    """True when a PDF yielded no usable text (scan / image-only)."""
    name = (filename or "").lower()
    if not name.endswith(".pdf"):
        return False
    body = (text or "").strip()
    if body.startswith("[Could not read file:"):
        return True
    # Strip whitespace and form-feed noise; count alnum characters.
    alnum = sum(1 for ch in body if ch.isalnum())
    return alnum < 25


def confidence_for_item(item: dict, *, from_model: bool = False) -> float:
    """Heuristic confidence in [0, 1]. Conflicts always stay below auto-publish."""
    score = 0.55
    if item.get("due_at"):
        score += 0.2
    title = (item.get("title") or item.get("name") or "").strip()
    if title and title.lower() not in {"item", "assignment", "exam", "untitled"}:
        score += 0.1
    if item.get("location") or item.get("venue"):
        score += 0.05
    if item.get("snippet"):
        score += 0.05
    if from_model and item.get("confidence") is not None:
        try:
            model_score = float(item["confidence"])
            score = max(score, min(1.0, model_score))
        except (TypeError, ValueError):
            pass
    if item.get("conflict_type"):
        score = min(score, 0.6)
    return round(min(1.0, max(0.0, score)), 3)


def auto_publish_eligible(item: dict) -> bool:
    """High confidence, dated, and no year/time conflict."""
    if not item.get("due_at"):
        return False
    if item.get("conflict_type"):
        return False
    conf = item.get("confidence")
    try:
        conf_f = float(conf) if conf is not None else 0.0
    except (TypeError, ValueError):
        conf_f = 0.0
    return conf_f >= HIGH_CONFIDENCE


def normalize_item(raw: dict, *, source_file: str = "", classified_type: str = "") -> dict:
    """Map heuristic or model output into the unified item shape."""
    kind = (raw.get("kind") or raw.get("type") or KIND_ASSIGNMENT).strip().lower()
    if kind in {"exam_schedule", "examination", "test"}:
        kind = KIND_EXAM
    elif kind in {"assignment_brief", "homework", "coursework", "lab", "project"}:
        kind = KIND_ASSIGNMENT
    elif kind in {"notes", "lecture", "slides"}:
        kind = KIND_NOTES
    elif kind not in {KIND_ASSIGNMENT, KIND_EXAM, KIND_NOTES}:
        kind = KIND_ASSIGNMENT

    name = (raw.get("name") or raw.get("title") or "Dated item").strip()[:120]
    venue = (raw.get("venue") or raw.get("location") or "").strip()[:120]
    due = raw.get("due_at") or raw.get("preferred_due_at") or raw.get("preferred_official_date")
    if hasattr(due, "isoformat"):
        due = due.isoformat()
    alternate = raw.get("alternate_value") or raw.get("alternate_due_at") or ""
    conflict = raw.get("conflict_type") or None
    if conflict == "":
        conflict = None
    item = {
        "type": kind,
        "kind": kind,  # DB column alias
        "name": name,
        "title": name,  # DB column alias
        "due_at": due,
        "preferred_due_at": due,
        "venue": venue,
        "location": venue,
        "source_file": source_file or raw.get("source_file") or "",
        "confidence": None,
        "conflict_type": conflict,
        "conflict_note": raw.get("conflict_note") or "",
        "alternate_value": str(alternate) if alternate else "",
        "snippet": (raw.get("snippet") or "")[:240],
        "classified_type": classified_type or raw.get("classified_type") or "",
        "source": raw.get("source") or "file",
    }
    from_model = bool(raw.get("_from_model"))
    if raw.get("confidence") is not None:
        item["_from_model"] = from_model
        item["confidence"] = confidence_for_item({**item, "confidence": raw.get("confidence")}, from_model=True)
    else:
        item["confidence"] = confidence_for_item(item, from_model=from_model)
    item["auto_publish_eligible"] = auto_publish_eligible(item)
    return item


def build_extraction_result(
    *,
    filename: str,
    classified_type: str,
    classified_label: str,
    text_preview: str,
    items: List[dict],
    readable: bool = True,
    warnings: Optional[List[str]] = None,
    enhancement: str = "heuristic",
) -> Dict[str, Any]:
    """Top-level unified JSON document returned by analyse_file / section extract."""
    normalized = [
        normalize_item(item, source_file=filename, classified_type=classified_type)
        for item in items
    ]
    return {
        "schema_version": SCHEMA_VERSION,
        "filename": filename,
        "source_file": filename,
        "classified_type": classified_type,
        "classified_label": classified_label,
        "text_preview": (text_preview or "")[:400],
        "readable": readable,
        "warnings": list(warnings or []),
        "enhancement": enhancement,  # heuristic | deepseek | heuristic+deepseek
        "items": normalized,
    }


def confirmed_items_brief(rows: List[Any], limit: int = 12) -> str:
    """Tiny chatbot hook: plain-text summary of confirmed extractions (no PII)."""
    lines = []
    for row in rows[:limit]:
        title = getattr(row, "title", None) or ""
        due = getattr(row, "due_at", None)
        due_s = due.isoformat() if due is not None and hasattr(due, "isoformat") else ""
        kind = getattr(row, "kind", "") or ""
        venue = getattr(row, "location", "") or ""
        bit = f"- [{kind}] {title}"
        if due_s:
            bit += f" due {due_s}"
        if venue:
            bit += f" @ {venue}"
        lines.append(bit)
    return "\n".join(lines)
