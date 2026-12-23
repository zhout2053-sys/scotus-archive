@echo off
cd /d "%~dp0"
set WRANGLER_HIDE_BANNER=true
echo ============================================================
echo   SCOTUS Archive - Cloudflare Workers Deploy (171 files)
echo ============================================================
echo.
echo [Step 1/2] Opening browser for Cloudflare OAuth login...
echo Please click "Allow" in the opened browser tab.
echo.
call ".\node_modules\.bin\wrangler.cmd" login
if errorlevel 1 (
  echo.
  echo [ERROR] Login failed or timed out. If a proxy/VPN is enabled,
  echo please make sure localhost is bypassed and try again.
  pause
  exit /b 1
)
echo.
echo [Step 2/2] Uploading all 171 files from dist/ to Cloudflare...
echo.
call ".\node_modules\.bin\wrangler.cmd" deploy
echo.
echo Done! Press any key to close this window.
pause