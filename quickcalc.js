// Yerel yemek hesaplayıcısı: "150 gram tavuk, 100 gram pilav ve bir kaşık yağ" gibi metinleri
// yerel besin listesiyle hesaplar. Yapay zekâ DEĞİLDİR; kural tabanlıdır.
import { norm, tokens, matchScore } from './text.js';
import { householdUnits } from './measures.js';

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
  const q = tokens(text).filter(t => !['ve', 'ile', 'bir', 'de', 'da', 'icin', 'kac', 'kalori', 'tane', 'yedim', 'ictim'].includes(t));
  if (!q.length) return null;
  let best = null, bestScore = 0;
  for (const f of foods) {
    // Hesapta yanlış ürün seçmemek için katı eşleşme: her kelime tam/önek ya da en fazla 1 harf hatalı olmalı
    const s = Math.max(matchScore(q, f.name, 4), matchScore(q, f.alias || '', 4) * 0.9);
    // daha az kelimeli eşleşmeyi tercih et
    const adj = s ? s - Math.max(0, tokens(f.name).length - q.length) * 0.3 + (f.def ? 1 : 0) : 0;
    if (adj > bestScore) { best = f; bestScore = adj; }
  }
  return bestScore >= 4 * Math.min(q.length, 2) * 0.6 ? best : null;
}

/** Metni parçalara ayırır ve her parçayı hesaplar */
export function quickCalc(input, foods) {
  // "yedim, içtim" gibi fiilleri ve dolgu kelimelerini temizle
  input = String(input).replace(/(?<![\p{L}])(yedim|içtim|ictim|yedik|içtik|tükettim|aldım|aldim|bugün|bugun|sabah|öğlen|oglen|akşam|aksam|kahvaltıda|kahvaltida|öğlende|akşamda|ben|bir de|bide|biraz da|bi de)(?![\p{L}])/giu, ',');
  const chunks = String(input)
    .replace(/(\d)[.,](\d)/g, '$1qq$2')                 // ondalıkları koru
    .split(/\s*(?:,|;|\+|\n|\.(?!\d)|\bve\b|\bile\b|\bartı\b|\barti\b|\bsonra\b|\bayrıca\b|\bayrica\b)\s*/i)
    .map(p => norm(p).replace(/\b(yedim|yedik|ictim|ictik|aldim|tukettim|vardi|kadar|bugun|aksam|ogle|sabah|kahvaltida|yemekte)\b/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  // "iki yumurta bir dilim ekmek" → sayı/sayı kelimesi gelince yeni parça başlat
  const isQty = t => /^\d+(qq\d+)?(g|gr|gram|ml|kg)?$/.test(t) || (t in NUMWORDS && t !== 'bucuk');
  const parts = [];
  for (const ch of chunks) {
    let cur = [];
    for (const t of ch.split(' ')) {
      if (isQty(t) && cur.some(x => !isQty(x) && !UNIT_PATTERNS.some(u => u.re.test(x) || u.next?.test(x)))) { parts.push(cur.join(' ')); cur = []; }
      cur.push(t);
    }
    if (cur.length) parts.push(cur.join(' '));
  }
  for (let i = 0; i < parts.length; i++) parts[i] = parts[i].replace(/(\d)qq(\d)/g, '$1.$2').trim();
  const items = [], unknown = [];
  for (const raw of parts.filter(Boolean)) {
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
    let food = findFood(name, foods);
    if (!food) {
      // "findik elma" gibi ayırıcısız yazımlar: iki yiyeceğe bölmeyi dene
      const nt = name.split(' ');
      let split = null;
      for (let k = 1; k < nt.length && !split; k++) {
        const a = findFood(nt.slice(0, k).join(' '), foods), b = findFood(nt.slice(k).join(' '), foods);
        if (a && b) split = [a, b];
      }
      if (!split) { unknown.push(name); continue; }
      food = split[0];
      const extra = split[1];
      const g2 = extra.units[0]?.g || 100;
      items.push({ food: extra, grams: g2, label: extra.units[0] ? `1 ${extra.units[0].name}` : `100 ${extra.base}`, kcal: extra.per100.kcal * g2 / 100, protein: extra.per100.protein * g2 / 100, carbs: extra.per100.carbs * g2 / 100, fat: extra.per100.fat * g2 / 100 });
    }
    if (qty == null) qty = 1;
    let grams, label;
    if (unit && unit.g === 1 || unit && unit.g === 1000) { grams = qty * unit.g; label = `${qty * unit.g} ${food.base}`; }
    else {
      let uname = unit?.name;
      // "bir bardak çay" → çay bardağı
      if (uname === 'su bardağı' && !unit.next && /\bcay\b|kahve/.test(norm(food.name))) uname = 'çay bardağı';
      const hh = householdUnits(food);
      const allU = [...hh, ...food.units];               // tutarlı ev ölçüleri önce
      const whole = !unit && qty < 1 ? food.units.find(u => /^tam /.test(norm(u.name))) : null;
      const fu = whole || allU.find(u => uname && norm(u.name).startsWith(norm(uname))) ||
        (unit ? null : food.units[0]);
      if (fu) { grams = qty * fu.g; label = `${qty} ${fu.name}`; }
      else if (unit?.g) { grams = qty * unit.g; label = `${qty} ${unit.name}`; }
      else if (unit && food.units[0]) { grams = qty * food.units[0].g; label = `${qty} ${food.units[0].name}`; } // "porsiyon" → yiyeceğin tipik porsiyonu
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

// ---------------------------------------------------------------- veritabanı tabanlı hesap motoru
// Yapay zekâ (veya ayrıştırıcı) sadece "ne ve ne kadar" bilgisini verir; besin değerleri her zaman
// veritabanındaki 100 g değerlerinden hesaplanır. Böylece aynı girdi her zaman aynı sonucu verir.
export function resolveItems(items, pool) {
  return items.map(it => {
    let food = null;
    const noDb = it.db === 'YOK';
    if (it.db && !noDb) food = pool.find(f => f.name === it.db) || findFood(it.db, pool);
    // Yapay zekâ veritabanında karşılığı olmadığını söylediyse zorla eşleştirme yapma (yanlış değer göstermemek için)
    if (!food && it.name && !noDb) food = findFood(it.name, pool);
    let grams = Number(it.grams) > 0 ? Number(it.grams) : null;
    if (food && !grams && it.amount) {
      const u = it.unit ? food.units.find(x => norm(x.name).startsWith(norm(it.unit))) : food.units[0];
      grams = it.amount * (u ? u.g : 100);
    }
    if (!grams) grams = food?.units?.[0]?.g || 100;
    if (food) {
      const f = grams / 100, p = food.per100;
      return { name: it.name || food.name, food, grams, src: 'db', kcal: p.kcal * f, protein: (p.protein || 0) * f, carbs: (p.carbs || 0) * f, fat: (p.fat || 0) * f };
    }
    // veritabanında yok → (varsa) yapay zekâ tahmini, açıkça işaretlenir
    const e = it.est;
    if (e && Number(e.kcal) >= 0 && Number(it.grams) > 0) {
      const f = grams / Number(it.grams);
      return { name: it.name, food: null, grams, src: 'est', estBase: { g: Number(it.grams), ...e }, kcal: e.kcal * f, protein: (e.protein || 0) * f, carbs: (e.carbs || 0) * f, fat: (e.fat || 0) * f };
    }
    return { name: it.name, food: null, grams, src: 'none', kcal: null, protein: null, carbs: null, fat: null };
  });
}

export function recalcItem(r, grams) {
  r.grams = grams;
  if (r.src === 'db') { const f = grams / 100, p = r.food.per100; Object.assign(r, { kcal: p.kcal * f, protein: (p.protein || 0) * f, carbs: (p.carbs || 0) * f, fat: (p.fat || 0) * f }); }
  else if (r.src === 'est') { const f = grams / r.estBase.g, e = r.estBase; Object.assign(r, { kcal: e.kcal * f, protein: (e.protein || 0) * f, carbs: (e.carbs || 0) * f, fat: (e.fat || 0) * f }); }
  return r;
}

export function totalsOf(rows) {
  return rows.reduce((t, r) => ({ kcal: t.kcal + (r.kcal || 0), protein: t.protein + (r.protein || 0), carbs: t.carbs + (r.carbs || 0), fat: t.fat + (r.fat || 0) }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });
}

/** Yerel ayrıştırıcı sonucunu motor biçimine çevirir */
export function localParse(text, pool) {
  const r = quickCalc(text, pool);
  return { rows: r.items.map(x => ({ name: x.food.name, food: x.food, grams: x.grams, src: 'db', kcal: x.kcal, protein: x.protein, carbs: x.carbs, fat: x.fat })), unknown: r.unknown };
}
