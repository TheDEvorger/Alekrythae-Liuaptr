@echo off
setlocal
chcp 65001 >nul
title Ekran Paylasimi ve Uzak Erisim Denetimi
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js bulunamadi. Once uygulamanin kurulumunu tamamlayin.
  pause
  exit /b 2
)
if not exist node_modules\tsx (
  echo Gerekli dosyalar eksik. Once uygulamanin kurulumunu tamamlayin.
  pause
  exit /b 2
)
node --import tsx scripts/screen-monitor.ts %*
if errorlevel 1 (
  echo Denetleyici tamamlanamadi. Sonuc guvenli veya temiz kabul edilmemelidir.
  pause
  exit /b 1
)
