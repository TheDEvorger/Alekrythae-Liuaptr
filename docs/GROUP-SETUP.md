# Grup dersi kurulumu

Alekrythae-Liuaptr, grup sunucusu ayarlandığında **1 öğretmen + en fazla 50 öğrenci** destekler.
Öğrenciler aynı bağlantıyla gelir ve öğretmen her birini bekleme salonundan kabul eder.
Kamera odağı, öğrenci çıkarma, sohbet, tahta, onaylı dosya aktarımı ve ekran paylaşımı ortaktır.
Ekranda ilk altı katılımcının kamerası ve seçilen kişinin kamerası alınır; bütün katılımcıların sesi alınır.
Bu, kalabalık sınıflarda her kamerayı aynı anda indirmeyi önler. Katılımcı kartına dokunarak odağı değiştirebilirsiniz.

## Bağlantı modeli

Grup dersinde her tarayıcı sesini, kamerasını ve ekranını **bir kez LiveKit SFU'ya** gönderir.
SFU bunları katılımcılara dağıtır. Medya ve uygulama veri mesajları tarayıcılarda uçtan uca şifrelenir.
Anahtar öğretmenin tarayıcısında üretilir ve davet bağlantısının `#` bölümünde paylaşılır; uygulama API'sine gönderilmez.
WhatsApp ile gönderirken daveti ve anahtarı WhatsApp da görebilir. Daveti herkese açık yerde paylaşmayın.
Öğretmenin tarayıcı verilerini ders sırasında temizlemeyin; başka bir öğretmen cihazında yeni ders oluşturun.

**Cloudflare hızlı tüneli tek başına grup medya sunucusu sağlamaz.** İnternette 20+ öğrencili ders için
internetten erişilebilen bir LiveKit sunucusu veya yönetilen LiveKit hesabı gerekir. Docker yalnızca
kendi sunucunuza kurma seçeneğidir; öğrenciler Docker kurmaz.
Hiç LiveKit ayarı yoksa mevcut başlatıcı birebir P2P modunu kullanır. Panel güncel kapasiteyi gösterir.

## Mevcut LiveKit sunucusuyla

`.env` dosyasına sunucunuzun gerçek bilgilerini ekleyin:

```dotenv
LIVEKIT_URL=wss://media.ornek.com
LIVEKIT_API_KEY=anahtar-kimligi
LIVEKIT_API_SECRET=en-az-32-karakterlik-gizli-anahtar
# Uygulama sunucusunun LiveKit yönetim API'sine eriştiği adres:
LIVEKIT_INTERNAL_URL=https://media.ornek.com
```

Uygulamayı yeniden başlatın. Üç ana ayar birlikte zorunludur. Anahtarlar yalnızca sunucuda tutulur;
tarayıcı öğretmenin kabul ettiği oda ve kişi için 10 dakikalık bir erişim tokenı alır.
Tarayıcıda mikrofon/kamera için HTTPS veya localhost gerekir. Hedef tarayıcı güncel Chrome/Edge'dir.

Kendi LiveKit kurulumunuz **v1.14.0 veya üstü** olmalı ve şu ayarları içermelidir:

```yaml
token_revocation:
  enabled: true
  ttl: 11m10s
```

Bu ayar, dersten çıkarılan kişinin eski medya tokenıyla doğrudan geri gelmesini engeller.
Ders bitirilirken mevcut/grace durumundaki bütün katılımcıların tokenları iptal edilir, sonra oda silinir.
Uygulamanın token ömrünü değiştirirseniz iptal kaydının ömrünü de artırın.

## Kendi Linux sunucunuzda Docker ile

1. Uygulama ve medya için iki DNS kaydını sunucu IP'nize yönlendirin (`ders.ornek.com`, `medya.ornek.com`).
2. `npm ci` ve `npm run setup -- --origin https://ders.ornek.com` ile ilk kurulumu yapın.
3. `.env` dosyasına `DOMAIN=ders.ornek.com`, `MEDIA_DOMAIN=medya.ornek.com`, `PUBLIC_IP`,
   `LIVEKIT_API_KEY` ve güçlü bir `LIVEKIT_API_SECRET` ekleyin. `TURN_SECRET` ilk kurulumda üretilir.
4. Güvenlik duvarında normal HTTPS/TURN portlarına ek olarak **7881/TCP ve 7882/UDP** açın.
5. Çalıştırın:

```bash
docker compose -f docker-compose.yml -f docker-compose.group.yml up -d --build
```

Bu ek dosya, sabit sürümlü LiveKit'i ve medya alan adı için HTTPS vekilini başlatır.
SFU'nun dış IP'sine/medya portlarına erişilebilmelidir; yalnızca HTTPS tüneli yeterli değildir.
Kısıtlı kurum ağlarında LiveKit'in TURN/TLS yapılandırması da gerekebilir.
Sunucu CPU/ağ kapasitesi gerçek sınıf kalitesini belirler; 50 öğrenci uygulama kapasitesidir, her sunucu için performans garantisi değildir.

## Testler

```bash
npm run check
npm run build
npm run e2e
# LiveKit sunucu binary'si PATH'te veya LIVEKIT_SERVER_BIN değişkeninde:
npm run e2e:group
# Kalabalık sınıf: öğretmen ve iki öğrenci konuşur; diğerleri dinler, kameralar kapalıdır.
GROUP_STUDENTS=21 npm run e2e:group
```

Windows PowerShell'de değişkenleri `$env:LIVEKIT_SERVER_BIN='...\livekit-server.exe'`,
`$env:GROUP_STUDENTS='21'` şeklinde ayarlayın. Kurulu Chrome'u kullanmak için `$env:PLAYWRIGHT_CHANNEL='chrome'`.
Grup testi geçici yerel SFU ve uygulama süreçlerini başlatır, bitince kapatır; gerçek kullanıcı ayarlarını değiştirmez.
Mikrofon kontrolü yalnızca canlı track varlığına değil, alınan RTP paketlerine ve sıfırdan büyük ses enerjisine bakar.

Tek bilgisayardaki kalabalık tarayıcı testi bütün öğrencilerin aynı anda konuştuğu bir yük testi değildir.
Bütün test mikrofonlarını açmak için GROUP_ALL_MICROPHONES=1 kullanabilirsiniz; bu aynı bilgisayarda
çok sayıda ses çözücüsü çalıştırır. Gerçek sunucu kapasitesini ayrı cihazlarla ve hedef ağda ölçün.

Başvuru: [LiveKit şifreleme](https://docs.livekit.io/transport/encryption/start/),
[medya portları](https://docs.livekit.io/transport/self-hosting/ports-firewall/),
[v1.14.0 iptal yapılandırması](https://github.com/livekit/livekit/blob/v1.14.0/config-sample.yaml).
