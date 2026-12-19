---
name: run-derslink
description: DersLink'i yerelde kurma, geliştirme modunda çalıştırma, üretim derlemesi alma ve iki tarayıcılı uçtan uca testi koşma. "çalıştır", "başlat", "dev sunucusu", "e2e", "ekran görüntüsü al" isteklerinde kullan.
---

# DersLink'i çalıştırma

## İlk kurulum
```bash
npm install
npm run setup            # .env üretir: TOKEN_SECRET, scrypt şifre hash'i, TURN_SECRET; şifreyi BİR KEZ yazar
# kendi şifrenle: npm run setup -- --password "en-az-8-karakter" --force
```

## Geliştirme
```bash
npm run dev              # API+WS: http://127.0.0.1:8080  ·  Vite: http://localhost:5173 (proxy'li)
```
- Öğretmen: http://localhost:5173 → şifre → "Yeni ders oluştur" → bağlantı panoya kopyalanır.
- Öğrenci testi: davet bağlantısını **gizli pencerede** veya başka bir tarayıcıda aç.
- Aynı makinede iki sekme aynı kamerayı paylaşabilir; Chrome'da sorun olursa birini kamerasız katıl.
- LAN'daki başka cihazdan test için HTTPS gerekir (getUserMedia yalnızca güvenli bağlamda çalışır) → `deploy-production`.

## Kalite kapısı
```bash
npm run check            # typecheck + eslint + vitest (protokol, sunucu, istemci çekirdeği)
```

## Üretim derlemesi ve uçtan uca test
```bash
npm run build && npm start               # tek port: SPA + API + WS (NODE_ENV=production için .env zorunlu)
npm i --no-save playwright && npx playwright install chromium   # bir kez
npm run e2e                               # 2 Chromium, sahte kamera/mikrofon, 15 adım
```
Çıktılar: `e2e/artifacts/report.json`, `e2e/artifacts/*.png` (her adımın ekran görüntüsü).

## Sık sorunlar
| Belirti | Çözüm |
|---|---|
| `Invalid environment configuration` | `.env` eksik/yanlış → `npm run setup -- --force` |
| Giriş 403 | Tarayıcı origin'i `PUBLIC_ORIGIN`/dev listesinde değil |
| Kamera izni yok | Adres çubuğu kilit simgesi → izinler; macOS'ta Sistem Ayarları → Gizlilik |
