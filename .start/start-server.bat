@echo off
setlocal EnableExtensions
title ANTIDOTE local server

rem Serve the repo root (parent of this .start folder).
cd /d "%~dp0.."
if not exist "index.html" (
  echo Could not find index.html in "%CD%"
  echo Run this file from the antidote repo, inside the .start folder.
  pause
  exit /b 1
)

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
%PY% "%~dp0start_server.py"
if errorlevel 1 (
  echo.
  echo Server failed.
  pause
  exit /b 1
)
