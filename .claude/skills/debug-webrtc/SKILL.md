---
name: debug-webrtc
description: Bağlantı kurulamıyor, ses gelmiyor/kesik, görüntü donuyor, ekran paylaşımı bulanık, "yeniden bağlanılıyor" takılı kalıyor gibi WebRTC sorunlarını sistematik teşhis etme.
---

# WebRTC sorun giderme

Önce belirtiyi sınıflandır, sonra katman katman ilerle: **sinyal → ICE → DTLS → medya → oynatma**.

## 0. Hızlı bakış (uygulama içi)
- Üst çubuk: güvenlik kodu çipi görünüyorsa sinyal + DTLS tamam demektir.
- "Bağlantı kalitesi" paneli (`StatsPanel`): RTT, ses paket kaybı, jitter, rota (P2P / TURN), sınırlayan etken.
- Tarayıcı konsolu: `localStorage['derslink:debug']='1'` → ayrıntılı `[rtc]`, `[signaling]` logları.
- Chrome: `chrome://webrtc-internals` (getStats grafikleri, ICE aday çiftleri, SDP).

## 1. Sinyal
| Belirti | Olası neden | Kontrol |
|---|---|---|
| "Bağlanıyor…" sürekli | WS kurulamıyor | Ağ sekmesi `/ws` 101 mü? 403 → `PUBLIC_ORIGIN` uyuşmazlığı |
| Öğrenci bekleme salonunda kalıyor | Öğretmen kabul etmedi / öğretmen bağlı değil | Öğretmen ekranında "katılmak istiyor" kartı |
| "…öğretmen tarafından yenilenmiş" | Davet yenilendi veya öğrenci çıkarıldı (`inviteVersion` arttı) | Panelden yeni bağlantı |

## 2. ICE (en sık sorun)
- `connectionState` `failed` → aday çifti bulunamadı. Okul/şirket ağı, simetrik NAT, 4G CGNAT → **TURN şart**.
- TURN testi: https://webrtc.github.io/samples/src/content/peerconnection/trickle-ice/ — `turn:alan:3478`
  + geçici kullanıcı/parola (DevTools → Ağ → `/ws` → Mesajlar → `welcome` çerçevesindeki `iceServers`).
  `relay` tipi aday çıkmıyorsa: güvenlik duvarı (3478 tcp/udp, 49160-49260 udp), `external-ip`, `TURN_SECRET` eşleşmesi.
- UDP tamamen kapalı ağlar: `turn:...?transport=tcp` zaten listede; gerekirse coturn'de TLS (5349/443).

## 3. Medya
- Ses gelmiyor ama bağlantı var: karşı taraf mikrofonu kapalı mı (`media-state.micMuted`)? `RemoteAudio`
  `<audio>` elemanı var mı? Otomatik oynatma engeli → sayfaya bir kez tıkla. Hoparlör seçimi (`setSinkId`).
- Yankı: bir taraf hoparlörle ve "Müzik" modunda (AEC kapalı) → "Konuşma" moduna al veya kulaklık.
- Kesik ses: paket kaybı > %3 → TURN/ağ; `audioLossPct` ve `qualityLimitation` değerlerine bak.
- Bulanık ekran: paylaşım modu "Video (akıcı)" ise "Metin / kod" moduna al; `qualityLimitation=bandwidth`
  ise karşı tarafın indirme hızı yetersiz; `cpu` ise paylaşan cihaz zorlanıyor (çözünürlüğü düşür).

## 4. Yeniden bağlanma
- Ağ değişimi (Wi-Fi→4G): `PeerSession` `disconnected` → 2.5 sn (impolite) / 6 sn (polite) sonra ICE restart,
  `failed` → anında. Sinyal geri gelince `nudge()`.
- Sayfa yenileme: `sessionStorage` içindeki resume token ile bekleme salonuna düşmeden döner (grace: `RECONNECT_GRACE_SECONDS`).

## 5. Yeniden üretme
Sorunu `e2e/lesson.e2e.mjs`'te bir adım olarak veya `apps/web/test` altında birim test olarak yakala, sonra düzelt.
