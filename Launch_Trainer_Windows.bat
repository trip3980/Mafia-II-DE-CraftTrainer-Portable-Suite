@echo off
setlocal EnableExtensions
cd /d "%~dp0"

:: Unblock downloaded portable files so Windows SmartScreen doesn't nag
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-ChildItem -Path '%~dp0' -Recurse | Unblock-File -ErrorAction SilentlyContinue"

:: Request Administrator privileges so Windows allows reading/writing Mafia II memory
net session >nul 2>&1
if %errorLevel% neq 0 (
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -WorkingDirectory '%~dp0' -Verb RunAs"
    exit /b 0
)

if exist "%~dp0mafia2de-craft-trainer.exe" (
    start "" "%~dp0mafia2de-craft-trainer.exe"
    exit /b 0
)

where py >nul 2>&1
if %errorLevel% equ 0 (
    py -3 "%~dp0mafia2_trainer.py"
    exit /b 0
)

where python >nul 2>&1
if %errorLevel% equ 0 (
    python "%~dp0mafia2_trainer.py"
    exit /b 0
)

echo Python 3 was not found. Install Python 3 from python.org or download the standalone .exe release from GitHub Releases.
pause
