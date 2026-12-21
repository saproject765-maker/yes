@echo off
setlocal
cd /d "%~dp0"
set "HQ_NODE="
for /f "delims=" %%i in ('where node.exe 2^>nul') do if not defined HQ_NODE set "HQ_NODE=%%i"
if not defined HQ_NODE for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "Get-AppxPackage OpenAI.CodexPrimaryRuntime* | Sort-Object Version -Descending | ForEach-Object {Join-Path $_.InstallLocation 'dependencies\node\bin\node.exe'} | Where-Object {Test-Path $_} | Select-Object -First 1"`) do set "HQ_NODE=%%i"
if not defined HQ_NODE (
  echo Studio HQ needs Node.js 22 or later.
  pause
  exit /b 1
)
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "Get-AppxPackage OpenAI.Codex | ForEach-Object {Join-Path $_.InstallLocation 'app\resources'}"`) do set "PATH=%%i;%PATH%"
if not defined HQ_PORT set "HQ_PORT=43821"
start "Studio HQ" /min "%HQ_NODE%" server.cjs %*
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:%HQ_PORT%/"
