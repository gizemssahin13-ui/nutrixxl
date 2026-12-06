// Basit SVG grafikler (harici kütüphane yok)
import { fmt } from './text.js';

export function barChart(data, { target = null, height = 170, color = 'var(--green)', labelEvery = 1 } = {}) {
  // data: [{label, value}]
  const W = 340, H = height, pl = 30, pb = 22, pt = 10;
  const max = Math.max(1, target || 0, ...data.map(d => d.value)) * 1.1;
  const bw = (W - pl) / data.length;
  const y = v => pt + (H - pt - pb) * (1 - v / max);
  let bars = '';
  data.forEach((d, i) => {
    const x = pl + i * bw + bw * 0.18, w = Math.max(2, bw * 0.64);
    const over = target && d.value > target * 1.05;
    bars += `<rect x="${x}" y="${y(d.value)}" width="${w}" height="${Math.max(0, H - pb - y(d.value))}" rx="${Math.min(5, w / 2)}" fill="${d.value ? (over ? 'var(--warn)' : color) : 'transparent'}"/>`;
    if (i % labelEvery === 0) bars += `<text x="${x + w / 2}" y="${H - 6}" text-anchor="middle" class="ax">${d.label}</text>`;
  });
  const ticks = [0, max / 2, max].map(v => `<text x="${pl - 6}" y="${y(v) + 3}" text-anchor="end" class="ax">${fmt(v)}</text><line x1="${pl}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/>`).join('');
  const tl = target ? `<line x1="${pl}" x2="${W}" y1="${y(target)}" y2="${y(target)}" class="target"/><text x="${W}" y="${y(target) - 4}" text-anchor="end" class="ax tgt">hedef ${fmt(target)}</text>` : '';
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">${ticks}${bars}${tl}</svg>`;
}

export function stackedMacro(data, { height = 170 } = {}) {
  // data: [{label, p, c, f}] gram → kcal oranı
  const W = 340, H = height, pl = 30, pb = 22, pt = 10;
  const tot = d => d.p * 4 + d.c * 4 + d.f * 9;
  const max = Math.max(1, ...data.map(tot)) * 1.1;
  const bw = (W - pl) / data.length;
  const sc = v => (H - pt - pb) * v / max;
  let out = '';
  data.forEach((d, i) => {
    const x = pl + i * bw + bw * 0.18, w = Math.max(2, bw * 0.64);
    let yb = H - pb;
    for (const [v, col] of [[d.p * 4, 'var(--c-p)'], [d.c * 4, 'var(--c-c)'], [d.f * 9, 'var(--c-f)']]) {
      const hh = sc(v); yb -= hh;
      if (hh > 0) out += `<rect x="${x}" y="${yb}" width="${w}" height="${hh}" fill="${col}"/>`;
    }
    out += `<text x="${x + w / 2}" y="${H - 6}" text-anchor="middle" class="ax">${d.label}</text>`;
  });
  const ticks = [0, max / 2, max].map(v => `<text x="${pl - 6}" y="${H - pb - sc(v) + 3}" text-anchor="end" class="ax">${fmt(v)}</text><line x1="${pl}" x2="${W}" y1="${H - pb - sc(v)}" y2="${H - pb - sc(v)}" class="grid"/>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">${ticks}${out}</svg>`;
}

export function lineChart(points, { target = null, height = 180, avg = false } = {}) {
  // points: [{label, value}]
  if (!points.length) return '<div class="empty">Henüz kilo kaydı yok.</div>';
  const W = 340, H = height, pl = 34, pb = 22, pt = 12, pr = 8;
  const vals = points.map(p => p.value).concat(target ? [target] : []).concat(avg ? points.map(p => p.avg).filter(v => v != null) : []);
  let mn = Math.min(...vals), mx = Math.max(...vals);
  if (mx - mn < 2) { mn -= 1; mx += 1; }
  const pad = (mx - mn) * 0.12; mn -= pad; mx += pad;
  const x = i => pl + (points.length === 1 ? (W - pl - pr) / 2 : (W - pl - pr) * i / (points.length - 1));
  const y = v => pt + (H - pt - pb) * (1 - (v - mn) / (mx - mn));
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.value)}`).join(' ');
  const area = `${path} L${x(points.length - 1)},${H - pb} L${x(0)},${H - pb} Z`;
  const dots = points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.value)}" r="3.2" class="dot"/>`).join('');
  const every = Math.ceil(points.length / 6);
  const labels = points.map((p, i) => (i % every === 0 || i === points.length - 1) ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" class="ax">${p.label}</text>` : '').join('');
  const ticks = [mn + pad, (mn + mx) / 2, mx - pad].map(v => `<text x="${pl - 6}" y="${y(v) + 3}" text-anchor="end" class="ax">${fmt(v, 1)}</text><line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" class="grid"/>`).join('');
  const tl = target ? `<line x1="${pl}" x2="${W - pr}" y1="${y(target)}" y2="${y(target)}" class="target"/><text x="${W - pr}" y="${y(target) - 4}" text-anchor="end" class="ax tgt">hedef ${fmt(target, 1)}</text>` : '';
  const avgPath = avg && points.length > 1 ? `<path d="${points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.avg)}`).join(' ')}" class="avgline"/>` : '';
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">${ticks}<path d="${area}" class="area"/><path d="${path}" class="line ${avg ? 'thin' : ''}"/>${avgPath}${dots}${labels}${tl}</svg>`;
}
