@echo off
REM ============================================================
REM  VTC-SAS - double-click to start the server
REM  Keep this black window open while you use the site.
REM  Stop the server by closing the window or pressing Ctrl+C.
REM ============================================================
cd /d "%~dp0backend"

if not exist venv\Scripts\python.exe (
    echo [1/2] venv not found, creating it ...
    python -m venv venv
    echo [2/2] installing requirements ...
    venv\Scripts\python.exe -m pip install -r requirements.txt
)

echo Starting VTC-SAS ...
echo Open http://127.0.0.1:8000/login.html in your browser
echo (teacher1 / teacher1  or  student1 / student1)
echo.
venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

pause
