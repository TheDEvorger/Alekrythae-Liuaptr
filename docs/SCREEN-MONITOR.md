# Ekran paylaşımı ve uzak erişim denetimi

`Alekrythae-Liuaptr-Ekran-Denetle.bat` dosyasına çift tıklayın. Uygulama bilgisi yaklaşık üç
saniyede bir, Windows bulguları on beş saniyede bir yenilenir. Çıkmak için Ctrl+C kullanın.
Denetleyici ekran görüntüsü almaz, paylaşım başlatmaz, kayıt yapmaz ve program kapatmaz.

| Sonuç | Anlamı |
| --- | --- |
| AKTIF | Bu uygulamanın öğretmen tarayıcısı canlı ekran yakalaması bildiriyor. |
| KAPALI | Açık derslerin öğretmenlerinden güncel ekran-yakalama-kapalı bildirimi geldi. |
| DOGRULANAMADI | Bildirim yok, sekiz saniyeden eski, bağlantı kesik veya sorgu başarısız. |
| ACIK DERS YOK | Sunucuda ders yok. Başka programların ekran yakalaması hakkında hüküm değildir. |

Tarayıcı bildirimi gerçek ekran izinin `readyState` değerinden üretilir. Dersteki kabul edilmiş
katılımcılar ve bekleme salonu ayrı gösterilir. Katılımcının bağlı olması, kişinin ekranı gerçekten
izlediğini veya kayıt yaptığını kanıtlamaz. Öğretmen başka bir bilgisayardaysa rapor o öğretmen
tarayıcısına aittir; bu bilgisayarın tüm tarayıcılarını kapsamaz.

Windows bölümünde bilinen uzak erişim, konferans ve ekran kayıt araçlarının çalışan süreçleri
listelenir. Bir programın açık olması aktif izleme kanıtı değildir. Listede bulunmaması da başka bir
programın, tarayıcı sekmesinin veya zararlı yazılımın ekranı alamadığını göstermez. Windows RDP oturum
sorgusunun ham çıktısı ayrıca verilir; destek veya yetki yoksa sonuç doğrulanamadı olarak kalır.

Bu araç bilgisayar genelinde **"kimse izlemiyor" garantisi vermez**. Erişilemeyen kontroller kapalı
veya temiz kabul edilmez. Denetim ekran paylaşımını durdurmaz; uygulamada durdurmak için
**Paylaşımı durdur (S)** düğmesini veya tarayıcının paylaşımı durdurma düğmesini kullanın.

Yeni sürüme geçtikten sonra uygulamayı bir kez yeniden başlatın ve ders sekmesini yenileyin.
Eski sunucu veya sekme, güncel paylaşım bildirimi sağlamaz.

Tek kontrol: `npm run monitor -- --once`. JSON çıktısı: `npm run monitor -- --json`.
Çıktı yerel konsoldadır; rapor dosyası veya dış servise gönderim oluşturulmaz.

Windows başvuruları: [Get-Process](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.management/get-process),
[RDP oturum sorgusu](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/qwinsta).
