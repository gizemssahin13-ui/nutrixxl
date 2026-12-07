// Sesle giriş: tarayıcının konuşma tanıma özelliği (Safari/Chrome). Desteklenmiyorsa klavye diktesi kullanılır.
// Not: Tarayıcılar sesi tanıma için kendi sunucularına (Apple/Google) gönderebilir.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

export function voiceSupported() { return !!SR; }

export function startVoice({ onText, onEnd, onError }) {
  if (!SR) { onError?.('Ses tanıma desteklenmiyor.'); return null; }
  let rec;
  try { rec = new SR(); } catch { onError?.('Ses tanıma başlatılamadı.'); return null; }
  rec.lang = 'tr-TR';
  rec.continuous = true;
  rec.interimResults = true;
  let finalText = '';
  rec.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) finalText += t + ' '; else interim += t;
    }
    onText?.((finalText + interim).trim());
  };
  rec.onerror = e => {
    const m = e.error === 'not-allowed' || e.error === 'service-not-allowed'
      ? 'Mikrofon izni verilmedi. Ayarlar › Safari › Mikrofon bölümünden izin verebilir veya klavyedeki 🎤 tuşunu kullanabilirsin.'
      : e.error === 'no-speech' ? 'Ses algılanmadı. Tekrar dene veya klavyedeki 🎤 tuşunu kullan.'
        : 'Ses tanıma çalışmadı (' + e.error + '). Klavyedeki 🎤 tuşuyla konuşabilirsin.';
    onError?.(m);
  };
  rec.onend = () => onEnd?.();
  try { rec.start(); } catch { onError?.('Ses tanıma başlatılamadı.'); return null; }
  return { stop: () => { try { rec.stop(); } catch {} } };
}
