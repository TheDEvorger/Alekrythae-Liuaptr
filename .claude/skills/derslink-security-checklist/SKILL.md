---
name: derslink-security-checklist
description: DersLink'e özgü güvenlik kontrol listesi — kimlik doğrulama, davet tokenları, WebSocket, CSP, P2P mesaj doğrulama, dosya aktarımı, TURN ve konteyner sertleştirmesi. Güvenliğe dokunan her PR'da ve sürüm öncesinde kullan (security-auditor ajanı ile birlikte).
---

# DersLink güvenlik kontrol listesi

Tehdit modeli ve tasarım gerekçeleri: `docs/SECURITY.md`. Ayrıntılı maddeler: [checklist.md](checklist.md).

## Hızlı tarama komutları
```bash
npm test                                                   # güvenlik testleri dahil
grep -rn "dangerouslySetInnerHTML\|innerHTML\|eval(\|new Function" apps/web/src   # boş olmalı
grep -rn "console.log" apps/server/src                     # gizli veri sızıntısı riski; boş olmalı
grep -rn "z\.any()\|as any" packages apps --include=*.ts --include=*.tsx | grep -v node_modules
```

## Kırmızı çizgiler (otomatik ret)
- Doğrulanmamış ağ girdisi (WS, REST, DataChannel).
- İstemci tarafı yetki kontrolüne güvenmek.
- Token/çerez/şifrenin URL'de, logda veya `localStorage`'da tutulması (resume token yalnızca `sessionStorage`).
- Medyanın/sohbetin/dosyanın sunucu üzerinden geçirilmesi.
- CSP'yi gevşetmek (`unsafe-inline` script, `*` kaynak).
- coturn'den `denied-peer-ip` satırlarını kaldırmak.
