@echo off
cd /d "%~dp0"
start "Agent monitor" /min node server.cjs
timeout /t 2 /nobreak >nul
start "" http://127.0.0.1:43821/

