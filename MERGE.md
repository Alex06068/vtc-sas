# Merge record — 2026-12-02

This tree is the merged result of the two working copies:

| Copy | Source | Role in the merge |
|---|---|---|
| `vtc-sas-main` (Yan Kit Fai) | Desktop folder | **Frontend design** (buttons, layout, styling) |
| `vtc-sas-main Alan` (Alan) | Desktop folder | **Backend**: database, AI chatbot, API routes |

## Merge rules (agreed with the team)

1. **Database, AI, and all API routes come from Alan's copy** — `backend/` is Alan's
   version in full: `db_setup.py`, `seed.py`, `school_ip.py`, the `calendar` router,
   the chatbot with stored history, and `.env.example`.
2. **Frontend design (buttons, layout, CSS) comes from Yan Kit Fai's copy** — verified
   file by file; see the evidence below.
3. New pages Alan added (Calendar, Chatbot) are kept, because his backend routes serve
   them; they reuse Yan's existing design system.

## What actually changed in this merge

Alan's tree already contained Yan's design almost completely, so the merge was
deliberately small — copying Yan's files over Alan's would have *deleted* the
Calendar/Chatbot features. The verified facts:

| Check | Result |
|---|---|
| `frontend/css/app.css` | Alan's version contains **every line** of Yan's (0 lines missing), plus 264 added lines for the new pages. Design kept. |
| Shared HTML pages (`index`, `login`, `assignments`, `attendance`, `course`) | Identical markup; Alan only added the Calendar/Chatbot navigation and the check-in course selector. Design kept. |
| Shared JS | `ui.js`, `dashboard.js`, `course.js`, `login.js`, `assignments.js` are byte-identical. `api.js`, `config.js`, `attendance.js`, `normalize.js` are Alan's supersets (calendar/chat/check-in functions). Kept Alan's. |
| `backend/static/` | Kept Alan's (backend rule). Only `assignments.html` differed; frontend copies are the live pages anyway. |
| Files brought in from Yan's copy | `.vscode/tasks.json` (run-backend task). Nothing else needed replacing. |

## How to run the merged result

```bash
cd backend
venv\Scripts\activate
pip install -r requirements.txt
python seed.py
py -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Open http://127.0.0.1:8000/login.html — demo accounts `teacher1`/`teacher1`,
`student1`/`student1`. Full details in [APPLY.md](APPLY.md).

## Verification performed

- Backup of Alan's pre-merge tree: `vtc-sas-main Alan BACKUP 2026-12-02.zip` on the Desktop.
- Python syntax check over all 15 backend modules: passed.
- Frontend asset check: every `css/`, `js/` and page link referenced by the HTML pages
  resolves inside `frontend/`. No missing references.
- Live boot test (fresh `venv` in `backend/`, all requirements installed):
  - `GET /login.html`, `/`, `/docs`, `/calendar.html`, `/chat.html`, `/css/app.css` → 200
  - `/openapi.json` exposes auth, tasks, chat, attendance, courses and calendar routes
  - register → login → `GET /api/auth/me` → OK
  - `GET /api/calendar/holidays` → 17 HK holidays returned
  - Student check-in from a non-school IP → HTTP 403 (school IP gating works)
- Test user removed afterwards and the database re-seeded, so the tree ships with a
  clean demo database (`teacher1`/`teacher1`, `student1`/`student1`).

The merged tree is ready to commit and push as-is.

## Design pass — 2026-12-02 (evening)

The team confirmed that the GUI must follow **Yan Kit Fai's design system** throughout.
Audit result:

- `frontend/css/app.css` lines 1–592 were already Yan's file, unchanged. Alan had only
  inserted three small rules (`.dot.gold`, `.dot.purple`, `.badge-project`) and appended a
  block for the two new pages.
- Shared pages (`index`, `login`, `assignments`, `attendance`, `course`) were already
  Yan's markup, with only the Calendar/Chatbot navigation added.

What changed in this pass:

- `css/app.css` is now **Yan's original 592 lines verbatim**, followed by a rewritten
  feature block in which the Calendar page, the event editor, the check-in selector and
  the Chatbot use the design tokens (`--gold`, `--link`, `--line`, `--radius`, `--shadow-sm`, …)
  instead of Alan's generic greys. Class names and markup are unchanged, so `calendar.js`
  and `chat.js` keep working.
- Pre-change copy kept as `frontend/css/app.css.bak-before-design`.

Verified: braces balanced, live server serves the new file (27,341 chars), all pages 200,
and every class used by `calendar.js` / `chat.js` exists in the stylesheet.

## React GUI added — 2026-12-02 (Base44 export)

The Base44 project (`vtc-sas-3452a1be.zip`) is now part of the repo as `web/`:

| Folder | Role |
|---|---|
| `backend/` | FastAPI + SQLite (Alan's). Still the only source of data. |
| `web/` | Base44 React GUI — TanStack Start + React 19 + Tailwind + shadcn/ui. |
| `frontend/` | The earlier static Moodle-style UI, still served by FastAPI on :8000. |

### How the GUI gets real data

The Base44 export ships a stub backend (`web/main.py`, in-memory, one hardcoded
course). That was **not** used. Instead `backend/app/routers/v1.py` implements the
`/api/v1/*` contract the React client expects (`web/src/api/localClient.js`) on top
of the real models:

- auth → reuses `auth.py` (bcrypt + JWT); roles mapped `teacher → admin`, `student → user`
- courses → `courses` table (plus colour/instructor for the cards)
- assignments → `tasks` table (weighting, due date, completion status)
- attendance → `attendance` table (status normalised to Present/Late/Excused/Absent)
- reminders → tasks due within 7 days
- users → teacher-only user list
- `ai/chat` → forwards to the existing `/api/chat/` DeepSeek endpoint, so the AI logic
  stays in one place

### Run it

Double-click `START-ALL.bat`, or:

```bash
cd backend && venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
cd web && npm.cmd run dev      # http://localhost:5173
```

Logins: `teacher1 / teacher1` (admin UI), `student1 / student1` (student UI).

### Verified

- `npm install` complete; Vite dev server serves `/`, `/login`, `/student/dashboard` (200)
- `/api/v1/students/login` → token; `/courses` → 2 real courses; `/assignments` → 4 real
  tasks with weights and due dates; `/attendance` → 4 records; `/reminders` → 1
- `hero.png` downloaded from Base44 into `web/public/` (no external dependency)

### Known issues

- OneDrive can lock files while Vite watches them (`EBUSY` on `web/public/*`). Pause
  OneDrive, or move the repo outside OneDrive for day-to-day development.
- `web/main.py` is kept only as the Base44 reference backend; do not run it — port 8000
  must stay with FastAPI.

