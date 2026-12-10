@echo off
cd /d "%~dp0"
if not exist node_modules call npm install
set /p DJ_PASSWORD=Kies een DJ-wachtwoord: 
node server.js
pause
