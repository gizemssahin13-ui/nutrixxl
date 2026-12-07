// Sesle giriş: tarayıcının konuşma tanıma özelliği (Safari/Chrome). Desteklenmiyorsa klavye diktesi kullanılır.
// Not: Tarayıcılar sesi tanıma için kendi sunucularına (Apple/Google) gönderebilir.
//
// iPhone Safari'de bilinen davranış: her sonuç o ana kadarki konuşmanın TAMAMINI içerir ve aynı cümle
// birden çok kez "kesin" olarak gelir. Bu yüzden metin olaylar arasında biriktirilmez; her olayda
// tüm sonuç listesinden sıfırdan kurulur ve tekrarlar temizlenir.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function voiceSupported() { return !!SR; }

const low = s => String(s).toLocaleLowerCase('tr-TR').replace(/[.,!?;:]/g, '').replace(/\s+/g, ' ').trim();

/** Ardışık tekrar eden kelime gruplarını teke indirir: "iki yumurta iki yumurta" → "iki yumurta" */
export function collapseRepeats(text) {
  let words = String(text).trim().split(/\s+/).filter(Boolean);
  let changed = true;
  while (changed) {
    changed = false;
    for (let n = Math.floor(words.length / 2); n >= 1; n--) {
      for (let i = 0; i + 2 * n <= words.length; i++) {
        const a = words.slice(i, i + n).map(low).join(' ');
        const b = words.slice(i + n, i + 2 * n).map(low).join(' ');
        // tek kelimelik tekrarda sayıları koru ("iki iki" nadiren kasıtlıdır ama "100 100" olabilir)
        if (a === b && (n > 1 || !/^\d+$/.test(a))) { words.splice(i + n, n); changed = true; break; }
      }
      if (changed) break;
    }
  }
  return words.join(' ');
}

/** Tanıma sonuç listesini tek metne çevirir (iOS'taki birikimli sonuçlar dahil) */
export function mergeTranscripts(list) {
  let out = '';
  for (const raw of list) {
    const t = String(raw || '').trim();
    if (!t) continue;
    const lo = low(out), lt = low(t);
    if (!lo) { out = t; continue; }
    if (lt.startsWith(lo)) { out = t; continue; }          // yeni sonuç öncekinin devamı (iOS)
    if (lo.includes(lt)) continue;                         // zaten var
    // örtüşme: önceki metnin sonu, yeninin başı ile aynıysa birleştir
    const ow = out.split(/\s+/), tw = t.split(/\s+/);
    let k = Math.min(ow.length, tw.length);
    for (; k > 0; k--) if (low(ow.slice(-k).join(' ')) === low(tw.slice(0, k).join(' '))) break;
    out = (out + ' ' + tw.slice(k).join(' ')).trim();
  }
  return collapseRepeats(out);
}

export function startVoice({ onText, onEnd, onError }) {
  if (!SR) { onError?.('Ses tanıma desteklenmiyor.'); return null; }
  let rec;
  try { rec = new SR(); } catch { onError?.('Ses tanıma başlatılamadı.'); return null; }
  rec.lang = 'tr-TR';
  // iOS'ta sürekli mod tekrar üretir; tek konuşma modunda daha temiz sonuç verir
  rec.continuous = !IOS;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  let stopped = false, last = '';
  rec.onresult = e => {
    const parts = [];
    for (let i = 0; i < e.results.length; i++) parts.push(e.results[i][0].transcript);
    const text = mergeTranscripts(parts);
    if (text && text !== last) { last = text; onText?.(text); }
  };
  rec.onerror = e => {
    if (e.error === 'aborted') return;
    const m = e.error === 'not-allowed' || e.error === 'service-not-allowed'
      ? 'Mikrofon izni verilmedi veya bu modda ses tanıma kapalı. Kutuya dokunup klavyedeki 🎤 tuşuyla konuşabilirsin.'
      : e.error === 'no-speech' ? 'Ses algılanmadı. Tekrar dene veya klavyedeki 🎤 tuşunu kullan.'
        : e.error === 'network' ? 'Ses tanıma için internet gerekiyor. Klavyedeki 🎤 tuşu çevrim dışı da çalışabilir.'
          : 'Ses tanıma çalışmadı (' + e.error + '). Klavyedeki 🎤 tuşuyla konuşabilirsin.';
    stopped = true;
    onError?.(m);
  };
  rec.onend = () => { if (!stopped) onEnd?.(last); };
  try { rec.start(); } catch { onError?.('Ses tanıma başlatılamadı.'); return null; }
  return { stop: () => { try { rec.stop(); } catch {} } };
}
