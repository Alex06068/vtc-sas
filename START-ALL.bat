@echo off
REM ============================================================
REM  VTC-SAS - starts BOTH servers
REM    1) FastAPI backend  -> http://127.0.0.1:8000
REM    2) React GUI (Vite) -> http://localhost:5173
REM  Close the two windows to stop everything.
REM ============================================================
set "ROOT=%~dp0"

echo Starting FastAPI backend (port 8000) ...
start "VTC-SAS backend" cmd /k "cd /d "%ROOT%backend" && venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000"

timeout /t 3 /nobreak >nul

echo Starting React GUI (port 5173) ...
start "VTC-SAS GUI" cmd /k "cd /d "%ROOT%web" && npm.cmd run dev"

timeout /t 6 /nobreak >nul

start "" http://localhost:5173/

echo.
echo Backend : http://127.0.0.1:8000/docs
echo GUI     : http://localhost:5173/
echo Logins  : teacher1 / teacher1    student1 / student1
echo.
echo Keep both windows open while you use the app.
pause
