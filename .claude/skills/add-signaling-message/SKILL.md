---
name: add-signaling-message
description: Sunucu üzerinden geçen yeni bir WebSocket sinyal mesajı ekleme (istemci→sunucu komutu veya sunucu→istemci olayı), ör. "öğrenciyi sessize al", "dersi kilitle", "bekleme salonunu otomatik kabul". Yetki, hub mantığı ve testleriyle birlikte.
---

# Yeni sinyal (WebSocket) mesajı ekleme

Örnek: öğretmenin odayı kilitlemesi (`lock-room`) — kilitliyken yeni öğrenci bekleme salonuna giremez.

## 1. Protokol
`packages/protocol/src/signaling.ts`:
- İstemci→sunucu: `clientMessageSchema` birliğine `z.object({ type: z.literal('lock-room'), locked: z.boolean() })`.
- Sunucu→istemci olayı gerekiyorsa `serverMessageSchema`'ya ekle (istemci de doğrular).
- Yeni hata kodu gerekirse `ERROR_CODES`; kapanış kodu gerekirse `CLOSE_CODES` (+ terminal mi? `TERMINAL_CLOSE_CODES`).

## 2. Domain + hub
- Durum: `apps/server/src/rooms/room.ts` (`locked = false`).
- Mantık: `apps/server/src/signaling/hub.ts` → `handle()` switch'ine `case 'lock-room':` →
  `this.requireTeacher(session)` → durumu değiştir → gerekirse `broadcast`.
- Kural noktası: `helloInvite` içinde `if (room.locked) throw new HubError('forbidden', ..., CLOSE_CODES.FORBIDDEN)`.
- Hub senkron kalmalı; I/O yok.

## 3. Testler (önce yaz)
- `apps/server/test/hub.test.ts`: öğretmen kilitleyebilir, öğrenci kilitleyemez (`forbidden`), kilitliyken knock reddedilir.
- Gerekirse `integration.test.ts`'e gerçek WS akışı.

## 4. İstemci
- `LessonController`: niyet metodu (`lockRoom(locked)` → `this.signaling.send(...)`) ve `onServerMessage`'da olay işleme.
- UI: `tr.ts` metinleri + kontrol (yalnızca `role === 'teacher'` iken göster; asıl yetki sunucuda).

## 5. Doğrulama
`npm run check` → `npm run build && npm run e2e`. Güvenliğe dokunduysa `security-auditor` ajanını çalıştır.
