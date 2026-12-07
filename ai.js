// Yapay zekâ bağlantısı — sağlayıcılar:
//  - 'pollinations': anahtarsız, ücretsiz (Pollinations.ai, OpenAI uyumlu). Kurulum gerektirmez; hız sınırı vardır.
//  - 'puter': Puter.js (ücretsiz Puter hesabıyla bir kez giriş; kullanım kullanıcının Puter bakiyesinden düşer).
//  - 'gemini': kullanıcının KENDİ Google Gemini API anahtarı (sadece cihazda saklanır).
//  - 'off': kapalı → uygulama yerel hesaplayıcıyı kullanır.
// Bu servislerin hiçbiri OpenAI'ın resmî ücretsiz ChatGPT'si değildir; gönderilen metin/fotoğraflar ilgili servise iletilir.
import { S } from './store.js';

export const PROVIDERS = [
  { id: 'auto', label: 'Otomatik (önerilen)', desc: 'Hiçbir şey girmen gerekmez. Ücretsiz servisleri sırayla dener; hiçbiri cevap vermezse yerel hesaplayıcıya geçer.' },
  { id: 'puter', label: 'Puter (ücretsiz hesap)', desc: 'İlk kullanımda bir kez Puter hesabına giriş ister. GPT modelleri kullanılır.' },
  { id: 'gemini', label: 'Google Gemini (kendi anahtarım)', desc: 'aistudio.google.com üzerinden ücretsiz anahtar gerekir. En tutarlı seçenek.' },
  { id: 'off', label: 'Kapalı (yerel hesaplayıcı)', desc: 'Hiçbir veri dışarı gönderilmez; yapay zekâ özellikleri kapanır.' },
];

export function provider() { const p = S.settings.aiProvider; return !p || p === 'pollinations' ? 'auto' : p; }
export function providerLabel() { return PROVIDERS.find(p => p.id === provider())?.label || ''; }
export function aiReady() {
  const p = provider();
  if (p === 'off') return false;
  if (p === 'gemini') return !!S.settings.aiKey;
  return true;
}

function offlineCheck() { if (!navigator.onLine) throw new Error('İnternet bağlantısı yok.'); }

// ---------------------------------------------------------------- Gemini
const opts_temp = o => (o && typeof o.temperature === 'number' ? o.temperature : 0.2);
async function gemini({ system, messages, image, json, maxTokens = 1500 }) {
  const model = (S.settings.aiModel || 'gemini-2.5-flash').trim();
  const contents = messages.map((m, i) => {
    const parts = [{ text: m.content }];
    if (image && i === messages.length - 1) parts.unshift({ inline_data: { mime_type: 'image/jpeg', data: image.split(',')[1] } });
    return { role: m.role === 'user' ? 'user' : 'model', parts };
  });
  const body = { contents, generationConfig: { temperature: opts_temp(arguments[0]), maxOutputTokens: maxTokens, ...(json ? { responseMimeType: 'application/json' } : {}) } };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(S.settings.aiKey.trim())}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j.error?.message || ('HTTP ' + r.status);
    if (r.status === 429) throw new Error('Gemini ücretsiz kullanım sınırına ulaşıldı, biraz sonra tekrar dene.');
    if (r.status === 400 || r.status === 403) throw new Error('Gemini anahtarı veya model adı geçersiz olabilir: ' + msg);
    throw new Error(msg);
  }
  const text = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
  if (!text) throw new Error('Yanıt alınamadı.');
  return text;
}

// ---------------------------------------------------------------- Pollinations (anahtarsız)
let lastPoll = 0;
async function pollinations({ system, messages, image, json }) {
  // Anonim kullanımda istekler arası bekleme gerekir
  const wait = lastPoll + 3000 - Date.now();
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  lastPoll = Date.now();
  const msgs = [];
  if (system) msgs.push({ role: 'system', content: system });
  messages.forEach((m, i) => {
    if (image && i === messages.length - 1) {
      msgs.push({ role: 'user', content: [{ type: 'text', text: m.content }, { type: 'image_url', image_url: { url: image } }] });
    } else msgs.push({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content });
  });
  const body = { model: 'openai', messages: msgs, referrer: 'nutrix', private: true, seed: 42 }; // bazı modeller sıcaklık parametresini kabul etmediği için sabit tohum (seed) kullanılır
  if (json) body.response_format = { type: 'json_object' };
  const endpoints = ['https://text.pollinations.ai/openai', 'https://gen.pollinations.ai/v1/chat/completions'];
  let r = null, lastErr = null;
  for (const url of endpoints) {
    try {
      r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (r.ok) break;
      lastErr = new Error('HTTP ' + r.status);
    } catch (e) { lastErr = e; r = null; }
  }
  if ((!r || !r.ok) && !image) {
    // son çare: basit GET uç noktası (sadece metin)
    const prompt = msgs.filter(m => m.role !== 'system').map(m => (m.role === 'user' ? 'Kullanıcı: ' : 'Asistan: ') + m.content).join('\n').slice(-3500);
    try {
      const g = await fetch(`https://text.pollinations.ai/${encodeURIComponent(prompt)}?model=openai&system=${encodeURIComponent((system || '').slice(0, 1500))}${json ? '&json=true' : ''}`);
      if (g.ok) return g.text();
    } catch {}
  }
  if (!r) throw new Error('Ücretsiz yapay zekâ servisine ulaşılamadı.');
  if (r.status === 429) throw new Error('Ücretsiz servis şu an yoğun (istek sınırı). 15–30 saniye sonra tekrar dene.');
  if (r.status === 401 || r.status === 402 || r.status === 403) throw new Error('Ücretsiz anahtarsız servis bu isteği kabul etmedi; servis koşullarını değiştirmiş olabilir. Profil › Yapay zekâ bölümünden Puter veya Gemini seçebilirsin.');
  if (!r.ok) throw new Error('Ücretsiz yapay zekâ servisi hata verdi (HTTP ' + r.status + ').');
  const ct = r.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    const j = await r.json();
    const c = j.choices?.[0]?.message?.content;
    const text = Array.isArray(c) ? c.map(x => x.text || '').join('') : (c || '');
    if (!text) throw new Error('Yanıt alınamadı.');
    return text;
  }
  return r.text();
}

// ---------------------------------------------------------------- Puter
let puterP = null;
function loadPuter() {
  if (window.puter) return Promise.resolve(window.puter);
  if (!puterP) {
    puterP = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://js.puter.com/v2/';
      s.onload = () => res(window.puter);
      s.onerror = () => { puterP = null; rej(new Error('Puter yüklenemedi.')); };
      document.head.appendChild(s);
    });
  }
  return puterP;
}
async function puterCall({ system, messages, image }) {
  const puter = await loadPuter();
  const model = S.settings.puterModel || 'gpt-5-nano';
  let resp;
  if (image) {
    const prompt = (system ? system + '\n\n' : '') + messages[messages.length - 1].content;
    resp = await puter.ai.chat(prompt, image, false, { model });
  } else {
    const msgs = [];
    if (system) msgs.push({ role: 'system', content: system });
    messages.forEach(m => msgs.push({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content }));
    resp = await puter.ai.chat(msgs, { model });
  }
  const c = resp?.message?.content;
  const text = Array.isArray(c) ? c.map(x => x.text || '').join('') : (typeof c === 'string' ? c : String(resp ?? ''));
  if (!text) throw new Error('Yanıt alınamadı.');
  return text;
}

let autoWorking = null; // oturum boyunca çalışan servisi hatırla
async function autoChain(opts) {
  const order = autoWorking === 'puter' ? ['puter', 'pollinations'] : ['pollinations', 'puter'];
  const errs = [];
  for (const name of order) {
    try {
      const t = name === 'puter' ? await puterCall(opts) : await pollinations(opts);
      autoWorking = name;
      return t;
    } catch (e) { errs.push(e?.message || String(e)); }
  }
  throw new Error('Ücretsiz yapay zekâ servislerine şu an ulaşılamadı (' + errs[0] + '). Biraz sonra tekrar dene.');
}

async function complete(opts) {
  if (!aiReady()) throw new Error('Yapay zekâ bağlantısı kapalı.');
  offlineCheck();
  const p = provider();
  try {
    if (p === 'auto') return await autoChain(opts);
    if (p === 'gemini') return await gemini(opts);
    if (p === 'puter') return await puterCall(opts);
    return await pollinations(opts);
  } catch (e) {
    if (p === 'puter' && /cancel|closed|auth|sign/i.test(String(e?.message || e))) throw new Error('Puter girişi tamamlanmadı. Tekrar deneyip açılan pencerede giriş yap.');
    throw e instanceof Error ? e : new Error(String(e?.error?.message || e?.message || e));
  }
}

export async function testAi() {
  return complete({ messages: [{ role: 'user', content: 'Sadece "tamam" yaz.' }], maxTokens: 20 });
}

function parseJson(text) {
  const m = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = (m ? m[1] : text).trim();
  const s = raw.indexOf('{'), e = raw.lastIndexOf('}');
  if (s < 0) throw new Error('Yapay zekâ beklenen biçimde yanıt vermedi. Tekrar dene.');
  return JSON.parse(raw.slice(s, e + 1));
}

const CHAT_SYSTEM = (ctx) => `Sen NUTRIX uygulamasının Türkçe beslenme asistanısın. Kullanıcı Türkiye'de yaşıyor.
Kurallar:
- Her zaman Türkçe, kısa ve net yanıt ver.
- Kalori ve makro SAYILARINI KENDİN HESAPLAMA VE YAZMA. Bir yemeği hesaplaman istendiğinde sadece yiyecekleri ve gramajlarını JSON bloğunda ver; sayılar uygulamanın besin veritabanından hesaplanıp kullanıcıya gösterilecek.
- Kullanıcı "emin misin" gibi sorular sorarsa, yeni bilgi (porsiyon, malzeme, pişirme) vermediyse önceki miktarları DEĞİŞTİRME; değerlerin veritabanından geldiğini ve porsiyonu düzelterek kesinleştirebileceğini söyle.
- Porsiyon, malzeme, pişirme yöntemi veya kullanılan yağ miktarı belirsizse ve sonucu ciddi değiştirecekse, önce en fazla 2 kısa soru sor. Kullanıcı "tahmin et" derse makul ortalama varsay ve varsayımı yaz.
- Bir yemeğin/öğünün besin değerini hesapladığında yanıtının SONUNA mutlaka şu biçimde bir JSON bloğu ekle:
\`\`\`nutrix
{"name":"kısa yemek adı","items":[{"name":"...","grams":150,"db":"veritabanı listesinden ad veya YOK","est":{"kcal":0,"protein":0,"carbs":0,"fat":0}}]}
\`\`\`
- Sadece soru soruyorsan veya genel öneri veriyorsan JSON bloğu ekleme.
- Tıbbi teşhis koyma; sağlık sorunu belirtilirse uzmana yönlendir. Aşırı kısıtlayıcı diyet önerme.
- "db" alanı için veritabanı listesi ve "est" kuralı: db listede yoksa "YOK" yaz ve sadece o zaman est ver.
Veritabanı listesi: ${CHAT_DB.join(' | ')}
Kullanıcının bugünkü durumu: ${ctx}`;
let CHAT_DB = [];
export function setChatDb(names) { CHAT_DB = names; }

export async function chat(history, ctx) {
  const text = await complete({
    temperature: 0,
    system: CHAT_SYSTEM(ctx),
    messages: history.map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text })),
  });
  let meal = null;
  const m = text.match(/```nutrix\s*([\s\S]*?)```/);
  if (m) { try { meal = JSON.parse(m[1].trim()); } catch {} }
  return { text: text.replace(/```nutrix[\s\S]*?```/, '').trim(), meal };
}

const EXTRACT_RULES = (dbNames) => `Görevin SADECE yenilen yiyecekleri ve miktarlarını çıkarmak. Kalori hesaplamak senin işin değil; değerler uygulamanın veritabanından hesaplanacak.
Kurallar:
- Her yiyecek ayrı bir öğe olsun. Miktar belirtilmişse onu kullan, belirtilmemişse Türkiye'de tipik bir porsiyonu gram olarak tahmin et.
- "db" alanına aşağıdaki veritabanı listesinden EN UYGUN adı AYNEN yaz. Uygun bir karşılık yoksa "YOK" yaz.
- Sadece db "YOK" ise "est" alanına o gramaj için tahmini {kcal, protein, carbs, fat} değerlerini yaz; aksi hâlde est yazma.
- Aynı girdiye her zaman aynı yanıtı ver. Kullanıcı yeni bilgi vermedikçe miktarları değiştirme.
Veritabanı listesi: ${dbNames.join(' | ')}`;

const extractCache = new Map();
export async function extractFoods(text, dbNames) {
  const key = provider() + '|' + text.trim().toLocaleLowerCase('tr-TR');
  if (extractCache.has(key)) return extractCache.get(key);
  const prompt = `${EXTRACT_RULES(dbNames)}

Kullanıcının söylediği: "${text}"
Sadece JSON döndür: {"items":[{"name":"kullanıcının dediği ad","grams":0,"db":"listeden ad veya YOK","est":{"kcal":0,"protein":0,"carbs":0,"fat":0}}]}`;
  const r = parseJson(await complete({ messages: [{ role: 'user', content: prompt }], json: true, maxTokens: 900, temperature: 0 }));
  extractCache.set(key, r);
  return r;
}

export async function analyzeFoodPhoto(dataUrl, dbNames = []) {
  const prompt = `Bu fotoğraftaki yiyecekleri tanı (özellikle Türk mutfağı) ve her birinin gramajını tabak boyutuna göre tahmin et.
${EXTRACT_RULES(dbNames)}
Sadece JSON döndür: {"items":[{"name":"Türkçe ad","grams":0,"db":"listeden ad veya YOK","confidence":"yüksek|orta|düşük","est":{"kcal":0,"protein":0,"carbs":0,"fat":0}}],"note":"kısa not (emin olunamayanlar)"}
Yiyecek yoksa items boş olsun.`;
  return parseJson(await complete({ messages: [{ role: 'user', content: prompt }], image: dataUrl, json: true, maxTokens: 1200, temperature: 0 }));
}

export async function identifyPackage(dataUrl) {
  const prompt = `Bu bir gıda ambalajının ön yüzü. Marka ve ürün adını oku. Emin değilsen belirt.
Sadece JSON döndür: {"brand":"","product":"","variant":"","searchQuery":"marka + ürün adı","confidence":"yüksek|orta|düşük"}`;
  return parseJson(await complete({ messages: [{ role: 'user', content: prompt }], image: dataUrl, json: true, maxTokens: 300 }));
}
