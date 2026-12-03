from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from contextlib import asynccontextmanager
from .routers import auth, tasks, chat, attendance, courses, calendar, users
from .db_setup import init_database
from . import models  # noqa: F401
import os

APP_DIR = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.abspath(os.path.join(APP_DIR, ".."))
# The React GUI is built into web/dist/client and served from this same port,
# so the whole app runs on http://127.0.0.1:8000 (one service, one URL).
WEB_DIR = os.path.abspath(os.path.join(BACKEND_DIR, "..", "web", "dist", "client"))
INDEX_HTML = os.path.join(WEB_DIR, "index.html")
if not os.path.isfile(INDEX_HTML):
    INDEX_HTML = os.path.join(WEB_DIR, "_shell.html")


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_database()
    if not os.path.isfile(INDEX_HTML):
        print("WARNING: GUI build not found - run `npm run build` inside web/")
    yield


app = FastAPI(title="VTC-SAS", version="0.3.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
app.include_router(tasks.router, prefix="/api/tasks", tags=["tasks"])
app.include_router(chat.router, prefix="/api/chat", tags=["chat"])
app.include_router(attendance.router, prefix="/api/attendance", tags=["attendance"])
app.include_router(courses.router, prefix="/api/courses", tags=["courses"])
app.include_router(calendar.router, prefix="/api/calendar", tags=["calendar"])
app.include_router(users.router, prefix="/api/users", tags=["users"])

# Hashed JS/CSS bundles, the 3D models and the hero image.
for folder, mount in (("assets", "/assets"), ("models", "/models")):
    path = os.path.join(WEB_DIR, folder)
    if os.path.isdir(path):
        app.mount(mount, StaticFiles(directory=path), name=folder)


@app.get("/hero.png", include_in_schema=False)
def hero_image():
    path = os.path.join(WEB_DIR, "hero.png")
    if os.path.isfile(path):
        return FileResponse(path)
    return JSONResponse({"detail": "Not found"}, status_code=404)


@app.get("/{full_path:path}", include_in_schema=False)
def spa_fallback(full_path: str):
    """Every non-API path renders the single-page app.

    The React router owns /login, /student/*, /teacher/*, /minigame; FastAPI only
    has to hand back index.html and let the client take over. Real API routes are
    matched before this fallback, so /api/* and /docs keep working.
    """
    legacy = {
        "login.html": "/login",
        "register.html": "/register",
        "index.html": "/",
        "courses.html": "/",
        "course.html": "/student/dashboard",
        "assignments.html": "/student/assignments",
        "attendance.html": "/student/attendance",
        "calendar.html": "/student/reminders",
        "chat.html": "/student/chat",
        "minigame.html": "/minigame",
        "admin.html": "/teacher",
    }
    if full_path.lower() in legacy:
        return RedirectResponse(url=legacy[full_path.lower()], status_code=307)

    if os.path.isfile(INDEX_HTML):
        return FileResponse(INDEX_HTML)
    return JSONResponse(
        {
            "detail": "GUI not built yet.",
            "fix": "cd web && npm install && npm run build, then restart the backend.",
        },
        status_code=503,
    )
