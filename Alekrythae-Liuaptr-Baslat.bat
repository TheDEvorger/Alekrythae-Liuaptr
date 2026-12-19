@echo off
setlocal
chcp 65001 >nul
title Alekrythae-Liuaptr
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js bulunamadi. Lutfen https://nodejs.org adresinden "LTS" surumunu kurun,
  echo sonra bu dosyaya tekrar cift tiklayin.
  echo.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=12)?0:1)"
if errorlevel 1 (
  echo Node.js surumunuz eski. https://nodejs.org adresinden guncel "LTS" surumunu kurun.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Ilk kurulum yapiliyor, birkac dakika surebilir...
  call npm ci --no-audit --no-fund
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
call npm run ucretsiz -- --new-address
pause
