@echo off
setlocal
cd /d "%~dp0"
if not exist "%~dp0offline.html" (
  echo Missing offline.html. Please extract the complete ZIP package.
  pause
  exit /b 1
)
if /i "%~1"=="--check" (
  echo Offline prototype is ready.
  exit /b 0
)
start "" "%~dp0offline.html"
if errorlevel 1 (
  echo Could not open the browser. Open offline.html in Edge or Chrome.
  pause
  exit /b 1
)
exit /b 0
