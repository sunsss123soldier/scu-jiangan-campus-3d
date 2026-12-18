@echo off
chcp 65001 >nul
cd /d "%~dp0"

curl -s -o nul --max-time 2 http://127.0.0.1:5173/
if %errorlevel%==0 (
  echo 服务已在运行，正在打开浏览器...
  start "" "http://127.0.0.1:5173/"
  exit /b 0
)

where node >nul 2>nul
if errorlevel 1 if exist "D:\node.exe" set "PATH=D:\;%PATH%"
where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js，请先安装 Node.js 后重试。
  pause
  exit /b 1
)

if not exist node_modules (
  echo 首次运行，正在安装依赖，请稍候...
  call npm install
)

echo 正在启动本地服务...
start "JiangAn Campus" cmd /k "npm run dev"
timeout /t 5 /nobreak >nul
start "" "http://127.0.0.1:5173/"
exit /b 0
