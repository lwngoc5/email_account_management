@echo off
title Website Quan ly Tai khoan Email
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Chua cai Node.js. Hay tai ban LTS tai nodejs.org, cai xong thi chay lai tep nay.
  start "" https://nodejs.org
  pause
  exit /b 1
)
if not exist "frontend\dist\index.html" (
  echo [1/3] Dang cai thu vien giao dien - lan dau mat vai phut...
  cd frontend
  call npm ci --no-audit --no-fund
  if errorlevel 1 goto loi
  echo [2/3] Dang build giao dien...
  call npm run build
  if errorlevel 1 goto loi
  cd ..
)
if not exist "backend\node_modules" (
  echo [3/3] Dang cai thu vien may chu...
  cd backend
  call npm ci --no-audit --no-fund
  if errorlevel 1 goto loi
  cd ..
)
rem Chon cong trong: 8080, neu bi chuong trinh khac chiem thi thu 8090, 3000
set PORT=8080
netstat -ano | findstr /R /C:":8080 .*LISTENING" >nul && set PORT=8090
if "%PORT%"=="8090" netstat -ano | findstr /R /C:":8090 .*LISTENING" >nul && set PORT=3000
echo.
echo ============================================================
echo  Web dang chay tai: http://localhost:%PORT%
echo  Dang nhap: canbo@daihocyhanoi.edu.vn  /  Passw0rd!
echo  Tep mau de thu: samples\M01_mau.xlsx
echo  Tat web: dong cua so nay (hoac bam Ctrl+C)
echo ============================================================
start "" cmd /c "timeout /t 5 >nul & start http://localhost:%PORT%"
cd backend
call npm run dev:memory
pause
exit /b 0
:loi
echo.
echo Co loi xay ra. Chup man hinh cua so nay gui lai de duoc ho tro.
pause
exit /b 1
