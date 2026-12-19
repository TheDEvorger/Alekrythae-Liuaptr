# Alekrythae-Liuaptr — Claude Code proje yönergesi

Birebir veya grup (1 öğretmen + en fazla 50 öğrenci) canlı ders platformu: WebRTC P2P ses/görüntü, sınırsız ekran
paylaşımı, ortak tahta + ekran üzerine işaretleme, P2P dosya aktarımı, yerel kayıt.
Uygulama sunucusu kimlik doğrulama + bekleme salonu + sinyal aktarımı yapar. Birebir medya P2P; grup medyası LiveKit SFU üzerinden tarayıcıdan tarayıcıya şifrelenerek aktarılır.

## Komutlar

| Amaç | Komut |
|---|---|
| Kurulum (secrets + şifre) | `npm install && npm run setup` |
| Geliştirme (API :8080 + Vite :5173) | `npm run dev` |
| Ücretsiz yayın (Cloudflare hızlı tünel) | `npm run ucretsiz` (`scripts/share.ts`) |
| Tam kalite kapısı | `npm run check` (typecheck + lint + biçim + test) |
| Biçimlendirme | `npm run format` |
| Birim/entegrasyon testleri | `npm test` |
| Üretim derlemesi | `npm run build` → `npm start` |
| Uçtan uca (2 gerçek tarayıcı) | `npm run build && npm run e2e` |
| Docker | `docker compose up -d --build` |

Bir değişiklik "bitti" sayılmadan önce `npm run check` geçmeli; medya/sinyal akışına dokunduysa `npm run e2e` de.

## Mimari harita

```
packages/protocol      Tek doğruluk kaynağı: zod şemaları, LIMITS, kapanış kodları (sunucu + istemci)
apps/server/src
  config.ts            Ortam değişkenleri (zod), üretimde fail-fast
  security/            tokens (HMAC), password (scrypt), ice (TURN REST), origin, rate-limiter
  rooms/               Room, RoomRegistry  (saf domain, soket bilmez)
  signaling/hub.ts     Bekleme salonu, kabul/ret, grace/resume, SDP/ICE aktarımı (senkron, test edilebilir)
  signaling/gateway.ts WebSocket adaptörü: origin, hello süresi, boyut/oran limiti, doğrulama, heartbeat
  http/                REST: auth, rooms, invite inspect, statik SPA
apps/web/src
  core/                Framework'ten bağımsız uygulama çekirdeği (React import ETMEZ)
    signaling/         Yeniden bağlanan WS istemcisi
    rtc/               PeerSession (perfect negotiation), sdp (Opus), codecs, senderProfiles, safetyCode, stats
    media/             MediaManager (mik/kamera/ekran), audioGraph
    channels/          PeerMessenger (doğrulanmış DataChannel), FileTransfer
    board/             BoardModel, BoardSync, render
    recording/         LessonRecorder
    lesson/            LessonController (orkestratör, tek durum deposu) + types
  ui/                  React: pages, components, hooks, i18n/tr.ts, styles
```

```
scripts/
  share.ts             Ücretsiz mod başlatıcısı: .env, derleme, cloudflared, tünel, sunucu, süreç yönetimi
  lib/                 env-file (.env üretme/düzenleme), tunnel (saf yardımcılar), cloudflared (bul/indir)
  setup.ts             .env + şifre üretimi
```

## Değişmezler (asla bozma)

1. **Ağdan gelen her veri şemadan geçer.** WS çerçeveleri `clientMessageSchema`/`serverMessageSchema`,
   DataChannel mesajları `peerMessageSchema` ile `decodeJson` üzerinden doğrulanır. Karşı tarayıcı da güvenilmezdir.
2. **Limitler tek yerde:** `packages/protocol/src/constants.ts` → `LIMITS`. Sihirli sayı ekleme.
3. **UI, WebRTC nesnelerine dokunmaz.** Bileşenler yalnızca `LessonController` komutlarını çağırır ve
   `useLesson(controller, selector)` ile durumu okur.
4. **Hub senkron ve soketten bağımsızdır.** Tüm sinyal semantiği `SignalingHub` içinde; `gateway.ts` sadece taşıma.
5. **Ders içeriği uçtan uca şifreli kalır.** Uygulama API'sine medya veya şifreleme anahtarı gönderme. Grup SFU'su yalnızca şifreli içeriği yönlendirir.
6. **Gizli bilgiler URL'de/logda olmaz.** Davet tokenı URL fragmanındadır ve adres çubuğundan hemen silinir;
   çerez `HttpOnly + SameSite=Strict`; logger `cookie/authorization` alanlarını redakte eder.
7. **Öğretmen yetkisi sunucuda doğrulanır** (`requireTeacher`), istemci rolüne asla güvenilmez.
8. Kullanıcıya görünen her metin `apps/web/src/ui/i18n/tr.ts` içindedir (Türkçe).

## Kod kuralları

- TypeScript strict + `noUncheckedIndexedAccess`; `any` yok, `as unknown as` yalnızca gerekçeli.
- Kod yorumları İngilizce, arayüz metinleri Türkçe.
- Görsel tema **"Mavi Ay"** (fantastik mavi ay gecesi; palet ay görselinden alındı: lacivert gök, camgöbeği ışık,
  hafif kor turuncusu): renkler yalnızca `app.css` `:root` token'larından (`--primary`, `--moon-rgb`, `--ember`, `--glass` …);
  ay amblemi `ui/components/Moon.tsx` (`Moon`, `SkyMoon`), görseli `ui/assets/bluemoon-{320,960}.webp`
  (Vite ile paketlenir, aynı köken → CSP `img-src 'self'`). Favicon: `public/favicon.png`, `public/apple-touch-icon.png`.
  Ders ekranında süsleme yok: video ve ekran paylaşımı her zaman öncelikli. Animasyonlar `prefers-reduced-motion` ile kapanır.
- Yeni protokol mesajı → önce şema + test, sonra üretici/tüketici (bkz. skill `add-peer-message`, `add-signaling-message`).
- Hata yolları sessizce yutulmaz: ya kullanıcıya `notify(...)` ya da logger.

## Ajanlar (`.claude/agents/`)

| Ajan | Sorumluluk |
|---|---|
| `webrtc-media-engineer` | `core/rtc`, `core/media`, ses/görüntü kalitesi, bağlantı dayanıklılığı |
| `signaling-backend-engineer` | `apps/server`, `packages/protocol` |
| `frontend-ux-engineer` | `apps/web/src/ui`, erişilebilirlik, Türkçe metin |
| `security-auditor` | Salt-okunur güvenlik incelemesi (tehdit modeli: `docs/SECURITY.md`) |
| `qa-test-engineer` | vitest + e2e, regresyon testleri |
| `devops-release-engineer` | Docker, compose, Caddy, coturn, CI |

## Skill'ler (`.claude/skills/`)

`run-derslink`, `add-peer-message`, `add-signaling-message`, `debug-webrtc`, `tune-media-quality`,
`derslink-security-checklist`, `deploy-production`.
