@echo off
setlocal
chcp 65001 >nul
title Sound AI
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed. Install the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)

rem ---- 1. First run: collect the admin password (hidden), create .env ----
if not exist ".env" (
  echo First run setup.
  for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "$p = Read-Host 'Choose an admin password (min 8 characters)' -AsSecureString; [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($p))"`) do set "SA_PW=%%p"
  call node scripts\setup-env.mjs
  if errorlevel 1 (
    set "SA_PW="
    echo [ERROR] Setup failed. Run start.bat again.
    pause
    exit /b 1
  )
  set "SA_PW="
)

echo Please wait...

rem ---- 2. Install packages (only when missing or package.json changed) ----
set "NEED_INSTALL="
if not exist "node_modules" set "NEED_INSTALL=1"
if exist "node_modules" if not exist "node_modules\.sa-installed" set "NEED_INSTALL=1"
if exist "node_modules\.sa-installed" (
  for /f %%r in ('powershell -NoProfile -Command "if ((Get-Item package.json).LastWriteTime -gt (Get-Item node_modules\.sa-installed).LastWriteTime) {1} else {0}"') do if "%%r"=="1" set "NEED_INSTALL=1"
)
if defined NEED_INSTALL (
  call npm install --no-audit --no-fund --loglevel=error >install.log 2>&1
  if errorlevel 1 (
    echo [ERROR] npm install failed. See install.log
    pause
    exit /b 1
  )
  echo ok> "node_modules\.sa-installed"
  del install.log >nul 2>nul
)

rem ---- 3. Build the interface (only when the code changed) ----
call node scripts\needs-build.mjs
if errorlevel 1 (
  call npm run build --silent >build.log 2>&1
  if errorlevel 1 (
    echo [ERROR] Build failed. See build.log
    pause
    exit /b 1
  )
  del build.log >nul 2>nul
)

rem ---- 4. Start the server and open the browser ----
set "PORT=3000"
for /f "tokens=2 delims==" %%a in ('findstr /b "PORT=" .env') do set "PORT=%%a"
start "" /min powershell -NoProfile -Command "Start-Sleep 3; Start-Process 'http://localhost:%PORT%'; [console]::beep(880,180); [console]::beep(1175,220)"
echo.
echo Sound AI is running: http://localhost:%PORT%
echo Close this window to stop the server.
echo.
call npm start --silent
if errorlevel 1 (
  echo [ERROR] The server stopped with an error. See the messages above.
  pause
)
endlocal
