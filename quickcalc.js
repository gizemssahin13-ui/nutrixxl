// Yerel yemek hesaplayıcısı: "150 gram tavuk, 100 gram pilav ve bir kaşık yağ" gibi metinleri
// yerel besin listesiyle hesaplar. Yapay zekâ DEĞİLDİR; kural tabanlıdır.
import { norm, tokens, matchScore } from './text.js';

const NUMWORDS = {
  'yarim': 0.5, 'bucuk': 0.5, 'ceyrek': 0.25, 'bir': 1, 'iki': 2, 'uc': 3, 'dort': 4, 'bes': 5, 'alti': 6,
  'yedi': 7, 'sekiz': 8, 'dokuz': 9, 'on': 10, 'birkac': 2, 'bi': 1,
};

// birim → {g} veya {unitName} (yiyeceğin kendi birimini tercih et)
const UNIT_PATTERNS = [
  { re: /^(kg|kilo|kilogram)$/, g: 1000 },
  { re: /^(g|gr|gram|grm)$/, g: 1 },
  { re: /^(ml|mililitre)$/, g: 1 },
  { re: /^(l|lt|litre)$/, g: 1000 },
  { re: /^(yemek)$/, next: /^(kasigi|kasik|kasi)$/, name: 'yemek kaşığı', g: 15 },
  { re: /^(tatli)$/, next: /^(kasigi|kasik|kasi)$/, name: 'tatlı kaşığı', g: 7 },
  { re: /^(cay)$/, next: /^(kasigi|kasik|kasi)$/, name: 'çay kaşığı', g: 4 },
  { re: /^(su)$/, next: /^(bardagi|bardak)$/, name: 'su bardağı', g: 200 },
  { re: /^(cay)$/, next: /^(bardagi|bardak)$/, name: 'çay bardağı', g: 100 },
  { re: /^(kasik|kasigi|kasi)$/, name: 'yemek kaşığı', g: 15 },
  { re: /^(bardak|bardagi)$/, name: 'su bardağı', g: 200 },
  { re: /^(kase|kasesi|kap)$/, name: 'kase', g: 250 },
  { re: /^(tabak|tabagi)$/, name: 'tabak', g: 300 },
  { re: /^(porsiyon|porsiyonu)$/, name: 'porsiyon' },
  { re: /^(dilim|dilimi)$/, name: 'dilim' },
  { re: /^(adet|tane|taneyi)$/, name: 'adet' },
  { re: /^(avuc|avucu)$/, name: 'avuç', g: 30 },
  { re: /^(paket|kutu)$/, name: 'kutu' },
];

function parseQty(tok) {
  if (tok == null) return null;
  if (/^\d+([.,]\d+)?$/.test(tok)) return parseFloat(tok.replace(',', '.'));
  if (tok in NUMWORDS) return NUMWORDS[tok];
  return null;
}

export function findFood(text, foods) {
  const q = tokens(text).filter(t => !['ve', 'ile', 'bir', 'de', 'da', 'icin', 'kac', 'kalori'].includes(t));
  if (!q.length) return null;
  let best = null, bestScore = 0;
  for (const f of foods) {
    const s = Math.max(matchScore(q, f.name), matchScore(q, f.alias || '') * 0.9);
    // daha az kelimeli eşleşmeyi tercih et
    const adj = s ? s - Math.max(0, tokens(f.name).length - q.length) * 0.3 + (f.def ? 3 : 0) : 0;
    if (adj > bestScore) { best = f; bestScore = adj; }
  }
  return bestScore >= 4 * Math.min(q.length, 2) * 0.6 ? best : null;
}

/** Metni parçalara ayırır ve her parçayı hesaplar */
export function quickCalc(input, foods) {
  const parts = String(input)
    .replace(/(\d)[.,](\d)/g, '$1qq$2')                 // ondalıkları koru
    .split(/\s*(?:,|;|\+|\n|\bve\b|\bile\b|\bartı\b|\barti\b)\s*/i)
    .map(p => norm(p))
    .flatMap(p => p.split(/(?<=[a-z])\s(?=\d)/))
    .map(s => s.replace(/(\d)qq(\d)/g, '$1.$2').trim())
    .filter(Boolean);
  const items = [], unknown = [];
  for (const raw of parts) {
    const toks = raw.split(' ').filter(Boolean);
    let i = 0, qty = null, unit = null;
    const q1 = parseQty(toks[i]);
    if (q1 != null) {
      qty = q1; i++;
      const q2 = parseQty(toks[i]);
      if (toks[i] === 'bucuk') { qty += 0.5; i++; } else if (q2 != null && q2 < 1) { qty += q2; i++; }
    }
    // "150gr" bitişik
    const glued = toks[i]?.match(/^(\d+(?:\.\d+)?)(g|gr|gram|ml|kg)$/);
    if (glued && qty == null) { qty = parseFloat(glued[1]); toks[i] = glued[2]; }
    for (const up of UNIT_PATTERNS) {
      if (toks[i] && up.re.test(toks[i]) && (!up.next || (toks[i + 1] && up.next.test(toks[i + 1])))) {
        unit = up; i += up.next ? 2 : 1; break;
      }
    }
    const name = toks.slice(i).join(' ').replace(/\b(kac|kalori|eder|olur|toplam|kcal)\b/g, '').trim();
    if (!name) continue;
    const food = findFood(name, foods);
    if (!food) { unknown.push(name); continue; }
    if (qty == null) qty = 1;
    let grams, label;
    if (unit && unit.g === 1 || unit && unit.g === 1000) { grams = qty * unit.g; label = `${qty * unit.g} ${food.base}`; }
    else {
      const uname = unit?.name;
      const fu = food.units.find(u => uname && norm(u.name).startsWith(norm(uname))) ||
        (unit ? null : food.units[0]);
      if (fu) { grams = qty * fu.g; label = `${qty} ${fu.name}`; }
      else if (unit?.g) { grams = qty * unit.g; label = `${qty} ${unit.name}`; }
      else { grams = qty * 100; label = `${qty * 100} ${food.base}`; }
    }
    const f = grams / 100;
    items.push({
      food, grams, label,
      kcal: food.per100.kcal * f, protein: food.per100.protein * f, carbs: food.per100.carbs * f, fat: food.per100.fat * f,
    });
  }
  const total = items.reduce((t, x) => ({ kcal: t.kcal + x.kcal, protein: t.protein + x.protein, carbs: t.carbs + x.carbs, fat: t.fat + x.fat }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });
  return { items, unknown, total };
}

/** Kalan kalori/proteine göre yerel listeden öneri (basit kural tabanlı) */
export function suggest({ remainingKcal, remainingProtein, mode }, foods) {
  const pool = foods.filter(f => f.per100.kcal > 20 && f.units.length);
  const opts = [];
  for (const f of pool) {
    const u = f.units.find(x => /porsiyon|adet|kase|tabak|kutu/.test(x.name)) || f.units[0];
    const g = u.g;
    const k = f.per100.kcal * g / 100, p = f.per100.protein * g / 100;
    if (k > remainingKcal + 50 || k < 40) continue;
    const density = p / Math.max(k, 1) * 100; // 100 kcal başına protein
    opts.push({ f, unit: u, kcal: k, protein: p, carbs: f.per100.carbs * g / 100, fat: f.per100.fat * g / 100, density });
  }
  if (mode === 'protein') opts.sort((a, b) => b.density - a.density || b.protein - a.protein);
  else opts.sort((a, b) => (b.density * 0.6 + b.kcal / 100) - (a.density * 0.6 + a.kcal / 100));
  const out = [];
  const seen = new Set();
  for (const o of opts) {
    const k = norm(o.f.name).split(' ')[0];
    if (seen.has(k)) continue;
    seen.add(k); out.push(o);
    if (out.length >= 6) break;
  }
  return out;
}
