@echo off
rem Starts Family Portfolio on Windows.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Download the LTS version from https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm install --omit=dev
start "Family Portfolio" /min node server\index.js
