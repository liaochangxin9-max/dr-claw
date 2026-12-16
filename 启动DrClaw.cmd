@echo off
rem Start Dr. Claw (transport-adapt) from source and open it in the browser.
rem Double-click this file. Close this window to stop Dr. Claw.
chcp 65001 >nul
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
  echo 没有找到 Node.js / npm，请先安装 Node.js 20 或更新版本。
  pause
  exit /b 1
)

if not exist node_modules (
  echo 首次运行，正在安装依赖，可能需要几分钟……
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo 依赖安装失败，请把上面的报错发给 Claude。
    pause
    exit /b 1
  )
)

rem Link the user's own skills into ~/.dr-claw/skills (existing links are kept).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\link-user-skills.ps1"

echo 正在启动 Dr. Claw，浏览器会自动打开 http://localhost:5173 。关闭本窗口即可停止。
start "" cmd /c "timeout /t 10 >nul & start http://localhost:5173"
call npm run dev
pause
