@echo off
title Indicators Service

echo ================================================
echo   Indicators - Start
echo ================================================
echo.

echo [1/2] Backend (port 8001)...
cd /d "%~dp0backend"
call "%~dp0\myenv\Scripts\activate"
start "Indicators Backend" cmd /k "python main.py"
timeout /t 2 /nobreak >nul

echo [2/2] Frontend...
cd /d "%~dp0frontend"

IF EXIST "dist\index.html" (
    echo     Mode: production
    start "Indicators Frontend" cmd /k "npx serve dist --listen 3001"
) ELSE (
    echo     Mode: dev
    start "Indicators Frontend" cmd /k "npm run dev -- --host --port 3001"
)

echo.
echo   Backend  : http://localhost:8001
echo   Frontend : http://localhost:3001
echo   API docs : http://localhost:8001/docs
echo.
pause
