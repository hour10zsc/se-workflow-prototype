@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel% equ 0 (
  node server.mjs
  goto :end
)
set "SE_WORKFLOW_NODE="
for /d %%D in ("C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.*") do (
  if exist "%%~D\dependencies\node\bin\node.exe" set "SE_WORKFLOW_NODE=%%~D\dependencies\node\bin\node.exe"
)
if defined SE_WORKFLOW_NODE (
  "%SE_WORKFLOW_NODE%" server.mjs
) else (
  echo 未找到 Node.js。请先安装 Node.js 18 或更新版本后重试。
)
:end
pause
