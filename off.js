// Open Food Facts (ücretsiz, açık veri tabanı) istemcisi
// - Metin araması: search-a-licious (search.openfoodfacts.org); başarısız olursa klasik /cgi/search.pl
// - Barkod: /api/v2/product/{kod}
// - Varsayılan: tüm dünya, Türkiye ürünleri üstte. Ayarlardan 'sadece Türkiye' seçilebilir.
// - OFF arama limiti IP başına ~10 istek/dk: istekler önbelleğe alınır, eski istekler iptal edilir ve hız sınırlanır.
import { cache, S } from './store.js';
import { norm, parseNum, matchScore, tokens } from './text.js';
import { BRANDS_TR } from './foods-tr.js';

const FIELDS = 'code,product_name,product_name_tr,brands,quantity,product_quantity,product_quantity_unit,serving_size,serving_quantity,nutriments,nutrition_data_per,image_front_small_url,image_front_url,images,countries_tags,lang';
const SEARCH_TTL = 1000 * 60 * 60 * 24 * 3;  // 3 gün
const PRODUCT_TTL = 1000 * 60 * 60 * 24 * 14; // 14 gün

class Limiter {
  constructor(max, windowMs) { this.max = max; this.win = windowMs; this.t = []; }
  waitMs() { const now = Date.now(); this.t = this.t.filter(x => now - x < this.win); return this.t.length < this.max ? 0 : this.win - (now - this.t[0]) + 50; }
  take() { this.t.push(Date.now()); }
}
const limSal = new Limiter(25, 60000);
const limCgi = new Limiter(9, 60000);
const limProd = new Limiter(90, 60000);

const sleep = (ms, signal) => new Promise((res, rej) => {
  const id = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(id); rej(new DOMException('Aborted', 'AbortError')); }, { once: true });
});

async function limitedFetch(lim, url, signal, onWait) {
  let w = lim.waitMs();
  if (w > 0) { onWait?.(w); await sleep(w, signal); }
  lim.take();
  const r = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (r.status === 429) throw Object.assign(new Error('rate'), { code: 429 });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

function imgPath(code) {
  const c = String(code);
  if (c.length <= 8) return c;
  const p = c.padStart(13, '0');
  return `${p.slice(0, 3)}/${p.slice(3, 6)}/${p.slice(6, 9)}/${p.slice(9)}`;
}

function frontImage(p, size = 200) {
  if (p.image_front_small_url && size <= 200) return p.image_front_small_url;
  if (p.image_front_url) return size <= 200 ? p.image_front_url.replace(/\.400\.jpg$/, '.200.jpg') : p.image_front_url;
  const im = p.images;
  if (im && p.code) {
    const key = ['front_tr', 'front_en', 'front_' + (p.lang || '')].find(k => im[k]) || Object.keys(im).find(k => k.startsWith('front_'));
    if (key && im[key]?.rev) return `https://images.openfoodfacts.org/images/products/${imgPath(p.code)}/${key}.${im[key].rev}.${size}.jpg`;
  }
  return null;
}

const num = v => (v === '' || v == null || Number.isNaN(+v)) ? null : +v;

export function normalizeProduct(p) {
  const n = p.nutriments || {};
  let kcal = num(n['energy-kcal_100g']);
  const kj = num(n['energy-kj_100g']) ?? num(n['energy_100g']);
  if (kcal == null && kj != null) kcal = kj / 4.184;
  const per100 = {
    kcal, protein: num(n.proteins_100g), carbs: num(n.carbohydrates_100g), fat: num(n.fat_100g),
    sugar: num(n.sugars_100g), fiber: num(n.fiber_100g), salt: num(n.salt_100g),
  };
  const hasNutrition = per100.kcal != null && (per100.protein != null || per100.carbs != null || per100.fat != null);
  const qUnit = String(p.product_quantity_unit || p.quantity || '').toLowerCase();
  const base = /\bml\b|\bl\b|\bcl\b|litre/.test(qUnit) || /ml/.test(p.nutrition_data_per || '') ? 'ml' : 'g';
  const units = [];
  const sq = parseNum(p.serving_quantity);
  if (sq > 0) {
    const ss = String(p.serving_size || '');
    const isPiece = /adet|tane|piece|bar|dilim|slice|biscuit|bisküvi|cookie/i.test(ss);
    units.push({ name: `porsiyon (${+sq.toFixed(1)} ${base})`, g: sq });
    if (isPiece) units.push({ name: `adet (${+sq.toFixed(1)} ${base})`, g: sq });
  }
  const pq = parseNum(p.product_quantity);
  if (pq > 0 && pq < 5000) units.push({ name: `paket (${+pq.toFixed(0)} ${base})`, g: pq });
  const brand = String(p.brands || '').split(',')[0].trim();
  return {
    id: 'off:' + p.code, code: String(p.code), src: 'off',
    name: (p.product_name_tr || p.product_name || '').trim() || 'İsimsiz ürün',
    brand, quantity: p.quantity || '', image: frontImage(p, 200), imageLarge: frontImage(p, 400),
    per100, base, units, hasNutrition,
    tr: Array.isArray(p.countries_tags) ? p.countries_tags.includes('en:turkey') : null,
  };
}

function brandSlug(b) { return norm(b).replace(/ /g, '-'); }

export function brandMatch(q) {
  const nq = norm(q);
  return BRANDS_TR.find(b => norm(b) === nq) || null;
}

function rank(list, q) {
  const qt = tokens(q);
  return list
    .map(p => ({ p, s: matchScore(qt, `${p.brand} ${p.name}`) + (p.hasNutrition ? 6 : 0) + (p.image ? 2 : 0) + (p.tr ? 5 : 0) }))
    .sort((a, b) => b.s - a.s)
    .map(x => x.p);
}

const trOnly = () => S.settings.searchScope === 'tr';

async function searchSal(q, page, signal, onWait) {
  const query = trOnly() ? `${q} AND countries_tags:"en:turkey"` : q;
  const url = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(query)}&page=${page}&page_size=24&langs=tr,en&fields=${FIELDS}`;
  const j = await limitedFetch(limSal, url, signal, onWait);
  const hits = j.hits || j.products || [];
  return { items: hits, total: j.count ?? hits.length, pageCount: j.page_count };
}

async function searchCgi(q, page, signal, onWait) {
  const brand = brandMatch(q);
  let url;
  if (brand) {
    url = `https://world.openfoodfacts.org/api/v2/search?brands_tags=${encodeURIComponent(brandSlug(brand))}${trOnly() ? '&countries_tags_en=turkey' : ''}&page=${page}&page_size=24&sort_by=unique_scans_n&fields=${FIELDS}`;
  } else {
    url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page=${page}&page_size=24${trOnly() ? '&tagtype_0=countries&tag_contains_0=contains&tag_0=turkey' : ''}&sort_by=unique_scans_n&fields=${FIELDS}`;
  }
  const j = await limitedFetch(limCgi, url, signal, onWait);
  return { items: j.products || [], total: j.count ?? 0 };
}

/**
 * Türkiye ürünlerinde arama. Dönen: {items: [food], total, hasMore, source}
 */
export async function searchProducts(q, { page = 1, signal, onWait } = {}) {
  const nq = norm(q);
  if (nq.length < 2) return { items: [], total: 0, hasMore: false };
  const key = `s:${S.settings.searchScope}:${nq}:${page}`;
  const cached = await cache.get(key, SEARCH_TTL);
  if (cached) return { ...cached, cached: true };
  if (!navigator.onLine) throw Object.assign(new Error('offline'), { code: 'offline' });

  let res = null, source = 'sal';
  try {
    res = await searchSal(q, page, signal, onWait);
    // Türkçe karakterli sorgu sonuç vermezse katlanmış hâliyle tekrar dene
    if (!res.items.length && nq !== q.toLowerCase().trim()) res = await searchSal(nq, page, signal, onWait);
    if (!res.items.length && nq.length >= 5 && page === 1) {
      res = await searchSal(nq.split(' ').map(t => t.length >= 5 ? t + '~1' : t).join(' '), page, signal, onWait);
    }
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    res = null;
  }
  // Yeni arama servisi besin değerlerini döndürmüyorsa klasik aramaya geç
  if (res && res.items.length && res.items.every(p => !p.nutriments)) res = null;
  if (!res || (!res.items.length && page === 1)) {
    try { res = await searchCgi(q, page, signal, onWait); source = 'cgi'; }
    catch (e) { if (e.name === 'AbortError') throw e; if (!res) throw e; }
  }
  let items = res.items.map(normalizeProduct).filter(p => p.name && (!trOnly() || p.tr !== false));
  const seen = new Set();
  items = items.filter(p => !seen.has(p.code) && seen.add(p.code));
  items = rank(items, q);
  const out = { items, total: res.total, hasMore: res.items.length >= 24 && page * 24 < (res.total || 1e9), source };
  cache.set(key, out);
  return out;
}

export async function getProduct(code, { signal } = {}) {
  const key = 'p:' + code;
  const cached = await cache.get(key, PRODUCT_TTL);
  if (cached) return cached;
  if (!navigator.onLine) throw Object.assign(new Error('offline'), { code: 'offline' });
  const j = await limitedFetch(limProd, `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}?fields=${FIELDS}`, signal);
  if (j.status !== 1 || !j.product) { cache.set(key, null); return null; }
  const p = normalizeProduct({ ...j.product, code: j.product.code || code });
  cache.set(key, p);
  return p;
}
