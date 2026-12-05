@echo off
chcp 65001 >nul
title ERPPlus Server Test Runner

echo.
echo  =========================================
echo    ERPPlus Server Test Runner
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

if not exist "node_modules\better-sqlite3\package.json" (
  echo [INFO] 依赖未安装，开始安装...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install 失败，请检查网络后重试。
    pause
    exit /b 1
  )
) else (
  echo [INFO] 依赖已存在。
)

REM better-sqlite3 为原生模块，Node 主版本变化后需重编译以匹配 ABI
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODE_MAJOR=%%v
if not "%NODE_MAJOR%"=="20" (
  echo [INFO] 当前 Node %NODE_MAJOR%.x，重编译 better-sqlite3 以匹配 ABI...
  call npm rebuild better-sqlite3
)

echo.
echo [INFO] Running tests with coverage...
echo ========================================================
call npm test

echo.
echo ========================================================
echo [INFO] Tests finished. Coverage report: server\coverage\lcov-report\index.html
pause >nul
