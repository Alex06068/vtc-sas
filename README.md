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

---

# 中文说明（Chinese）

## 项目简介

VTC 智慧学业排程系统（VTC-SAS）是给 VTC 高级文凭学生用的学业门户：课程、作业、出勤、
AI 学习助理和日历集中在一个网站里，不用再逐个 Moodle 页面和 Excel 表格去查。

香港专业教育学院（李惠利）· 云端与数据中心管理高级文凭（IT114115）
ITE4116M 毕业专题项目 · 2026/27 学年

## 功能一览

| 学生可以用 | 老师可以用 |
|---|---|
| 查看所有课程、上课时间、任课老师 | 管理课程与上课时间表 |
| 跟踪作业权重和截止日期 | 单个或批量发布作业 |
| 查看出勤记录与出勤率 | 按班级/学生点名 |
| 向 AI 助理提问作业和课表 | 查看每月考勤报表 |
| 截止日期前收到提醒 | 管理用户账号 |

## 技术栈

| 层 | 技术 |
|---|---|
| 后端 | Python 3、FastAPI、SQLAlchemy、SQLite、JWT 登录（bcrypt 加密） |
| AI 助理 | DeepSeek 对话接口（支持工具调用：建作业、加入课程、签到） |
| 主界面 | React 19、TanStack Start + Router、Tailwind CSS、shadcn/ui |
| 旧界面 | 原生 HTML/CSS/JS，由 FastAPI 直接提供 |

## 目录结构

```
vtc-sas/
├─ backend/      FastAPI 后端（数据库、API、AI 聊天）
│  └─ app/routers/v1.py   React 界面用的 /api/v1 接口层
├─ web/          React 界面（Base44 导出）
├─ frontend/     旧的静态页面（备用）
├─ START-ALL.bat 一键启动（后端 + 界面）
└─ MERGE.md      合并说明
```

## 启动方法（Windows）

**最简单：双击 `START-ALL.bat`** —— 自动启动两个服务并打开浏览器。

手动启动：

```powershell
# 1. 后端 -> http://127.0.0.1:8000
cd backend
python -m venv venv
venv\Scripts\python.exe -m pip install -r requirements.txt
venv\Scripts\python.exe seed.py
venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# 2. React 界面 -> http://localhost:5173
cd ..\web
npm install
npm run dev
```

| 服务 | 地址 |
|---|---|
| React 界面 | http://localhost:5173 |
| 旧静态页面 | http://127.0.0.1:8000/login.html |
| API 文档（Swagger） | http://127.0.0.1:8000/docs |

## 演示账号

| 身份 | 邮箱 | 密码 |
|---|---|---|
| 学生 | `student1@example.com` | `student1` |
| 老师 | `teacher1@example.com` | `teacher1` |

AI 助理需要把 `backend/.env.example` 复制成 `backend/.env` 并填 `DEEPSEEK_API_KEY`；
没填也能跑，只有聊天接口会返回 503。

## 注意事项

- 这是本地演示版本：用 SQLite 而不是云数据库，没有真实发邮件，密码重置（token 方式）未启用。
- 学生签到默认只允许学校 IP 段（`172.30.82.0/23`）。在家测试时用老师账号把那行禁用即可。
- 登录 token 存在浏览器 `localStorage`，正式版应改成 httpOnly Cookie。
- **开发时不要把项目放在 OneDrive 同步目录里**，否则 OneDrive 锁文件会让 Vite 崩溃；
  建议移到 `C:\dev\` 这类本地目录。
- 改了代码记得 push 前先 `git pull`，避免和 GitHub 网页上的改动冲突。

## 团队成员

| 成员 | 负责 |
|---|---|
| 丁家俊 Ting Ka Chun | 云端架构、AI 解析、排程算法 |
| 蔡启成 Tsoi Kai Shing | 前端界面、安卓打包、Chrome 扩展 |
| 甄杰辉 Yan Kit Fai | 报告、测试、文档、后端支援 |

指导老师：李嘉杰先生（Mr. Li Ka Kit）
