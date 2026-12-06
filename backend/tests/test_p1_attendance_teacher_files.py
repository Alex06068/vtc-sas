"""P1 tests: enrollment check-in, 请用学校电脑, school networks, teacher-only files, seed."""
from __future__ import annotations

import io
import os
import sys
import tempfile
from pathlib import Path

import pytest
from docx import Document
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from passlib.context import CryptContext

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")

# Reuse the app/engine if another test module (e.g. P0) already imported it.
# Otherwise bind a fresh SQLite file before importing the app.
if "app.main" in sys.modules:
    from app.database import Base, get_db, engine  # noqa: E402
    from app.db_setup import init_database  # noqa: E402
    from app.main import app  # noqa: E402
    from app.models import User, Course, Enrollment, SchoolNetwork, WeekFile, Module  # noqa: E402
    from app.school_ip import CHECKIN_DENIED_DETAIL  # noqa: E402
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
else:
    _tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    _tmp.close()
    os.environ["DATABASE_URL"] = f"sqlite:///{_tmp.name}"
    os.environ.setdefault("APP_ENV", "development")
    os.environ.setdefault("SECRET_KEY", "test-secret-key-not-for-production")
    os.environ["DEEPSEEK_API_KEY"] = ""
    os.environ.setdefault("CORS_ORIGINS", "http://127.0.0.1:8000,http://localhost:8000")
    os.environ["SCHOOL_NETWORKS"] = ""

    from app.database import Base, get_db  # noqa: E402
    from app.db_setup import init_database  # noqa: E402
    from app.main import app  # noqa: E402
    from app.models import User, Course, Enrollment, SchoolNetwork, WeekFile, Module  # noqa: E402
    from app.school_ip import CHECKIN_DENIED_DETAIL  # noqa: E402

    engine = create_engine(os.environ["DATABASE_URL"], connect_args={"check_same_thread": False})
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def _override_db():
    db = TestingSession()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = _override_db


def _hash(pw: str) -> str:
    return pwd.hash(pw[:72])


@pytest.fixture(autouse=True)
def _fresh_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    init_database()
    db = TestingSession()
    try:
        teacher = User(
            username="teacher1",
            email="t1@example.com",
            hashed_password=_hash("teacher1"),
            role="teacher",
        )
        student = User(
            username="student1",
            email="s1@example.com",
            hashed_password=_hash("student1"),
            role="student",
        )
        outsider = User(
            username="student2",
            email="s2@example.com",
            hashed_password=_hash("student2"),
            role="student",
        )
        db.add_all([teacher, student, outsider])
        db.commit()
        db.refresh(teacher)
        course = Course(
            code="TEST101",
            name="Test Course",
            description="P1 test",
            teacher_id=teacher.id,
            organization="weeks",
        )
        db.add(course)
        db.commit()
        db.refresh(course)
        db.add(Enrollment(user_id=student.id, course_id=course.id))
        db.add(
            SchoolNetwork(
                cidr="10.10.0.0/24",
                label="lab network for tests",
                enabled=True,
            )
        )
        db.add(Module(course_id=course.id, title="Week 01", order=1, week_number=1))
        db.commit()
    finally:
        db.close()
    yield


def _login(client: TestClient, username: str, password: str) -> str:
    r = client.post("/api/auth/login", data={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def test_checkin_denied_detail_is_chinese():
    assert CHECKIN_DENIED_DETAIL == "请用学校电脑"


def test_enrollment_required_on_checkin():
    client = TestClient(app)
    token = _login(client, "student2", "student2")
    db = TestingSession()
    try:
        course_id = db.query(Course).filter(Course.code == "TEST101").first().id
    finally:
        db.close()

    r = client.post(
        "/api/attendance/checkin",
        headers=_auth(token),
        json={"status": "present"},
    )
    assert r.status_code == 400, r.text

    r = client.post(
        "/api/attendance/checkin",
        headers=_auth(token),
        json={"status": "present", "course_id": course_id},
    )
    assert r.status_code == 403, r.text
    assert "enrolled" in r.json()["detail"].lower()


def test_checkin_403_uses_school_computer_chinese():
    client = TestClient(app)
    token = _login(client, "student1", "student1")
    db = TestingSession()
    try:
        course_id = db.query(Course).filter(Course.code == "TEST101").first().id
    finally:
        db.close()

    r = client.post(
        "/api/attendance/checkin",
        headers=_auth(token),
        json={"status": "present", "course_id": course_id},
    )
    assert r.status_code == 403, r.text
    assert r.json()["detail"] == "请用学校电脑"
    assert "Wi-Fi" not in r.text
    assert "wifi" not in r.text.lower()


def test_teacher_can_manage_networks_and_see_client_ip():
    client = TestClient(app)
    token = _login(client, "teacher1", "teacher1")

    ip = client.get("/api/attendance/client-ip", headers=_auth(token))
    assert ip.status_code == 200, ip.text
    body = ip.json()
    assert "client_ip" in body or "recorded_ip" in body
    assert body.get("timezone") == "Asia/Hong_Kong"
    assert body.get("denied_detail") == "请用学校电脑"

    listed = client.get("/api/attendance/school-networks", headers=_auth(token))
    assert listed.status_code == 200, listed.text
    items = listed.json()["items"]
    assert any(row["cidr"] == "10.10.0.0/24" for row in items)

    created = client.post(
        "/api/attendance/school-networks",
        headers=_auth(token),
        json={"cidr": "192.168.50.0/24", "label": "demo lab"},
    )
    assert created.status_code == 200, created.text
    net_id = created.json()["id"]

    patched = client.patch(
        f"/api/attendance/school-networks/{net_id}",
        headers=_auth(token),
        json={"enabled": False},
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["enabled"] is False

    st = _login(client, "student1", "student1")
    denied = client.get("/api/attendance/school-networks", headers=_auth(st))
    assert denied.status_code == 403


def test_students_cannot_list_or_fetch_teacher_only_files():
    client = TestClient(app)
    teacher_token = _login(client, "teacher1", "teacher1")
    student_token = _login(client, "student1", "student1")

    db = TestingSession()
    try:
        course = db.query(Course).filter(Course.code == "TEST101").first()
        module = db.query(Module).filter(Module.course_id == course.id).first()
        course_id = course.id
        module_id = module.id
    finally:
        db.close()

    buf = io.BytesIO()
    doc = Document()
    doc.add_paragraph("Teacher memo — due 20 Dec 2026. Do not share with students.")
    doc.save(buf)
    buf.seek(0)

    upload = client.post(
        f"/api/courses/{course_id}/modules/{module_id}/files",
        headers=_auth(teacher_token),
        files={
            "files": (
                "Teacher_Only_Memo.docx",
                buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert upload.status_code == 200, upload.text
    files = upload.json()["files"]
    assert files
    file_id = files[0]["id"]
    secret_name = "Teacher_Only_Memo.docx"

    marked = client.patch(
        f"/api/courses/{course_id}/files/{file_id}",
        headers=_auth(teacher_token),
        json={"teacher_only": True},
    )
    assert marked.status_code == 200, marked.text
    assert marked.json()["teacher_only"] is True
    assert marked.json()["original_name"] == secret_name

    teacher_list = client.get(f"/api/courses/{course_id}/files", headers=_auth(teacher_token))
    assert teacher_list.status_code == 200
    names = [f.get("original_name") for f in teacher_list.json()]
    assert secret_name in names

    student_list = client.get(f"/api/courses/{course_id}/files", headers=_auth(student_token))
    assert student_list.status_code == 200, student_list.text
    payload = student_list.json()
    assert all(f.get("id") != file_id for f in payload)
    assert secret_name not in student_list.text

    dl = client.get(
        f"/api/courses/{course_id}/files/{file_id}/download",
        headers=_auth(student_token),
    )
    assert dl.status_code == 404
    assert secret_name not in dl.text


def test_seed_idempotent_and_unverified_label():
    """ensure_school_network is idempotent and keeps the unverified example label."""
    from seed import SCHOOL_CIDR, SCHOOL_LABEL, ensure_school_network

    assert "unverified" in SCHOOL_LABEL.lower()
    assert SCHOOL_CIDR == "172.30.82.0/23"

    db = TestingSession()
    try:
        ensure_school_network(db)
        ensure_school_network(db)
        rows = db.query(SchoolNetwork).filter(SchoolNetwork.cidr == SCHOOL_CIDR).all()
        assert len(rows) == 1
        assert "unverified" in (rows[0].label or "").lower()
        assert db.query(User).filter(User.username == "teacher1").count() == 1
    finally:
        db.close()
