// Kamera: canlı barkod tarama (ZXing, cihaz üzerinde), fotoğraf alma/küçültme, OCR (Tesseract.js, cihaz üzerinde)
const abs = p => new URL(p, document.baseURI).href;

function loadScript(src) {
  return new Promise((res, rej) => {
    if (document.querySelector(`script[data-src="${src}"]`)) return res();
    const s = document.createElement('script');
    s.src = src; s.dataset.src = src; s.async = true;
    s.onload = () => res(); s.onerror = () => rej(new Error('Kütüphane yüklenemedi: ' + src));
    document.head.appendChild(s);
  });
}

export function validEan(code) {
  if (!/^\d{8}$|^\d{12,14}$/.test(code)) return /^\d{6,}$/.test(code);
  const d = code.split('').map(Number);
  const check = d.pop();
  let sum = 0;
  d.reverse().forEach((x, i) => { sum += x * (i % 2 === 0 ? 3 : 1); });
  return (10 - (sum % 10)) % 10 === check;
}

/**
 * Canlı barkod tarayıcı. videoEl içine kamerayı açar; barkod bulununca onCode(kod) çağrılır.
 * Dönen nesne: {stop(), toggleTorch(), hasTorch}
 */
export async function startScanner(videoEl, onCode, onStatus) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Bu tarayıcı kamera erişimini desteklemiyor.');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  videoEl.setAttribute('playsinline', ''); videoEl.muted = true;
  videoEl.srcObject = stream;
  await videoEl.play().catch(() => {});
  const track = stream.getVideoTracks()[0];
  let caps = {};
  try { caps = track.getCapabilities?.() || {}; } catch {}
  // Odak: destekleniyorsa sürekli otomatik odak
  try { if (caps.focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch {}

  let native = null;
  if ('BarcodeDetector' in window) {
    try {
      const fmts = await window.BarcodeDetector.getSupportedFormats();
      const want = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'].filter(f => fmts.includes(f));
      if (want.length) native = new window.BarcodeDetector({ formats: want });
    } catch {}
  }
  let reader = null, Z = null;
  if (!native) {
    onStatus?.('Tarayıcı hazırlanıyor…');
    await loadScript(abs('vendor/zxing/zxing.min.js'));
    Z = window.ZXing;
    const hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E, Z.BarcodeFormat.CODE_128]);
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    reader = new Z.MultiFormatReader();
    reader.setHints(hints);
  }
  onStatus?.('Barkodu çerçevenin içine getirin');

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let running = true, frame = 0, last = '', lastCount = 0;

  const tick = async () => {
    if (!running) return;
    frame++;
    try {
      const vw = videoEl.videoWidth, vh = videoEl.videoHeight;
      if (vw && vh) {
        // Ortadaki bölgeyi kırp (hız + doğruluk)
        const cw = Math.floor(vw * 0.86), ch = Math.floor(vh * 0.5);
        const sx = Math.floor((vw - cw) / 2), sy = Math.floor((vh - ch) / 2);
        const scale = Math.min(1, 900 / cw);
        canvas.width = Math.floor(cw * scale); canvas.height = Math.floor(ch * scale);
        ctx.drawImage(videoEl, sx, sy, cw, ch, 0, 0, canvas.width, canvas.height);
        let code = null;
        if (native) {
          const r = await native.detect(canvas);
          if (r[0]) code = r[0].rawValue;
        } else {
          let lum = new Z.HTMLCanvasElementLuminanceSource(canvas);
          if (frame % 4 === 0 && lum.isRotateSupported()) lum = lum.rotateCounterClockwise();
          try {
            const res = reader.decodeWithState(new Z.BinaryBitmap(new Z.HybridBinarizer(lum)));
            code = res.getText();
          } catch (e) { /* bu karede barkod yok */ }
          reader.reset();
        }
        if (code && validEan(code)) {
          // UPC-A → EAN-13 (başına 0) — OFF iki biçimi de tanır
          lastCount = code === last ? lastCount + 1 : 1; last = code;
          if (lastCount >= 1) { running = false; onCode(code); return; }
        }
      }
    } catch (e) { /* devam */ }
    setTimeout(() => requestAnimationFrame(tick), native ? 120 : 60);
  };
  requestAnimationFrame(tick);

  let torch = false;
  return {
    hasTorch: !!caps.torch,
    async toggleTorch() { torch = !torch; try { await track.applyConstraints({ advanced: [{ torch }] }); } catch {} return torch; },
    stop() { running = false; stream.getTracks().forEach(t => t.stop()); videoEl.srcObject = null; },
  };
}

/** Fotoğraf seçtirir (iPhone'da kamerayı açar). Dönen: File | null */
export function pickPhoto({ camera = true } = {}) {
  return new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    if (camera) inp.setAttribute('capture', 'environment');
    inp.style.display = 'none';
    document.body.appendChild(inp);
    let done = false;
    inp.onchange = () => { done = true; resolve(inp.files?.[0] || null); inp.remove(); };
    // iOS'ta iptal olayı her zaman gelmez; odak geri döndüğünde temizle
    window.addEventListener('focus', () => setTimeout(() => { if (!done) { resolve(null); inp.remove(); } }, 1500), { once: true });
    inp.click();
  });
}

/** Görseli küçültür. Dönen: {canvas, blob, base64, dataUrl} */
export async function downscale(file, maxSide = 1600, { gray = false, quality = 0.85 } = {}) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  }
  const w = bmp.width, h = bmp.height;
  const s = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  const ctx = c.getContext('2d', { willReadFrequently: gray });
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  if (gray) {
    // gri tonlama + kontrast germe (OCR doğruluğu için)
    const img = ctx.getImageData(0, 0, c.width, c.height), d = img.data;
    let min = 255, max = 0;
    const g = new Uint8ClampedArray(d.length / 4);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      g[j] = v; if (v < min) min = v; if (v > max) max = v;
    }
    const lo = min + (max - min) * 0.05, hi = max - (max - min) * 0.05, k = 255 / Math.max(1, hi - lo);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      const v = Math.max(0, Math.min(255, (g[j] - lo) * k));
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(img, 0, 0);
  }
  const dataUrl = c.toDataURL('image/jpeg', quality);
  return { canvas: c, dataUrl, base64: dataUrl.split(',')[1] };
}

let workerP = null;
let progressCb = null;
/** Tesseract OCR (Türkçe) — sadece ilk kullanımda yüklenir (~16 MB, sonra önbellekten) */
export async function ocr(canvas, { mode = 'block', onProgress } = {}) {
  progressCb = onProgress;
  if (!workerP) {
    workerP = (async () => {
      await loadScript(abs('vendor/tesseract/tesseract.min.js'));
      const w = await window.Tesseract.createWorker('tur', 1, {
        workerPath: abs('vendor/tesseract/worker.min.js'),
        corePath: abs('vendor/tesseract/core/'),
        langPath: abs('vendor/tesseract/lang'),
        gzip: true,
        logger: m => { if (m.status && typeof m.progress === 'number') progressCb?.(m.status, m.progress); },
      });
      return w;
    })().catch(e => { workerP = null; throw e; });
  }
  const w = await workerP;
  await w.setParameters({ tessedit_pageseg_mode: mode === 'sparse' ? '11' : '6', preserve_interword_spaces: '1' });
  const { data } = await w.recognize(canvas);
  return data.text || '';
}
