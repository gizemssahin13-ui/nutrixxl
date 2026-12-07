// Türkçe metin normalleştirme ve bulanık eşleşme yardımcıları (saf fonksiyonlar)

const FOLD = { 'ç': 'c', 'ş': 's', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u', 'é': 'e', 'è': 'e', 'ä': 'a', 'ë': 'e' };

export function trLower(s) {
  return String(s ?? '').replace(/I/g, 'ı').replace(/İ/g, 'i').toLocaleLowerCase('tr-TR');
}

/** Küçük harf + Türkçe karakter katlama + noktalama temizleme */
export function norm(s) {
  return trLower(s)
    .replace(/[çşğıöüâîûéèäë]/g, c => FOLD[c] || c)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokens(s) {
  return norm(s).split(' ').filter(Boolean);
}

/** Damerau-Levenshtein (sınırlı) mesafe */
export function editDistance(a, b, max = 3) {
  if (a === b) return 0;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  let prev2 = null, prev = Array.from({ length: lb + 1 }, (_, i) => i);
  for (let i = 1; i <= la; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[lb];
}

function allowedTypos(len) {
  if (len >= 8) return 2;
  if (len >= 4) return 1;
  return 0;
}

/**
 * Sorgu token'larının hedef metne uyum puanı (0 = eşleşme yok).
 * Önek eşleşmesi, tam kelime ve küçük yazım hatalarını dikkate alır.
 */
export function matchScore(queryTokens, targetText, minToken = 0) {
  if (!queryTokens.length) return 0;
  const tt = tokens(targetText);
  if (!tt.length) return 0;
  const joined = tt.join(' ');
  let score = 0;
  for (const q of queryTokens) {
    let best = 0;
    for (const t of tt) {
      if (t === q) { best = Math.max(best, 10); continue; }
      if (t.startsWith(q)) { best = Math.max(best, q.length >= 3 ? 8 : 6); continue; }
      if (q.length >= 4 && t.includes(q)) { best = Math.max(best, 5); continue; }
      const allow = allowedTypos(q.length);
      if (allow) {
        // yazım hatası: hem tam kelimeye hem de aynı uzunluktaki öneke bak
        const d1 = editDistance(q, t, allow);
        const d2 = t.length > q.length ? editDistance(q, t.slice(0, q.length), allow) : 99;
        const d = Math.min(d1, d2);
        if (d <= allow) best = Math.max(best, d === 1 ? 4 : 2.5);
      }
    }
    if (!best && q.length >= 3 && joined.replace(/ /g, '').includes(q)) best = 3; // "cikolatalıgofret" gibi bitişik yazım
    if (!best || best < minToken) return 0; // her sorgu kelimesi (yeterince iyi) eşleşmeli
    score += best;
  }
  if (joined.startsWith(queryTokens.join(' '))) score += 4;
  return score;
}

export function round(n, d = 0) {
  const f = 10 ** d;
  return Math.round((Number(n) || 0) * f) / f;
}

/** "12,5" → 12.5 ; "1.250,5" → 1250.5 ; "<0,5" → 0.5 */
export function parseNum(s) {
  if (s == null) return NaN;
  let t = String(s).trim().replace(/[<>~≈]/g, '').replace(/\s/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else t = t.replace(',', '.');
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : NaN;
}

export function fmt(n, d = 0) {
  const v = round(n, d);
  return v.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: d });
}

export function todayKey(d = new Date()) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseKey(k) {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(k, n) {
  const d = parseKey(k); d.setDate(d.getDate() + n); return todayKey(d);
}

export function daysBetween(a, b) {
  return Math.round((parseKey(b) - parseKey(a)) / 86400000);
}

export const TR_MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
export const TR_DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

export function prettyDate(k) {
  const d = parseKey(k);
  return `${d.getDate()} ${TR_MONTHS[d.getMonth()]} ${TR_DAYS[d.getDay()]}`;
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
