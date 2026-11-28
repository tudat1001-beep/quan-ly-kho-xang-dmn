@echo off
cd /d "%~dp0app"
echo Dang khoi dong Phan mem Quan ly Kho Xang dau & DMN...
start "" http://localhost:3456
node server.js
pause
