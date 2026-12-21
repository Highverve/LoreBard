@echo off
rem Starts what LoreBard talks to: LM Studio's server (with CORS, so the browser can reach it)
rem with the chat model loaded, and ComfyUI for pictures. Used by launch.bat and
rem launch-desktop.bat; LoreBard itself also starts these when it finds them down.

rem The chat model LM Studio loads (its identifier from "lms ls"), and how.
set "MODEL=mistral-small-cydonia-24b"
set "CONTEXT=16384"
rem Requests it serves at once: LoreBard writes up to 4 things at a time.
set "PARALLEL=4"

rem ComfyUI (for pictures). Leave COMFY empty, or point it at a folder that doesn't exist, to skip it.
set "COMFY=%USERPROFILE%\Applications\AI\Software\ComfyUI\ComfyUI_windows_portable"
set "COMFY_URL=http://127.0.0.1:8188"

call :lmstudio
call :comfyui
exit /b 0

rem ---------------------------------------------------------------------------
rem LM Studio: (re)start its server with CORS on, and load the chat model unless it's loaded.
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
echo Loading %MODEL% (full GPU, %CONTEXT% context, %PARALLEL% at once^)... this takes a few seconds.
"%LMS%" load "%MODEL%" --gpu max -c %CONTEXT% --parallel %PARALLEL% -y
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
xcopy /e /i /y /q "%~dp0comfyui\lorebard_helper" "%COMFY%\ComfyUI\custom_nodes\lorebard_helper" >nul
curl.exe -s -o nul "%COMFY_URL%/system_stats" >nul 2>nul
if not errorlevel 1 (
  echo ComfyUI is already running.
  exit /b 0
)
echo Starting ComfyUI in its own window...
start "ComfyUI" /min /d "%COMFY%" cmd /k python_embeded\python.exe -s ComfyUI\main.py --windows-standalone-build --listen 127.0.0.1 --port 8188 --enable-cors-header "*" --disable-auto-launch
exit /b 0
