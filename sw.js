// NUTRIX Service Worker
// Yeni sürüm yayınlarken VERSION değerini artırın. Kullanıcı verileri IndexedDB'dedir;
// bu dosya yalnızca uygulama dosyalarının önbelleğini yönetir ve verilere asla dokunmaz.
const VERSION = '1.2.5';
const SHELL = `nutrix-shell-${VERSION}`;
const VENDOR = 'nutrix-vendor-v1';   // büyük kütüphaneler (OCR/barkod), sürümler arasında korunur
const IMAGES = 'nutrix-img-v1';      // ürün görselleri
const MAX_IMAGES = 400;

const SHELL_FILES = [
  './', 'index.html', 'manifest.json', 'app.css',
  'app.js', 'store.js', 'calc.js', 'text.js', 'foods-tr.js', 'off.js', 'labelparse.js',
  'quickcalc.js', 'ai.js', 'voice.js', 'measures.js', 'camera.js', 'charts.js', 'ui.js',
  'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'maskable-512.png',
];
// Büyük kütüphaneler (ilk kullanımda indirilir, sonra kalıcı önbellekte tutulur)
const VENDOR_FILES = /(zxing\.min|tesseract\.min|worker\.min|tesseract-core-.*\.wasm)\.js$|\.traineddata\.gz$/;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES.map(u => new Request(u, { cache: 'reload' })))));
  // Barkod kütüphanesi küçük: çevrim dışı tarama hazır olsun diye önceden al
  e.waitUntil(caches.open(VENDOR).then(c => c.add('zxing.min.js').catch(() => {})));
});

self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('nutrix-shell-') && k !== SHELL).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function trimImages() {
  const c = await caches.open(IMAGES);
  const keys = await c.keys();
  if (keys.length > MAX_IMAGES) await Promise.all(keys.slice(0, keys.length - MAX_IMAGES).map(k => c.delete(k)));
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Ürün görselleri: önbellek öncelikli
  if (url.hostname === 'images.openfoodfacts.org' || url.hostname === 'static.openfoodfacts.org') {
    e.respondWith((async () => {
      const c = await caches.open(IMAGES);
      const hit = await c.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req, { mode: 'no-cors' });
        if (res && (res.ok || res.type === 'opaque')) { c.put(req, res.clone()); trimImages(); }
        return res;
      } catch { return new Response('', { status: 504 }); }
    })());
    return;
  }

  if (url.origin !== self.location.origin) return; // API istekleri doğrudan ağa gider (uygulama kendi önbelleğini tutar)

  // Büyük kütüphaneler: ilk kullanımda indirilir, sonra önbellekten
  if (VENDOR_FILES.test(url.pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(VENDOR);
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    })());
    return;
  }

  // Uygulama kabuğu: önbellek öncelikli (hızlı açılış), yoksa ağ
  e.respondWith((async () => {
    const c = await caches.open(SHELL);
    if (req.mode === 'navigate') {
      return (await c.match('index.html')) || fetch(req);
    }
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      return res;
    } catch {
      return new Response('', { status: 504 });
    }
  })());
});
