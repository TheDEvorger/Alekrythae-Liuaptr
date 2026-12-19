---
name: tune-media-quality
description: Ses ve görüntü kalitesini ayarlama — Opus bitrate/FEC/DTX/RED, mikrofon işleme (AEC/NS/AGC, müzik modu), ekran paylaşımı keskinliği/akıcılığı, kamera bant genişliği, codec tercihleri. Kalite şikayetlerinde veya yeni kullanım senaryosunda (müzik dersi, kod dersi, video izletme) kullan.
---

# Medya kalitesi ayarı

Tüm ayarlar tek yerdedir; değiştir → ölç → e2e.

## Ayar noktaları
| Ne | Dosya | Varsayılan |
|---|---|---|
| Gönderici profilleri (bitrate, fps, öncelik, degradation) | `apps/web/src/core/rtc/senderProfiles.ts` → `PROFILES` | ses 64k (müzik 128k), ekran detay 4 Mbps/15 fps, hareket 6 Mbps/30 fps, kamera 1.5 Mbps (paylaşımda 300k) |
| Opus fmtp (FEC, DTX, tavan bitrate, stereo) | `core/rtc/sdp.ts` → `DEFAULT_OPUS_TUNING` | FEC açık, DTX kapalı, 128k tavan, stereo yalnız ekran sesi |
| Codec sırası | `core/rtc/codecs.ts` | ses: RED > Opus · ekran: VP9 > AV1 > VP8 > H264 |
| Yakalama kısıtları | `core/media/MediaManager.ts` | mik: 48 kHz, AEC/NS/AGC (+voiceIsolation); kamera 720p30; ekran ≤1440p |

## İlkeler
- **Ses her şeyden önce gelir:** `priority/networkPriority: 'high'`. Bant daralınca video düşer, ses düşmez.
- `maxBitrate` (setParameters) çalışma anında değişir, yeniden müzakere gerektirmez → mod değişimleri anlık.
- Opus fmtp değişikliği yeniden müzakere gerektirir (bir sonraki offer/answer'da geçerli olur).
- `contentHint`: ekran `detail` (metin keskin) / `motion` (video akıcı); mik `speech` / `music`.
- RED (yedekli ses) bitrate'i ~2 katına çıkarır ama %10'a kadar paket kaybını duyulmaz kılar.

## Senaryolar
- **Müzik/enstrüman dersi:** Ayarlar → Ses modu "Müzik" (AEC/NS/AGC kapalı, stereo yakalama, 128 kbps). Kulaklık şart.
- **Kod/doküman anlatımı:** paylaşım "Metin / kod" (maintain-resolution, 15 fps, 4 Mbps).
- **Video izletme:** paylaşım "Video (akıcı)" + Chrome sekme paylaşımında "sekme sesini paylaş".
- **Zayıf ağ (öğrenci 4G):** `cameraWhileSharing` daha da düşürülebilir; `screenDetail.maxFramerate` 10'a.

## Ölçüm
Uygulama içi "Bağlantı kalitesi" paneli ve `chrome://webrtc-internals` → `outbound-rtp` (`targetBitrate`,
`qualityLimitationReason`), `inbound-rtp` (`jitterBufferDelay`, `concealedSamples`).
Saf fonksiyon değiştiyse `apps/web/test/sdp.test.ts` / `stats.test.ts` güncelle; ardından `npm run e2e`.
