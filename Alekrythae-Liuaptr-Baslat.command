#!/usr/bin/env bash
# Alekrythae-Liuaptr — ücretsiz yayın modunu başlatır (macOS: çift tıklayın · Linux: ./Alekrythae-Liuaptr-Baslat.command)
cd "$(dirname "$0")" || exit 1

pause_exit() { read -r -p "Kapatmak için Enter'a basın…" _; exit "${1:-1}"; }

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js bulunamadı. https://nodejs.org adresinden \"LTS\" sürümünü kurun, sonra tekrar çalıştırın."
  pause_exit 1
fi
if ! node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=12)?0:1)"; then
  echo "Node.js sürümünüz eski. https://nodejs.org adresinden güncel \"LTS\" sürümünü kurun."
  pause_exit 1
fi
if [ ! -d node_modules ]; then
  echo "İlk kurulum yapılıyor, birkaç dakika sürebilir…"
  npm ci --no-audit --no-fund || pause_exit 1
fi
npm run ucretsiz -- --new-address
