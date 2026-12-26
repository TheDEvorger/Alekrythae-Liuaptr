<p align="center">
  <img src="docs/images/banner.webp" alt="Alekrythae-Liuaptr — güvenli, süresiz, uçtan uca şifreli canlı ders platformu" width="100%">
</p>

<p align="center">
  <a href="https://github.com/TheDEvorger/Alekrythae-Liuaptr/releases/latest"><img alt="Son sürüm" src="https://img.shields.io/github/v/release/TheDEvorger/Alekrythae-Liuaptr?style=for-the-badge&label=s%C3%BCr%C3%BCm&color=0b74b0"></a>
  <a href="https://github.com/TheDEvorger/Alekrythae-Liuaptr/actions/workflows/ci.yml"><img alt="Testler" src="https://img.shields.io/github/actions/workflow/status/TheDEvorger/Alekrythae-Liuaptr/ci.yml?branch=main&style=for-the-badge&label=testler"></a>
  <img alt="Uçtan uca şifreli" src="https://img.shields.io/badge/u%C3%A7tan_uca-%C5%9Fifreli-4fcdec?style=for-the-badge&logo=letsencrypt&logoColor=white">
  <img alt="WebRTC" src="https://img.shields.io/badge/WebRTC-P2P_%2B_SFU-0b74b0?style=for-the-badge&logo=webrtc&logoColor=white">
  <img alt="Node.js 22.12+" src="https://img.shields.io/badge/Node.js-22.12%2B-3c873a?style=for-the-badge&logo=nodedotjs&logoColor=white">
  <a href="LICENSE.md"><img alt="Lisans" src="https://img.shields.io/badge/lisans-UPSL_1.3-ff6a3d?style=for-the-badge"></a>
</p>

<p align="center">
  <b>Birebir ve grup dersleri için güvenli, süresiz, tarayıcı tabanlı canlı ders platformu.</b><br>
  Öğrenci için kurulum ve hesap yok: davet bağlantısına dokunur, ders tarayıcıda açılır.
</p>

<p align="center">
  <a href="#ozellikler">Özellikler</a> ·
  <a href="#ekran-goruntuleri">Ekran görüntüleri</a> ·
  <a href="#nasil-calisir">Nasıl çalışır</a> ·
  <a href="#hizli-baslangic">Hızlı başlangıç</a> ·
  <a href="#guvenlik">Güvenlik</a> ·
  <a href="#kendi-sunucunuz">Kendi sunucunuz</a> ·
  <a href="#gelistirme">Geliştirme</a>
</p>

<p align="center">
  <img src="docs/images/lesson-screen.webp" alt="Canlı ders: ekran paylaşımı, ekran üzerine çizim ve sohbet" width="92%">
  <br><sub>Öğretmen ekranını paylaşıyor, formülü ekranın üzerinde işaretliyor; öğrencinin sorusu sohbette.</sub>
</p>

> [!NOTE]
> **Birebir modda** ses, görüntü ve ekran iki tarayıcı arasında doğrudan (P2P) akar. **Grup modunda** bir öğretmen
> ve en fazla **50 öğrenci**, uçtan uca şifreli bir LiveKit SFU üzerinden bağlanır
> ([grup kurulumu](docs/GROUP-SETUP.md)). Öğretmen paneli etkin ders kapasitesini gösterir.

<a id="ozellikler"></a>

## ✨ Öne çıkanlar

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>⏱️ Süre sınırı yok</h3>
      Ders süresi, ekran paylaşımı süresi ve ders sayısı sınırı yok. Grup kapasitesi 50 öğrencidir.
    </td>
    <td width="33%" valign="top">
      <h3>🔒 Uçtan uca şifreli</h3>
      Birebirde DTLS-SRTP ile doğrudan, grupta tarayıcıda şifrelenip SFU üzerinden. Sunucu dersi göremez, duyamaz.
    </td>
    <td width="33%" valign="top">
      <h3>🎙️ Konuşma önce gelir</h3>
      Opus 48 kHz, FEC açık, DTX kapalı (kelime başı kırpılmaz), RED yedekli ses ve ağda yüksek öncelik.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>🖥️ Keskin ekran paylaşımı</h3>
      "Metin / kod" modu kod, PDF ve tabloyu net tutar; "Video" modu akıcılığı. Sekme ve sistem sesi paylaşılabilir.
    </td>
    <td valign="top">
      <h3>✏️ Ekran üzerine çizim</h3>
      Paylaşılan ekranın üstüne iki taraf da işaret koyar: "şuraya tıkla" demek yerine gösterirsiniz.
    </td>
    <td valign="top">
      <h3>🧑‍🏫 Ortak tahta</h3>
      Kalem, vurgulayıcı, iz bırakmayan lazer işaretçi, renkler, kalınlık ve geri al; anlık senkron.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>📁 Dosya aktarımı</h3>
      Dosya başına 200 MB, alıcı onayı ve SHA-256 bütünlük doğrulaması. Birebirde P2P, grupta şifreli SFU.
    </td>
    <td valign="top">
      <h3>🎬 Yerel ders kaydı</h3>
      Ekran, kamera ve ses tek videoda, doğrudan öğretmenin diskine (bulut yok). Öğrenciye bildirim gider.
    </td>
    <td valign="top">
      <h3>🎻 Müzik modu</h3>
      Enstrüman ve şan dersleri için yankı/gürültü bastırma kapanır; stereo ve 128 kbps.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>🚪 Bekleme salonu</h3>
      Davet bağlantısı yalnızca kapıyı çaldırır; derse kimin gireceğine öğretmen karar verir.
    </td>
    <td valign="top">
      <h3>🛡️ Güvenlik kodu</h3>
      İki ekrandaki emoji kodu aynıysa araya giren kimse yok, sunucu dahil.
    </td>
    <td valign="top">
      <h3>📶 Kopmaya dayanıklı</h3>
      Wi-Fi → 4G geçişi, kısa kopmalar ve sayfa yenileme dersi bitirmez; koltuk 45 saniye tutulur.
    </td>
  </tr>
  <tr>
    <td colspan="3" valign="top">
      <h3>⏱️ Ortak kronometre</h3>
      Ders ekranının sol üstünde: öğretmen başlatır, durdurur ve sıfırlar; öğrenciler aynı süreyi görür.
    </td>
  </tr>
</table>

**Klavye kısayolları:** <kbd>M</kbd> mikrofon · <kbd>V</kbd> kamera · <kbd>S</kbd> ekran paylaş · <kbd>B</kbd> tahta ·
<kbd>A</kbd> ekran üzerine çiz · <kbd>C</kbd> sohbet · <kbd>F</kbd> tam ekran · <kbd>Ctrl</kbd>+<kbd>Z</kbd> çizimi geri al

<a id="ekran-goruntuleri"></a>

## 🖼️ Ekran görüntüleri

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/dashboard.webp" alt="Öğretmen paneli">
      <br><b>Öğretmen paneli</b><br><sub>Tek tıkla ders oluşturun, daveti WhatsApp ile gönderin.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/waiting-room.webp" alt="Bekleme salonu ve kabul">
      <br><b>Bekleme salonu</b><br><sub>Öğrenci kapıyı çalar; siz <i>Kabul et</i> deyince içeri girer.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/lesson-board.webp" alt="Ortak tahta ve bağlantı kalitesi paneli">
      <br><b>Ortak tahta + bağlantı kalitesi</b><br><sub>Gecikme, paket kaybı, P2P mi TURN mü: sorun anında görünür.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/group.webp" alt="Grup dersi">
      <br><b>Grup dersi</b><br><sub>50 öğrenciye kadar; her öğrenci tek tıkla çıkarılabilir.</sub>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="62%" valign="middle">
      <h3>📱 Öğrenci telefondan katılır</h3>
      <p>Uygulama indirmek, hesap açmak yok. Öğrenci WhatsApp'tan gelen bağlantıya dokunur, adını yazar ve
      bekleme salonuna düşer. Öğretmen kabul edince ders telefonda açılır: paylaşılan ekran, üzerindeki çizimler,
      tahta, sohbet ve dosyalar.</p>
      <p>Davet bağlantısındaki gizli bilgiler adres çubuğundan hemen silinir; sonradan yapılan ekran
      paylaşımında görünmez.</p>
    </td>
    <td width="38%" align="center">
      <img src="docs/images/mobile.webp" alt="Telefondan katılan öğrencinin görünümü" width="260">
    </td>
  </tr>
</table>

<sub>Görseller gerçek uygulamadan otomatik alınır (<code>npm run shots</code>). Kameralar ve paylaşılan ekran
çizimdir: görüntülerde gerçek bir kişi yoktur.</sub>

<a id="nasil-calisir"></a>

## 🔄 Nasıl çalışır?

```mermaid
sequenceDiagram
    autonumber
    actor T as Öğretmen
    participant S as Sunucu<br/>(giriş + sinyal)
    actor O as Öğrenci
    T->>S: Ders oluşturur
    T-->>O: Davet bağlantısı (WhatsApp)
    O->>S: Kapıyı çalar
    S->>T: "Deniz katılmak istiyor"
    T->>S: Kabul et
    rect rgba(79, 205, 236, 0.15)
    T->>O: Ses · görüntü · ekran · tahta · dosya
    O->>T: Ses · görüntü · sohbet · çizim
    end
    Note over T,O: Uçtan uca şifreli: sunucu dersi göremez ve duyamaz
```

Sunucu yalnızca öğretmen girişini, bekleme salonunu ve bağlantı kurulum mesajlarını taşır. Ders içeriği
birebirde doğrudan iki tarayıcı arasında, grupta tarayıcıda şifrelenmiş olarak SFU üzerinden akar.

<a id="hizli-baslangic"></a>

## 🚀 Hızlı başlangıç: kendi bilgisayarınızdan, ücretsiz

Alekrythae-Liuaptr'i **kendi bilgisayarınızda** çalıştırıp Cloudflare'in ücretsiz "hızlı tünel" hizmetiyle
internete açabilirsiniz. Aylık ücret, süre sınırı, kayıt veya kredi kartı yoktur.

> [!TIP]
> Bu bölüm birebir mod içindir. **20+ öğrencili grup dersi için erişilebilir bir SFU gerekir**;
> [grup kurulumu](docs/GROUP-SETUP.md) bu ayrı adımı ve Docker seçeneğini açıklar.

**Bir kerelik hazırlık:** [nodejs.org](https://nodejs.org) adresinden **Node.js LTS** (22.12 veya üstü) sürümünü
kurun, [son sürümü](https://github.com/TheDEvorger/Alekrythae-Liuaptr/releases/latest) indirip bir klasöre çıkarın.

**Her ders öncesi:**

| | Adım |
|:-:|---|
| 1️⃣ | **Windows:** `Alekrythae-Liuaptr-Baslat.bat` dosyasına çift tıklayın. **Mac:** `Alekrythae-Liuaptr-Baslat.command` (ilk seferde sağ tık → Aç). **Terminal:** `npm run ucretsiz`. |
| 2️⃣ | İlk açılışta adınız sorulur. **Öğretmen paneliniz şifre istemeden otomatik açılır.** |
| 3️⃣ | Cloudflare adresi hazırlanırken bekleme ekranı görünür; hazır olunca panel **`https://….trycloudflare.com`** adresinde açılır. |
| 4️⃣ | **Yeni ders** → **WhatsApp ile gönder** → öğrenciyi seçip gönderin. |
| 5️⃣ | Öğrenci bağlantıya dokunur, adını yazar; siz **Kabul et** dersiniz. 🎉 |

Ders boyunca pencereyi açık bırakın; kapatınca ders biter. Aynı paneli tekrar açmak için aynı klasördeki
`Alekrythae-Liuaptr-Ogretmen.html` dosyasını açın. Başlatma dosyasına yeniden çift tıkladığınızda açık ders yoksa
eski oturum kapatılır ve **yeni bir Cloudflare adresi alınır**. Açık ders varsa bağlantıyı kesmemek için mevcut
panel açılır; yeni oturum başlatmak için önce açık dersleri bitirin. Adres henüz hazırlanıyorsa art arda tıklamak
beklemeyi sıfırlamaz. Öğrenci yalnızca ders davetini açar; şifre veya hesap gerekmez.

<details>
<summary><b>💡 Neden ücretsiz kalabiliyor?</b></summary>

<br>

Ses, görüntü, ekran, sohbet ve dosyalar iki tarayıcı arasında **doğrudan** akar. Tünelden yalnızca birkaç
kilobaytlık bağlantı kurulum mesajları geçer, bu yüzden bant genişliği maliyeti oluşmaz. Ders süresi ve ders sayısı
için Alekrythae-Liuaptr'te hiçbir sınır yoktur.

</details>

<details>
<summary><b>⚠️ Bilmeniz gerekenler (dürüst liste)</b></summary>

<br>

- **Bilgisayarınız ve bu pencere ders boyunca açık olmalı.** Zaten derste olduğunuz için bu genelde sorun değildir.
- **Adres her başlatmada değişir.** Daveti o gün, programı açtıktan sonra gönderin; önceki günün bağlantısı çalışmaz.
- Cloudflare'in hesapsız tüneli ücretsizdir ama **çalışma garantisi yoktur** ve Cloudflare kullanım koşullarına
  tabidir. Adres gecikirse bekleme ekranı açık kalır; bağlantı otomatik kontrol edilir. Tünel açılamaz veya
  kapanırsa otomatik yeniden denenir. Adres hazır olduğunda Cloudflare paneline geçilir.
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
kart doğrulaması ister ve kotaları değişebilir) ve ücretsiz bir alt alan adı (ör. DuckDNS) ile aşağıdaki Docker
kurulumu da ücret ödemeden çalışır. Bu seçenek kendi TURN sunucusunu da içerir.

</details>

<details>
<summary><b>🧪 Geliştirici olarak yerelde denemek</b></summary>

<br>

Aşağıdaki geliştirici/sunucu kurulumu klasik öğretmen girişini kullanır. Çift tıklanan ücretsiz başlatıcıda şifre adımı yoktur.

```bash
npm install
npm run setup          # .env oluşturur, güçlü bir öğretmen şifresi üretir ve BİR KEZ ekrana yazar
npm run dev            # http://localhost:5173
```

Kendi şifrenizi seçmek için: `npm run setup -- --password "şifreniz" --name "Ayşe Hoca"`.

Akış: giriş yap → **Yeni ders** → davet bağlantısını kopyala → öğrenciye gönder → öğrenci kapıyı çalınca **Kabul et**.
Aynı bilgisayarda denemek için davet bağlantısını gizli pencerede açın.

> Tarayıcılar kamera/mikrofona yalnızca `localhost` veya HTTPS üzerinden izin verir. Başka bir cihazla denemek
> için `npm run ucretsiz` (HTTPS tünel) veya aşağıdaki üretim kurulumunu kullanın.

</details>

## ⚖️ Dürüst karşılaştırma: Zoom / Teams'e göre

Alekrythae-Liuaptr **genel amaçlı bir toplantı aracı değil**, canlı dersler için odaklanmış bir araçtır.

<table>
  <tr>
    <th width="50%">✅ Daha iyi olduğu yerler</th>
    <th width="50%">🧭 Bilinçli sınırlar</th>
  </tr>
  <tr>
    <td valign="top">
      <ul>
        <li>Ders süresi ve özellik kilidi yok; yazılımda abonelik kontrolü yok.</li>
        <li>Yerel kayıt öğretmenin bilgisayarında kalır; grup modunda içerik şifreli olarak seçtiğiniz SFU üzerinden aktarılır.</li>
        <li>Öğrenci için hesap/indirme yok; tek bağlantı.</li>
        <li>Ses yolu birebir konuşma için ayarlı (FEC + RED + öncelik), müzik modu tek tıkla.</li>
        <li>Ekran üstüne ortak çizim, dosya aktarımı ve güvenlik kodu tek ekranda.</li>
        <li>Öğretmenin kendi bilgisayarında ya da kendi sunucusunda çalışır; ders içeriği bir bulut hizmetine yüklenmez.</li>
      </ul>
    </td>
    <td valign="top">
      <ul>
        <li><b>Grup modunda 1 öğretmen + en fazla 50 öğrenci; SFU ayarı yoksa 1+1 P2P.</b> LiveKit anahtarları ve erişilebilir medya sunucusu gerekir.</li>
        <li>Oda durumu sunucu belleğindedir: <b>sunucu yeniden başlatılırsa açık dersler biter</b> (kısa ağ kopmaları sorun değildir).</li>
        <li>Kısıtlayıcı ağlarda (okul/şirket güvenlik duvarı, bazı mobil operatörler) bağlantı için <b>TURN sunucusu gerekir</b>. Ücretsiz modda Cloudflare TURN (ücretsiz kota), Docker kurulumunda coturn kullanılır.</li>
        <li>Telefon/masaüstü uygulaması, telefonla arama, takvim entegrasyonu, bulut kaydı, canlı altyazı yok.</li>
        <li>Hedef tarayıcı güncel <b>Chrome / Edge</b> (uçtan uca testler Chromium'da koşar). Kod standart WebRTC API'leri kullanır ve Firefox/Safari için yedek yolları vardır, ancak bu tarayıcılar otomatik testte <b>doğrulanmadı</b>; sekme sesi paylaşımı ve diske akışlı kayıt zaten yalnızca Chromium'da mevcuttur. Ekran paylaşımı masaüstü tarayıcı gerektirir. Telefon görünümü Chromium'un telefon öykünmesiyle test edildi, gerçek iPhone/Android cihazda denenmedi.</li>
      </ul>
    </td>
  </tr>
</table>

<a id="guvenlik"></a>

## 🛡️ Güvenlik

| | |
|---|---|
| 🔐 **Uçtan uca şifreleme** | Birebirde DTLS-SRTP; grupta medya, sohbet ve dosyalar tarayıcıda şifrelenir. Şifreleme anahtarı uygulama sunucusuna hiç gönderilmez ve ders bitince tarayıcıdan silinir. |
| 🚪 **Onaylı giriş** | Davet bağlantısı imzalı ve sürelidir, yalnızca bekleme salonuna sokar. Derse giriş öğretmenin açık onayıyla olur; öğrenci çıkarılınca eski bağlantılar anında geçersizleşir. |
| 🕵️ **Sızıntısız davet** | Davet tokenı URL fragmanında taşınır (sunucuya ve loglara gitmez) ve adres çubuğundan hemen silinir. |
| 🛡️ **Güvenlik kodu** | İki ekrandaki emoji kodu karşılaştırılarak araya giren biri (sunucu dahil) fark edilir. |
| 🧱 **Sertleştirilmiş sunucu** | scrypt ile hash'li şifre, `HttpOnly` + `SameSite=Strict` çerez, sıkı CSP, Origin denetimi, hız sınırları; ağdan gelen her mesaj şemadan geçer. |
| 📡 **Güvenli TURN** | Yalnızca kısa ömürlü kimlik bilgileri; özel ağ aralıklarına aktarım yasak. |

Tehdit modeli ve tasarım gerekçeleri: [docs/SECURITY.md](docs/SECURITY.md).
**Bir güvenlik açığı bulursanız** lütfen herkese açık issue açmak yerine [LICENSE.md](LICENSE.md) içindeki
iletişim adresinden bildirin.

<a id="kendi-sunucunuz"></a>

## 🖥️ Kendi sunucunuz (~10 dakika)

Gereksinim: Docker yüklü bir Linux VPS (grup SFU'su için CPU ve ağ kapasitesini ayrıca planlayın), bir alan adı
(A kaydı → sunucu IP).

```bash
git clone https://github.com/TheDEvorger/Alekrythae-Liuaptr.git && cd Alekrythae-Liuaptr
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
Grup dersleri (LiveKit SFU) için: [docs/GROUP-SETUP.md](docs/GROUP-SETUP.md).

<details>
<summary><b>⚙️ Ayarlar (<code>.env</code>)</b></summary>

<br>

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

</details>

<a id="gelistirme"></a>

## 🧑‍💻 Geliştirme

Ekran paylaşımı denetimi için `Alekrythae-Liuaptr-Ekran-Denetle.bat` dosyasını açın. Araç, uygulamanın güncel
öğretmen ekran yakalama bildirimini ve yerel Windows bulgularını gösterir; bilgisayar genelinde izleme olmadığı
garantisi vermez. [Kapsam ve kullanım](docs/SCREEN-MONITOR.md).

```bash
npm run check                  # tür denetimi + lint + biçim kontrolü + birim/entegrasyon testleri
npm run build && npm run e2e   # iki Chromium: gerçek ses enerjisi, autoplay kurtarma, mikrofon yenileme
npm run e2e:group              # gerçek SFU ve birden fazla öğrenci (LIVEKIT_SERVER_BIN gerekir)
npm run e2e:startup            # tünel arızasında gerçek başlatıcı, panel, tekrar açılış ve kapanış
npm run e2e:cloudflare         # Cloudflare HTTPS paneli, davet, öğrenci kabulü ve medya (yerel test vekili)
npm run shots                  # README görsellerini docs/images altına yeniden üretir
# Çalışan gerçek Cloudflare tüneli üzerinde aynı senaryo: E2E_LIVE_CLOUDFLARE=1 npm run e2e:cloudflare
```

<details>
<summary><b>🔬 Uçtan uca test senaryosu</b></summary>

<br>

Hatalı şifre reddi → giriş → ders oluşturma → davetin adres çubuğundan silinmesi → bekleme salonu/kabul → çift
yönlü ses+görüntü → güvenlik kodu eşleşmesi → istatistikler → sohbet → telefon boyutunda sohbet paneli → kronometre
(başlatma, durdurma, sıfırlama) → tahta senkronu → ekran paylaşımı + öğrencinin ekran üstüne çizimi → onaylı dosya aktarımı → sayfa yenilemede salona
düşmeden geri dönüş → dersi bitirme → kullanılmış davetin geçersizliği. Ekran görüntüleri `e2e/artifacts/` altına
yazılır.

</details>

**Belgeler**

- 🏗️ [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — katmanlar, akışlar, tasarım kararları
- 🛡️ [docs/SECURITY.md](docs/SECURITY.md) — tehdit modeli ve kontroller
- 👥 [docs/GROUP-SETUP.md](docs/GROUP-SETUP.md) — grup dersleri ve LiveKit SFU
- 🤖 [CLAUDE.md](CLAUDE.md) — kod tabanı haritası, değişmezler, Claude Code ajan ve skill'leri

<details>
<summary><b>🤖 Claude Code ajanları ve skill'leri</b></summary>

<br>

`.claude/agents/` altında alanına odaklı 6 ajan (WebRTC/medya, sinyal/backend, arayüz, güvenlik denetçisi
(salt-okunur), test, DevOps) ve `.claude/skills/` altında 7 tekrarlanabilir iş akışı (çalıştırma, yeni P2P mesajı,
yeni sinyal mesajı, WebRTC hata ayıklama, medya kalitesi ayarı, güvenlik kontrol listesi, üretime dağıtım) bulunur.

</details>

## 📜 Lisans

Bu proje **TheDEvorger Universal Proprietary Software License 1.3** (`LicenseRef-TheDEvorger-UPSL-1.3`)
kapsamındadır; tam metin için [LICENSE.md](LICENSE.md) dosyasına bakın. Kaynak kodun herkese açık olması
kullanım, değiştirme veya dağıtım hakkı vermez. Ticari, kurumsal veya üretim kullanımı için izin ve iletişim
bilgileri lisans metnindedir. Bağımlılıkların lisansları kendi paketlerindedir.

<p align="center">
  <br>
  <img src="apps/web/public/favicon.png" alt="" width="44"><br>
  <sub><b>Alekrythae-Liuaptr</b> · Mavi Ay altında canlı dersler · © TheDEvorger</sub>
</p>
