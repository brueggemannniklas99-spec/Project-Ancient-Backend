@echo off
setlocal
cd /d "%~dp0"
echo Starting the backend. Close this window to stop the server.
echo It restarts itself automatically after a restart from the admin panel.
:loop
node src\server.js
echo.
echo Server stopped (exit code %errorlevel%). Restarting in 2 seconds...
echo Press Ctrl+C now if you meant to stop it for good.
timeout /t 2 >nul
goto loop
