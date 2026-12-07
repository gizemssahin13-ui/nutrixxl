// Ev ölçüleri (yemek kaşığı, tatlı kaşığı, çay kaşığı, kase, bardak) → gram dönüşümü.
// Hacimler Türkiye'de yaygın mutfak ölçüleridir: yemek kaşığı 15 ml, tatlı kaşığı 5 ml, çay kaşığı 2,5 ml,
// çay bardağı 100 ml, su bardağı 200 ml, kase 250 ml, kupa 250 ml. (Kaynaklar arasında küçük farklar vardır.)
// Gram karşılığı = hacim × yoğunluk (g/ml). Yoğunluklar yaklaşık değerlerdir; arayüzde "≈" ile gösterilir.
import { norm } from './text.js';

const VOL = { ykas: 15, tkas: 5, ckas: 2.5, cbar: 100, sbar: 200, kase: 250, kupa: 250 };

// Yiyeceğe özel yoğunluklar (g/ml) — anahtar: normalize edilmiş adın başı
const DENS = [
  [/^bal\b/, 1.4], [/^pekmez/, 1.4], [/^recel/, 1.3], [/^toz seker|^seker\b/, 0.8], [/^tahin\b/, 1.0],
  [/^fistik ezmesi/, 1.07], [/^findik kremasi|nutella/, 1.2], [/^yulaf ezmesi/, 0.45], [/^granola/, 0.5],
  [/^pirinc cig/, 0.8], [/^bulgur cig/, 0.75], [/^misir gevregi/, 0.12], [/^patlamis misir/, 0.05],
  [/^chia/, 0.65], [/^keten/, 0.55], [/^susam/, 0.6], [/^ceviz/, 0.45], [/^findik\b/, 0.55], [/^badem/, 0.6],
  [/^antep/, 0.5], [/^yer fistigi/, 0.6], [/^kaju/, 0.55], [/^ay cekirdegi|^kabak cekirdegi/, 0.55], [/^leblebi/, 0.6],
  [/^kuru uzum/, 0.65], [/^protein tozu/, 0.43], [/^lor\b/, 0.6], [/^kasar/, 0.4], [/^beyaz peynir/, 0.55],
  [/^labne|^krem peynir|^humus|^cacik/, 1.0], [/^suzme yogurt/, 1.1], [/^yogurt/, 1.03],
  [/^pirinc pilavi|^bulgur pilavi|^sehriyeli pilav|^tavuklu pilav/, 0.7], [/^pirinc haslanmis|^esmer pirinc/, 0.7],
  [/^bulgur haslanmis|^kuskus|^kinoa/, 0.7], [/^makarna haslanmis|^kepekli makarna|^eriste/, 0.55],
  [/haslanmis\)?$/, 0.7], [/^cilek|^uzum|^kiraz|^yaban mersini|^bogurtlen|^ahududu|^visne|^dut/, 0.6],
  [/^zeytinyagi|^aycicek yagi|^margarin|^tereyagi/, 0.92], [/^mayonez/, 0.95], [/^ketcap|^domates salcasi/, 1.1],
  [/salata/, 0.5], [/corbasi$|^corba/, 1.0],
];

function densityOf(food) {
  if (food.dens) return food.dens;
  const n = norm(food.name);
  for (const [re, d] of DENS) if (re.test(n)) return d;
  if (food.base === 'ml') return 1.0;
  if (food.cat === 'yemek') return 0.85;
  if (food.cat === 'kuruyemis') return 0.55;
  if (food.cat === 'meyve' || food.cat === 'sebze') return 0.6;
  return null; // bilinmiyorsa kaşık ölçüsü önermiyoruz
}

// Kaşıkla/kâseyle ölçülmesi anlamlı mı?
const SPOONABLE_OFF = /yo[gğ]urt|ayran|kefir|s[uü]t\b|krem|sos|\bbal\b|re[cç]el|ezme|tahin|pekmez|labne|peynir|ke[tç]ap|mayonez|ya[gğ]\b|ya[gğ][ıi]|\bun\b|[sş]eker|sal[cç]a|zeytin|m[uü]sli|granola|yulaf|gevre[gğ]|pirin[cç]|bulgur|mercimek|nohut|fasulye|kakao|kahve|[cç]ikolata kreması|f[ıi]nd[ıi]k kremas/i;

export function householdUnits(food) {
  const isOff = food.src === 'off' || food.src === 'custom';
  let dens = densityOf(food);
  const name = `${food.brand || ''} ${food.name}`;
  if (isOff) {
    if (food.base === 'ml') dens = 1.0;
    else if (SPOONABLE_OFF.test(name)) dens = densityOf({ ...food, src: null, cat: null }) || 1.0;
    else return [];
  }
  if (!dens) return [];
  // Tek tek sayılan yiyecekler (yumurta, ekmek dilimi, köfte vb.) için kaşık ölçüsü anlamsız
  const countable = (food.units || []).some(u => /^(adet|dilim|sis|durum|kocan|kutu)/.test(norm(u.name))) && !/kase|kasig|bardag/.test(norm((food.units || []).map(u => u.name).join(' ')));
  if (countable && food.cat !== 'meyve' && food.cat !== 'kuruyemis' && food.base !== 'ml') return [];
  const g = ml => Math.round(ml * dens * 10) / 10;
  const out = [];
  const add = (key, label, ml) => { out.push({ name: label, g: g(ml), approx: true }); };
  const liquid = food.base === 'ml';
  const produce = food.cat === 'meyve' || food.cat === 'sebze';
  if (!produce || /cilek|uzum|kiraz|mersini|bogurtlen|ahududu|visne|dut/.test(norm(food.name))) {
    add('ykas', 'yemek kaşığı', VOL.ykas);
    add('tkas', 'tatlı kaşığı', VOL.tkas);
    add('ckas', 'çay kaşığı', VOL.ckas);
  }
  if (liquid) { add('cbar', 'çay bardağı', VOL.cbar); add('sbar', 'su bardağı', VOL.sbar); add('kupa', 'kupa', VOL.kupa); }
  else {
    const dense = (food.per100?.fat ?? 0) >= 80 || /^(bal|pekmez|recel|toz seker|seker)\b/.test(norm(food.name));
    if (!dense) add('kase', 'kase', VOL.kase);
    add('sbar', 'su bardağı', VOL.sbar);
    add('cbar', 'çay bardağı', VOL.cbar);
  }
  return out;
}
