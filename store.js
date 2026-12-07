// Cihaz içi depolama (IndexedDB). Tüm kişisel veriler yalnızca bu cihazda tutulur.
// Uygulama güncellemeleri bu veritabanına dokunmaz; şema değişiklikleri "migrate" ile yapılır.
import { uid, todayKey } from './text.js';

const DB_NAME = 'nutrix';
const DB_VERSION = 1;
export const SCHEMA = 1;
let dbp = null;

function openDb() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('cache')) db.createObjectStore('cache');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then(r => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const kv = {
  get: (k) => tx('kv', 'readonly', s => reqP(s.get(k))),
  set: (k, v) => tx('kv', 'readwrite', s => { s.put(v, k); }),
  del: (k) => tx('kv', 'readwrite', s => { s.delete(k); }),
  keys: () => tx('kv', 'readonly', s => reqP(s.getAllKeys())),
  all: async () => {
    const keys = await kv.keys();
    const vals = await tx('kv', 'readonly', s => reqP(s.getAll()));
    const o = {}; keys.forEach((k, i) => { o[k] = vals[i]; }); return o;
  },
  clear: () => tx('kv', 'readwrite', s => { s.clear(); }),
};

export const cache = {
  async get(k, maxAgeMs) {
    try {
      const v = await tx('cache', 'readonly', s => reqP(s.get(k)));
      if (!v) return null;
      if (maxAgeMs && Date.now() - v.t > maxAgeMs) return null;
      return v.d;
    } catch { return null; }
  },
  set(k, d) { return tx('cache', 'readwrite', s => { s.put({ t: Date.now(), d }, k); }).catch(() => {}); },
  clear() { return tx('cache', 'readwrite', s => { s.clear(); }); },
};

export const DEFAULT_MEALS = ['Kahvaltı', 'Öğle yemeği', 'Akşam yemeği', 'Ara öğün'];

// Uygulama durumu (bellekte) + kalıcı kayıt
export const S = {
  profile: null,     // {name, age, sex, height, weight, targetWeight, targetDate, activity, exercise, goal}
  meals: [],         // [{id, name}]
  settings: {
    aiKey: '', aiModel: 'gemini-2.5-flash', aiEnabled: false, aiProvider: undefined,
    theme: 'system',            // system | light | dark
    waterGoal: null,            // ml; null → kiloya göre otomatik
    glass: 200,                 // ml (kullanıcı ayarlayabilir)
    weighFreq: 'serbest',       // gunluk | haftalik | serbest
    weighDay: 1,                // haftalık tartı günü (0=Pazar)
    searchScope: 'world',       // world (Türkiye öncelikli, tüm dünya) | tr (sadece Türkiye)
  },
  water: {},         // dateKey → ml
  measures: [],      // [{date, waist, hip, chest, arm, thigh, neck, fat}]
  savedMeals: [],    // [{id, name, items:[{food, amount, unit}]}]
  weights: [],       // [{date, kg}]
  favorites: {},     // foodKey → food
  recents: [],       // [food] (en yeni başta)
  freq: {},          // foodKey → {count, food}
  recipes: [],       // [food (custom recipe)]
  customFoods: {},   // foodKey → food (etiketten / elle eklenenler)
  days: {},          // bellek önbelleği: dateKey → entries[]
};

export async function loadAll() {
  try { if (navigator.storage?.persist) await navigator.storage.persist(); } catch {}
  const all = await kv.all();
  await migrate(all);
  for (const k of ['profile', 'meals', 'weights', 'favorites', 'recents', 'freq', 'recipes', 'customFoods', 'water', 'measures', 'savedMeals']) {
    if (all[k] !== undefined) S[k] = all[k];
  }
  if (all.settings) S.settings = { ...S.settings, ...all.settings };
  // v1.0 → v1.1: yapay zekâ sağlayıcısı seçimi
  if (!S.settings.aiProvider || S.settings.aiProvider === 'pollinations') S.settings.aiProvider = (S.settings.aiEnabled && S.settings.aiKey) ? 'gemini' : 'auto';
  if (!S.meals?.length) S.meals = DEFAULT_MEALS.map(name => ({ id: uid(), name }));
  return S;
}

async function migrate(all) {
  const v = all.schema || 0;
  if (v < 1) { await kv.set('schema', 1); all.schema = 1; }
  // Gelecek sürümler: if (v < 2) { ...verileri dönüştür...; await kv.set('schema', 2) }
}

export function save(key) { return kv.set(key, S[key]); }

export async function getDay(date) {
  if (S.days[date]) return S.days[date];
  const d = (await kv.get('day:' + date)) || [];
  S.days[date] = d;
  return d;
}

export async function setDay(date, entries) {
  S.days[date] = entries;
  if (entries.length) await kv.set('day:' + date, entries);
  else await kv.del('day:' + date);
}

export async function allDayKeys() {
  return (await kv.keys()).filter(k => String(k).startsWith('day:')).map(k => k.slice(4)).sort();
}

export async function getDays(keys) {
  return Promise.all(keys.map(async k => [k, await getDay(k)]));
}

export function foodKey(food) {
  return food.src === 'off' && food.code ? 'off:' + food.code : food.id;
}

export function trackUse(food) {
  const key = foodKey(food);
  const slim = slimFood(food);
  S.recents = [slim, ...S.recents.filter(f => foodKey(f) !== key)].slice(0, 40);
  const fr = S.freq[key] || { count: 0, food: slim };
  fr.count++; fr.food = slim; S.freq[key] = fr;
  save('recents'); save('freq');
}

export function slimFood(f) {
  const { id, code, name, brand, image, per100, base, units, est, src, quantity, alias, cat, perServing } = f;
  return { id, code, name, brand, image, per100, base, units, est, src, quantity, alias, cat, perServing };
}

export async function exportBackup({ includeKey = false } = {}) {
  const all = await kv.all();
  if (!includeKey && all.settings) all.settings = { ...all.settings, aiKey: '' };
  return { app: 'NUTRIX', schema: SCHEMA, exportedAt: new Date().toISOString(), data: all };
}

export async function importBackup(obj) {
  if (!obj || obj.app !== 'NUTRIX' || !obj.data) throw new Error('Bu dosya bir NUTRIX yedeği değil.');
  const cur = await kv.get('settings');
  await kv.clear();
  for (const [k, v] of Object.entries(obj.data)) await kv.set(k, v);
  // Yedekte API anahtarı yoksa mevcut anahtarı koru
  if (cur?.aiKey && !obj.data.settings?.aiKey) await kv.set('settings', { ...(obj.data.settings || {}), aiKey: cur.aiKey });
  S.days = {};
}

export async function wipeAll() {
  await kv.clear();
  await cache.clear();
  S.days = {};
}

export function latestWeight() {
  return S.profile?.weight;
}

export function logWeight(kg, date = todayKey()) {
  S.weights = [...S.weights.filter(w => w.date !== date), { date, kg }].sort((a, b) => a.date.localeCompare(b.date));
  return save('weights');
}

export function deleteWeight(date) {
  S.weights = S.weights.filter(w => w.date !== date);
  return save('weights');
}
