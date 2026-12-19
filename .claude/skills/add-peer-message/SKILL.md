---
name: add-peer-message
description: İki tarayıcı arasında (RTCDataChannel üzerinden, sunucuya uğramadan) yeni bir mesaj tipi ekleme — ör. "el kaldır", "sınav sorusu", "imleç paylaşımı". Şema → gönderen → alıcı → durum → UI → test sırasını izler.
---

# Yeni P2P (DataChannel) mesajı ekleme

Örnek: öğrencinin "el kaldır" bildirimi (`hand`).

## 1. Şema (tek doğruluk kaynağı)
`packages/protocol/src/peer.ts` → `peerMessageSchema` birliğine ekle:
```ts
z.object({ t: z.literal('hand'), raised: z.boolean() }),
```
- Metin alanları `sanitizeText` + `.max(...)`; sayılar `.finite().min().max()`; diziler `.max(...)`.
- Yeni limit gerekiyorsa `LIMITS`'e ekle (sihirli sayı yok). Mesaj JSON'u `PEER_MESSAGE_MAX_BYTES` altında kalmalı.

## 2. Test önce
`packages/protocol/test/protocol.test.ts`: geçerli örnek kabul, kötü örnek (fazla uzun, yanlış tip) ret.

## 3. Gönderen
`apps/web/src/core/lesson/LessonController.ts` içine niyet metodu:
```ts
raiseHand(raised: boolean): void {
  this.messenger.send({ t: 'hand', raised });
  this.store.set({ handRaised: raised });
}
```

## 4. Alıcı
Aynı dosyada `onPeerMessage` switch'ine `case 'hand':` ekle → `store.set(...)` + gerekiyorsa `notify(...)`.
Yeni durum alanını `core/lesson/types.ts` → `LessonState`'e ve constructor'daki başlangıç durumuna ekle.
Bağlantı yeniden kurulduğunda durumun yeniden gönderilmesi gerekiyorsa `onControlOpen`'a ekle.

## 5. UI
- Metinler `ui/i18n/tr.ts`.
- Bileşen yalnızca `controller.raiseHand(...)` çağırır, `useLesson(controller, s => s.handRaised)` okur.

## 6. Doğrulama
```bash
npm run check
npm run build && npm run e2e      # gerekirse e2e/lesson.e2e.mjs'e bir adım ekle
```
