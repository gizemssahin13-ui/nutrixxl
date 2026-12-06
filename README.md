# NUTRIX — Kişisel Kalori ve Beslenme Takibi (PWA)

iPhone için, Safari'den ana ekrana eklenen, sunucusuz ve ücretsiz çalışan beslenme takip uygulaması.
Bütün kişisel veriler **sadece telefonda** (IndexedDB) tutulur; GitHub'a hiçbir kişisel veri yüklenmez.

## 1. GitHub Pages'te yayınlama

1. GitHub'da yeni bir depo oluştur (ör. `nutrix`). Depo **herkese açık** olabilir; içinde kişisel veri veya API anahtarı yoktur.
2. Bu ZIP'i aç ve içindeki **bütün dosyaları** (klasör yok, hepsi tek düzeyde) deponun ana dizinine yükle.
   - Web arayüzünde: *Add file › Upload files* → bütün dosyaları seçip sürükle → *Commit changes*.
   - Aynı isimli dosyalar otomatik olarak yenisiyle değişir; eskileri silmene gerek yok.
3. *Settings › Pages* → *Source: Deploy from a branch* → *Branch: main / (root)* → *Save*.
4. 1–2 dakika sonra adres hazır olur: `https://KULLANICIADIN.github.io/nutrix/`

## 2. iPhone'a kurulum

1. Adresi **Safari** ile aç.
2. Paylaş düğmesi › **Ana Ekrana Ekle** › *Ekle*.
3. Uygulamayı artık ana ekrandaki NUTRIX simgesinden aç.

> Önemli: Safari sekmesindeki veriler ile ana ekran uygulamasındaki veriler iOS'ta **ayrı** tutulur.
> Her zaman ana ekran simgesinden kullan. Safari sekmesinde tutulan veriler iOS tarafından bir süre kullanılmazsa silinebilir.

## 2b. Android'e kurulum

1. Adresi **Chrome** ile aç.
2. Sağ üstteki ⋮ menüsü › **Uygulamayı yükle** (bazı telefonlarda *Ana ekrana ekle*).
   Uygulama içinde Profil › *Telefona yükle* bölümünde de bir düğme çıkabilir.
3. Android'de barkod tarama, tarayıcının yerleşik barkod okuyucusunu kullanır (daha hızlıdır).

## 3. Güncelleme (veriler korunur)

1. Değişen dosyaları depoya yükle.
2. `sw.js` içindeki `VERSION` değerini artır (ör. `1.1.0` → `1.1.1`) ve `app.js` içindeki `VERSION` değerini de aynı yap.
3. Uygulama açıldığında üstte **"Yeni sürüm hazır › Güncelle"** şeridi çıkar.

Kayıtlar IndexedDB'de durur; Service Worker sadece uygulama dosyalarının önbelleğini değiştirir, verilere dokunmaz.
Yine de ayda bir **Profil › Veriler › Yedeği dışa aktar** ile yedek alman önerilir (Dosyalar uygulamasına kaydedilir).

## 3b. Hedef tarih ve tempo

Hedef kilo ve tarih girdiğinde haftalık tempo **senin tarihine göre** hesaplanır. Tempo önerilen sınırı aşarsa uyarı ve daha güvenli bir tarih önerisi görürsün,
ama hesap senin tarihinle yapılır. İstersen Profil'den "Güvenli tempo"ya geçebilirsin. Tek istisna: günlük kalori kadınlarda 1200, erkeklerde 1500 kcal'nin
altına indirilmez; tarih bunu gerektiriyorsa ne kadar kalori gerektiği ve bu tabanla hangi tarihte ulaşacağın açıkça yazılır.

## 4. Özellikler ve nasıl çalıştıkları

| Özellik | Nasıl | Ücretsiz mi? | İnternet |
|---|---|---|---|
| Profil, BMR/TDEE, makro hedefleri | Mifflin-St Jeor + aktivite katsayısı, cihaz içinde | Evet | Gerekmez |
| Market ürünü arama | Open Food Facts (tüm dünya, Türkiye ürünleri üstte; ayarlardan "sadece Türkiye") | Evet | Gerekir |
| Su takibi, vücut ölçüleri, kilo yorumları | Cihaz içinde | Evet | Gerekmez |
| Karanlık mod | Sistem / Açık / Koyu | Evet | Gerekmez |
| Kayıtlı öğünler | Bir öğünü kaydet, tek dokunuşla tekrar ekle | Evet | Gerekmez |
| Ev yemekleri / temel gıdalar | Uygulama içi yerel liste (~130 kalem) | Evet | Gerekmez |
| Canlı barkod | ZXing, cihaz üzerinde + Open Food Facts | Evet | Ürün için gerekir |
| Besin etiketi okuma (OCR) | Tesseract.js Türkçe modeli, **cihaz üzerinde** | Evet | Sadece ilk indirmede |
| Ambalajdan ürün tanıma | Cihaz üzerinde OCR → olası eşleşmeleri arama (YZ bağlıysa Gemini) | Evet | Gerekir |
| Fotoğraftan yemek analizi | Seçilen yapay zekâ servisi (varsayılan: otomatik) | Evet | Gerekir |
| Asistan | Seçilen yapay zekâ servisi; ulaşılamazsa yerel hesaplayıcı | Evet | Gerekir |
| Geçmiş, grafikler, tarifler, favoriler | Cihaz içinde | Evet | Gerekmez |

## 5. Yapay zekâ

OpenAI'ın ChatGPT için anahtarsız ve ücretsiz resmî bir bağlantısı **yoktur**. NUTRIX bu yüzden şu seçenekleri sunar (Profil › Yapay zekâ):

- **Otomatik (önerilen)** — varsayılan, hiçbir şey girmen gerekmez. Sırayla ücretsiz servisleri dener (Pollinations'ın anahtarsız uç noktaları,
  sonra Puter). Bu servisler üçüncü taraflardır: istek sınırı koyabilir, yavaşlayabilir veya anahtarsız erişimi kapatabilir.
  Puter'a sıra gelirse bir kez giriş penceresi açılabilir. Hiçbiri cevap vermezse asistan yerel hesaplayıcıyla yanıt verir.
- **Puter (ücretsiz hesap)** — ilk kullanımda bir kez Puter hesabına giriş ister; GPT modellerini kullanır. Kullanım Puter hesabındaki bakiyeden düşer.
- **Google Gemini (kendi anahtarım)** — aistudio.google.com üzerinden ücretsiz anahtar. En tutarlı seçenek. Anahtar yalnızca telefonda saklanır, yedeğe eklenmez.
- **Kapalı** — hiçbir veri dışarı gönderilmez; asistan yerel hesaplayıcı olarak çalışır, fotoğraftan yemek analizi kapanır.

Açık olan seçenekte yazdığın sorular ve çektiğin yemek/ambalaj fotoğrafları o servise gönderilir.

## 6. Bilinen sınırlamalar

- **Open Food Facts** topluluk tarafından doldurulur: her ürün yoktur, bazılarında besin değeri veya görsel eksik/hatalı olabilir.
  Eksik ürünlerde uygulama değer uydurmaz; etiket okutarak veya elle girerek kendi kayıtlarına eklersin (barkoduyla birlikte saklanır).
- Open Food Facts arama sınırı yaklaşık **dakikada 10 arama**dır. Uygulama yazarken bekleme (debounce), önbellek ve eski istek iptali kullanır;
  çok hızlı art arda aramada kısa bir bekleme mesajı görebilirsin. Barkod sorguları bu sınırdan etkilenmez (dakikada 100).
- Ürün görseli olarak Open Food Facts'teki **ön yüz** fotoğrafı kullanılır; kalitesi ürüne göre değişir. Görsel yoksa sade bir ikon gösterilir.
- Yerel listedeki Türk yemeği değerleri **tahmini ev tarifi ortalamalarıdır** (uygulamada "tahmini" etiketiyle gösterilir).
- OCR, net ve düz çekilmiş etiketlerde iyi çalışır; parlak/kıvrık ambalajlarda değerleri kontrol etmen gerekir.
- İlk OCR kullanımında ~16 MB model indirilir (sonra çevrim dışı çalışır).

## 7. Dosya yapısı

Bütün dosyalar tek düzeydedir (klasör yok): `index.html`, `manifest.json`, `sw.js`, `app.css`, `app.js` ve diğer `.js` modülleri,
simgeler (`icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `maskable-512.png`),
barkod kütüphanesi (`zxing.min.js`, Apache-2.0) ve OCR dosyaları (`tesseract.min.js`, `worker.min.js`, `tesseract-core-*.wasm.js`, `tur.traineddata.gz`; Apache-2.0).

Bu uygulama tıbbi tavsiye vermez.
