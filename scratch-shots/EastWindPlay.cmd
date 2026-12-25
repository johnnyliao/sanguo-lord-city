@echo off
cd /d "%~dp0"
python -B -X utf8 qa-mcp.py eastwind-play.py
if errorlevel 1 pause
