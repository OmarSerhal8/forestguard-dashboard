@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22 LTS from https://nodejs.org/ and launch this file again.
  pause
  exit /b 1
)
node server\index.mjs --open --auto-port
if errorlevel 1 pause
