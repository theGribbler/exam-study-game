@echo off
rem Double-click to start the exam game on Windows: runs the local helper (if needed) and opens
rem the browser. The helper runs in a minimized "Exam game helper" window; close it to stop.
cd /d "%~dp0"
if not defined EXAM_GAME_PORT set "EXAM_GAME_PORT=8765"
set "URL=http://127.0.0.1:%EXAM_GAME_PORT%/"

curl -s -o NUL --max-time 1 "%URL%" && goto open

set "PY="
py -3 --version >NUL 2>&1 && set "PY=py -3"
if not defined PY python --version >NUL 2>&1 && set "PY=python"
if not defined PY (
  echo Python 3 is not installed. Install it from https://www.python.org/downloads/
  echo and tick "Add python.exe to PATH" during setup, then try again.
  pause
  exit /b 1
)

if not exist progress mkdir progress
start "Exam game helper" /min cmd /c "%PY% server\serve.py > progress\helper.log 2>&1"
for /l %%i in (1,1,15) do (
  curl -s -o NUL --max-time 1 "%URL%" && goto open
  timeout /t 1 /nobreak >NUL
)
echo The helper did not start. See progress\helper.log
pause
exit /b 1

:open
start "" "%URL%"
