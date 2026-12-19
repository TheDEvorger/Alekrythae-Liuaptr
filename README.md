# Alekrythae-Liuaptr

**Birebir ve grup dersleri için güvenli, süresiz, tarayıcı tabanlı platform.**
Öğretmen ve öğrenci arasında uçtan uca şifreli (WebRTC/DTLS-SRTP) ses, görüntü ve ekran paylaşımı;
ortak tahta, ekran üzerine işaretleme, sohbet, dosya aktarımı ve yerel ders kaydı.
Kurulum yok: öğrenci davet bağlantısına tıklar, tarayıcıda açılır.

> Birebir modda içerik doğrudan iki tarayıcı arasında P2P akar. Grup modunda bir öğretmen ve en fazla
> **50 öğrenci**, uçtan uca şifreli bir LiveKit SFU bağlantısı kullanır. Grup kurulumu:
> [docs/GROUP-SETUP.md](docs/GROUP-SETUP.md). Öğretmen paneli etkin ders kapasitesini gösterir.

---

## Öne çıkanlar

| | |
|---|---|
| **Süre sınırı yok** | Ders süresi, ekran paylaşımı süresi, ders sayısı sınırı yok; grup kapasitesi 50 öğrencidir. Kendi sunucunuz, kendi kurallarınız. |
| **Konuşma kalitesi öncelikli** | Opus 48 kHz, FEC (paket kaybı düzeltme) açık, DTX kapalı (kelime başı kırpılmaz), RED yedekli ses, ses paketleri ağda yüksek öncelikli. Bant genişliği ayarları konuşmaya öncelik verir; kalite ağa bağlıdır. |
| **Müzik modu** | Enstrüman/şan dersi için yankı/gürültü bastırma ve otomatik kazanç kapanır, stereo ve 128 kbps. |
| **Keskin ekran paylaşımı** | "Metin / kod" modu çözünürlüğü korur (kod, PDF, tablo net okunur); "Video" modu akıcılığı korur. VP9 tercih edilir. Paylaşım sırasında kamera otomatik küçülür, bant genişliği ekrana kalır. Sekme/sistem sesi paylaşılabilir. |
| **Ekran üzerine çizim** | Öğretmen paylaşırken öğrenci (ve öğretmen) paylaşılan ekranın üstüne işaret koyabilir — "şuraya tıkla" demek yerine gösterir. |
| **Ortak tahta** | Kalem, vurgulayıcı, iz bırakmayan lazer işaretçi, renkler, kalınlık, geri al, temizle; iki tarafta anlık senkron. |
| **Dosya aktarımı** | Birebirde P2P, grupta şifreli SFU üzerinden; dosya başına 200 MB, alıcı onayı ve SHA-256 bütünlük doğrulaması. |
| **Ders kaydı** | Ekran + kamera + katılımcıların sesi tek videoda; doğrudan öğretmenin diskine kaydedilir (bulut yok). Kayıt başladığında öğrenciye bildirim gider. |
| **Kopmaya dayanıklı** | Wi-Fi → 4G geçişi, kısa kopmalar ve sayfa yenileme dersi bitirmez; otomatik yeniden bağlanır (koltuk 45 sn tutulur). |
| **Bekleme salonu** | Davet bağlantısı yalnızca kapıyı çaldırır; derse kimin gireceğine öğretmen karar verir. |
| **Güvenlik kodu** | İki ekrandaki 6 emoji aynıysa bağlantıyı araya giren kimse yok (sunucu dahil). |
| **Bağlantı kalitesi paneli** | Gecikme, paket kaybı, jitter, bit hızı, P2P mi TURN mü — sorun anında görünür. |

Klavye kısayolları: **M** mikrofon · **V** kamera · **S** ekran paylaş · **B** tahta · **A** ekran üzerine çiz ·
**C** sohbet · **F** tam ekran · **Ctrl+Z** çizimi geri al.

## Birebir kullanım (kendi bilgisayarınızdan hızlı tünel)

Bu bölüm birebir mod içindir. **20+ öğrencili grup dersi için erişilebilir bir SFU gerekir**;
[grup kurulumu](docs/GROUP-SETUP.md) bu ayrı adımı ve Docker seçeneğini açıklar.

Alekrythae-Liuaptr'i **kendi bilgisayarınızda** çalıştırıp Cloudflare'in ücretsiz "hızlı tünel" hizmetiyle internete
açabilirsiniz. Öğrenciye WhatsApp'tan bağlantı gönderirsiniz, o da telefonundan veya bilgisayarından katılır.
Aylık ücret, süre sınırı, kayıt veya kredi kartı yoktur.

**Bir kerelik hazırlık:** [nodejs.org](https://nodejs.org) adresinden **Node.js LTS** sürümünü kurun ve bu
klasörü bilgisayarınıza indirin.

**Her ders öncesi:**
1. **Windows:** `Alekrythae-Liuaptr-Baslat.bat` dosyasına çift tıklayın. **Mac:** `Alekrythae-Liuaptr-Baslat.command`
   (ilk seferde sağ tık → Aç). **Terminal:** `npm run ucretsiz`.
2. İlk açılışta adınız sorulur. **Öğretmen paneliniz şifre istemeden otomatik açılır.**
3. Cloudflare adresi hazırlanırken bekleme ekranı görünür. Hazır olduğunda öğretmen paneliniz
   **`https://….trycloudflare.com` adresinde** şifre istemeden otomatik açılır.
4. **Yeni ders** → **WhatsApp ile gönder** → öğrenciyi seçip gönderin.
5. Öğrenci bağlantıya dokunur, adını yazar; siz **Kabul et** dersiniz.

Ders boyunca pencereyi açık bırakın; kapatınca ders biter. Aynı paneli tekrar açmak için aynı klasördeki
`Alekrythae-Liuaptr-Ogretmen.html` dosyasını açın.
Başlatma dosyasına yeniden çift tıkladığınızda açık ders yoksa eski oturum kapatılır ve **yeni bir
Cloudflare adresi alınır**. Açık ders varsa bağlantıyı kesmemek için mevcut panel açılır; yeni oturum
başlatmak için önce açık dersleri bitirin. Adres henüz hazırlanıyorsa art arda tıklamak beklemeyi sıfırlamaz.
Öğrenci yalnızca ders davetini açar; şifre veya hesap gerekmez.

**Neden ücretsiz kalabiliyor?** Ses, görüntü, ekran, sohbet ve dosyalar iki tarayıcı arasında **doğrudan**
akar. Tünelden yalnızca birkaç kilobaytlık bağlantı kurulum mesajları geçer, bu yüzden bant genişliği
maliyeti oluşmaz. Ders süresi ve ders sayısı için Alekrythae-Liuaptr'te hiçbir sınır yoktur.

**Bilmeniz gerekenler (dürüst liste):**
- **Bilgisayarınız ve bu pencere ders boyunca açık olmalı.** Zaten derste olduğunuz için bu genelde sorun değildir.
- **Adres her başlatmada değişir.** Daveti o gün, programı açtıktan sonra gönderin; önceki günün bağlantısı çalışmaz.
- Cloudflare'in hesapsız tüneli ücretsizdir ama **çalışma garantisi yoktur** ve Cloudflare kullanım koşullarına
  tabidir. Adres gecikirse bekleme ekranı açık kalır; bağlantı otomatik kontrol edilir. Tünel açılamaz
  veya kapanırsa otomatik yeniden denenir. Adres hazır olduğunda Cloudflare paneline geçilir.
- Bazı okul ve şirket ağları tüneli engelleyebilir. Ev Wi-Fi'si veya telefonunuzun internet paylaşımı sorunsuzdur.
- **Bağlantı kurulamama ihtimali:** iki taraftan birinin ağı çok kısıtlıysa (bazı mobil operatörler, kurum ağları)
  doğrudan bağlantı kurulamayabilir. Bunun için de **ücretsiz** bir çözüm var: Cloudflare hesabı açıp (ücretsiz)
  Realtime → TURN anahtarı oluşturun ve `.env` dosyasına iki satır ekleyin. Cloudflare'in
  [fiyatlandırma sayfasına](https://developers.cloudflare.com/realtime/pricing/) göre her ay ilk 1000 GB
  ücretsizdir; bu, aktarılan bir ders için yüzlerce saat demektir.
  ```
  CLOUDFLARE_TURN_KEY_ID=...
  CLOUDFLARE_TURN_API_TOKEN=...
  ```

**Daima açık ve sabit adresli ücretsiz seçenek:** Ücretsiz bir bulut sunucusu (ör. Oracle Cloud "Always Free";
kart doğrulaması ister ve kotaları değişebilir) ve ücretsiz bir alt alan adı (ör. DuckDNS) ile aşağıdaki
Docker kurulumu da ücret ödemeden çalışır. Bu seçenek kendi TURN sunucusunu da içerir.

## Dürüst karşılaştırma: Zoom / Teams'e göre

Alekrythae-Liuaptr **genel amaçlı bir toplantı aracı değil**, canlı dersler için odaklanmış bir araçtır.

**Daha iyi olduğu yerler**
- Ders süresi ve özellik kilidi yok; yazılımda abonelik kontrolü yok. Yerel kayıt öğretmenin bilgisayarında kalır; grup modunda içerik şifreli olarak seçtiğiniz SFU üzerinden aktarılır.
- Öğrenci için hesap/indirme yok; tek bağlantı.
- Ses yolu birebir konuşma için ayarlı (FEC + RED + öncelik), müzik modu tek tıkla.
- Ekran üstüne ortak çizim, P2P dosya, güvenlik kodu tek ekranda.
- Kaynak kodu sizde; değiştirebilir, kendi alan adınızda çalıştırabilirsiniz.

**Bilinçli sınırlar**
- **Grup modunda 1 öğretmen + en fazla 50 öğrenci; SFU ayarı yoksa 1+1 P2P.** LiveKit anahtarları ve erişilebilir medya sunucusu gereklidir.
- Oda durumu sunucu belleğindedir: **sunucu yeniden başlatılırsa açık dersler biter** (kısa ağ kopmaları sorun değildir).
- Kısıtlayıcı ağlarda (okul/şirket güvenlik duvarı, bazı mobil operatörler) bağlantı için **TURN sunucusu gerekir**.
  Ücretsiz modda Cloudflare TURN (ücretsiz kota), Docker kurulumunda ise coturn kullanılır.
- Telefon/masaüstü uygulaması, telefonla arama, takvim entegrasyonu, bulut kaydı, canlı altyazı yok.
- Hedef tarayıcı güncel **Chrome / Edge** (uçtan uca testler Chromium'da koşar). Kod standart WebRTC API'leri
  kullanır ve Firefox/Safari için yedek yolları vardır, ancak bu tarayıcılar otomatik testte **doğrulanmadı**;
  sekme sesi paylaşımı ve diske akışlı kayıt zaten yalnızca Chromium'da mevcuttur. Ekran paylaşımı masaüstü
  tarayıcı gerektirir. Öğrenci telefondan katılabilir; telefon görünümü Chromium'un telefon öykünmesiyle test edildi,
  gerçek iPhone/Android cihazda denenmedi.

## Hızlı başlangıç (yerel)

Gereksinim: Node.js ≥ 22.12

Aşağıdaki geliştirici/sunucu kurulumu klasik öğretmen girişini kullanır. Çift tıklanan ücretsiz başlatıcıda şifre adımı yoktur.

```bash
npm install
npm run setup          # .env oluşturur, güçlü bir öğretmen şifresi üretir ve BİR KEZ ekrana yazar
npm run dev            # http://localhost:5173
```

Kendi şifrenizi seçmek için: `npm run setup -- --password "şifreniz" --name "Ayşe Hoca"`.

Akış: giriş yap → **Yeni ders** → davet bağlantısını kopyala → öğrenciye gönder → öğrenci kapıyı çalınca **Kabul et**.

Aynı bilgisayarda denemek için davet bağlantısını gizli pencerede açın.
> Not: Tarayıcılar kamera/mikrofona yalnızca `localhost` veya HTTPS üzerinden izin verir. Başka bir cihazla
> denemek için `npm run ucretsiz` (HTTPS tünel) veya aşağıdaki üretim kurulumunu kullanın.

## Üretim kurulumu (kendi sunucunuz, ~10 dakika)

Gereksinim: Docker yüklü bir Linux VPS (grup SFU'su için CPU ve ağ kapasitesini ayrıca planlayın), bir alan adı (A kaydı → sunucu IP).

```bash
git clone <bu depo> derslink && cd derslink
npm ci
npm run setup -- --origin https://ders.ornek.com
echo "DOMAIN=ders.ornek.com"           >> .env
echo "PUBLIC_IP=$(curl -s https://api.ipify.org)" >> .env
docker compose up -d --build
```

Bu üç servis başlatır:

| Servis | Görev | Portlar |
|---|---|---|
| `caddy` | Otomatik Let's Encrypt HTTPS, ters vekil | 80/tcp, 443/tcp, 443/udp |
| `app` | Alekrythae-Liuaptr (salt-okunur dosya sistemi, root olmayan kullanıcı) | yalnızca iç ağ |
| `coturn` | TURN aktarımı (geçici kimlik bilgileri, özel ağlara aktarım yasak) | 3478/tcp+udp, 49160–49260/udp |

Güvenlik duvarında bu portları açın. Doğrulama: `curl https://ders.ornek.com/api/health`.
Ayrıntılar, güncelleme ve sorun giderme: `.claude/skills/deploy-production/SKILL.md`.

### Ayarlar (`.env`)

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `PUBLIC_ORIGIN` | — (üretimde zorunlu) | Sitenin tam adresi; Origin kontrolleri buna göre yapılır |
| `TOKEN_SECRET` | — (üretimde zorunlu) | Oturum/davet tokenlarını imzalar; değiştirmek tüm oturumları düşürür |
| `TEACHER_PASSWORD_HASH` | — (üretimde zorunlu) | `npm run hash-password -- "şifre"` çıktısı (tek tırnak içinde) |
| `TEACHER_NAME` | Öğretmen | Öğrencinin gördüğü ad |
| `TURN_SECRET`, `TURN_URLS` | — | Kendi coturn sunucunuz; compose bunları `DOMAIN`'den üretir |
| `CLOUDFLARE_TURN_KEY_ID`, `CLOUDFLARE_TURN_API_TOKEN` | — | Ücretsiz kotalı yönetilen TURN (Cloudflare Realtime); kısa ömürlü kimlik bilgileri sunucuda üretilir |
| `STUN_URLS` | Cloudflare + Google STUN | Ücretsiz adres keşfi sunucuları (medya bunlardan geçmez) |
| `TRUST_PROXY_HOPS` | — | Önünüzde N adet vekil sunucu varsa (ücretsiz mod 1 kullanır); gerçek istemci IP'si için |
| `FORCE_RELAY` | false | Tüm medya TURN üzerinden: taraflar birbirinin IP adresini görmez |
| `INVITE_TTL_HOURS` | 24 | Davet bağlantısının geçerlilik süresi (dersin süresi sınırsızdır) |
| `RECONNECT_GRACE_SECONDS` | 45 | Kopan katılımcının koltuğunun tutulduğu süre |
| `ROOM_IDLE_TTL_MINUTES` | 180 | Kimsenin bağlı olmadığı dersler bu süre sonra temizlenir |
| `TEACHER_SESSION_HOURS` | 12 | Öğretmen oturum süresi |

## Geliştirme

Ekran paylaşımı denetimi için `Alekrythae-Liuaptr-Ekran-Denetle.bat` dosyasını açın.
Araç, uygulamanın güncel öğretmen ekran yakalama bildirimini ve yerel Windows bulgularını gösterir;
bilgisayar genelinde izleme olmadığı garantisi vermez. [Kapsam ve kullanım](docs/SCREEN-MONITOR.md).

```bash
npm run check          # typecheck + lint + biçim kontrolü + birim/entegrasyon testleri
npm run build && npm run e2e   # iki Chromium: gerçek ses enerjisi, autoplay kurtarma, mikrofon yenileme
npm run e2e:group             # gerçek SFU ve birden fazla öğrenci (LIVEKIT_SERVER_BIN gerekir)
npm run e2e:startup           # tünel arızasında gerçek başlatıcı, panel, tekrar açılış ve kapanış
npm run e2e:cloudflare        # Cloudflare HTTPS paneli, davet, öğrenci kabulü ve medya (yerel test vekili)
# Çalışan gerçek Cloudflare tüneli üzerinde aynı senaryo: E2E_LIVE_CLOUDFLARE=1 npm run e2e:cloudflare
```

E2E senaryosu: hatalı şifre reddi → giriş → ders oluşturma → davetin adres çubuğundan silinmesi → bekleme
salonu/kabul → çift yönlü ses+görüntü → güvenlik kodu eşleşmesi → istatistikler → sohbet → tahta senkronu →
ekran paylaşımı + öğrencinin ekran üstüne çizimi → onaylı dosya aktarımı → sayfa yenilemede salona düşmeden
geri dönüş → dersi bitirme → kullanılmış davetin geçersizliği. Ekran görüntüleri `e2e/artifacts/` altına yazılır.

Belgeler:
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — katmanlar, akışlar, tasarım kararları
- [docs/SECURITY.md](docs/SECURITY.md) — tehdit modeli ve kontroller
- [CLAUDE.md](CLAUDE.md) — kod tabanı haritası, değişmezler, Claude Code ajan ve skill'leri

### Claude Code ajanları ve skill'leri

`.claude/agents/` altında alanına odaklı 6 ajan (WebRTC/medya, sinyal/backend, arayüz, güvenlik denetçisi
(salt-okunur), test, DevOps) ve `.claude/skills/` altında 7 tekrarlanabilir iş akışı (çalıştırma, yeni P2P mesajı,
yeni sinyal mesajı, WebRTC hata ayıklama, medya kalitesi ayarı, güvenlik kontrol listesi, üretime dağıtım) bulunur.

## Lisans

Bu proje **TheDEvorger Universal Proprietary Software License 1.3** (`LicenseRef-TheDEvorger-UPSL-1.3`)
kapsamındadır; tam metin için [LICENSE.md](LICENSE.md) dosyasına bakın. Kaynak kodun herkese açık olması
kullanım, değiştirme veya dağıtım hakkı vermez. Bağımlılıkların lisansları kendi paketlerindedir.
