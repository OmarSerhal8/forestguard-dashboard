@echo off
cd /d "%~dp0"
pwsh -NoExit -File "%~dp0Start-Local.ps1" -Mic
