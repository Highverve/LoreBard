@echo off
setlocal
title LoreBard
rem Starts LoreBard's dev server and opens it in your browser.
rem (launch-desktop.bat opens it in its own window instead; both use the same data.)
rem The chat model and ComfyUI are set in tools\start-services.bat.
rem Run it from anywhere: it works from the folder it lives in.

cd /d "%~dp0"
set "URL=http://localhost:1420"

where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed or not on PATH. Get it from https://nodejs.org/
  pause
  exit /b 1
)

rem LoreBard already running? Make sure the model is up, then just open it.
curl.exe -s -o nul "%URL%" >nul 2>nul
if not errorlevel 1 (
  call tools\start-services.bat
  goto open
)

if not exist "node_modules\" (
  echo Installing dependencies, first run only...
  call npm install
  if errorlevel 1 (
    echo npm install failed.
    pause
    exit /b 1
  )
)

call tools\start-services.bat

echo Starting the LoreBard dev server in its own window...
start "LoreBard dev server" cmd /k npm run dev

echo Waiting for %URL% ...
set /a TRIES=0
:wait
timeout /t 1 /nobreak >nul
curl.exe -s -o nul "%URL%" >nul 2>nul
if not errorlevel 1 goto open
set /a TRIES+=1
if %TRIES% lss 60 goto wait
echo The dev server didn't answer within a minute. Check the "LoreBard dev server" window for errors.
pause
exit /b 1

:open
echo Opening %URL%
start "" "%URL%"
endlocal
exit /b 0
