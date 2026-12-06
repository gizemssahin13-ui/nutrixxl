// Besin değerleri tablosu OCR metni → yapılandırılmış değerler (saf fonksiyon)
import { trLower, parseNum } from './text.js';

const FOLD = { 'ç': 'c', 'ş': 's', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ü': 'u' };
const fold = s => trLower(s).replace(/[çşğıöü]/g, c => FOLD[c]);

// Anahtar kelimeler (katlanmış metinde aranır). Sıra önemlidir: önce özel olanlar.
const KEYS = [
  { key: 'skip', re: /(doymus|doymamis|tekli|coklu|trans|saturat|monounsat|polyunsat|nisasta|starch|polyol|kolesterol|cholest)\s*(yag|fat|asit|ya[gq]\w*)?/g },
  { key: 'kcal', re: /(enerji|energy|enerjı|kalori\b)/g },
  { key: 'carbs', re: /(karbonhidrat\w*|carbohydrat\w*|karbonh\w*)/g },
  { key: 'sugar', re: /(sekerler|seker|sugars?\b)/g },
  { key: 'fiber', re: /(diyet lifi|lif\b|lifi\b|fib(re|er)|posa)/g },
  { key: 'protein', re: /(protein\w*|proteın)/g },
  { key: 'salt', re: /(tuz\b|salt\b)/g },
  { key: 'sodium', re: /(sodyum|sodium)/g },
  { key: 'fat', re: /(yag\w*|fat\b|ya[gq]\b)/g },
];

function cleanOcr(t) {
  return String(t)
    .replace(/\r/g, '')
    // rakam arasındaki O/o → 0, l/I → 1
    .replace(/(?<=\d)[oO](?=[\d,.\s]|$)/g, '0')
    .replace(/(?<=\d[,.])[oO]/g, '0')
    .replace(/(?<=[\s(])[oO](?=[,.]\d)/g, '0')
    .replace(/(?<=\d)[lI|](?=\d)/g, '1')
    .replace(/(\d)\s*,\s*(\d)/g, '$1,$2')
    .replace(/(\d)\s+\.\s*(\d)/g, '$1.$2');
}

function detectBasis(text) {
  const f = fold(text);
  const i100g = f.search(/100\s*(g|gr|gram)\b/);
  const i100ml = f.search(/100\s*ml\b/);
  const iPors = f.search(/porsiyon|per serving|serving|porsıyon/);
  let servingG = null;
  const m = f.match(/(?:porsiyon|serving|porsıyon)[^\d\n]{0,25}(\d+(?:[.,]\d+)?)\s*(g|gr|ml)\b/) || f.match(/(\d+(?:[.,]\d+)?)\s*(g|gr|ml)\s*'?\s*(?:lik)?\s*porsiyon/);
  if (m) servingG = parseNum(m[1]);
  const i100 = i100g >= 0 ? i100g : i100ml;
  let basis = i100ml >= 0 && (i100g < 0 || i100ml < i100g) ? '100ml' : '100g';
  let col = 0;
  if (i100 < 0 && iPors >= 0) basis = 'porsiyon';
  else if (i100 >= 0 && iPors >= 0 && iPors < i100) {
    // Başlıkta porsiyon önce yazılmışsa (ör. "Porsiyon (30 g) | 100 g") 100 g ikinci sütundur
    const header = f.slice(Math.max(0, iPors - 5), i100 + 10);
    if (!/\n.*\n.*\n/.test(header)) col = 1;
  }
  return { basis, col, servingG };
}

function numbersIn(seg) {
  const out = [];
  const re = /(\d+(?:[.,]\d+)?)\s*(kj|kcal|kal|cal|mg|μg|mcg|gr|g|ml|%)?/gi;
  let m;
  while ((m = re.exec(seg))) {
    const unit = (m[2] || '').toLowerCase();
    const v = parseNum(m[1]);
    if (!Number.isFinite(v)) continue;
    out.push({ v, unit: unit === 'gr' ? 'g' : unit === 'kal' || unit === 'cal' ? 'kcal' : unit, idx: m.index });
  }
  return out;
}

function parseEnergy(seg) {
  const nums = numbersIn(seg).filter(n => n.unit !== '%');
  const kj = [], kcal = [];
  const hasTagged = nums.some(n => n.unit === 'kj' || n.unit === 'kcal');
  if (hasTagged) {
    for (const n of nums) {
      if (n.unit === 'kj') kj.push(n.v);
      else if (n.unit === 'kcal') kcal.push(n.v);
    }
    // "1950 / 466 kcal" → etiketsiz sayı kJ olabilir
    const untagged = nums.filter(n => !n.unit);
    if (!kj.length && untagged.length && kcal.length) {
      for (const u of untagged) if (u.v > kcal[0] * 3.5 && u.v < kcal[0] * 4.8) kj.push(u.v);
    }
  } else {
    // "(kJ/kcal) 1950/466" düzeni: sıralamayı metindeki etiket sırasından al
    const f = fold(seg);
    const iKj = f.indexOf('kj'), iKc = f.indexOf('kcal');
    const plain = nums.filter(n => !n.unit && n.v !== 100);
    const kjFirst = iKj >= 0 && (iKc < 0 || iKj < iKc);
    for (let i = 0; i + 1 < plain.length; i += 2) {
      const a = plain[i].v, b = plain[i + 1].v;
      const [x, y] = kjFirst ? [a, b] : [b, a];
      kj.push(x); kcal.push(y);
    }
    if (plain.length === 1) (iKj >= 0 && iKc < 0 ? kj : kcal).push(plain[0].v);
  }
  return { kj, kcal };
}

export function parseNutritionLabel(rawText) {
  const text = cleanOcr(rawText);
  const { basis, col, servingG } = detectBasis(text);
  const f = fold(text);

  // Anahtar kelime konumlarını bul
  const hits = [];
  for (const k of KEYS) {
    k.re.lastIndex = 0;
    let m;
    while ((m = k.re.exec(f))) hits.push({ key: k.key, start: m.index, end: m.index + m[0].length });
  }
  hits.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  // çakışanları ele
  const clean = [];
  for (const h of hits) {
    const last = clean[clean.length - 1];
    if (last && h.start < last.end) continue;
    clean.push(h);
  }

  const values = { kcal: null, protein: null, carbs: null, fat: null, sugar: null, fiber: null, salt: null };
  let kjVal = null, sodium = null;
  const found = {};
  for (let i = 0; i < clean.length; i++) {
    const h = clean[i];
    if (h.key === 'skip') continue;
    let seg = text.slice(h.end, i + 1 < clean.length ? clean[i + 1].start : text.length);
    // satır sonundan sonra sadece sayı satırları varsa onları da al, ama en fazla 2 satır
    const lines = seg.split('\n');
    seg = lines.slice(0, 3).join(' ');
    seg = seg.replace(/\(?\s*100\s*(g|gr|ml)\s*\)?\s*('?\s*(da|de|ta|te)|için|icin|basina|başına)?/gi, ' ');
    if (found[h.key]) continue; // ilk eşleşmeyi kullan (ör. "yağ" tekrar etmez)

    if (h.key === 'kcal') {
      const { kj, kcal } = parseEnergy(seg);
      const kc = kcal[col] ?? kcal[0];
      const kjv = kj[col] ?? kj[0];
      if (kc != null || kjv != null) {
        found.kcal = true;
        kjVal = kjv ?? null;
        values.kcal = kc ?? (kjv != null ? kjv / 4.184 : null);
        // kJ ile kcal karışmış mı?
        if (kc != null && kjv != null && Math.abs(kjv / 4.184 - kc) / kc > 0.15) {
          if (Math.abs(kc / 4.184 - kjv) / kjv < 0.15) { values.kcal = kjv; kjVal = kc; }
        }
      }
      continue;
    }
    let nums = numbersIn(seg).filter(n => n.unit !== '%' && n.unit !== 'kj' && n.unit !== 'kcal');
    // OCR sık hatası: "6,3 g" → "6,39" (g harfi 9 okunur). Diğer sütunlarda "g" varsa sondaki 9'u at.
    if (nums.some(n => n.unit === 'g')) {
      nums = nums.map(n => {
        if (n.unit) return n;
        const raw = seg.slice(n.idx).match(/^\d+[.,]\d*9(?!\d)/);
        return raw && /[.,]\d+9$/.test(raw[0]) ? { ...n, v: parseNum(raw[0].slice(0, -1)), unit: 'g' } : n;
      });
    }
    if (!nums.length) continue;
    const pick = nums[col] ?? nums[0];
    let v = pick.v;
    if (pick.unit === 'mg') v = v / 1000;
    if (pick.unit === 'μg' || pick.unit === 'mcg') v = v / 1e6;
    if (h.key === 'sodium') { sodium = v; continue; }
    values[h.key] = v;
    found[h.key] = true;
  }
  if (values.salt == null && sodium != null) values.salt = sodium * 2.5;

  // Tutarlılık kontrolü
  const warnings = [];
  const { protein: P, carbs: C, fat: Fa, kcal: K } = values;
  if (K != null && P != null && C != null && Fa != null) {
    const est = 4 * P + 4 * C + 9 * Fa + 2 * (values.fiber || 0);
    if (Math.abs(est - K) / Math.max(K, 1) > 0.25) warnings.push('Kalori ile makro toplamı birbirini tutmuyor; değerleri kontrol edin.');
  }
  if (basis !== 'porsiyon' && [P, C, Fa].some(x => x != null && x > 100)) warnings.push('100 g için 100 g\'dan büyük bir değer okundu; sütunları kontrol edin.');
  if (values.sugar != null && C != null && values.sugar > C + 0.5) warnings.push('Şeker, karbonhidrattan büyük okundu.');
  const filled = Object.values(values).filter(v => v != null).length;

  return { basis, servingG, column: col, values, kj: kjVal, filled, warnings };
}
