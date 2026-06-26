@echo off
title Stop Indicators

echo Stopping Indicators services...

taskkill /FI "WINDOWTITLE eq Indicators Backend*" /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq Indicators Frontend*" /F >nul 2>&1

for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8001 " 2^>nul') do taskkill /PID %%a /F >nul 2>&1
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3001 " 2^>nul') do taskkill /PID %%a /F >nul 2>&1

echo Done.
timeout /t 1 /nobreak >nul
