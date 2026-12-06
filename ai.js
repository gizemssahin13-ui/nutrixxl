// İsteğe bağlı yapay zekâ bağlantısı: Google Gemini API (kullanıcının KENDİ ücretsiz anahtarı).
// Anahtar sadece bu cihazda (IndexedDB) saklanır, kaynak koda yazılmaz.
// Bu özellik açıkken gönderilen metin/fotoğraflar Google sunucularına iletilir.
import { S } from './store.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';

export function aiReady() {
  return !!(S.settings.aiEnabled && S.settings.aiKey);
}

async function call(body, { signal } = {}) {
  if (!aiReady()) throw new Error('Yapay zekâ bağlantısı kapalı.');
  if (!navigator.onLine) throw new Error('İnternet bağlantısı yok.');
  const model = (S.settings.aiModel || 'gemini-2.5-flash').trim();
  const r = await fetch(`${BASE}${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(S.settings.aiKey.trim())}`, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j.error?.message || ('HTTP ' + r.status);
    if (r.status === 429) throw new Error('Ücretsiz kullanım sınırına ulaşıldı. Biraz sonra tekrar deneyin. (' + msg + ')');
    if (r.status === 400 || r.status === 403) throw new Error('API anahtarı veya model adı geçersiz olabilir: ' + msg);
    throw new Error(msg);
  }
  const text = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
  if (!text) throw new Error('Yanıt alınamadı' + (j.candidates?.[0]?.finishReason ? ' (' + j.candidates[0].finishReason + ')' : '') + '.');
  return text;
}

export async function testAi() {
  return call({ contents: [{ role: 'user', parts: [{ text: 'Sadece "tamam" yaz.' }] }], generationConfig: { maxOutputTokens: 20 } });
}

function parseJson(text) {
  const m = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = (m ? m[1] : text).trim();
  const s = raw.indexOf('{'), e = raw.lastIndexOf('}');
  return JSON.parse(raw.slice(s, e + 1));
}

const CHAT_SYSTEM = (ctx) => `Sen NUTRIX uygulamasının Türkçe beslenme asistanısın. Kullanıcı Türkiye'de yaşıyor.
Kurallar:
- Her zaman Türkçe, kısa ve net yanıt ver.
- Kalori ve makro tahminlerinde gerçekçi ol; değerlerin tahmini olduğunu belirt. Uydurma kesinlik gösterme.
- Porsiyon, malzeme, pişirme yöntemi veya kullanılan yağ miktarı belirsizse ve sonucu ciddi değiştirecekse, önce en fazla 2 kısa soru sor. Kullanıcı "tahmin et" derse makul ortalama varsay ve varsayımı yaz.
- Bir yemeğin/öğünün besin değerini hesapladığında yanıtının SONUNA mutlaka şu biçimde bir JSON bloğu ekle:
\`\`\`nutrix
{"name":"kısa yemek adı","items":[{"name":"...","grams":150,"kcal":0,"protein":0,"carbs":0,"fat":0}],"total":{"kcal":0,"protein":0,"carbs":0,"fat":0}}
\`\`\`
- Sadece soru soruyorsan veya genel öneri veriyorsan JSON bloğu ekleme.
- Tıbbi teşhis koyma; sağlık sorunu belirtilirse uzmana yönlendir.
Kullanıcının bugünkü durumu: ${ctx}`;

export async function chat(history, ctx, { signal } = {}) {
  const contents = history.map(m => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.text }] }));
  const text = await call({
    systemInstruction: { parts: [{ text: CHAT_SYSTEM(ctx) }] },
    contents,
    generationConfig: { temperature: 0.4, maxOutputTokens: 1500 },
  }, { signal });
  let meal = null;
  const m = text.match(/```nutrix\s*([\s\S]*?)```/);
  if (m) { try { meal = JSON.parse(m[1].trim()); } catch {} }
  return { text: text.replace(/```nutrix[\s\S]*?```/, '').trim(), meal };
}

export async function analyzeFoodPhoto(base64Jpeg, { signal } = {}) {
  const prompt = `Bu fotoğraftaki yiyecekleri tanı (özellikle Türk mutfağı). Her yiyecek için tahmini gramajı ve besin değerlerini ver.
Sadece JSON döndür:
{"items":[{"name":"Türkçe ad","grams":0,"kcal":0,"protein":0,"carbs":0,"fat":0,"confidence":"yüksek|orta|düşük"}],"note":"kısa not (varsayımlar, emin olunamayanlar)"}
Yiyecek yoksa items boş olsun. Gramaj tahminlerinde tabak boyutunu dikkate al.`;
  const text = await call({
    contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'image/jpeg', data: base64Jpeg } }, { text: prompt }] }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 1200, responseMimeType: 'application/json' },
  }, { signal });
  return parseJson(text);
}

export async function identifyPackage(base64Jpeg, { signal } = {}) {
  const prompt = `Bu bir gıda ambalajının ön yüzü. Marka ve ürün adını oku. Emin değilsen belirt.
Sadece JSON döndür: {"brand":"","product":"","variant":"","searchQuery":"marka + ürün adı","confidence":"yüksek|orta|düşük"}`;
  const text = await call({
    contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'image/jpeg', data: base64Jpeg } }, { text: prompt }] }],
    generationConfig: { temperature: 0.1, maxOutputTokens: 300, responseMimeType: 'application/json' },
  }, { signal });
  return parseJson(text);
}
