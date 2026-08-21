@echo off
chcp 65001 >nul
title ERPPlus Test Runner Node 20

set NODE_PATH=C:\Users\lcl13\.workbuddy\binaries\node\versions\20.18.0.installing.5052.__extract_temp__\node-v20.18.0-win-x64
set PATH=%NODE_PATH%;%PATH%

cd /d E:\ERPPlus\server

if not exist "node_modules\better-sqlite3\package.json" (
  echo [WARN] better-sqlite3 missing. Reinstalling...
  echo [INFO] This takes 1-3 minutes...
  rmdir /s /q node_modules 2>nul
  del /f /q package-lock.json 2>nul
  call npm install
  if errorlevel 1 ( pause & exit /1 )
  echo [INFO] Done reinstalling.
) else (
  echo [INFO] better-sqlite3 present.
)

echo [INFO] Running tests...
echo ========================================================
call npm test

echo ========================================================
echo [INFO] Tests finished. Press any key to exit...
pause >nul
