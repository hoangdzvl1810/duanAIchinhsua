@echo off
setlocal
cd /d "%~dp0"
if not defined PORT set "PORT=3000"
where node >nul 2>&1
if errorlevel 1 (
  echo Cai Node.js truoc khi chay.
  exit /b 1
)
if not exist "frontend\node_modules\.bin\vite.cmd" (
  call npm --prefix frontend ci
  if errorlevel 1 exit /b 1
)
echo React demo, du lieu mau: http://localhost:%PORT%
echo Neu port dang duoc dung, dat PORT khac. Script khong tat tien trinh khac.
call npm --prefix frontend run dev -- --port %PORT% --strictPort
exit /b %errorlevel%
