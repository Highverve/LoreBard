@echo off
setlocal
title LoreBard
rem Starts LoreBard's dev server and opens it in your browser.
rem Run it from anywhere: it works from the folder it lives in.

cd /d "%~dp0"
set "URL=http://localhost:1420"

rem The chat model LM Studio loads (its identifier from "lms ls"), and how.
set "MODEL=mistral-small-cydonia-24b"
set "CONTEXT=16384"

rem ComfyUI (for pictures). Leave COMFY empty, or point it at a folder that doesn't exist, to skip it.
set "COMFY=%USERPROFILE%\Applications\AI\Software\ComfyUI\ComfyUI_windows_portable"
set "COMFY_URL=http://127.0.0.1:8188"

where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed or not on PATH. Get it from https://nodejs.org/
  pause
  exit /b 1
)

rem LoreBard already running? Make sure the model is up, then just open it.
curl.exe -s -o nul "%URL%" >nul 2>nul
if not errorlevel 1 (
  call :lmstudio
  call :comfyui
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

call :lmstudio
call :comfyui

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

rem ---------------------------------------------------------------------------
rem LM Studio: (re)start its server with CORS on, so the browser can reach it,
rem and load the chat model unless it's already loaded.
rem ---------------------------------------------------------------------------
:lmstudio
set "LMS=%USERPROFILE%\.lmstudio\bin\lms.exe"
if not exist "%LMS%" set "LMS=%LOCALAPPDATA%\Programs\LM Studio\resources\app\.webpack\lms.exe"
if not exist "%LMS%" (
  echo LM Studio's command-line tool wasn't found. Start LM Studio's server yourself, with CORS enabled.
  exit /b 0
)
echo Starting LM Studio's server with CORS enabled...
rem A server started earlier without CORS has to be restarted to turn it on. Loaded models stay loaded.
"%LMS%" server stop >nul 2>nul
"%LMS%" server start --cors >nul 2>nul
"%LMS%" ps 2>nul | findstr /i /c:"%MODEL%" >nul
if not errorlevel 1 (
  echo %MODEL% is already loaded.
  exit /b 0
)
echo Loading %MODEL% (full GPU, %CONTEXT% context^)... this takes a few seconds.
"%LMS%" load "%MODEL%" --gpu max -c %CONTEXT% --parallel 1 -y
if errorlevel 1 echo Couldn't load %MODEL%. Check the name with "lms ls", or load a model in LM Studio yourself.
exit /b 0

rem ---------------------------------------------------------------------------
rem ComfyUI: start it in its own minimized window unless it's already running.
rem CORS is opened so the browser version of LoreBard can reach it.
rem ---------------------------------------------------------------------------
:comfyui
if "%COMFY%"=="" exit /b 0
if not exist "%COMFY%\python_embeded\python.exe" exit /b 0
rem LoreBard's helper (tools\comfyui): lets LoreBard restart ComfyUI so it gives back all its video memory.
xcopy /e /i /y /q "%~dp0tools\comfyui\lorebard_helper" "%COMFY%\ComfyUI\custom_nodes\lorebard_helper" >nul
curl.exe -s -o nul "%COMFY_URL%/system_stats" >nul 2>nul
if not errorlevel 1 (
  echo ComfyUI is already running.
  exit /b 0
)
echo Starting ComfyUI in its own window...
start "ComfyUI" /min /d "%COMFY%" cmd /k python_embeded\python.exe -s ComfyUI\main.py --windows-standalone-build --listen 127.0.0.1 --port 8188 --enable-cors-header "*" --disable-auto-launch
exit /b 0
