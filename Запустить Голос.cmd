@echo off
cd /d "%~dp0"
curl.exe -fs --max-time 2 http://127.0.0.1:8730/ >nul
if not errorlevel 1 (
 start "" "http://127.0.0.1:8730"
 exit /b
)
python -W ignore::DeprecationWarning desktop_server.py --open
if errorlevel 1 pause
