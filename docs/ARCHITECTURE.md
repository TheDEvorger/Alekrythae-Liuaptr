# Alekrythae-Liuaptr mimarisi

## 1. Genel bakış

Bu diyagram birebir P2P modunu gösterir. Grup modunda LessonController her katılımcı için ayrı PeerView,
mesaj doğrulama ve dosya yöneticisi tutar. GroupSession tek bir LiveKit bağlantısında mikrofon/kamera/ekranı
bir kez yayımlar; SDK gelen akışları katılımcı kimliğine göre dağıtır. Öğretmen kabulü mevcut SignalingHub
üzerindedir. SFU tokenı yalnızca kabulden sonra gönderilir. Tarayıcıda üretilen ortak anahtar davet
fragmanından alınır; medya ve veri E2EE ile SFU'dan geçirilir. Grup kapasitesi 1+50; sunucu ayarı yoksa 1+1.
Kurulum: [GROUP-SETUP.md](GROUP-SETUP.md).

```mermaid
flowchart LR
  subgraph T[Öğretmen tarayıcısı]
    TUI[React UI] --> TC[LessonController]
    TC --> TPS[PeerSession]
  end
  subgraph S[Öğrenci tarayıcısı]
    SUI[React UI] --> SC[LessonController]
    SC --> SPS[PeerSession]
  end
  subgraph SRV[Alekrythae-Liuaptr sunucusu - Node/Fastify]
    REST[REST: auth, rooms, invites]
    GW[WS gateway] --> HUB[SignalingHub]
    HUB --> REG[RoomRegistry - bellek]
  end
  TC -- HTTPS/WSS: kimlik, salon, SDP/ICE --> SRV
  SC -- HTTPS/WSS: davet, salon, SDP/ICE --> SRV
  TPS <-. "DTLS-SRTP: ses, görüntü, ekran\nSCTP/DTLS: sohbet, tahta, dosya" .-> SPS
  TPS <-. yalnızca gerekirse .-> TURN[(coturn)]
  SPS <-. yalnızca gerekirse .-> TURN
```

Sunucu **kontrol düzlemidir** (kim, ne zaman, hangi odada); **veri düzlemi** (medya ve tüm içerik) iki tarayıcı
arasında P2P akar. TURN yalnızca doğrudan yol bulunamazsa devreye girer ve şifreli paketleri körü körüne aktarır.

## 2. Depo düzeni ve bağımlılık yönü

```
packages/protocol   ←── apps/server
        ↑
        └────────── apps/web (core ←── ui)
```

| Katman | Sorumluluk | Bilmediği şeyler |
|---|---|---|
| `packages/protocol` | zod şemaları, `LIMITS`, kapanış/hata kodları, `decodeJson` | Node, DOM, React |
| `apps/server/src/rooms` | Oda/oturum/bağlantı domain modeli | Soketler, HTTP |
| `apps/server/src/signaling/hub.ts` | Tüm sinyal semantiği (senkron) | `ws` kütüphanesi |
| `apps/server/src/signaling/gateway.ts` | Taşıma: origin, boyut, oran, heartbeat, doğrulama | İş kuralları |
| `apps/server/src/http` | REST uçları, statik SPA | Sinyal |
| `apps/web/src/core` | Uygulama çekirdeği: sinyal, RTC, medya, kanal, tahta, kayıt, orkestrasyon | React |
| `apps/web/src/ui` | Görünüm; `LessonController` komutları + seçiciler | `RTCPeerConnection` |

Bu ayrım sayesinde `SignalingHub` ve `core/*` modüllerinin büyük kısmı tarayıcı/soket olmadan test edilir
(`apps/server/test/hub.test.ts`, `apps/web/test/*`).

## 3. Ders yaşam döngüsü

```mermaid
sequenceDiagram
  autonumber
  participant Ö as Öğretmen
  participant H as Sunucu (Hub)
  participant S as Öğrenci
  Ö->>H: POST /api/auth/login (şifre) → HttpOnly çerez
  Ö->>H: POST /api/rooms → oda + davet (/j/<id>#<token>)
  Ö->>H: WS hello {teacher, çerez}
  H-->>Ö: welcome {iceServers, resumeToken}
  Note over S: Davet fragmanı okunur, adres çubuğundan silinir
  S->>H: WS hello {invite token, ad}
  H-->>S: lobby-waiting
  H-->>Ö: lobby [öğrenci]
  Ö->>H: admit(öğrenci)
  H-->>S: welcome {iceServers, resumeToken, peer}
  H-->>Ö: peer-joined
  Ö->>H: signal {offer}
  H-->>S: signal {offer}
  S->>H: signal {answer}
  H-->>Ö: signal {answer}
  Note over Ö,S: ICE + DTLS → P2P medya ve DataChannel'lar açık
  Ö->>H: end-room
  H-->>S: room-ended (davet artık geçersiz)
```

### Kopma ve geri dönüş
- **Ağ kopması (WS düşer):** `SignalingClient` jitter'lı üstel geri çekilmeyle yeniden bağlanır, `resume` token'ı
  ile `restore: 'live'` gönderir. Sunucu koltuğu `RECONNECT_GRACE_SECONDS` boyunca tutar; karşı tarafa
  `peer-left` göndermez. P2P bağlantısı çoğu zaman hiç kopmamıştır.
- **ICE kopması (yol değişti):** `PeerSession` `disconnected` durumunda kısa bir beklemeden sonra (öğretmen 2.5 sn,
  öğrenci 6 sn — iki tarafın aynı anda restart başlatmasını önler), `failed` durumunda hemen ICE restart yapar.
- **Sayfa yenileme:** resume token `sessionStorage`'da; `restore: 'fresh'` ile yeni `RTCPeerConnection` kurulur,
  öğrenci bekleme salonuna düşmez.

## 4. WebRTC tasarımı (`core/rtc`)

- **Perfect negotiation:** öğretmen *impolite*, öğrenci *polite*. Glare (eşzamanlı offer) durumunda polite taraf
  rollback yapar. Tüm gelen sinyaller tek bir promise zincirinde sıralanır.
- **Yuva (slot) başına bir transceiver:** mikrofon, kamera, ekran görüntüsü ve ekran sesi için transceiver ilk
  kullanımda bir kez (`sendonly`) eklenir — tek müzakere. Sonraki her değişiklik (mikrofon değiştirme, paylaşımı
  durdurup yeniden başlatma, kamera aç/kapa) `replaceTrack` ile yapılır: yeniden müzakere yok, anlık.
- **Negotiated DataChannel'lar:** `id 0` kontrol (sohbet, tahta, durum; ordered), `id 1` dosya (ordered,
  geri basınç `bufferedAmountLowThreshold` ile).
- **Ses yolu:** uzak SDP'deki Opus fmtp yeniden yazılır (`useinbandfec=1; usedtx=0; maxaveragebitrate=128000`;
  stereo yalnızca ekran sesi m-line'ında) → *bizim gönderdiğimiz* sesin parametreleri karşının SDP'siyle belirlendiği
  için iki taraf da aynı ayarı uygular. RED codec tercih edilir. Gönderici `priority: high`.
- **Görüntü yolu:** ekran `contentHint` = `detail`/`motion`, `degradationPreference` = `maintain-resolution`/
  `maintain-framerate`; codec sırası VP9 > AV1 > VP8 > H264. Paylaşım sırasında kamera 300 kbps / 15 fps'e iner.
- **Güvenlik kodu:** iki tarafın DTLS parmak izleri sıralanıp SHA-256 özetinin ilk 36 bitinden 6 emoji (64'lük alfabe)
  türetilir (`safetyCode.ts`).

## 5. Uygulama çekirdeği (`core/lesson/LessonController`)

Tek durum deposu (`Store<LessonState>`) + komut yüzeyi. UI yalnızca `useLesson(controller, selector)` ile okur.

```
LessonController
 ├─ SignalingClient   (WS, yeniden bağlanma, resume)
 ├─ PeerSession       (RTCPeerConnection, negotiation, ICE restart, stats, SAS)
 ├─ MediaManager      (getUserMedia/getDisplayMedia, cihaz değişimi, ses modu)
 ├─ PeerMessenger     (DataChannel 0 üzerinde şemalı mesajlaşma)
 ├─ FileTransfer      (DataChannel 1, teklif/onay, parça, SHA-256)
 ├─ BoardSync         (BoardModel ↔ PeerMessenger, toplu nokta gönderimi)
 ├─ Stopwatch         (öğretmenin kronometresi; geçen süre gönderilir, saatler karşılaştırılmaz)
 └─ LessonRecorder    (canvas birleştirici + WebAudio karışımı + MediaRecorder)
```

Durum makinesi (`phase`): `connecting → lobby → live`, son durumlar `ended | left | denied | kicked | replaced | error`.
Bağlantı sağlığı ayrı tutulur (`PeerState`: `connecting | connected | reconnecting | failed | closed`), böylece kısa
kopmalar dersi `live` durumundan çıkarmaz.

## 6. Sunucu

- **Fastify 5** + `@fastify/websocket`, `helmet` (sıkı CSP), `rate-limit`, `cookie`, `static`.
- **Kimlik:** tek öğretmen hesabı (scrypt hash'li şifre `.env`'de). Tokenlar durumsuz HMAC zarflarıdır:
  `teacher` (çerez), `invite` (oda + `inviteVersion`), `resume` (oda + oturum).
- **Durum:** `RoomRegistry` bellekte. Boş odalar `ROOM_IDLE_TTL_MINUTES` sonra toplanır.
  Bilinçli seçim: tek süreç, sıfır bağımlılık, ders içeriği sunucuda hiç tutulmaz.
  Yatay ölçek gerekirse hub'ın `Map` tabanlı deposu Redis'e (pub/sub ile sinyal aktarımı) taşınabilir.

### REST uçları

| Yöntem | Yol | Yetki |
|---|---|---|
| POST | `/api/auth/login`, `/api/auth/logout` | — / çerez |
| GET | `/api/auth/me` | çerez |
| GET, POST | `/api/rooms` | öğretmen |
| POST | `/api/rooms/:id/invite` (yeni davet, eskisini iptal eder) | öğretmen |
| DELETE | `/api/rooms/:id` | öğretmen |
| POST | `/api/invites/inspect` (davet önizleme: oda adı, öğretmen adı) | davet tokenı |
| GET | `/api/health` | — |
| GET | `/ws` (WebSocket) | `hello` mesajında |

## 6.1 Dağıtım biçimleri

| Biçim | Nasıl | Maliyet | Ne zaman |
|---|---|---|---|
| **Ücretsiz mod** | `npm run ucretsiz`: sunucu öğretmenin bilgisayarında `127.0.0.1`'de, `cloudflared` hızlı tüneli ile `https://*.trycloudflare.com` | 0 | Tek öğretmen, ders sırasında bilgisayar açık |
| **Kendi sunucu** | `docker compose up`: Caddy (HTTPS) + uygulama + coturn | VPS (ücretsiz katman mümkün) | Sabit adres, her zaman açık, kendi TURN'ü |

```mermaid
flowchart LR
  S[Öğrenci tarayıcısı] -- HTTPS/WSS --> CF[Cloudflare kenar] -- tünel --> CD[cloudflared] --> APP[Alekrythae-Liuaptr 127.0.0.1]
  T[Öğretmen tarayıcısı] -- HTTPS/WSS --> CF
  T <-. "P2P medya (tünelden GEÇMEZ)" .-> S
```

Ücretsiz modda sunucu `PUBLIC_ORIGIN` olarak tünel adresini, `TRUST_PROXY_HOPS=1` ile gerçek istemci IP'sini
kullanır. Başlatıcı (`scripts/share.ts`) `.env`'i oluşturur, eskiyse derler, `cloudflared`'i bulur veya indirir,
tüneli açar, sunucuyu başlatır ve süreçlerden biri kapanırsa diğerini de kapatır.

**TURN kaynakları:** `security/ice.ts` iki kaynağı birleştirir: coturn için kişiye özel HMAC kimlik bilgileri
ve Cloudflare Realtime TURN için arka planda yenilenen kısa ömürlü kimlik bilgileri. Hub senkron kaldığı için
Cloudflare kimlik bilgileri önbellekten okunur; API'ye erişilemezse yalnızca STUN kullanılır.

## 7. Neden SFU değil de P2P?

Birebir derste P2P; en düşük gecikmeyi (sunucu sekmesi yok), en yüksek gizliliği (medya sunucuda çözülmez) ve
sıfır medya sunucusu maliyetini verir. Grup dersi gerekirse `PeerSession` arayüzü korunarak bir SFU istemcisiyle
(ör. LiveKit) değiştirilebilir; sinyal, kimlik, tahta ve UI katmanları aynı kalır.

## 8. Test stratejisi

| Seviye | Ne | Nerede |
|---|---|---|
| Birim | Şemalar, token/şifre, oran sınırlayıcı, SDP işleme, SAS, istatistik, tahta, dosya aktarımı, mesajlaşma, yeniden bağlanma | `packages/*/test`, `apps/*/test` |
| Hub | Tüm salon/kabul/ret/çıkarma/grace/resume senaryoları, sahte saat ile | `apps/server/test/hub.test.ts` |
| Entegrasyon | Gerçek Fastify + gerçek WebSocket: CSRF, CSWSH, başlıklar, tam ders akışı | `apps/server/test/integration.test.ts` |
| Uçtan uca | Üretim derlemesi + iki gerçek Chromium + sahte kamera/mikrofon, 15 adım | `e2e/lesson.e2e.mjs` |
