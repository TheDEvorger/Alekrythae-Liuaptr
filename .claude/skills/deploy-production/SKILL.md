---
name: deploy-production
description: Alekrythae-Liuaptr'i yayına alma — ücretsiz mod (öğretmenin bilgisayarı + Cloudflare hızlı tünel) veya kendi sunucu (VPS, alan adı, otomatik HTTPS, TURN); güncelleme ve doğrulama adımları. "yayına al", "ücretsiz", "sunucuya kur", "deploy", "HTTPS", "TURN kur", "WhatsApp'tan davet" isteklerinde kullan.
---

# Yayına alma

## Seçenek 1 — Ücretsiz mod (sunucu/alan adı/hesap yok)
```bash
npm ci && npm run ucretsiz          # Windows: Alekrythae-Liuaptr-Baslat.bat · macOS: Alekrythae-Liuaptr-Baslat.command
```
- `scripts/share.ts`: `.env` yoksa oluşturur (ad sorar, şifreyi bir kez gösterir), kaynak dist'ten yeniyse derler,
  `cloudflared`'i bulur/indirir (`.cache/cloudflared`), tüneli açar, sunucuyu `127.0.0.1` + `PUBLIC_ORIGIN=<tünel>`
  + `TRUST_PROXY_HOPS=1` ile başlatır, internetten erişimi doğrulayınca tarayıcıyı açar.
- Sunucu logu: `.cache/derslink-sunucu.log`. Şifre sıfırlama: `npm run ucretsiz -- --sifre-yenile`.
- Kısıtlı ağlar için ücretsiz TURN: `.env` → `CLOUDFLARE_TURN_KEY_ID` + `CLOUDFLARE_TURN_API_TOKEN`.
- Test: `CLOUDFLARED_BIN=<sahte betik>` ile tünel taklit edilebilir (bkz. `scripts/test/tunnel.test.ts` içindeki gerçek çıktı örnekleri).
- Sınırlar: adres her açılışta değişir, hızlı tünelin çalışma garantisi yok, bilgisayar ders boyunca açık olmalı.

## Seçenek 2 — Kendi sunucu (tek VPS, Docker Compose)

## Gereksinimler
- 1 vCPU / 1 GB RAM yeterli (medya P2P; TURN yalnızca gerektiğinde aktarır).
- Alan adı (ör. `ders.ornek.com`) → A kaydı sunucu IP'sine.
- Güvenlik duvarı: `80/tcp`, `443/tcp`, `443/udp`, `3478/tcp`, `3478/udp`, `49160-49260/udp`.

## Adımlar
```bash
git clone <repo> derslink && cd derslink
npm ci && npm run setup -- --origin https://ders.ornek.com      # şifre BİR KEZ yazdırılır
cat >> .env <<EOT
DOMAIN=ders.ornek.com
PUBLIC_IP=$(curl -s https://api.ipify.org)
EOT
docker compose up -d --build
# Docker Hub limitine takılırsan:
# docker compose build --build-arg NODE_IMAGE=public.ecr.aws/docker/library/node:22-alpine && docker compose up -d
```

## Doğrulama
1. `curl -s https://ders.ornek.com/api/health` → `{"ok":true,...}`
2. Tarayıcıda giriş → ders oluştur → davet bağlantısını **mobil veriyle** bağlı telefonda aç (farklı ağ = gerçek test).
3. Bağlantı kalitesi paneli: "Bağlantı yolu" P2P veya "TURN aktarımı" — ikisi de şifreli.
4. TURN: trickle-ice örnek sayfasında `relay` adayı (bkz. skill `debug-webrtc`).
5. Başlıklar: `curl -sI https://ders.ornek.com | grep -i -E "content-security|strict-transport|permissions"`.

## İşletim
- Loglar: `docker compose logs -f app` (JSON, gizli alanlar redakte).
- Güncelleme: `git pull && docker compose up -d --build` — oda durumu bellekte; ders dışı saatlerde yap.
- Şifre değişimi: `npm run hash-password -- "yeni şifre"` → `.env`'de `TEACHER_PASSWORD_HASH='...'` → `docker compose up -d`.
- Tüm oturumları düşürmek: `TOKEN_SECRET`'ı değiştir (tüm çerez/davet/resume tokenları geçersiz olur).
- IP gizliliği (öğretmen ve öğrenci birbirinin IP'sini görmesin): `.env` → `FORCE_RELAY=true`.
