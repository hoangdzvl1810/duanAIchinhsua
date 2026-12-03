@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

title Logistics Ops - Giao Dien React Enterprise TMS
cd /d "%~dp0"

echo ======================================================================
echo      HE THONG LOGISTICS OPS (REACT FRONTEND) - KHOI DONG GIAO DIEN
echo ======================================================================
echo.

:: 1. Kiem tra Node.js
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [LOI] Khong tim thay Node.js trong he thong!
    echo Vui long cai dat Node.js tu https://nodejs.org
    echo.
    pause
    exit /b 1
)

:: 2. Xac dinh cong PORT (Mac dinh 3000 hoac doc tu .env)
set PORT=3000
if exist ".env" (
    for /f "usebackq tokens=1,2 delims==" %%A in (".env") do (
        if /i "%%A"=="PORT" set PORT=%%B
    )
)

echo [*] Cong hien thi giao dien: %PORT%
echo [*] Dang kiem tra xung dot cong %PORT%...

:: 3. Kiem tra va giai phong cong neu dang bi chiem dung boi server cu
set FOUND_PID=0
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /R /C:":%PORT% "') do (
    set TARGET_PID=%%P
    if defined TARGET_PID (
        if not "!TARGET_PID!"=="0" (
            set FOUND_PID=1
            echo [CANH BAO] Phat hien tien trinh cu PID !TARGET_PID! dang chiem cong %PORT%!
            echo [*] Dang dung tien trinh cu PID !TARGET_PID!...
            taskkill /F /PID !TARGET_PID! >nul 2>&1
        )
    )
)

if not "%FOUND_PID%"=="0" (
    timeout /t 1 /nobreak >nul
)

:: 4. Kiem tra thu vien frontend
if not exist "frontend\node_modules" (
    echo [*] Dang cai dat thu vien cho giao dien React...
    call npm --prefix frontend install
)

echo.
echo ======================================================================
echo                 THONG TIN DANG NHAP TRAI NGHIEM GIAO DIEN
echo ======================================================================
echo   Dia chi truy cap : http://localhost:%PORT%
echo   Dang nhap noi bo : http://localhost:%PORT%/login
echo   Mat khau mau     : Ten@12345 (sal, dsp, whs, fin, mgr, adm, dual)
echo ======================================================================
echo.
echo [*] Dang mo trinh duyet toi http://localhost:%PORT% ...
start http://localhost:%PORT%

echo [*] May chu giao dien React Vite dang chay tren cong %PORT%. Nhan Ctrl + C de dung.
echo.

call npm --prefix frontend run dev -- --port %PORT%

echo.
echo [*] May chu da dung.
pause
