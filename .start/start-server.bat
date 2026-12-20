@echo off
setlocal EnableExtensions
title ANTIDOTE local server

rem Serve the repo root (parent of this .start folder) on 8777.
cd /d "%~dp0.."
if not exist "index.html" (
  echo Could not find index.html in "%CD%"
  echo Run this file from the antidote repo, inside the .start folder.
  pause
  exit /b 1
)

set "PORT=8777"
set "URL=http://127.0.0.1:%PORT%/"

where py >nul 2>&1
if %ERRORLEVEL%==0 (
  set "PY=py -3"
  goto :found
)
where python >nul 2>&1
if %ERRORLEVEL%==0 (
  set "PY=python"
  goto :found
)
where python3 >nul 2>&1
if %ERRORLEVEL%==0 (
  set "PY=python3"
  goto :found
)

echo Python 3 was not found on PATH.
echo Install Python 3 from https://www.python.org/downloads/ and try again.
pause
exit /b 1

:found
echo Starting ANTIDOTE at %URL%
echo Serving "%CD%" with %PY%
echo Close this window to stop the server.
echo.

start "" "%URL%"
%PY% -m http.server %PORT% --bind 127.0.0.1
if errorlevel 1 (
  echo.
  echo Server failed. Port %PORT% may already be in use.
  pause
  exit /b 1
)
