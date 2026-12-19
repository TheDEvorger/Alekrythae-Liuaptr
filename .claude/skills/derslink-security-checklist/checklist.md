# Ayrıntılı kontrol listesi

## Kimlik doğrulama ve oturum
- [ ] Öğretmen şifresi scrypt ile hash'li (`TEACHER_PASSWORD_HASH`); üretimde düz şifre reddediliyor.
- [ ] Giriş: 5 dakikada 8 deneme sınırı + başarısızlıkta 400–600 ms gecikme.
- [ ] Çerez: `HttpOnly`, `SameSite=Strict`, HTTPS'te `Secure`, süreli (`TEACHER_SESSION_HOURS`).
- [ ] Durum değiştiren tüm `/api/*` istekleri izinli `Origin` gerektiriyor (CSRF).
- [ ] Token'lar HMAC-SHA256, `typ` alanı MAC'e dahil (alan ayrımı), sabit zamanlı karşılaştırma, `exp` zorunlu.

## Davet ve bekleme salonu
- [ ] Davet tokenı URL **fragmanında** (sunucuya/loga gitmez) ve sayfa açılınca adres çubuğundan siliniyor.
- [ ] Davet `inviteVersion`'a bağlı: yenileme veya öğrenci çıkarma eski bağlantıları anında geçersiz kılar.
- [ ] Geçerli davet yalnızca bekleme salonuna sokar; derse giriş öğretmenin açık onayıyla.
- [ ] Oda kapasitesi 1 öğretmen + 1 öğrenci; bekleme salonu `LOBBY_CAPACITY` ile sınırlı.

## WebSocket
- [ ] Upgrade öncesi Origin kontrolü (CSWSH), `maxPayload`, 10 sn içinde `hello` zorunlu.
- [ ] Bağlantı başına token bucket; sürekli ihlalde 4029 ile kapatma.
- [ ] Her çerçeve `clientMessageSchema` ile doğrulanıyor; ikili çerçeve reddediliyor.
- [ ] Sinyal yalnızca aynı odadaki **kabul edilmiş** üyeler arasında aktarılıyor.

## İstemci / P2P
- [ ] Karşı taraftan gelen her DataChannel mesajı `peerMessageSchema` + boyut sınırı ile doğrulanıyor.
- [ ] İsimler ve sohbet metninde kontrol/bidi karakterleri temizleniyor (`sanitizeText`).
- [ ] Sohbette HTML yok; yalnızca `http(s)` bağlantıları, `noopener noreferrer nofollow`.
- [ ] Tahta renkleri `#rrggbb` regex'i, koordinatlar sınırlı, nokta/çizgi sayıları sınırlı.
- [ ] Dosya: alıcı onayı zorunlu, boyut sınırı, SHA-256 doğrulaması, `application/octet-stream` blob, dosya adı yol ayıracı temizliği.
- [ ] Kayıt: düğme yalnızca öğretmende; başladığında karşı tarafa bildirim mesajı; dosya yalnızca yerel diske.
- [ ] Güvenlik kodu (SAS) iki ekranda aynı → imzalama sunucusu MITM yapmıyor.

## HTTP başlıkları
- [ ] CSP: `default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`.
- [ ] `Permissions-Policy`: kamera/mikrofon/ekran yalnızca `self`; geri kalan kapalı.
- [ ] `Referrer-Policy: no-referrer`; HTTPS'te HSTS.

## Altyapı
- [ ] TURN: yalnızca geçici HMAC kimlik bilgileri (`use-auth-secret`), özel IP aralıklarına relay yasak, kota.
- [ ] Konteyner: `node` kullanıcısı, `read_only`, `cap_drop: ALL`, `no-new-privileges`.
- [ ] `.env` izinleri 600, depoya girmez (`.gitignore`).
