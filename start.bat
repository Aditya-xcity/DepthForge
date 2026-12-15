@echo off
REM Double-click launcher. Pass "demo" to run without model weights:  start.bat demo
set MODE=%1
if "%MODE%"=="" set MODE=cpu
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start.ps1" -Mode %MODE%
