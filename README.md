# VTC 智慧學業排程系統（VTC-SAS） / VTC Smart Academic Scheduler

一站式學生學業平台，把課程、作業、考勤、AI 學習助理與日曆集中在同一個網站。
A student academic portal that puts courses, assignments, attendance, an AI study
assistant and a calendar in one place.

香港專業教育學院（李惠利）· 雲端與數據中心管理高級文憑（IT114115）
ITE4116M 畢業專題研習 · 2026/27 學年

ITE4116M Final Year Project · HD in Cloud and Data Centre Administration (IT114115) ·
IVE (Lee Wai Lee) · Academic Year 2026/27

> 中文版在前，English version below. ／ Chinese first, English second.

---

# 中文（繁體）

## 功能一覽

| 學生可以用 | 老師可以用 |
|---|---|
| 查看所有課程、上課時間、任教老師 | 管理課程與上課時間表 |
| 追蹤作業比重與截止日期 | 單個或批量發佈作業 |
| 查看考勤記錄與出席率 | 按班別／學生點名 |
| 向 AI 助理查詢作業與課表 | 查看每月考勤報表 |
| 截止日期前收到提醒 | 管理用戶帳號 |

## 技術架構

| 層級 | 技術 |
|---|---|
| 後端 | Python 3、FastAPI、SQLAlchemy、SQLite、JWT 登入（bcrypt 加密） |
| AI 助理 | DeepSeek 對話介面（支援工具呼叫：新增作業、加入課程、簽到） |
| 主要介面 | React 19、TanStack Start + Router、Tailwind CSS、shadcn/ui |
| 舊介面 | 原生 HTML/CSS/JS，由 FastAPI 直接提供 |

## 目錄結構

```
vtc-sas/
├─ backend/              FastAPI 後端（資料庫、API、AI 聊天）
│  ├─ app/
│  │  ├─ main.py           應用程式入口、頁面路由
│  │  ├─ models.py         資料庫模型（用戶、課程、作業、考勤…）
│  │  └─ routers/
│  │     ├─ auth.py        註冊／登入／JWT
│  │     ├─ courses.py     課程與選課
│  │     ├─ tasks.py       作業
│  │     ├─ attendance.py  簽到與考勤
│  │     ├─ calendar.py    日曆與香港公眾假期
│  │     ├─ chat.py        DeepSeek 聊天機械人
│  │     └─ users.py       老師用的用戶管理介面
│  ├─ seed.py              示範資料（可重複執行）
│  └─ vtcsas.db            SQLite 資料庫
├─ web/                  React 介面（Base44 匯出）
├─ frontend/             舊靜態介面（備用，由 8000 端口提供）
├─ START-ALL.bat         一鍵啟動（後端 + 介面）
└─ MERGE.md              兩個版本的合併說明
```

## 啟動方法（Windows）

> 改動介面後要重新打包：`cd web` 然後 `npm run build`。打包結果 `web/dist/client` 已包含在 repo，所以第一次啟動不需要 build。

**最簡單：雙擊 `START-ALL.bat`** —— 會自動啟動服務並打開瀏覽器（只需要 8000 一個端口）。

手動啟動：

```powershell
cd backend
python -m venv venv
venv\Scripts\python.exe -m pip install -r requirements.txt
venv\Scripts\python.exe seed.py
venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

| 服務 | 網址 |
|---|---|
| 應用程式（介面 + API） | http://127.0.0.1:8000 |
| API 文件（Swagger） | http://127.0.0.1:8000/docs |

### Linux / Codespaces

```bash
cd backend
source venv/bin/activate
python run.py
```

In Codespaces, port 8000 is forwarded and opened automatically by the workspace settings.

### 查看資料庫（SQLite）

在終端機執行以下指令，從後端資料夾開啟資料庫：

```bash
cd /workspaces/vtc-sas/backend
sqlite3 vtcsas.db
```

進入 `sqlite>` 提示符後，可查看資料表及用戶：

```sql
.tables
.schema users
SELECT id, username, email, role FROM users;
.quit
```

## 示範帳號

| 身份 | 電郵 | 密碼 |
|---|---|---|
| 學生 | `student1@stu.example.com` | `student1` |
| 老師 | `teacher1@vtc.example.com` | `teacher1` |

AI 助理需要把 `backend/.env.example` 複製成 `backend/.env` 並填上 `DEEPSEEK_API_KEY`；
沒有填也能執行，只有聊天介面會回傳 503。

## 介面與 API

只有一套 API，由 Alan 撰寫，位於 `/api/*`（auth、courses、tasks、attendance、calendar、chat、users）。
React 介面直接呼叫這些端點，`web/src/api/localClient.js` 只做欄位名稱轉換
（`due_date` → `due`、`weighting` → `weight` 等），沒有任何重複的後端邏輯。

| 前端頁面 | 呼叫的端點 |
|---|---|
| 登入／註冊／個人資料 | `/api/auth/login`、`/api/auth/register`、`/api/auth/me` |
| 我的課程 | `/api/courses/my` |
| 作業列表／新增／修改／刪除 | `/api/tasks/`、`/api/tasks/{id}` |
| 考勤 | `/api/attendance/records`、`/api/attendance/checkin` |
| 提醒 | 由作業資料在瀏覽器計算（7 天內到期） |
| 用戶管理（老師） | `/api/users/`、`/api/users/invite`、`/api/users/promote` |
| AI 助理 | `/api/chat/` |

## 注意事項

- 這是本地示範版本：使用 SQLite 而非雲端資料庫，未接真實電郵服務，
  以 token 重設密碼的功能未啟用。
- 學生簽到預設只允許校內 IP 範圍（`172.30.82.0/23`）。在家測試時，
  用老師帳號把該行停用即可。
- 登入 token 存在瀏覽器 `localStorage`，正式版本應改用 httpOnly Cookie。
- **開發時不要把專案放在 OneDrive 同步資料夾內**，否則 OneDrive 鎖住檔案會令
  Vite 崩潰；建議移到 `C:\dev\` 這類本機資料夾。
- 在 GitHub 網頁改過檔案後，本機 push 前要先 `git pull`，否則會被拒絕。

## 團隊成員

| 成員 | 負責範圍 |
|---|---|
| 丁家俊（Ting Ka Chun） | 雲端架構、AI 解析、排程演算法 |
| 蔡繼晟（Tsoi Kai Shing） | Android 打包、Chrome 擴充功能、使用者測試（SUS）、報告與文件 |
| 殷杰輝（Yin Kit Fai） | 前端介面設計與實作、測試、後端支援 |

指導老師：李嘉杰先生（Mr. Li Ka Kit）

## 其他文件

- [APPLY.md](APPLY.md) —— 示範執行步驟、種子資料、日曆與聊天機械人說明
- [MERGE.md](MERGE.md) —— Base44 React 介面與 FastAPI 後端的合併記錄

---

# English

## What it does

| For students | For teachers |
|---|---|
| See every course, class time and instructor | Manage courses and class schedules |
| Track assignments with weighting and due dates | Post assignments individually or in bulk |
| Check attendance history and attendance rate | Take attendance per class and per student |
| Ask the AI assistant about deadlines or schedules | View monthly attendance reports |
| Get reminders before a deadline | Manage user accounts |

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Python 3, FastAPI, SQLAlchemy, SQLite, JWT auth (bcrypt hashing) |
| AI assistant | DeepSeek chat completions with tool calling (create assignments, join courses, check in) |
| GUI | React 19, TanStack Start + Router, Tailwind CSS, shadcn/ui |
| Legacy UI | Static HTML/CSS/JS served directly by FastAPI |

## Project structure

```
vtc-sas/
├─ backend/                FastAPI application
│  ├─ app/
│  │  ├─ main.py             app factory, page routes, router registration
│  │  ├─ models.py           SQLAlchemy models (users, courses, tasks, attendance, …)
│  │  ├─ db_setup.py         table creation on startup
│  │  ├─ school_ip.py        school-network check for student check-in
│  │  └─ routers/
│  │     ├─ auth.py          register / login / JWT
│  │     ├─ courses.py       courses, enrollment, modules
│  │     ├─ tasks.py         assignments
│  │     ├─ attendance.py    check-in, records, school networks
│  │     ├─ calendar.py      calendar events and HK holidays
│  │     ├─ chat.py          DeepSeek chatbot with tool calling
│  │     └─ users.py         teacher-side user management
│  ├─ seed.py                demo data (idempotent)
│  └─ vtcsas.db              SQLite database
├─ web/                    React GUI (Base44 export)
│  └─ src/
│     ├─ routes/             file-based pages (student / teacher / auth)
│     ├─ components/         UI components (ui/ = shadcn primitives)
│     └─ api/localClient.js  typed client for the FastAPI backend
├─ frontend/               Legacy static UI served by FastAPI on port 8000
├─ START-ALL.bat           starts backend and GUI together (Windows)
└─ MERGE.md                notes on how the two code bases were merged
```

## Quick start (Windows)

> After changing the GUI, rebuild it: `cd web` then `npm run build`. The built output (`web/dist/client`) is committed, so the first run needs no build.

**One click:** double-click `START-ALL.bat`. It starts the server and opens the browser (one port, 8000).

**Manual:**

```powershell
cd backend
python -m venv venv
venv\Scripts\python.exe -m pip install -r requirements.txt
venv\Scripts\python.exe seed.py
venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

| Service | URL |
|---|---|
| App (GUI + API) | http://127.0.0.1:8000 |
| API docs (Swagger) | http://127.0.0.1:8000/docs |

### Linux / Codespaces

```bash
cd backend
source venv/bin/activate
python run.py
```

In Codespaces, port 8000 is forwarded and opened automatically by the workspace settings.

### Inspect the database (SQLite)

Run these commands in a terminal to open the database from the backend directory:

```bash
cd /workspaces/vtc-sas/backend
sqlite3 vtcsas.db
```

At the `sqlite>` prompt, list the tables and inspect users:

```sql
.tables
.schema users
SELECT id, username, email, role FROM users;
.quit
```

## Demo accounts

| Role | Email | Password |
|---|---|---|
| Student | `student1@stu.example.com` | `student1` |
| Teacher | `teacher1@vtc.example.com` | `teacher1` |

The chatbot needs `DEEPSEEK_API_KEY` in `backend/.env` (copy `backend/.env.example`).
Without it the API still runs; only `POST /api/chat/` returns 503.

## API

There is a single API, written by Alan, under `/api/*` (auth, courses, tasks,
attendance, calendar, chat, users). The React GUI calls those endpoints directly;
`web/src/api/localClient.js` only renames fields (`due_date` → `due`,
`weighting` → `weight`) and keeps no business logic of its own.

| GUI page | Endpoints |
|---|---|
| Sign in / register / profile | `/api/auth/login`, `/api/auth/register`, `/api/auth/me` |
| My courses | `/api/courses/my` |
| Assignments list / create / update / delete | `/api/tasks/`, `/api/tasks/{id}` |
| Attendance | `/api/attendance/records`, `/api/attendance/checkin` |
| Reminders | derived in the browser from assignments due within 7 days |
| User management (teacher) | `/api/users/`, `/api/users/invite`, `/api/users/promote` |
| AI assistant | `/api/chat/` |

## Notes and limitations

- Local demo build: SQLite instead of a managed database, no email delivery, and
  password reset by token is disabled.
- Student check-in is restricted to school IP ranges once `school_networks` has an
  enabled row (seeded with `172.30.82.0/23`). Disable it as a teacher to test from home.
- Session tokens are stored in `localStorage`; production would use httpOnly cookies.
- Keep the repository outside a OneDrive-synced folder when running `npm run dev`,
  otherwise OneDrive file locks can crash the Vite watcher.
- After editing files on the GitHub web UI, run `git pull` before pushing locally.

## Team

| Member | Responsibility |
|---|---|
| Ting Ka Chun | Cloud infrastructure, AI parsing, scheduling algorithm |
| Tsoi Kai Shing | Android packaging, Chrome extension, usability testing (SUS), report and documentation |
| Yin Kit Fai | Frontend design and implementation, testing, backend support |

Supervisor: Mr. Li Ka Kit

## Further documents

- [APPLY.md](APPLY.md) — how to run the demo, seed data, calendar and chatbot notes
- [MERGE.md](MERGE.md) — how the Base44 React GUI was merged with the FastAPI backend
