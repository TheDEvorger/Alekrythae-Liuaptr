# Alekrythae-Liuaptr güvenlik modeli

## 1. Korunan varlıklar

| Varlık | Neden önemli |
|---|---|
| Ders içeriği: ses, görüntü, ekran, sohbet, tahta, dosyalar, kayıtlar | Öğrenci/öğretmen mahremiyeti, ekranda görünebilecek kişisel veriler |
| Öğretmen hesabı | Ele geçirilirse ders açma, öğrenci kabul etme, davet üretme |
| Davet bağlantıları | Derse (bekleme salonuna) erişim yolu |
| Katılımcı IP adresleri | P2P'de karşı tarafa görünür (bkz. `FORCE_RELAY`) |

## 2. Saldırgan modeli

| Saldırgan | Yetenek | Hedefimiz |
|---|---|---|
| İnternetteki rastgele kişi | Sunucuya istek atar, bağlantı tahmin eder | Hiçbir derse/hesaba erişemez, sunucuyu kolayca düşüremez |
| Davet bağlantısını ele geçiren kişi | Geçerli davet tokenı | En fazla kapıyı çalar; öğretmen kabul etmeden hiçbir şey göremez/duyamaz |
| Kötü niyetli karşı katılımcı | Kendi tarayıcısını değiştirip istediği DataChannel/sinyal mesajını gönderir | Karşı tarafın tarayıcısında kod çalıştıramaz, belleği tüketemez, izinsiz dosya yazdıramaz, rolünü yükseltemez |
| Ağ dinleyicisi (aynı Wi-Fi, ISS) | Trafiği görür/değiştirir | İçerik okunamaz (TLS + DTLS-SRTP); oturum çalınamaz |
| Kötü niyetli kötü/ele geçirilmiş sinyal sunucusu | SDP'yi değiştirebilir | MITM girişimi güvenlik kodu (SAS) karşılaştırmasıyla fark edilir |

**Kapsam dışı:** ele geçirilmiş uç cihazlar (kötü amaçlı tarayıcı eklentisi, ekran kaydedici), öğretmenin kendi
sunucusunun root erişimiyle ele geçirilmesi (bu durumda istemci kodu da değiştirilebilir), büyük hacimli DDoS
(bunun için Cloudflare vb. bir ağ katmanı gerekir).

## 3. Kontroller

### Kimlik doğrulama ve oturum
- Öğretmen şifresi **scrypt** (N=2^15, r=8, p=1, 16 bayt tuz) ile hash'lenir; `.env`'de düz şifre tutulmaz.
  Üretimde `TOKEN_SECRET`, `TEACHER_PASSWORD_HASH`, `PUBLIC_ORIGIN` yoksa sunucu **başlamaz**.
- Giriş: IP başına 5 dakikada 8 deneme; başarısız denemede 400–600 ms rastgele gecikme; sabit zamanlı karşılaştırma.
- Oturum çerezi: `HttpOnly`, `SameSite=Strict`, HTTPS'te `Secure`, süreli. JavaScript'ten okunamaz.
- Tüm tokenlar `HMAC-SHA256(TOKEN_SECRET)` ile imzalı zarflardır; `typ` alanı (teacher / invite / resume) MAC'e
  dahildir → bir tür token başka bir tür yerine kullanılamaz. Hepsinin `exp`'i vardır.

### Davet ve bekleme salonu
- Davet tokenı URL'nin **fragmanında** (`/j/<oda>#<token>`): tarayıcı fragmanı sunucuya, vekillere veya loglara
  göndermez, `Referer`'a koymaz. Sayfa açılır açılmaz adres çubuğundan silinir (ekran paylaşımında sızmaz).
- Geçerli davet yalnızca **bekleme salonuna** sokar; öğretmen adı görüp onaylamadan sinyal aktarılmaz.
- Davet `inviteVersion`'a bağlıdır: "yeni davet" veya "öğrenciyi çıkar" eski tüm bağlantıları anında geçersiz kılar.
  Ders bitince davet de geçersizdir.
- Birebir oda kapasitesi 1+1; grup SFU yapılandırıldığında 1+50. Bekleme salonu 50 kişiyle sınırlı (salon taşırma saldırısı).

### Web uygulaması
- **CSP:** `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:;
  connect-src 'self'; worker-src 'self' blob:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self';
  frame-ancestors 'none'`. Satır içi betik/stil yok.
- `Permissions-Policy`: kamera, mikrofon, ekran yakalama, tam ekran, hoparlör seçimi yalnızca `self`; konum,
  ödeme, USB vb. kapalı. `Referrer-Policy: no-referrer`. HTTPS'te HSTS.
- **CSRF:** durum değiştiren tüm `/api` istekleri izinli `Origin` başlığı gerektirir (+ `SameSite=Strict`).
- **Kullanıcı içeriği:** React metin olarak basar; `innerHTML` kullanılmaz. Sohbette yalnızca `http(s)` bağlantıları
  tıklanabilir (`rel="noopener noreferrer nofollow"`). İsim ve metinlerde kontrol ve yön (bidi) karakterleri
  temizlenir (dosya adı `exe.pdf` aldatmacası vb.).

### WebSocket (sinyal)
- Upgrade **öncesinde** Origin kontrolü (Cross-Site WebSocket Hijacking'e karşı) → 403.
- Çerçeve boyutu en fazla 256 KB; ikili çerçeve reddedilir; 10 sn içinde geçerli `hello` gelmezse kapatılır.
- Bağlantı başına token bucket oran sınırı; aşımda 4029 ile kapatma. 20 sn heartbeat ile ölü bağlantı temizliği.
- Her çerçeve `clientMessageSchema` (zod) ile doğrulanır. Yetki sunucuda: yalnızca öğretmen kabul/ret/çıkarma/bitirme
  yapabilir; sinyal yalnızca aynı odadaki kabul edilmiş iki üye arasında aktarılır.

### Eşler arası (karşı tarayıcı güvenilmez)
- Medya **DTLS-SRTP** ile, DataChannel'lar **DTLS** ile uçtan uca şifrelidir; sunucu ve TURN içeriği çözemez.
- Her DataChannel mesajı `peerMessageSchema` + boyut sınırından (64 KB) geçer; geçmeyen atılır ve loglanır.
- Tahta: renkler `#rrggbb`, koordinatlar sonlu ve [-0.5, 1.5] aralığında, nokta ve çizgi sayıları sınırlı (bellek tüketme saldırısı).
- Dosya: alıcı açıkça **onaylamadan** tek bayt kabul edilmez; boyut sınırı (200 MB); bildirilen boyut aşılırsa iptal;
  SHA-256 doğrulaması; blob türü daima `application/octet-stream` (tarayıcı HTML/SVG olarak yorumlamaz);
  dosya adından yol ayırıcıları ve kontrol karakterleri temizlenir.
- **Güvenlik kodu (SAS):** iki tarafın DTLS sertifika parmak izinden türetilen 6 emoji. İki ekranda aynıysa
  aradaki DTLS uçları gerçekten karşı taraftır; sinyal sunucusu SDP'yi değiştirip araya girmiş olsaydı kodlar farklı
  olurdu.

### Ücretsiz mod (Cloudflare hızlı tünel, `npm run ucretsiz`)
- Sunucu yalnızca `127.0.0.1`'e bağlanır; yerel ağdan doğrudan erişilemez, dışarıya yalnızca tünel üzerinden açılır.
- Başlatıcıdaki yerel giriş yalnızca öğretmenin bilgisayarından tek kullanımlık giriş bileti üretir.
  Cloudflare adresi hazır olduğunda form bileti HTTPS üzerinden o adrese gönderir; öğretmen paneli ve
  öğrenci davetleri `https://….trycloudflare.com` adresini kullanır. Bilet hem kaynağına hem hedef
  adrese bağlıdır; URL'ye veya dosyaya yazılmaz. HTTPS oturum çerezi `Secure`, `HttpOnly`, `SameSite=Strict` olur.
- Hız sınırları gerçek istemci IP'sine göre çalışır (`TRUST_PROXY_HOPS=1`: yalnızca tünelin eklediği
  `X-Forwarded-For` girdisine güvenilir; istemcinin sahte eklediği girdiler yok sayılır).
- `https://<rastgele>.trycloudflare.com` adresi **gizli değildir**; güvenlik adresin bilinmemesine değil, şifreye,
  imzalı davetlere ve öğretmen onayına dayanır.
- **TLS'i Cloudflare sonlandırır.** Cloudflare teknik olarak **kontrol trafiğini** görebilir: öğretmen girişi,
  oturum çerezi, davet tokenları, ad/ders başlığı, SDP/ICE (IP adresleri dahil). **Ses, görüntü, ekran, sohbet,
  tahta ve dosyalar uçtan uca şifreli kalır** (DTLS-SRTP/DTLS); SDP'ye müdahale güvenlik kodu (SAS)
  karşılaştırmasıyla fark edilir. Bu güven seviyesi kabul edilemezse kendi sunucunuzu (Docker + Caddy) kullanın.
- `cloudflared`, Cloudflare'in resmi GitHub sürümlerinden HTTPS ile indirilir (ya da sistemde kurulu olan kullanılır);
  ayrıca sağlama toplamı doğrulaması yapılmaz.

### WhatsApp ile davet
- "WhatsApp ile gönder" düğmesi mesajı `https://wa.me/?text=…` bağlantısına koyar; bu nedenle davet metni
  (token dahil) düğmeye basıldığında **WhatsApp'ın (Meta) sunucusuna URL parametresi olarak** gider. Mesajın
  kendisi WhatsApp'ta uçtan uca şifrelidir. Davet tokenı yalnızca kapıyı çaldırır; öğretmen onayı olmadan derse
  girilemez ve "Bağlantıyı yenile" eski tokenı anında iptal eder.
- WhatsApp'ın bağlantı önizlemesi yalnızca `/j/<oda>` yolunu çeker (fragman gönderilmez) ve genel bir başlık görür;
  ders adı veya token önizlemeye girmez.

### Cloudflare TURN (isteğe bağlı)
- Uzun ömürlü API anahtarı yalnızca sunucuda durur; tarayıcılara en fazla 24 saatlik, sunucunun arka planda
  yenilediği kimlik bilgileri verilir ve bunlar **yalnızca öğretmenin kabul ettiği** katılımcılara gönderilir.
- Kimlik bilgileri bu süre boyunca katılımcılar arasında ortaktır; kötü niyetli bir katılımcı süre dolana kadar
  ücretsiz kotayı tüketebilir. Şüphede Cloudflare panelinden anahtarı yenileyin.
- Cloudflare API'si erişilemezse sistem sessizce yalnızca STUN'a düşer; sinyal akışı asla bloklanmaz.

### Kayıt
- Kayıt düğmesi yalnızca öğretmende vardır; kayıt başladığında öğrencinin ekranında **"Bu ders kaydediliyor"**
  göstergesi çıkar. Bu bir şeffaflık özelliğidir, teknik bir engel değildir: her katılımcı (değiştirilmiş bir istemci
  veya harici ekran kaydedici ile) karşı tarafa haber vermeden kayıt yapabilir.
- Kayıt dosyası doğrudan öğretmenin diskine yazılır; sunucuya veya buluta gitmez.

### Altyapı
- TURN (coturn): yalnızca `use-auth-secret` ile **geçici** kimlik bilgileri (varsayılan 12 saat, HMAC-SHA1 TURN REST
  standardı); TLS 1.0/1.1 kapalı; kullanıcı/toplam kota; **özel ve ayrılmış IP aralıklarına aktarım yasak**
  (TURN üzerinden iç ağınıza veya bulut metadata servisine erişilemez).
- `FORCE_RELAY=true`: tüm medya TURN üzerinden akar, taraflar birbirinin IP adresini görmez.
- Konteyner: root olmayan `node` kullanıcısı, salt-okunur dosya sistemi, `cap_drop: ALL`, `no-new-privileges`,
  uygulama portu dışarı açık değil (yalnızca Caddy üzerinden).
- Loglar: `cookie`, `authorization`, `set-cookie` redakte; davet tokenı URL'de olmadığı için loga düşmez.
- `.env` `npm run setup` ile 600 izinle oluşturulur ve `.gitignore`'dadır.

## 4. Bilinen sınırlar ve kalan riskler

| Konu | Açıklama | Azaltma |
|---|---|---|
| SAS 36 bit | Kötü niyetli bir sinyal sunucusu, bağlantı kurulumu sırasında gerçek zamanlı olarak ~2^36 DTLS anahtarı üretip eşleşen kod arayabilir. Taahhüt (commitment) şemalı ZRTP kadar güçlü değildir. | Pratikte ciddi hesaplama gerektirir ve yalnızca sunucuyu ele geçiren biri deneyebilir. Gerekirse SAS uzunluğu `SAFETY_CODE_LENGTH` ile artırılabilir. |
| Tek öğretmen hesabı, 2FA yok | Şifre sızarsa hesap ele geçer. | Uzun rastgele şifre (`npm run setup` üretir), oran sınırı, kısa oturum süresi. `TOKEN_SECRET` değiştirmek tüm oturumları düşürür. |
| Davet bağlantısının paylaşılması | Bağlantıyı alan herkes kapıyı çalabilir. | Öğretmen onayı zorunlu; yeni davet eskisini iptal eder; davet süresi `INVITE_TTL_HOURS`. |
| P2P'de IP görünürlüğü | Doğrudan bağlantıda taraflar birbirinin IP'sini görür. | `FORCE_RELAY=true`. |
| Ücretsiz modda üçüncü taraf | Cloudflare tünel üzerinden kontrol trafiğini (giriş, davet, SDP) görebilir; hızlı tünelin çalışma garantisi yoktur. | Medya/sohbet/dosya yine uçtan uca şifreli; SAS kontrolü. Daha sıkı ihtiyaçta kendi sunucunuz. |
| Bellek içi durum | Sunucu yeniden başlarsa açık dersler biter. | Güncellemeleri ders dışı saatlerde yapın. |
| Uygulama katmanı DDoS | Oran sınırları kötüye kullanımı yavaşlatır, büyük hacimli saldırıyı durdurmaz. | Gerekirse önüne bir DDoS koruma katmanı. |
| Kayıt ve mevzuat | Uygulama öğrenciyi bilgilendirir; KVKK/GDPR kapsamındaki açık rıza ve saklama yükümlülükleri öğretmene aittir. | Kayıt öncesi öğrenciden (reşit değilse velisinden) izin alın. |

## 5. Doğrulama

- Otomatik: `npm test` (token, şifre, oran sınırı, şema, CSRF, CSWSH, güvenlik başlıkları, hub yetki senaryoları),
  `npm run e2e` (davetin adres çubuğundan silinmesi, kullanılmış davetin reddi, CSP ihlali olmaması).
- Elle: `.claude/skills/derslink-security-checklist/` ve `security-auditor` ajanı.

## 6. Güvenlik açığı bildirimi

Bir açık bulursanız lütfen herkese açık bir issue açmak yerine depo sahibine doğrudan bildirin.


## Grup SFU güvenliği

LiveKit erişim tokenı yalnızca öğretmen tarafından kabul edilmiş katılımcının welcome mesajında verilir.
Token odasına ve kimliğine bağlıdır; öğrenciye yönetici yetkisi verilmez. Grup anahtarı öğretmenin
tarayıcısında üretilir, davetin fragmanına eklenir, uygulama API'sine gönderilmez. Öğretmen tarayıcısı
anahtarı sayfa yenilemesinde gönderilmiş davetler çalışmaya devam etsin diye `localStorage`'da tutar.
Ders bitince o odanın anahtarı silinir. Öğretmen paneli de her yenilemede sunucunun artık listelemediği
(bitmiş, süresi dolmuş, sunucu yeniden başladığı için kaybolmuş) odaların anahtarlarını siler. Öğrencinin
kopyası yalnızca sekmenin `sessionStorage`'ındadır ve ders bitince orada da silinir. WhatsApp paylaşımı
wa.me metin sorgusuna bütün daveti koyar; Meta davet tokenını **ve şifreleme anahtarını** görebilir.

Medya ve kontrol/dosya paketleri LiveKit SDK'sında E2EE ile korunur. WebSocket ve SDK sinyal mesajları
TLS ile taşınır; SFU katılımcı kimlikleri ve ağ metadatasını görebilir. Grup güvenlik kodu ortak anahtar
ve oda kimliğinin özetinden üretilir; birebir moddaki DTLS parmak izi kodundan farklıdır.

Kendi sunucunuzda LiveKit v1.14.0+ ve token_revocation.enabled=true zorunludur. Uygulama tokenları
600 saniyedir; iptal kayıtları 11m10s tutulur. RemoveParticipant çağrısı revoke_token_ts alanını
şimdiki Unix saniyesi + 1 olarak gönderir. Ders bitirilirken önce bütün üye kimlikleri iptal edilir,
sonra roomCreate yetkili token ile DeleteRoom çağrılır. Odayı silmek tek başına token iptali değildir.

Kontrol paketleri 12 KB parçalarla iletilir, 64 KB toplam sınır ve sınırlı zamanlı birleştirme uygulanır.
Dosya parçaları 4 bayttan büyük ve FILE_CHUNK_BYTES+4 değerinden küçük/eşit olmalıdır.
Ayrılan katılımcıların boş dosya geçmişi temizlenir; tamamlanmış geçmiş aktarım bağlantısını tutmadan sınırlandırılır.
Grup kurulumu ve medya portları: [GROUP-SETUP.md](GROUP-SETUP.md).


## Yerel başlatıcıda şifresiz öğretmen girişi

Ücretsiz başlatıcı, yalnızca loopback HOST ile açılan LOCAL_TEACHER_MODE kullanır. Bu modda
öğretmen bilgisayarına erişim güven sınırıdır; internet adresini bilen kişiler öğretmen olmaz.
/host, /host/start.js ve /host/status gerçek TCP eşinin loopback olmasını, Host alanının yerel portla
eşleşmesini ve Forwarded/x-forwarded/CF başlıklarının bulunmamasını zorunlu tutar.

Yerel /host sayfası 256 bitlik, 120 saniyelik, tek kullanımlık bir bilet üretir. Bilet bellekte hash olarak
tutulur ve yerel sayfanın tam Origin değerine bağlanır. En fazla sekiz bekleyen bilet tutulur.
Tarayıcı bileti yalnızca POST gövdesinde yayın adresine gönderir; URL, kısayol, log veya localStorage
bilet içermez. CSP yalnızca kendi betiğine ve ayarlı yayın originine form gönderimine izin verir.
Bu yerel sayfa Referrer-Policy: origin kullanır; aksi halde tarayıcı form POST Origin değerini null
yapabilir. Yerel sayfanın URL'si gizli bilgi içermez. Diğer sayfalarda no-referrer devam eder.

/api/auth/launch için CSRF istisnası yalnızca tam loopback Origin ve gerçek dinleme portuna uygulanır;
tek kullanımlık bilet ayrıca zorunludur. Diğer API uçlarına taşınmaz. Oturum çerezi HttpOnly,
SameSite=Strict ve HTTPS'te Secure kalır. Yerel modda parola girişi kapalıdır; ayrı sunucu
kurulumlarında klasik parola yetkilendirmesi devam eder.

Başlatıcı aynı çalışma klasörü için işletim sisteminin tuttuğu loopback soketiyle tek örnek çalışır.
Başlatıcı kaydı yalnızca port/PID içerir. Metadata silinirken soket kilidi henüz bırakılmamıştır.
