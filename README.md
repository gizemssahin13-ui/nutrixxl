# NUTRIX — Kişisel Kalori ve Beslenme Takibi (PWA)

iPhone için, Safari'den ana ekrana eklenen, sunucusuz ve ücretsiz çalışan beslenme takip uygulaması.
Bütün kişisel veriler **sadece telefonda** (IndexedDB) tutulur; GitHub'a hiçbir kişisel veri yüklenmez.

## 1. GitHub Pages'te yayınlama

1. GitHub'da yeni bir depo oluştur (ör. `nutrix`). Depo **herkese açık** olabilir; içinde kişisel veri veya API anahtarı yoktur.
2. Bu ZIP'in içindeki **bütün dosya ve klasörleri** deponun köküne yükle (`index.html` kökte olmalı).
   - Web arayüzünde: *Add file › Upload files* → klasörleri sürükleyip bırak → *Commit*.
3. *Settings › Pages* → *Source: Deploy from a branch* → *Branch: main / (root)* → *Save*.
4. 1–2 dakika sonra adres hazır olur: `https://KULLANICIADIN.github.io/nutrix/`

## 2. iPhone'a kurulum

1. Adresi **Safari** ile aç.
2. Paylaş düğmesi › **Ana Ekrana Ekle** › *Ekle*.
3. Uygulamayı artık ana ekrandaki NUTRIX simgesinden aç.

> Önemli: Safari sekmesindeki veriler ile ana ekran uygulamasındaki veriler iOS'ta **ayrı** tutulur.
> Her zaman ana ekran simgesinden kullan. Safari sekmesinde tutulan veriler iOS tarafından bir süre kullanılmazsa silinebilir.

## 3. Güncelleme (veriler korunur)

1. Değişen dosyaları depoya yükle.
2. `sw.js` içindeki `VERSION` değerini artır (ör. `1.0.0` → `1.0.1`) ve `js/app.js` içindeki `VERSION` değerini de aynı yap.
3. Uygulama açıldığında üstte **"Yeni sürüm hazır › Güncelle"** şeridi çıkar.

Kayıtlar IndexedDB'de durur; Service Worker sadece uygulama dosyalarının önbelleğini değiştirir, verilere dokunmaz.
Yine de ayda bir **Profil › Veriler › Yedeği dışa aktar** ile yedek alman önerilir (Dosyalar uygulamasına kaydedilir).

## 4. Özellikler ve nasıl çalıştıkları

| Özellik | Nasıl | Ücretsiz mi? | İnternet |
|---|---|---|---|
| Profil, BMR/TDEE, makro hedefleri | Mifflin-St Jeor + aktivite katsayısı, cihaz içinde | Evet | Gerekmez |
| Market ürünü arama | Open Food Facts (Türkiye ürünleriyle sınırlı) | Evet | Gerekir |
| Ev yemekleri / temel gıdalar | Uygulama içi yerel liste (~130 kalem) | Evet | Gerekmez |
| Canlı barkod | ZXing, cihaz üzerinde + Open Food Facts | Evet | Ürün için gerekir |
| Besin etiketi okuma (OCR) | Tesseract.js Türkçe modeli, **cihaz üzerinde** | Evet | Sadece ilk indirmede |
| Ambalajdan ürün tanıma | Cihaz üzerinde OCR → olası eşleşmeleri arama (YZ bağlıysa Gemini) | Evet | Gerekir |
| Fotoğraftan yemek analizi | **Sadece** Gemini bağlantısıyla | Kendi ücretsiz anahtarınla | Gerekir |
| Asistan | Gemini bağlıysa gerçek YZ; değilse yerel hesaplayıcı (YZ değil) | Evet / kendi anahtarınla | Gemini için gerekir |
| Geçmiş, grafikler, tarifler, favoriler | Cihaz içinde | Evet | Gerekmez |

## 5. Yapay zekâ (isteğe bağlı)

Ücretsiz, güvenli ve iPhone tarayıcısında cihaz üzerinde çalışan, Türk yemeklerini tanıyabilen bir yapay zekâ modeli
şu an mevcut değil. Bu yüzden:

- **Bağlantısız:** Asistan, "yerel hesaplayıcı" olarak çalışır ve öyle etiketlenir. Fotoğraftan yemek analizi kapalıdır.
- **Bağlantılı:** *Profil › Yapay zekâ bağlantısı* bölümüne **kendi** Google Gemini API anahtarını gir
  (aistudio.google.com üzerinden ücretsiz alınır). Anahtar yalnızca telefonda saklanır, koda yazılmaz, yedek dosyasına da eklenmez.
  - Bu durumda yazdığın sorular ve çektiğin yemek/ambalaj fotoğrafları **Google'a gönderilir**.
  - Ücretsiz katmanın günlük/dakikalık sınırları vardır ve Google ücretsiz katmandaki içeriği ürün geliştirmede kullanabilir.
  - Model adı varsayılan `gemini-2.5-flash`; Google adı değiştirirse ayarlardan güncellenebilir.

## 6. Bilinen sınırlamalar

- **Open Food Facts** topluluk tarafından doldurulur: Türkiye'deki her ürün yoktur, bazılarında besin değeri veya görsel eksik/hatalı olabilir.
  Eksik ürünlerde uygulama değer uydurmaz; etiket okutarak veya elle girerek kendi kayıtlarına eklersin (barkoduyla birlikte saklanır).
- Open Food Facts arama sınırı yaklaşık **dakikada 10 arama**dır. Uygulama yazarken bekleme (debounce), önbellek ve eski istek iptali kullanır;
  çok hızlı art arda aramada kısa bir bekleme mesajı görebilirsin. Barkod sorguları bu sınırdan etkilenmez (dakikada 100).
- Ürün görseli olarak Open Food Facts'teki **ön yüz** fotoğrafı kullanılır; kalitesi ürüne göre değişir. Görsel yoksa sade bir ikon gösterilir.
- Yerel listedeki Türk yemeği değerleri **tahmini ev tarifi ortalamalarıdır** (uygulamada "tahmini" etiketiyle gösterilir).
- OCR, net ve düz çekilmiş etiketlerde iyi çalışır; parlak/kıvrık ambalajlarda değerleri kontrol etmen gerekir.
- İlk OCR kullanımında ~16 MB model indirilir (sonra çevrim dışı çalışır).

## 7. Dosya yapısı

```
index.html, manifest.json, sw.js, .nojekyll
css/app.css
js/app.js        arayüz ve ekranlar
js/calc.js       BMR/TDEE/makro/hedef tarih hesapları
js/store.js      IndexedDB, yedekleme
js/off.js        Open Food Facts istemcisi (arama, barkod, önbellek, hız sınırı)
js/foods-tr.js   yerel besin listesi
js/labelparse.js besin etiketi metni çözümleyici
js/camera.js     canlı barkod, fotoğraf, OCR
js/quickcalc.js  yerel yemek hesaplayıcısı
js/ai.js         isteğe bağlı Gemini bağlantısı
js/charts.js, js/ui.js, js/text.js
icons/           uygulama simgeleri
vendor/          ZXing (Apache-2.0), Tesseract.js (Apache-2.0) + Türkçe dil modeli
```

Bu uygulama tıbbi tavsiye vermez.
