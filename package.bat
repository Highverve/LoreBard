@echo off
setlocal
title Package LoreBard
rem Builds LoreBard into one .exe (everything built in, the default ambience sounds too):
rem   release\LoreBard-<version>.exe
rem Attach that to a GitHub release. It needs Windows 10/11 (WebView2, which they include).
rem The version comes from src-tauri\tauri.conf.json; change it there (and in package.json) before a release.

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
  pause
  exit /b 1
)
if not exist "node_modules\" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 goto failed
)

for /f "delims=" %%v in ('node -p "require('./src-tauri/tauri.conf.json').version"') do set "VERSION=%%v"
echo Building LoreBard %VERSION% (a few minutes)...
call npx tauri build --no-bundle
if errorlevel 1 goto failed

if not exist "release\" mkdir release
copy /y "src-tauri\target\release\lorebard.exe" "release\LoreBard-%VERSION%.exe" >nul
if errorlevel 1 goto failed
echo.
echo Done: release\LoreBard-%VERSION%.exe
echo To publish it:  gh release create v%VERSION% "release\LoreBard-%VERSION%.exe" --title "LoreBard %VERSION%" --notes-file CHANGELOG.md
pause
endlocal
exit /b 0

:failed
echo Packaging failed; see above.
pause
exit /b 1
