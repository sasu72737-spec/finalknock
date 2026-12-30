@echo off
cd /d "%~dp0"
title Nalla Neram - local start
echo Folder: %CD%
echo.

if not exist package.json (
  echo Wrong folder. Put START.bat inside the inner nalla-neram-mysql
  echo folder, the one with package.json, then double-click it again.
  pause
  exit /b
)

rem Local XAMPP defaults when .env is missing or still blank.
set NEED_ENV=0
if not exist .env set NEED_ENV=1
if exist .env (
  findstr /R "^DB_NAME=." .env >nul || set NEED_ENV=1
)
if "%NEED_ENV%"=="1" (
  > .env echo DB_HOST=localhost
  >> .env echo DB_PORT=3306
  >> .env echo DB_USER=root
  >> .env echo DB_PASSWORD=
  >> .env echo DB_NAME=nalla_neram
  echo Created .env with local XAMPP defaults.
  echo.
)

rem Start XAMPP MySQL if it is installed and not already running.
netstat -ano | findstr /C:":3306" | findstr /C:"LISTENING" >nul
if errorlevel 1 (
  if exist "C:\xampp\mysql\bin\mysqld.exe" (
    echo Starting XAMPP MySQL...
    start "XAMPP MySQL" /min "C:\xampp\mysql\bin\mysqld.exe" --defaults-file="C:\xampp\mysql\bin\my.ini"
    timeout /t 5 >nul
  ) else (
    echo MySQL is not running and XAMPP was not found in C:\xampp.
    echo Open XAMPP Control Panel, start MySQL, then double-click START.bat again.
    pause
    exit /b
  )
)

rem Create the local database if needed. Tables are created by the server.
if exist "C:\xampp\mysql\bin\mysql.exe" (
  "C:\xampp\mysql\bin\mysql.exe" -u root -e "CREATE DATABASE IF NOT EXISTS nalla_neram;" 2>nul
  if errorlevel 1 (
    echo Could not create the database with user root and no password.
    echo If your MySQL root has a password, put it in .env as DB_PASSWORD,
    echo create database nalla_neram in phpMyAdmin, then run START.bat again.
    pause
    exit /b
  )
)

if not exist node_modules (
  echo First run - installing, wait...
  call npm install
  if errorlevel 1 (
    echo npm install failed. Send me a screenshot of this window.
    pause
    exit /b
  )
)

start "" cmd /c "timeout /t 6 >nul && start http://127.0.0.1:5173"
echo Starting site... browser opens in 6 seconds. Keep this window open.
call npm run dev
pause
