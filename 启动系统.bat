@echo off
chcp 65001 >nul
title ERPPlus 企业管理系统

echo.
echo  ████████╗██████╗ ██████╗     ██████╗ ██╗     ██╗   ██╗███████╗
echo  ██╔════╝██╔══██╗██╔══██╗    ██╔══██╗██║     ██║   ██║██╔════╝
echo  █████╗  ██████╔╝██████╔╝    ██████╔╝██║     ██║   ██║███████╗
echo  ██╔══╝  ██╔══██╗██╔═══╝     ██╔═══╝ ██║     ██║   ██║╚════██║
echo  ███████╗██║  ██║██║         ██║     ███████╗╚██████╔╝███████║
echo  ╚══════╝╚═╝  ╚═╝╚═╝         ╚═╝     ╚═════╝ ╚═════╝ ╚══════╝
echo.
echo  企业资源规划管理系统 v1.0
echo  ============================================
echo.

REM ---- 使用系统 PATH 中的 Node.js，不写死任何机器专属路径 ----
where node >nul 2>nul
if errorlevel 1 (
  REM 回退：探测 ~/.workbuddy 下的便携版 Node
  for /d %%d in ("%USERPROFILE%\.workbuddy\binaries\node\versions\*") do (
    for /d %%n in ("%%d\node-v*-win-x64") do (
      if exist "%%n\node.exe" set "PATH=%%n;%PATH%"
    )
  )
)
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] 未检测到 Node.js。
  echo         请安装 Node.js 20 LTS: https://nodejs.org/
  echo         安装后重新打开本窗口再运行。
  echo.
  pause
  exit /b 1
)

echo [INFO] Node 版本:
node -v
echo.

REM better-sqlite3 是原生模块，Node 主版本变化后必须重编译，否则报 ABI 不匹配
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODE_MAJOR=%%v
if not "%NODE_MAJOR%"=="20" (
  echo [WARN] 当前为 Node %NODE_MAJOR%.x，项目按 Node 20 验证。
  echo        若 better-sqlite3 报 NODE_MODULE_VERSION 错误，请执行:
  echo          cd server ^&^& npm rebuild better-sqlite3
  echo.
)

REM ---- 检查 .env 配置 ----
if not exist "%~dp0server\.env" (
  echo [WARN] server\.env 不存在，正在从示例创建...
  copy "%~dp0server\.env.example" "%~dp0server\.env" >nul
  echo        请编辑 server\.env，把 JWT_SECRET 改成至少 32 位的随机串，
  echo        否则服务会因安全校验拒绝启动。
  echo        生成命令: node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
  echo.
)

echo [1/2] 启动后端服务 (端口 3001)...
start "ERPPlus-后端" cmd /k "cd /d %~dp0server && node src/index.js"

timeout /t 3 /nobreak >nul

echo [2/2] 启动前端服务 (端口 5173)...
start "ERPPlus-前端" cmd /k "cd /d %~dp0client && npm run dev"

timeout /t 4 /nobreak >nul

echo.
echo  系统启动完成！
echo.
echo  访问地址: http://localhost:5173
echo  API 文档: http://localhost:3001/api-docs
echo  管理员账号: admin
echo  默认密码: Admin@123
echo.
echo  按任意键打开浏览器...
pause >nul
start http://localhost:5173
