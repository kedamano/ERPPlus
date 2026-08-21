@echo off
chcp 65001 >nul
title ERPPlus Client Test Runner (Node 20)

echo.
echo  =========================================
echo    ERPPlus Client Test Runner (Node 20)
echo  =========================================
echo.

REM Force Node 20.18.0 (same as server startup)
set NODE_PATH=C:\Users\lcl13\.workbuddy\binaries\node\versions\20.18.0.installing.5052.__extract_temp__\node-v20.18.0-win-x64
set PATH=%NODE_PATH%;%PATH%

echo [INFO] Using Node version:
node -v
echo.

cd /d E:\ERPPlus\client

REM Check if node_modules exists
if not exist "node_modules\vitest" (
  echo [WARN] Test dependencies missing, installing...
  echo [INFO] This may take 1-3 minutes...
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo [ERROR] npm install failed. Check network and retry.
    pause
    exit /1
  )
  echo.
  echo [INFO] Dependencies installed.
) else (
  echo [INFO] Test dependencies present.
)

echo.
echo [INFO] Running tests...
echo ========================================================
echo.

call npx vitest run

echo.
echo ========================================================
echo [INFO] Tests finished. Press any key to exit...
pause >nul
