// Arayüz yardımcıları: ikonlar, bildirim, alt sayfa (sheet), yükleniyor göstergesi
import { esc } from './text.js';

const P = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;

export const I = {
  home: P('<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  search: P('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  chat: P('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01" stroke-width="2.6"/>'),
  chart: P('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  user: P('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
  barcode: P('<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M13 8v8M17 8v8"/>'),
  label: P('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h8M8 15h5"/>'),
  box: P('<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>'),
  camera: P('<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>'),
  check: P('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 'stroke-width="2.6"'),
  x: P('<path d="M6 6l12 12M18 6 6 18"/>'),
  back: P('<path d="M15 5 8 12l7 7"/>'),
  left: P('<path d="M14.5 6 8.5 12l6 6"/>'),
  right: P('<path d="M9.5 6l6 6-6 6"/>'),
  star: P('<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>'),
  starFill: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>`,
  more: P('<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>', 'stroke-width="2.4"'),
  trash: P('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  edit: P('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
  up: P('<path d="m6 15 6-6 6 6"/>'),
  down: P('<path d="m6 9 6 6 6-6"/>'),
  copy: P('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'),
  scale: P('<path d="M12 3v3M5 21h14l-2-12H7z"/><circle cx="12" cy="13" r="2.5"/>'),
  flash: P('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'),
  mic: P('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
  send: P('<path d="M4 12 20 4l-6 16-3-7z"/>'),
  food: P('<path d="M7 3v8a2 2 0 0 0 2 2v8M7 3v5M11 3v5M17 3c-1.7 1.2-2.5 3.5-2.5 6.5 0 1.5.8 2.5 2.5 2.5V21"/>'),
  sparkle: P('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>'),
  book: P('<path d="M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zM20 4h-6a3 3 0 0 0-3 3"/><path d="M20 4v14h-7"/>'),
  clock: P('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  info: P('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01" stroke-width="2.2"/>'),
  leaf: P('<path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15M5 19l7-7"/>'),
  download: P('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  upload: P('<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>'),
};

export function $(sel, root = document) { return root.querySelector(sel); }
export function $$(sel, root = document) { return [...root.querySelectorAll(sel)]; }

let toastTimer;
export function toast(msg, kind = 'ok') {
  const el = $('#toast');
  el.className = 'toast show ' + kind;
  el.innerHTML = (kind === 'ok' ? `<span class="ti">${I.check}</span>` : '') + `<span>${esc(msg)}</span>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 2600);
}

/** Alttan açılan sayfa. Dönen: {el, close} */
export function sheet(html, { onClose, full = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet-bg"></div><div class="sheet ${full ? 'full' : ''}" role="dialog"><div class="grab"></div>${html}</div>`;
  $('#overlays').appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    wrap.classList.remove('open');
    setTimeout(() => wrap.remove(), 260);
    onClose?.();
  };
  wrap.querySelector('.sheet-bg').addEventListener('click', close);
  wrap.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
  return { el: wrap.querySelector('.sheet'), close };
}

export function confirmSheet(title, text, okLabel = 'Onayla', danger = true) {
  return new Promise(resolve => {
    const s = sheet(`<h3>${esc(title)}</h3><p class="muted">${esc(text)}</p>
      <div class="row gap"><button class="btn ghost grow" data-close>Vazgeç</button><button class="btn grow ${danger ? 'danger' : ''}" id="cf-ok">${esc(okLabel)}</button></div>`,
    { onClose: () => resolve(false) });
    s.el.querySelector('#cf-ok').onclick = () => { resolve(true); s.close(); };
  });
}

export function promptSheet(title, value = '', placeholder = '') {
  return new Promise(resolve => {
    let val = null;
    const s = sheet(`<h3>${esc(title)}</h3><input class="input" id="pr-in" value="${esc(value)}" placeholder="${esc(placeholder)}">
      <div class="row gap mt"><button class="btn ghost grow" data-close>Vazgeç</button><button class="btn grow" id="pr-ok">Kaydet</button></div>`,
    { onClose: () => resolve(val) });
    const inp = s.el.querySelector('#pr-in');
    setTimeout(() => inp.focus(), 300);
    const ok = () => { val = inp.value.trim() || null; s.close(); };
    s.el.querySelector('#pr-ok').onclick = ok;
    inp.onkeydown = e => { if (e.key === 'Enter') ok(); };
  });
}

export function busy(text = 'Yükleniyor…') {
  const el = document.createElement('div');
  el.className = 'busy';
  el.innerHTML = `<div class="busy-card"><div class="spinner"></div><div class="busy-t">${esc(text)}</div><div class="busy-bar"><i></i></div></div>`;
  $('#overlays').appendChild(el);
  return {
    set(t, p) { el.querySelector('.busy-t').textContent = t; if (p != null) el.querySelector('.busy-bar i').style.width = Math.round(p * 100) + '%'; },
    close() { el.remove(); },
  };
}

export function foodThumb(f, size = 'md') {
  const ic = f?.src === 'off' ? I.box : f?.src === 'recipe' ? I.book : I.leaf;
  if (f?.image) {
    return `<div class="thumb ${size}"><img loading="lazy" decoding="async" src="${esc(f.image)}" alt="" onerror="this.parentNode.classList.add('noimg');this.remove()"><span class="ph">${ic}</span></div>`;
  }
  return `<div class="thumb ${size} noimg"><span class="ph">${ic}</span></div>`;
}

export function ring(pct, size = 168, stroke = 13, over = false) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, pct));
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="var(--ring-bg)" stroke-width="${stroke}" fill="none"/>
    <circle class="ring-fg ${over ? 'over' : ''}" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" fill="none"
      stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
  </svg>`;
}
