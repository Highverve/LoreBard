@echo off
setlocal
title LoreBard (desktop)
rem Opens LoreBard in its own window (the desktop app, built from this folder), not a browser.
rem Same data as launch.bat: %APPDATA%\com.lorebard.app
rem The chat model and ComfyUI are set in tools\start-services.bat.
rem The first run compiles the app, which takes a few minutes; later runs take seconds.

cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed or not on PATH. Get it from https://nodejs.org/
  pause
  exit /b 1
)
where cargo >nul 2>nul
if errorlevel 1 (
  echo Rust is not installed or not on PATH. Get it from https://rustup.rs/
  echo Or use launch.bat to open LoreBard in your browser.
  pause
  exit /b 1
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

rem launch.bat's dev server already running? The window uses it; otherwise it starts its own.
curl.exe -s -o nul "http://localhost:1420" >nul 2>nul
if not errorlevel 1 (
  echo Using the LoreBard dev server that's already running.
  call npx tauri dev --config src-tauri\tauri.attach.conf.json
) else (
  call npx tauri dev
)
if errorlevel 1 pause
endlocal
exit /b 0
