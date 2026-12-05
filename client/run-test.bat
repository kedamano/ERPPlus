@echo off
chcp 65001 >nul
title ERPPlus Client Test Runner

echo.
echo  =========================================
echo    ERPPlus Client Test Runner
echo  =========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  for /d %%d in ("%USERPROFILE%\.workbuddy\binaries\node\versions\*") do (
    for /d %%n in ("%%d\node-v*-win-x64") do (
      if exist "%%n\node.exe" set "PATH=%%n;%PATH%"
    )
  )
)
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] 未检测到 Node.js，请先安装 Node.js 20 LTS。
  pause
  exit /b 1
)

echo [INFO] Node 版本:
node -v
echo.

cd /d %~dp0

if not exist "node_modules\vitest" (
  echo [INFO] 测试依赖缺失，开始安装...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install 失败，请检查网络后重试。
    pause
    exit /b 1
  )
) else (
  echo [INFO] 测试依赖已存在。
)

echo.
echo [INFO] Running tests with coverage...
echo ========================================================
call npm run test:coverage

echo.
echo ========================================================
echo [INFO] Tests finished.
pause >nul
