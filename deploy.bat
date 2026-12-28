@echo off
setlocal
chcp 65001 >nul
title Sound AI - Deploy to Google Cloud Run
cd /d "%~dp0"

where gcloud >nul 2>nul
if errorlevel 1 goto no_gcloud
where node >nul 2>nul
if errorlevel 1 goto no_node

rem ---------- 1. Collect all input up front (first time only) ----------
if exist "deploy.cfg" goto load_cfg
echo First deploy setup.
set /p "PROJECT=Google Cloud project ID: "
if not defined PROJECT goto bad_input
set "REGION=europe-west1"
set "REGION_IN="
set /p "REGION_IN=Region (press Enter for europe-west1): "
if defined REGION_IN set "REGION=%REGION_IN%"
for /f %%s in ('node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"') do set "SECRET=%%s"
> deploy.cfg echo PROJECT=%PROJECT%
>> deploy.cfg echo REGION=%REGION%
>> deploy.cfg echo SECRET=%SECRET%
>> deploy.cfg echo FIRST=1

:load_cfg
for /f "usebackq tokens=1,* delims==" %%a in ("deploy.cfg") do set "%%a=%%b"
set "SA_PW="
if not "%FIRST%"=="1" goto have_input
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "$p = Read-Host 'Choose the CLOUD admin password (min 8 characters)' -AsSecureString; [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($p))"`) do set "SA_PW=%%p"

:have_input
echo.
echo Please wait... (the first deploy takes about 5 minutes)
echo. > deploy.log

rem ---------- 2. Sign in (opens the browser only if needed) ----------
set "ACC="
for /f "delims=" %%a in ('gcloud auth list --filter^=status:ACTIVE --format^="value(account)" 2^>nul') do set "ACC=%%a"
if defined ACC goto signed_in
call gcloud auth login --quiet
if errorlevel 1 goto fail_auth
:signed_in
call gcloud config set project %PROJECT% --quiet >>deploy.log 2>&1
if errorlevel 1 goto fail_project

rem ---------- 3. Enable services (skipped automatically when already on) ----------
call gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com firestore.googleapis.com --quiet >>deploy.log 2>&1
if errorlevel 1 goto fail_services

rem ---------- 4. Firestore database for the settings (only once) ----------
call gcloud firestore databases describe --database="(default)" >nul 2>&1
if not errorlevel 1 goto have_db
call gcloud firestore databases create --location=%REGION% --quiet >>deploy.log 2>&1
if errorlevel 1 goto fail_db
:have_db

rem ---------- 5. Build and deploy ----------
set "SA_SECRET=%SECRET%"
call node scripts\cloud-env.mjs
if errorlevel 1 goto fail_env
set "SA_PW="
call gcloud run deploy soundai --source . --region %REGION% --allow-unauthenticated --max-instances 1 --memory 512Mi --env-vars-file cloud-env.yaml --quiet >>deploy.log 2>&1
set "RC=%errorlevel%"
del cloud-env.yaml >nul 2>nul
if not "%RC%"=="0" goto fail_deploy

rem After the first start the password is stored hashed in Firestore: remove the plain copy.
if not "%FIRST%"=="1" goto get_url
call gcloud run services update soundai --region %REGION% --remove-env-vars ADMIN_PASSWORD --quiet >>deploy.log 2>&1
> deploy.cfg echo PROJECT=%PROJECT%
>> deploy.cfg echo REGION=%REGION%
>> deploy.cfg echo SECRET=%SECRET%
>> deploy.cfg echo FIRST=0

:get_url
set "URL="
for /f "delims=" %%u in ('gcloud run services describe soundai --region %REGION% --format^="value(status.url)" 2^>nul') do set "URL=%%u"
del deploy.log >nul 2>nul
echo.
echo ==================================================
echo  Sound AI is online:
echo  %URL%
echo ==================================================
echo Next: open the link, click the lock, sign in, add your Gemini key,
echo and in "Links" paste this address as the site address.
start "" "%URL%"
powershell -NoProfile -Command "[console]::beep(880,180); [console]::beep(1175,220)"
pause
exit /b 0

:no_gcloud
echo [ERROR] Google Cloud CLI is not installed.
echo Install it from https://cloud.google.com/sdk/docs/install , then run deploy.bat again.
pause
exit /b 1
:no_node
echo [ERROR] Node.js is not installed. Install the LTS version from https://nodejs.org
pause
exit /b 1
:bad_input
echo [ERROR] A project ID is required.
pause
exit /b 1
:fail_auth
echo [ERROR] Sign-in to Google Cloud failed.
pause
exit /b 1
:fail_project
echo [ERROR] Project "%PROJECT%" was not found or you have no access. Check the ID in Google Cloud Console.
echo To change it, delete deploy.cfg and run again.
pause
exit /b 1
:fail_services
echo [ERROR] Could not enable the required services. Usually billing is not enabled on the project.
echo See deploy.log for details.
pause
exit /b 1
:fail_db
echo [ERROR] Could not create the Firestore database. See deploy.log
pause
exit /b 1
:fail_env
echo [ERROR] Could not prepare the deploy settings.
pause
exit /b 1
:fail_deploy
echo [ERROR] Deploy failed. See deploy.log (the last lines show the reason).
pause
exit /b 1
