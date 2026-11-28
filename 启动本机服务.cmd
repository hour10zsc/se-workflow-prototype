@echo off
setlocal
cd /d "%~dp0"
set "SE_WORKFLOW_NODE=node"
where node >nul 2>nul
if errorlevel 1 (
  if exist "D:\nodejs\node.exe" (
    set "SE_WORKFLOW_NODE=D:\nodejs\node.exe"
  ) else (
    echo Please install Node.js 24 or newer.
    pause
    exit /b 1
  )
)
"%SE_WORKFLOW_NODE%" scripts\start-local.mjs %*
if errorlevel 1 pause
