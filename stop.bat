@echo off
rem Stops Family Portfolio on Windows.
cd /d "%~dp0"
for /f %%d in ('node server\config.js --data-dir') do set DATA=%%d
if not exist "%DATA%\app.pid" (echo Family Portfolio is not running. & exit /b 0)
set /p PID=<"%DATA%\app.pid"
taskkill /PID %PID%
del "%DATA%\app.pid"
