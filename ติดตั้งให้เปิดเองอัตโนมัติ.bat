@echo off
chcp 65001 >nul
title SysCheck - Install Auto Start
echo.
echo  ============================================
echo   SysCheck - Install as Windows Service
echo   (auto start when Windows boots)
echo  ============================================
echo.
echo  A UAC prompt will appear - please click "Yes"
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-service.ps1"
if errorlevel 1 (
  echo.
  echo  Something went wrong. Press any key to close.
  pause >nul
)
