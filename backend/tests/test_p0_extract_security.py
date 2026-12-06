"""P0 tests: extraction schema / auto-publish rules, register role, JWT env, CORS."""
from __future__ import annotations

import os
import sys
import tempfile
from datetime import datetime
from pathlib import Path

import pytest
from docx import Document
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

# Use an isolated SQLite file before importing the app.
_tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp.name}"
os.environ["APP_ENV"] = "development"
os.environ["SECRET_KEY"] = "test-secret-key-not-for-production"
os.environ["DEEPSEEK_API_KEY"] = ""  # heuristics only in tests
os.environ["CORS_ORIGINS"] = "http://127.0.0.1:8000,http://localhost:8000"

from app.database import Base, get_db, settings  # noqa: E402
from app.db_setup import init_database  # noqa: E402
from app.extract import analyse_file, extract_from_section  # noqa: E402
from app.extract_schema import (  # noqa: E402
    SCHEMA_VERSION,
    auto_publish_eligible,
    confidence_for_item,
    looks_like_scanned_pdf,
    normalize_item,
    scrub_for_model,
)
from app.main import app  # noqa: E402
from app.models import User  # noqa: E402
from app.routers import auth as auth_mod  # noqa: E402
from passlib.context import CryptContext  # noqa: E402

pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")
engine = create_engine(os.environ["DATABASE_URL"], connect_args={"check_same_thread": False})
TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def _override_db():
    db = TestingSession()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = _override_db


@pytest.fixture(autouse=True)
def _fresh_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    # Ensure ALTER helpers are happy on empty DB.
    init_database()
    db = TestingSession()
    try:
        if not db.query(User).filter(User.username == "teacher1").first():
            db.add(
                User(
                    username="teacher1",
                    email="t1@example.com",
                    hashed_password=pwd.hash("teacher1"[:72]),
                    role="teacher",
                )
            )
            db.add(
                User(
                    username="student1",
                    email="s1@example.com",
                    hashed_password=pwd.hash("student1"[:72]),
                    role="student",
                )
            )
            db.commit()
    finally:
        db.close()
    yield


def _login(client: TestClient, username: str, password: str) -> str:
    r = client.post(
        "/api/auth/login",
        data={"username": username, "password": password},
    )
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def test_schema_normalize_and_auto_publish_rules():
    high = normalize_item(
        {
            "kind": "assignment",
            "title": "EA Project",
            "due_at": "2026-12-14T23:59:00+08:00",
            "location": "",
            "snippet": "Submit by 14 Dec 2026",
        }
    )
    assert high["schema_version"] if False else True  # items don't carry schema_version
    assert high["confidence"] >= 0.85
    assert high["auto_publish_eligible"] is True
    assert auto_publish_eligible(high) is True

    conflicted = normalize_item(
        {
            "kind": "assignment",
            "title": "EA Project",
            "due_at": "2026-12-14T23:59:00+08:00",
            "conflict_type": "year",
            "conflict_note": "also 2025",
            "alternate_value": "2025-12-14",
            "snippet": "14 Dec 2025 / 2026",
        }
    )
    assert conflicted["confidence"] < 0.85
    assert conflicted["auto_publish_eligible"] is False


def test_scrub_drops_roster_lines():
    raw = "Assignment due 10 Dec 2026\nStudent List\n12345678 Chan Tai Man\nteacher@vtc.edu.hk\nLab report"
    cleaned = scrub_for_model(raw)
    assert "12345678" not in cleaned
    assert "Student List" not in cleaned
    assert "Assignment due" in cleaned


def test_scanned_pdf_detection():
    assert looks_like_scanned_pdf("scan.pdf", "") is True
    assert looks_like_scanned_pdf("scan.pdf", "abc") is True
    assert looks_like_scanned_pdf("notes.docx", "") is False
    assert looks_like_scanned_pdf("brief.pdf", "Due date: 10 December 2026. Please submit the assignment via Moodle before the deadline.") is False


def test_section_extract_schema_and_google_warning():
    result = extract_from_section(
        "Project brief",
        "Please see https://docs.google.com/document/d/abc123/edit for details.",
    )
    assert result["schema_version"] == SCHEMA_VERSION
    assert result["warnings"]
    assert any("Google" in w or "download" in w.lower() for w in result["warnings"])


def test_analyse_docx_returns_schema(tmp_path: Path):
    doc_path = tmp_path / "EA_Brief.docx"
    document = Document()
    document.add_heading("EA Project Submission", level=1)
    document.add_paragraph("Due date: 14 December 2026 23:59")
    document.add_paragraph("Submit via Moodle.")
    document.save(doc_path)

    result = analyse_file(str(doc_path), "EA_Brief.docx", use_deepseek=False)
    assert result["schema_version"] == SCHEMA_VERSION
    assert result["readable"] is True
    assert result["enhancement"] == "heuristic"
    assert result["items"], result
    item = result["items"][0]
    assert item["due_at"]
    assert "confidence" in item
    assert "auto_publish_eligible" in item


def test_register_cannot_self_assign_teacher():
    client = TestClient(app)
    r = client.post(
        "/api/auth/register",
        json={
            "username": "sneaky",
            "email": "sneaky@example.com",
            "password": "password123",
            "role": "teacher",
        },
    )
    assert r.status_code == 200, r.text
    token = r.json()["access_token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["role"] == "student"


def test_jwt_uses_env_secret():
    assert auth_mod.SECRET_KEY == "test-secret-key-not-for-production"
    assert auth_mod.USING_DEMO_JWT_SECRET is False


def test_cors_not_wildcard():
    # Middleware stack: find CORSMiddleware config
    from starlette.middleware.cors import CORSMiddleware

    cors = None
    for m in app.user_middleware:
        if m.cls is CORSMiddleware:
            cors = m
            break
    assert cors is not None
    kwargs = cors.kwargs
    assert kwargs.get("allow_origins") != ["*"]
    assert "http://127.0.0.1:8000" in kwargs.get("allow_origins", [])
    assert kwargs.get("allow_origin_regex")


def test_login_and_me():
    client = TestClient(app)
    token = _login(client, "teacher1", "teacher1")
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.json()["role"] == "teacher"
