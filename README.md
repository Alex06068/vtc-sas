# VTC Smart Academic Scheduler (VTC-SAS)

A student academic portal for VTC Higher Diploma students: courses, assignments,
attendance, a study assistant chatbot and a calendar in one place.

ITE4116M Final Year Project · HD in Cloud and Data Centre Administration (IT114115)
IVE (Lee Wai Li) · Academic Year 2026/27

---

## What it does

| For students | For teachers |
|---|---|
| See every course, class time and instructor | Manage courses and class schedules |
| Track assignments with weighting and due dates | Post assignments individually or in bulk |
| Check attendance history and attendance rate | Take attendance per class, per student |
| Ask the study assistant about deadlines or schedules | View monthly attendance reports |
| Get reminders before a deadline | Manage user accounts |

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Python 3, FastAPI, SQLAlchemy, SQLite, JWT auth (bcrypt hashing) |
| AI assistant | DeepSeek chat completions API (tool calling for creating assignments, joining courses, check-in) |
| Frontend (main) | React 19, TanStack Start + Router, Tailwind CSS, shadcn/ui components |
| Frontend (legacy) | Static HTML/CSS/JS served directly by FastAPI |
| Dev tooling | Vite, npm, venv |

## Project structure

```
vtc-sas/
├─ backend/                FastAPI application
│  ├─ app/
│  │  ├─ main.py             app factory, page routes, router registration
│  │  ├─ models.py           SQLAlchemy models (users, courses, tasks, attendance, …)
│  │  ├─ db_setup.py         table creation + migrations on startup
│  │  ├─ school_ip.py        school-network check for student check-in
│  │  └─ routers/
│  │     ├─ auth.py          register / login / JWT
│  │     ├─ courses.py       courses, enrollment, modules
│  │     ├─ tasks.py         assignments
│  │     ├─ attendance.py    check-in, records, school networks
│  │     ├─ calendar.py      calendar events + HK holidays
│  │     ├─ chat.py          DeepSeek chatbot with tool calling
│  │     └─ v1.py            /api/v1 contract used by the React GUI
│  ├─ seed.py                demo data (idempotent)
│  └─ vtcsas.db              SQLite database (created by seed.py)
├─ web/                    React GUI (Base44 export)
│  └─ src/
│     ├─ routes/             file-based pages (student/, teacher/, auth)
│     ├─ components/         UI components (ui/ = shadcn primitives)
│     └─ api/localClient.js  typed client for the FastAPI backend
├─ frontend/               Legacy static UI served by FastAPI on port 8000
├─ START-ALL.bat           starts backend + GUI together (Windows)
└─ MERGE.md                notes on how the two code bases were merged
```

## Quick start (Windows)

**One click:** double-click `START-ALL.bat`. It starts both servers and opens the browser.

**Manual:**

```powershell
# 1. Backend  -> http://127.0.0.1:8000
cd backend
python -m venv venv
venv\Scripts\python.exe -m pip install -r requirements.txt
venv\Scripts\python.exe seed.py
venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# 2. React GUI -> http://localhost:5173
cd ..\web
npm install
npm run dev
```

| Service | URL |
|---|---|
| React GUI | http://localhost:5173 |
| Legacy pages | http://127.0.0.1:8000/login.html |
| API docs (Swagger) | http://127.0.0.1:8000/docs |

### Demo accounts

| Role | Email | Password |
|---|---|---|
| Student | `student1@example.com` | `student1` |
| Teacher | `teacher1@example.com` | `teacher1` |

The chatbot needs `DEEPSEEK_API_KEY` in `backend/.env` (copy `backend/.env.example`).
Without it the API still runs; only `POST /api/chat/` returns 503.

## API surface

Two prefixes are served by the same FastAPI app:

- `/api/*` — original endpoints used by the legacy static pages
  (`/api/auth/login`, `/api/courses/my`, `/api/tasks/`, `/api/attendance/*`,
  `/api/calendar/*`, `/api/chat/`).
- `/api/v1/*` — camelCase contract used by the React GUI
  (`/api/v1/students/login`, `/api/v1/staff/login`, `/api/v1/courses`,
  `/api/v1/assignments`, `/api/v1/attendance`, `/api/v1/reminders`,
  `/api/v1/users`, `/api/v1/ai/chat`). Implemented in `backend/app/routers/v1.py`
  on top of the same database, so both UIs show the same data.

## Notes and limitations

- This is a local demo build: SQLite instead of a managed database, no email delivery,
  and password reset by token is disabled.
- Student check-in is restricted to school IP ranges once `school_networks` has an
  enabled row (seeded with `172.30.82.0/23`). Disable it as a teacher to test from home.
- Session tokens are stored in `localStorage`; production would use httpOnly cookies.
- Keep the repository outside a OneDrive-synced folder when running `npm run dev`,
  otherwise OneDrive file locks can crash the Vite watcher.

## Team

| Member | Role |
|---|---|
| Ting Ka Chun | Cloud infrastructure, AI parsing, scheduling algorithm |
| Tsoi Kai Shing | Frontend/UI, Android packaging, Chrome extension |
| Yan Kit Fai | Reports, testing, documentation, backend support |

Supervisor: Mr. Li Ka Kit

## Further documents

- [APPLY.md](APPLY.md) — how to run the demo, seed data, calendar and chatbot notes
- [MERGE.md](MERGE.md) — how the Base44 React GUI was merged with the FastAPI backend
