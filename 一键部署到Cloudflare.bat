@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================================
echo   SCOTUS Archive -> Cloudflare Workers 静态站点一键部署
echo   (绕过网页端 15 MB 上传限制，支持全量 171 文件 / 52 MB)
echo ============================================================
echo.
echo 第 1 步：打开浏览器授权登录 Cloudflare（如已登录会自动跳过或确认一次）...
call ".\node_modules\.bin\wrangler.cmd" login
if errorlevel 1 (
  echo 登录未完成，请重试。
  pause
  exit /b 1
)
echo.
echo 第 2 步：开始上传 dist/ 全量 171 个文件与 PDF（增量哈希校验）...
call ".\node_modules\.bin\wrangler.cmd" deploy
echo.
echo 部署完成！请查看上方输出的访问网址（*.workers.dev），
echo 如需国内免翻墙访问，请在 Cloudflare 控制台的 Domains 页面绑定您的自有域名。
pause
