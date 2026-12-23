@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动 SCOTUS Archive 本地预览服务 (http://127.0.0.1:4173/) ...
echo 保持此窗口开启即可持续访问，关闭窗口则停止服务。
echo.
start "" "http://127.0.0.1:4173/"
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
pause
