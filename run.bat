@echo off
cd /d %~dp0
if not exist .venv py -m venv .venv
call .venv\Scripts\activate.bat
py -m pip install --upgrade pip
py -m pip install -r requirements.txt
if not exist .env copy .env.example .env
 echo.
 echo Edit .env and change APP_PASSWORD and SESSION_SECRET before opening a Cloudflare tunnel.
 echo.
py -m uvicorn server:app --host 0.0.0.0 --port 8000
pause
