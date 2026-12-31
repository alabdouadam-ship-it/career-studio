@echo off
setlocal
rem Use the location of this file, even when launched from another directory/drive.
cd /d "%~dp0"
if errorlevel 1 exit /b 1
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\build-and-deploy-cloud-run.ps1" %*
set "deployExitCode=%ERRORLEVEL%"
echo.
if not "%deployExitCode%"=="0" echo ECHEC : voir le message ci-dessus. Le deploiement n'est pas confirme.
pause
exit /b %deployExitCode%
