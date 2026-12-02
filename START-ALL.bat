@echo off
REM ============================================================
REM  VTC-SAS - starts the whole app on ONE port (8000)
REM  FastAPI serves both the API and the React GUI.
REM  Keep this window open while you use the site.
REM ============================================================
cd /d "%~dp0backend"

if not exist venv\Scripts\python.exe (
    echo [1/2] creating virtual environment ...
    python -m venv venv
    echo [2/2] installing requirements ...
    venv\Scripts\python.exe -m pip install -r requirements.txt
    venv\Scripts\python.exe seed.py
)

echo Starting VTC-SAS on http://127.0.0.1:8000 ...
start "" http://127.0.0.1:8000
venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
pause
