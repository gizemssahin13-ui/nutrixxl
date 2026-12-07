// NUTRIX — ana uygulama
import { S, loadAll, save, getDay, setDay, getDays, allDayKeys, foodKey, trackUse, slimFood, exportBackup, importBackup, wipeAll, logWeight, deleteWeight, cache } from './store.js';
import { computePlan, healthyWeightRange, ACTIVITY, EXERCISE, GOALS, scaleNutrients, sumEntries, weightInsights, movingAverage, defaultWaterGoal } from './calc.js';
import { LOCAL_FOODS, BRANDS_TR } from './foods-tr.js';
import { norm, tokens, matchScore, fmt, round, parseNum, todayKey, addDays, daysBetween, prettyDate, parseKey, TR_MONTHS, uid, esc } from './text.js';
import { searchProducts, getProduct } from './off.js';
import { parseNutritionLabel } from './labelparse.js';
import { quickCalc, suggest, resolveItems, recalcItem, totalsOf, localParse } from './quickcalc.js';
import { startVoice, voiceSupported, collapseRepeats } from './voice.js';
import { householdUnits } from './measures.js';
import { aiReady, chat as aiChat, analyzeFoodPhoto, identifyPackage, testAi, PROVIDERS, provider, providerLabel, extractFoods, setChatDb } from './ai.js';
import { startScanner, pickPhoto, downscale, ocr } from './camera.js';
import { barChart, stackedMacro, lineChart } from './charts.js';
import { I, $, $$, toast, sheet, confirmSheet, promptSheet, busy, foodThumb, ring } from './ui.js';

export const VERSION = '1.2.5';
const st = { tab: 'home', date: todayKey(), addMeal: null, added: 0, histMode: 'stats', histRange: 7, calMonth: null, chat: [] };
let plan = null;
const view = () => $('#view');

// ---------------------------------------------------------------- yardımcılar
function recompute() { plan = S.profile ? computePlan(S.profile) : null; }
const mealName = id => S.meals.find(m => m.id === id)?.name || 'Diğer';
function defaultMealByTime() {
  const h = new Date().getHours();
  const find = re => S.meals.find(m => re.test(norm(m.name)));
  return (h < 11 ? find(/kahvalti/) : h < 15 ? find(/ogle/) : h < 18 ? find(/ara/) : find(/aksam/))?.id || S.meals[0]?.id;
}
function unitsOf(food) {
  if (food.perServing) return food.units;
  const baseU = { name: food.base === 'ml' ? 'ml' : 'g', g: 1 };
  const list = [baseU];
  if (food.base === 'ml') list.push({ name: 'g (≈ml)', g: 1 });
  // Ev ölçüleri (kaşık, bardak, kase) yoğunluğa göre tutarlı hesaplanır; aynı adlı eski birimlerin yerine geçer
  const hh = householdUnits(food);
  const hhNames = new Set(hh.map(u => norm(u.name)));
  for (const u of food.units || []) if (!hhNames.has(norm(u.name).split(' (')[0])) list.push(u);
  for (const u of hh) list.push(u);
  return list;
}
function nutrientsFor(food, grams) { return scaleNutrients(food.per100, grams); }
function hasData(food) { return food.per100 && food.per100.kcal != null; }
function srcLabel(f) {
  return { off: 'Open Food Facts', custom: 'Kendi ürünüm', recipe: 'Tarifim', ai: 'YZ tahmini', quick: 'Elle girildi' }[f.src] || (f.est ? 'Yerel liste · tahmini ortalama' : 'Yerel referans');
}
function setTab(tab) {
  st.tab = tab;
  $$('#tabbar button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  render();
}
function transition() {
  const v = view();
  v.classList.remove('enter'); void v.offsetWidth; v.classList.add('enter');
  v.scrollTop = 0; window.scrollTo(0, 0);
}
function render() {
  document.body.classList.toggle('no-tab', st.tab === 'onboarding');
  ({ home: renderHome, add: renderAdd, chat: renderChat, history: renderHistory, profile: renderProfile }[st.tab] || renderHome)();
}

// ---------------------------------------------------------------- ilk açılış
const ob = { step: 0, d: {} };
const OB_STEPS = [
  { id: 'name', title: 'Merhaba! Ben NUTRIX.', sub: 'Sana nasıl hitap edeyim?', html: d => `<input class="input big" id="f" placeholder="Adın" value="${esc(d.name || '')}" autocomplete="given-name">`, read: () => { const v = $('#f').value.trim(); if (!v) throw 'Lütfen adını yaz.'; return { name: v }; } },
  { id: 'age', title: 'Kaç yaşındasın?', html: d => numField(d.age, 'yaş'), read: () => ({ age: rng(numRead(), 13, 100, 'Yaş 13–100 arasında olmalı.') }) },
  { id: 'sex', title: 'Cinsiyetin', sub: 'Bazal metabolizma hesabı için gerekli.', html: d => choice([['erkek', 'Erkek'], ['kadin', 'Kadın']], d.sex), read: () => ({ sex: choiceRead('Bir seçim yap.') }) },
  { id: 'height', title: 'Boyun', html: d => numField(d.height, 'cm'), read: () => ({ height: rng(numRead(), 120, 230, 'Boy 120–230 cm arasında olmalı.') }) },
  { id: 'weight', title: 'Şu anki kilon', html: d => numField(d.weight, 'kg'), read: () => ({ weight: rng(numRead(), 30, 300, 'Kilo 30–300 kg arasında olmalı.') }) },
  { id: 'goal', title: 'Hedefin ne?', html: d => choice(GOALS.map(g => [g.id, g.label]), d.goal), read: () => ({ goal: choiceRead('Bir hedef seç.') }) },
  { id: 'targetWeight', title: 'Hedef kilon', sub: 'Ulaşmak istediğin kilo.', skip: d => d.goal === 'koru', html: d => numField(d.targetWeight, 'kg'), read: () => ({ targetWeight: rng(numRead(), 30, 300, 'Geçerli bir hedef kilo gir.') }) },
  { id: 'targetDate', title: 'Hedefe ne zaman ulaşmak istiyorsun?', sub: 'İstersen boş bırak; sağlıklı bir tempo önerilir.', skip: d => d.goal === 'koru',
    html: d => `<input class="input big" type="date" id="f" min="${addDays(todayKey(), 7)}" value="${d.targetDate || ''}"><button class="btn ghost mt" id="nodate">Tarih belirtmeyeceğim</button>`,
    read: () => ({ targetDate: $('#f').value || null }) },
  { id: 'activity', title: 'Günlük aktivite seviyen', sub: 'Egzersiz hariç, günlük hayatın.', html: d => choice(ACTIVITY.map(a => [a.id, a.label, a.desc]), d.activity), read: () => ({ activity: choiceRead('Bir seviye seç.') }) },
  { id: 'exercise', title: 'Ne sıklıkla egzersiz yapıyorsun?', html: d => choice(EXERCISE.map(a => [a.id, a.label, a.desc]), d.exercise), read: () => ({ exercise: choiceRead('Bir seçim yap.') }) },
  { id: 'weigh', title: 'Ne sıklıkla tartılmak istersin?', sub: 'Tartı günü geldiğinde hatırlatırım; istediğin zaman değiştirebilirsin.', html: d => choice([['gunluk', 'Her gün', 'Günlük dalgalanmaları yorumlarım'], ['haftalik', 'Haftada bir', 'Aynı gün, aynı saatte tartılmak daha tutarlı'], ['serbest', 'Serbest', 'Hatırlatma olmasın']], d.weigh), read: () => ({ weigh: choiceRead('Bir seçim yap.') }) },
  { id: 'meals', title: 'Günlük öğün düzenin', sub: 'Sonra istediğin gibi değiştirebilirsin.', html: d => mealPicker(d.meals), read: () => { const m = $$('.mp input:checked').map(i => i.value); if (!m.length) throw 'En az bir öğün seç.'; return { meals: m }; } },
  { id: 'summary', title: 'Planın hazır', html: d => summaryHtml(d), read: () => ({}) },
];
const ALL_MEALS = ['Kahvaltı', 'Ara öğün', 'Öğle yemeği', 'İkindi ara öğünü', 'Akşam yemeği', 'Gece atıştırması', 'Spor öncesi', 'Spor sonrası'];
function numField(v, unit) { return `<div class="numwrap"><input class="input big" id="f" inputmode="decimal" value="${v ?? ''}" placeholder="0"><span>${unit}</span></div>`; }
function numRead() { return parseNum($('#f').value); }
function rng(v, a, b, msg) { if (!(v >= a && v <= b)) throw msg; return v; }
function choice(opts, cur) { return `<div class="choices">${opts.map(([v, l, d]) => `<button class="choice ${cur === v ? 'on' : ''}" data-v="${v}"><b>${l}</b>${d ? `<small>${d}</small>` : ''}<i>${I.check}</i></button>`).join('')}</div>`; }
function choiceRead(msg) { const c = $('.choice.on'); if (!c) throw msg; return c.dataset.v; }
function mealPicker(cur) {
  const sel = cur || ['Kahvaltı', 'Öğle yemeği', 'Akşam yemeği', 'Ara öğün'];
  return `<div class="presets"><button class="chip" data-p="3">3 ana öğün</button><button class="chip" data-p="5">3 + 2 ara öğün</button><button class="chip" data-p="sp">Sporcu</button></div>
  <div class="mp">${ALL_MEALS.map(m => `<label class="check"><input type="checkbox" value="${m}" ${sel.includes(m) ? 'checked' : ''}><span>${m}</span></label>`).join('')}</div>`;
}
function paceSeg(cur, id) {
  return `<div class="fld"><span>Tempo</span><div class="seg" id="${id}"><button data-pace="date" class="${(cur || 'date') === 'date' ? 'on' : ''}">Benim tarihime göre</button><button data-pace="safe" class="${cur === 'safe' ? 'on' : ''}">Güvenli tempo</button></div></div>`;
}
function summaryHtml(d) {
  const prof = { ...d, targetWeight: d.goal === 'koru' ? d.weight : d.targetWeight, targetDate: d.goal === 'koru' ? null : d.targetDate };
  const p = computePlan(prof);
  return `<div class="card sum">
    <div class="sum-k"><span>${fmt(p.calories)}</span> kcal / gün</div>
    <div class="macros3"><div><b>${p.protein} g</b><small>Protein</small></div><div><b>${p.carbs} g</b><small>Karbonhidrat</small></div><div><b>${p.fat} g</b><small>Yağ</small></div></div>
    <div class="kvs">
      <div><span>Bazal metabolizma (BMR)</span><b>${fmt(p.bmr)} kcal</b></div>
      <div><span>Günlük harcama (TDEE)</span><b>${fmt(p.tdee)} kcal</b></div>
      ${tempoRows(p)}
      ${bmiRows(p, prof)}
    </div></div>
    ${prof.targetDate ? paceSeg(d.pace, 'ob-pace') : ''}
    ${warnHtml(p.warnings)}
    ${p.suggestedDate ? `<button class="btn ghost" id="usesug">Önerilen tarihi kullan: ${prettyDate(p.suggestedDate).split(' ').slice(0, 2).join(' ')} ${parseKey(p.suggestedDate).getFullYear()}</button>` : ''}
    <p class="fine">Hesap: Mifflin-St Jeor + aktivite katsayısı (PAL ${fmt(p.pal, 2)}); 1 kg ≈ 7700 kcal varsayımı. Değerler tahminidir, tıbbi öneri değildir.</p>`;
}
function bmiRows(pl, prof) {
  const [lo, hi] = healthyWeightRange(prof.height);
  const tag = c => c ? `<span class="bmi ${c.level}">${c.label}</span>` : '';
  return `<div><span>VKİ (şu an)</span><b>${fmt(pl.bmi, 1)} ${tag(pl.bmiCat)}</b></div>
    ${pl.targetBmi && prof.targetWeight !== prof.weight ? `<div><span>VKİ (hedef kiloda)</span><b>${fmt(pl.targetBmi, 1)} ${tag(pl.targetBmiCat)}</b></div>` : ''}
    <div><span>Boyuna göre normal aralık</span><b>${fmt(lo, 1)}–${fmt(hi, 1)} kg</b></div>`;
}
function tempoRows(pl) {
  if (pl.effectiveGoal === 'koru') return '';
  const sgn = v => (v > 0 ? '+' : '') + fmt(v, 2);
  const diff = pl.requestedWeekly != null && Math.abs(pl.requestedWeekly - pl.weeklyRate) > 0.01;
  return `${pl.requestedWeekly != null ? `<div><span>Tarihine göre gereken tempo</span><b>${sgn(pl.requestedWeekly)} kg/hafta</b></div>` : ''}
    <div><span>${diff ? 'Uygulanan tempo' : 'Haftalık tempo'}</span><b>${sgn(pl.weeklyRate)} kg/hafta</b></div>
    <div><span>Tahmini ulaşma</span><b>${pl.etaDate ? prettyDate(pl.etaDate).split(' ').slice(0, 2).join(' ') + ' ' + parseKey(pl.etaDate).getFullYear() : '—'}</b></div>`;
}
function warnHtml(ws) { return (ws || []).map(w => `<div class="warn ${w.level}">${I.info}<span>${esc(w.text)}</span></div>`).join(''); }

function renderOnboarding() {
  st.tab = 'onboarding';
  document.body.classList.add('no-tab');
  let i = ob.step;
  while (OB_STEPS[i]?.skip?.(ob.d)) i++;
  ob.step = i;
  const s = OB_STEPS[i];
  const visible = OB_STEPS.filter(x => !x.skip?.(ob.d));
  const pos = visible.indexOf(s);
  view().innerHTML = `<section class="ob">
    <div class="ob-top">${i > 0 ? `<button class="icon-btn" id="ob-back">${I.back}</button>` : '<span></span>'}<div class="ob-prog"><i style="width:${((pos + 1) / visible.length) * 100}%"></i></div></div>
    <h1>${s.title}</h1>${s.sub ? `<p class="muted">${s.sub}</p>` : ''}
    <div class="ob-body">${s.html(ob.d)}</div>
    <div class="ob-err" id="ob-err"></div>
    <button class="btn big" id="ob-next">${s.id === 'summary' ? 'Başla' : 'Devam'}</button>
  </section>`;
  transition();
  $$('.choice').forEach(b => b.onclick = () => { $$('.choice').forEach(x => x.classList.remove('on')); b.classList.add('on'); setTimeout(() => $('#ob-next').click(), 180); });
  $$('.chip[data-p]').forEach(b => b.onclick = () => {
    const sets = { 3: ['Kahvaltı', 'Öğle yemeği', 'Akşam yemeği'], 5: ['Kahvaltı', 'Ara öğün', 'Öğle yemeği', 'İkindi ara öğünü', 'Akşam yemeği'], sp: ['Kahvaltı', 'Öğle yemeği', 'Spor öncesi', 'Spor sonrası', 'Akşam yemeği'] }[b.dataset.p];
    $$('.mp input').forEach(inp => { inp.checked = sets.includes(inp.value); });
  });
  $('#nodate')?.addEventListener('click', () => { $('#f').value = ''; $('#ob-next').click(); });
  $('#usesug')?.addEventListener('click', () => { const p = computePlan({ ...ob.d }); ob.d.targetDate = p.suggestedDate; renderOnboarding(); });
  $$('#ob-pace [data-pace]').forEach(b => b.onclick = () => { ob.d.pace = b.dataset.pace; renderOnboarding(); });
  $('#ob-back')?.addEventListener('click', () => { let j = ob.step - 1; while (j > 0 && OB_STEPS[j].skip?.(ob.d)) j--; ob.step = Math.max(0, j); renderOnboarding(); });
  const f = $('#f');
  if (f && f.type !== 'date') { setTimeout(() => f.focus(), 350); f.onkeydown = e => { if (e.key === 'Enter') $('#ob-next').click(); }; }
  $('#ob-next').onclick = async () => {
    try { Object.assign(ob.d, s.read()); } catch (e) { $('#ob-err').textContent = e; return; }
    if (s.id === 'goal' && ob.d.goal === 'koru') { ob.d.targetWeight = ob.d.weight; ob.d.targetDate = null; }
    if (s.id === 'targetWeight') {
      const tw = ob.d.targetWeight, w = ob.d.weight;
      if (ob.d.goal === 'ver' && tw >= w) { $('#ob-err').textContent = 'Kilo vermek için hedef kilo şu anki kilondan düşük olmalı.'; return; }
      if (ob.d.goal === 'al' && tw <= w) { $('#ob-err').textContent = 'Kilo almak için hedef kilo şu anki kilondan yüksek olmalı.'; return; }
    }
    if (s.id === 'summary') return finishOnboarding();
    ob.step++;
    renderOnboarding();
  };
}
async function finishOnboarding() {
  const d = ob.d;
  S.profile = { name: d.name, age: d.age, sex: d.sex, height: d.height, weight: d.weight, targetWeight: d.targetWeight ?? d.weight, targetDate: d.targetDate || null, activity: d.activity, exercise: d.exercise, goal: d.goal, pace: d.pace || 'date', startWeight: d.weight, startDate: todayKey() };
  S.meals = d.meals.map(name => ({ id: uid(), name }));
  S.settings.weighFreq = d.weigh || 'serbest';
  S.settings.weighDay = new Date().getDay();
  await save('profile'); await save('meals'); await save('settings');
  await logWeight(d.weight);
  recompute();
  document.body.classList.remove('no-tab');
  setTab('home');
}

// ---------------------------------------------------------------- ana ekran
async function renderHome() {
  const entries = await getDay(st.date);
  const tot = sumEntries(entries);
  const target = plan.calories;
  const left = target - tot.kcal;
  const isToday = st.date === todayKey();
  const p = S.profile;
  const daysTxt = (() => {
    const end = p.targetDate || plan.etaDate;
    if (plan.effectiveGoal === 'koru' || !end) return ['—', 'koruma'];
    const n = daysBetween(todayKey(), end);
    if (n <= 0) return ['0', 'gün'];
    return n > 60 ? [fmt(n / 7), 'hafta'] : [fmt(n), 'gün'];
  })();
  const byMeal = {};
  for (const e of entries) (byMeal[e.meal] ||= []).push(e);
  const orphan = entries.filter(e => !S.meals.some(m => m.id === e.meal));

  const mealCard = (m, list) => {
    const t = sumEntries(list);
    return `<div class="card meal" data-meal="${m.id}">
      <div class="meal-h"><div><h3>${esc(m.name)}</h3><small>${list.length ? `${fmt(t.kcal)} kcal · P ${fmt(t.protein)} · K ${fmt(t.carbs)} · Y ${fmt(t.fat)}` : 'Henüz bir şey eklenmedi'}</small></div>
        <div class="row"><button class="icon-btn sm" data-mmenu="${m.id}">${I.more}</button><button class="add-pill" data-add="${m.id}">${I.plus}<span>Ekle</span></button></div></div>
      ${list.map(e => `<button class="entry" data-entry="${e.id}">${foodThumb(e.food, 'sm')}<div class="e-t"><b>${esc(e.food.name)}</b><small>${e.food.brand ? esc(e.food.brand) + ' · ' : ''}${fmt(e.amount, 1)} ${esc(e.unit.name)}${e.unit.g !== 1 && !/\(/.test(e.unit.name) && !e.food.perServing ? ` · ${fmt(e.grams)} ${e.food.base || 'g'}` : ''}</small></div><span class="e-k">${fmt(e.n.kcal)}<small> kcal</small></span></button>`).join('')}
    </div>`;
  };
  const macro = (label, cur, tgt, cls) => {
    const pct = tgt ? cur / tgt : 0;
    return `<div class="macro"><div class="macro-h"><span>${label}</span><b>${fmt(cur)} <small>/ ${fmt(tgt)} g</small></b></div><div class="bar ${cls}"><i style="width:${Math.min(100, pct * 100)}%"></i></div></div>`;
  };

  view().innerHTML = `<section class="home">
    <header class="top">
      <div><small class="muted">${isToday ? 'Bugün' : prettyDate(st.date)}</small><h1>Merhaba, ${esc(p.name)}</h1></div>
      <div class="datenav"><button class="icon-btn sm" id="d-prev">${I.left}</button><button class="today-btn ${isToday ? 'on' : ''}" id="d-today">${isToday ? 'Bugün' : parseKey(st.date).getDate() + ' ' + TR_MONTHS[parseKey(st.date).getMonth()].slice(0, 3)}</button><button class="icon-btn sm" id="d-next" ${isToday ? 'disabled' : ''}>${I.right}</button></div>
    </header>
    <div class="card hero">
      <div class="ring-wrap">${ring(tot.kcal / target, 172, 14, left < 0)}<div class="ring-c"><b>${fmt(Math.abs(left))}</b><small>${left >= 0 ? 'kcal kaldı' : 'kcal fazla'}</small></div></div>
      <div class="hero-stats">
        <div><small>Hedef</small><b>${fmt(target)}</b></div>
        <div><small>Alınan</small><b>${fmt(tot.kcal)}</b></div>
        <div><small>Kalan</small><b class="${left < 0 ? 'neg' : ''}">${fmt(left)}</b></div>
      </div>
    </div>
    ${floorCard()}
    <div class="maint">${I.scale}<span>${plan.effectiveGoal === 'koru' ? `Kilonu korumak için günde yaklaşık <b>${fmt(plan.tdee)} kcal</b> almalısın.` : `Kilonu korumak için günde ~<b>${fmt(plan.tdee)} kcal</b> yeterli. Hedefin için <b>${fmt(plan.calories)} kcal</b> (${plan.dailyDelta > 0 ? '+' : ''}${fmt(plan.dailyDelta)}).`}</span></div>
    ${isToday && weighDue() ? `<button class="card weigh" id="weigh-due">${I.scale}<div><b>Bugün tartılma günün</b><small>${S.settings.weighFreq === 'gunluk' ? 'Günlük tartı' : 'Haftalık tartı'} · Kilonu girmek için dokun</small></div>${I.right}</button>` : ''}
    <div class="card macros">
      ${macro('Protein', tot.protein, plan.protein, 'p')}
      ${macro('Karbonhidrat', tot.carbs, plan.carbs, 'c')}
      ${macro('Yağ', tot.fat, plan.fat, 'f')}
    </div>
    ${waterCard(st.date)}
    <div class="stats3">
      <button class="card stat" id="st-w"><small>${S.weights.some(w => w.date === todayKey()) ? 'Bugünkü kilo' : 'Kilo · bugün gir'}</small><b>${fmt(p.weight, 1)}<small> kg</small></b><span class="hint">${I.plus}</span></button>
      <div class="card stat"><small>Hedef kilo</small><b>${fmt(p.targetWeight, 1)}<small> kg</small></b></div>
      <div class="card stat"><small>Hedefe kalan</small><b>${daysTxt[0]}<small> ${daysTxt[1]}</small></b></div>
    </div>
    <h2 class="sec">Öğünler</h2>
    ${S.meals.map(m => mealCard(m, byMeal[m.id] || [])).join('')}
    ${orphan.length ? mealCard({ id: '_orphan', name: 'Diğer (silinmiş öğün)' }, orphan).replace(/<button class="add-pill"[\s\S]*?<\/button>/, '') : ''}
  </section>`;
  transition();
  $('#d-prev').onclick = () => { st.date = addDays(st.date, -1); renderHome(); };
  $('#d-next').onclick = () => { if (!isToday) { st.date = addDays(st.date, 1); renderHome(); } };
  $('#d-today').onclick = () => { st.date = todayKey(); renderHome(); };
  $('#st-w').onclick = () => weightSheet();
  $('#weigh-due')?.addEventListener('click', () => weightSheet());
  $('#fl-use')?.addEventListener('click', async () => {
    S.profile.targetDate = plan.etaDate; await save('profile'); recompute();
    toast('Hedef tarihin güncellendi'); renderHome();
  });
  bindWater();
  $$('[data-add]').forEach(b => b.onclick = () => openAdd(b.dataset.add));
  $$('[data-entry]').forEach(b => b.onclick = () => editEntrySheet(entries.find(e => e.id === b.dataset.entry)));
  $$('[data-mmenu]').forEach(b => b.onclick = () => mealMenu(b.dataset.mmenu));
}

function quickAddSheet(mealId, after) {
  let meal = mealId || defaultMealByTime();
  const fld = (k, l, u, ph = '') => `<label class="fld"><span>${l}</span><div class="numwrap sm"><input class="input" inputmode="decimal" data-q="${k}" placeholder="${ph}"><span>${u}</span></div></label>`;
  const s = sheet(`<h3>Hızlı ekle</h3><p class="muted">Ürünü bulamadığında kaloriyi kendin yaz. Sadece kalori yeterli; diğerleri isteğe bağlı.</p>
    <label class="fld"><span>Ne yedin? (isteğe bağlı)</span><input class="input" id="q-name" placeholder="ör. Annemin böreği"></label>
    <label class="fld"><span>Ne kadar yedin/içtin? (isteğe bağlı ama önerilir)</span><div class="row gap"><div class="numwrap grow"><input class="input" id="q-amt" inputmode="decimal" placeholder="ör. 150"></div>
      <div class="seg q-unit" id="q-unit"><button data-qu="g" class="on">g</button><button data-qu="ml">ml</button></div></div></label>
    <label class="fld"><span id="q-kl">Kalori</span><div class="numwrap"><input class="input big" id="q-kcal" inputmode="decimal" placeholder="0"><span>kcal</span></div></label>
    <div class="grid3">${fld('protein', 'Protein', 'g', '–')}${fld('carbs', 'Karb.', 'g', '–')}${fld('fat', 'Yağ', 'g', '–')}</div>
    <div class="meal-sel mt"><small>Öğün</small><div class="chips-x">${S.meals.map(m => `<button class="chip ${m.id === meal ? 'on' : ''}" data-m="${m.id}">${esc(m.name)}</button>`).join('')}</div></div>
    <label class="check"><input type="checkbox" id="q-save"><span>Ürünlerime de kaydet (sonra aramada çıksın)</span></label>
    <button class="btn big mt" id="q-ok">Ekle</button>`);
  setTimeout(() => $('#q-name', s.el)?.focus(), 350);
  let qbase = 'g';
  const updLbl = () => { const amt = parseNum($('#q-amt', s.el).value); $('#q-kl', s.el).textContent = amt > 0 ? `Kalori (yediğin ${fmt(amt)} ${qbase} için)` : 'Kalori (yediğin miktarın tamamı için)'; };
  $('#q-amt', s.el).addEventListener('input', updLbl); updLbl();
  $$('[data-qu]', s.el).forEach(b => b.onclick = () => { qbase = b.dataset.qu; $$('[data-qu]', s.el).forEach(x => x.classList.toggle('on', x === b)); updLbl(); });
  $$('[data-m]', s.el).forEach(b => b.onclick = () => { meal = b.dataset.m; $$('[data-m]', s.el).forEach(x => x.classList.toggle('on', x === b)); });
  $('#q-ok', s.el).onclick = async () => {
    const kcal = parseNum($('#q-kcal', s.el).value);
    if (!(kcal >= 0) || !Number.isFinite(kcal) || $('#q-kcal', s.el).value.trim() === '') { toast('Kalori gir', 'err'); return; }
    const v = k => { const n = parseNum($(`[data-q=${k}]`, s.el).value); return Number.isFinite(n) ? n : null; };
    const name = $('#q-name', s.el).value.trim() || 'Hızlı kalori';
    const amt = parseNum($('#q-amt', s.el).value);
    let food;
    if (amt > 0) {
      // Miktar girildi: değerler 100 g/ml'ye çevrilir → sonra farklı gramla eklendiğinde doğru ölçeklenir
      const k = 100 / amt, sc = x => (x == null ? null : x * k);
      food = { id: 'qk:' + uid(), src: 'quick', name, brand: '', base: qbase, units: [{ name: `porsiyon (${fmt(amt)} ${qbase})`, g: amt }],
        per100: { kcal: kcal * k, protein: sc(v('protein')), carbs: sc(v('carbs')), fat: sc(v('fat')), sugar: null, fiber: null, salt: null } };
      await addEntry(food, amt, { name: qbase, g: 1 }, meal);
    } else {
      // Miktar yok: değerler "1 porsiyon" olarak saklanır
      food = { id: 'qk:' + uid(), src: 'quick', perServing: true, name, brand: '', base: 'g', units: [{ name: 'porsiyon', g: 100 }],
        per100: { kcal, protein: v('protein'), carbs: v('carbs'), fat: v('fat'), sugar: null, fiber: null, salt: null } };
      await addEntry(food, 1, { name: 'porsiyon', g: 100 }, meal);
    }
    if ($('#q-save', s.el).checked) { const cf = { ...food, id: 'cf:' + uid(), src: 'custom' }; S.customFoods[cf.id] = cf; await save('customFoods'); }
    s.close(); toast(`${mealName(meal)} öğününe eklendi`);
    if (st.tab === 'add') { st.added++; const h = $('.add-h'); let bd = $('.added-badge', h); if (!bd) { bd = document.createElement('span'); bd.className = 'added-badge'; h.appendChild(bd); } bd.textContent = `${st.added} eklendi`; }
    after?.();
  };
}

function floorCard() {
  if (!plan.floorBound || plan.effectiveGoal !== 'ver' || !S.profile.targetDate) return '';
  const d = plan.etaDate;
  const dTxt = d ? `${parseKey(d).getDate()} ${TR_MONTHS[parseKey(d).getMonth()]} ${parseKey(d).getFullYear()}` : '—';
  return `<div class="card floor">
    <div class="fl-h"><span class="bang">!</span><div><b>Tarihin için günde ~${fmt(Math.max(0, plan.requiredCalories))} kcal gerekirdi</b><small>Hedefin ${fmt(plan.floor)} kcal'de tutuldu (alt sınır).</small></div></div>
    <div class="fl-r">${I.flash}<span>Tarihine yetişmek için her gün ek olarak <b>~${fmt(plan.extraBurn)} kcal</b> hareketle yakman gerekir (yaklaşık <b>${fmt(plan.walkMin)} dk</b> tempolu yürüyüş).</span></div>
    <div class="fl-r">${I.clock}<span>${fmt(plan.floor)} kcal ile hedefe ulaşabileceğin en yakın tarih: <b>${dTxt}</b></span></div>
    ${d ? `<button class="btn ghost wide" id="fl-use">Hedef tarihimi ${dTxt} yap</button>` : ''}
  </div>`;
}

function openAdd(mealId) {
  st.addMeal = mealId || defaultMealByTime();
  st.added = 0;
  setTab('add');
}

async function addEntry(food, amount, unit, mealId, date = st.date) {
  const grams = amount * unit.g;
  const n = nutrientsFor(food, grams);
  const entry = { id: uid(), meal: mealId, food: slimFood(food), amount, unit: { name: unit.name, g: unit.g }, grams, n, t: Date.now() };
  const list = [...await getDay(date), entry];
  await setDay(date, list);
  trackUse(food);
  return entry;
}

function mealMenu(mealId) {
  const isToday = st.date === todayKey();
  const s = sheet(`<h3>${esc(mealName(mealId))}</h3>
    <button class="list-btn" id="mm-y">${I.copy}<span>Dünkü ${esc(mealName(mealId))} öğününü kopyala</span></button>
    ${!isToday ? `<button class="list-btn" id="mm-t">${I.copy}<span>Bu öğünü bugüne kopyala</span></button>` : ''}
    <button class="list-btn" id="mm-q">${I.edit}<span>Hızlı kalori ekle (ürün aramadan)</span></button>
    <button class="list-btn" id="mm-s">${I.star}<span>Bu öğünü kaydet (tek dokunuşla tekrar eklemek için)</span></button>
    <button class="list-btn danger" id="mm-c">${I.trash}<span>Öğündeki kayıtları sil</span></button>
    <button class="btn ghost mt" data-close>Kapat</button>`);
  $('#mm-q', s.el).onclick = () => { s.close(); quickAddSheet(mealId, () => renderHome()); };
  $('#mm-s', s.el).onclick = async () => {
    const src = (await getDay(st.date)).filter(e => e.meal === mealId);
    if (!src.length) { toast('Bu öğünde kayıt yok', 'info'); return; }
    s.close();
    const name = await promptSheet('Kayıtlı öğün adı', `Benim ${mealName(mealId).toLocaleLowerCase('tr-TR')}m`);
    if (!name) return;
    S.savedMeals = [...S.savedMeals, { id: uid(), name, items: src.map(e => ({ food: e.food, amount: e.amount, unit: e.unit })) }];
    await save('savedMeals'); toast('Öğün kaydedildi · Ekle › Öğünlerim');
  };
  const copy = async (from, to) => {
    const src = (await getDay(from)).filter(e => e.meal === mealId);
    if (!src.length) { toast('Kopyalanacak kayıt yok', 'info'); return; }
    const dst = await getDay(to);
    await setDay(to, [...dst, ...src.map(e => ({ ...e, id: uid(), t: Date.now() }))]);
    toast(`${src.length} kayıt kopyalandı`); s.close(); renderHome();
  };
  $('#mm-y', s.el).onclick = () => copy(addDays(st.date, -1), st.date);
  $('#mm-t', s.el)?.addEventListener('click', () => copy(st.date, todayKey()));
  $('#mm-c', s.el).onclick = async () => {
    s.close();
    if (await confirmSheet('Kayıtlar silinsin mi?', `${mealName(mealId)} öğünündeki tüm kayıtlar silinecek.`, 'Sil')) {
      await setDay(st.date, (await getDay(st.date)).filter(e => e.meal !== mealId)); renderHome();
    }
  };
}

function latestWeightEntry() { return [...S.weights].sort((x, y) => y.date.localeCompare(x.date))[0]; }

function weighDue() {
  const f = S.settings.weighFreq;
  if (f === 'serbest') return false;
  const today = todayKey();
  if (S.weights.some(w => w.date === today)) return false;
  if (f === 'gunluk') return true;
  const last = latestWeightEntry();
  return new Date().getDay() === +S.settings.weighDay || (last && daysBetween(last.date, today) >= 7);
}

function weightSheet(date = todayKey()) {
  const existing = S.weights.find(w => w.date === date);
  const s = sheet(`<h3>Kilo kaydı</h3><p class="muted">İstediğin gün kaydedebilirsin. En güncel tarihli kilon hedeflerini otomatik yeniden hesaplar.</p>
    <label class="fld"><span>Tarih</span><input class="input" type="date" id="w-date" max="${todayKey()}" value="${date}"></label>
    <div class="numwrap mt"><input class="input big" id="w-in" inputmode="decimal" value="${existing?.kg ?? S.profile.weight}"><span>kg</span></div>
    <button class="btn big mt" id="w-ok">Kaydet</button>`);
  $('#w-date', s.el).onchange = e => { const ex = S.weights.find(w => w.date === e.target.value); if (ex) $('#w-in', s.el).value = ex.kg; };
  $('#w-ok', s.el).onclick = async () => {
    const v = parseNum($('#w-in', s.el).value);
    const d = $('#w-date', s.el).value || todayKey();
    if (!(v >= 30 && v <= 300)) { toast('Geçerli bir kilo gir', 'err'); return; }
    if (d > todayKey()) { toast('Gelecek tarihe kilo girilemez', 'err'); return; }
    await logWeight(v, d);
    await syncProfileWeight();
    s.close();
    showWeightInsights(d);
    render();
  };
}

async function syncProfileWeight() {
  const last = latestWeightEntry();
  if (last && last.kg !== S.profile.weight) { S.profile.weight = last.kg; await save('profile'); }
  recompute();
}

function showWeightInsights(date) {
  const ins = weightInsights(S.weights, date, S.profile, plan);
  const w = S.weights.find(x => x.date === date);
  const s = sheet(`<h3>${fmt(w.kg, 1)} kg kaydedildi</h3><p class="muted">${prettyDate(date)}${date === latestWeightEntry()?.date ? ' · hedefler güncellendi' : ''}</p>
    ${warnHtml(ins)}
    <button class="btn big mt" data-close>Tamam</button>`);
}

function waterGoal() { return S.settings.waterGoal || defaultWaterGoal(S.profile.weight); }
function waterCard(date) {
  const ml = S.water[date] || 0, goal = waterGoal(), g = S.settings.glass || 200;
  const cups = Math.max(1, Math.round(goal / g)), filled = Math.floor(ml / g);
  return `<div class="card water">
    <div class="row between"><div><h3>Su</h3><small class="muted">${fmt(ml / 1000, 2)} / ${fmt(goal / 1000, 1)} L</small></div>
      <div class="row gap"><button class="icon-btn sm" id="w-minus" ${ml ? '' : 'disabled'} aria-label="Son eklemeyi geri al">−</button><button class="add-pill water-add" id="w-plus">${I.plus}<span>${g} ml</span></button></div></div>
    <div class="cups">${Array.from({ length: Math.min(cups, 16) }, (_, i) => `<i class="${i < filled ? 'on' : ''}"></i>`).join('')}</div>
    <div class="bar w"><i style="width:${Math.min(100, ml / goal * 100)}%"></i></div>
    <button class="w-set" id="w-set">${I.edit}<span>Bardak: ${g} ml · farklı miktar ekle veya ayarla</span></button>
  </div>`;
}
function setWater(nv) {
  nv = Math.max(0, Math.round(nv));
  S.water = { ...S.water, [st.date]: nv };
  if (!nv) delete S.water[st.date];
  return save('water');
}
function refreshWater() {
  const old = $('.card.water'); if (!old) return;
  const tmp = document.createElement('div'); tmp.innerHTML = waterCard(st.date);
  old.replaceWith(tmp.firstElementChild); bindWater();
}
const waterLog = {}; // gün → bu oturumda eklenen miktarlar (geri al için)
async function addWater(ml) {
  const cur = S.water[st.date] || 0;
  await setWater(cur + ml);
  (waterLog[st.date] ||= []).push(ml);
  refreshWater();
  if (ml > 0 && cur < waterGoal() && cur + ml >= waterGoal()) toast('Günlük su hedefine ulaştın 💧');
}
function bindWater() {
  $('#w-plus')?.addEventListener('click', () => addWater(S.settings.glass || 200));
  $('#w-minus')?.addEventListener('click', async () => {
    const last = waterLog[st.date]?.pop() ?? (S.settings.glass || 200);
    await setWater((S.water[st.date] || 0) - last); refreshWater();
  });
  $('#w-set')?.addEventListener('click', waterSheet);
}
function waterSheet() {
  const g = S.settings.glass || 200;
  const presets = [100, 150, 200, 250, 300, 330, 400, 500, 750, 1000];
  const s = sheet(`<h3>Su</h3><p class="muted">Bugün: ${fmt((S.water[st.date] || 0) / 1000, 2)} L. Bardağının ne kadar aldığını bilmiyorsan, bir kez ölçü kabıyla doldurup bakman yeterli.</p>
    <label class="fld"><span>Miktar</span><div class="numwrap"><input class="input big" id="ws-ml" inputmode="decimal" value="${g}"><span>ml</span></div></label>
    <div class="chips-x mt">${presets.map(v => `<button class="chip ${v === g ? 'on' : ''}" data-wp="${v}">${v} ml</button>`).join('')}</div>
    <label class="check"><input type="checkbox" id="ws-def" checked><span>Bunu bardak ölçüm olarak kaydet (+ düğmesi bu miktarı ekler)</span></label>
    <button class="btn big mt" id="ws-add">${I.plus} Ekle</button>
    <details class="wlist"><summary>Bugünkü toplamı elle düzelt</summary>
      <div class="row gap mt"><div class="numwrap grow"><input class="input" id="ws-tot" inputmode="decimal" value="${S.water[st.date] || 0}"><span>ml</span></div><button class="btn" id="ws-totok">Kaydet</button></div></details>`);
  const inp = $('#ws-ml', s.el);
  $$('[data-wp]', s.el).forEach(b => b.onclick = () => { inp.value = b.dataset.wp; $$('[data-wp]', s.el).forEach(x => x.classList.toggle('on', x === b)); });
  $('#ws-add', s.el).onclick = async () => {
    const v = parseNum(inp.value);
    if (!(v > 0 && v <= 3000)) { toast('Geçerli bir miktar gir (ml)', 'err'); return; }
    if ($('#ws-def', s.el).checked) { S.settings.glass = Math.round(v); await save('settings'); }
    s.close(); await addWater(Math.round(v)); toast(`${fmt(v)} ml su eklendi`);
  };
  $('#ws-totok', s.el).onclick = async () => {
    const v = parseNum($('#ws-tot', s.el).value);
    if (!(v >= 0 && v <= 15000)) { toast('Geçerli bir toplam gir', 'err'); return; }
    await setWater(v); waterLog[st.date] = []; s.close(); refreshWater(); toast('Su toplamı güncellendi');
  };
}

function measureSheet(date = todayKey()) {
  const ex = S.measures.find(m => m.date === date) || {};
  const F = MEASURES.map(([k, l, u]) => `<label class="fld"><span>${l}</span><div class="numwrap sm"><input class="input" inputmode="decimal" data-ms="${k}" value="${ex[k] ?? ''}" placeholder="–"><span>${u}</span></div></label>`).join('');
  const s = sheet(`<h3>Vücut ölçüleri</h3><p class="muted">Sadece ölçtüğün alanları doldurman yeterli.</p>
    <label class="fld"><span>Tarih</span><input class="input" type="date" id="ms-date" max="${todayKey()}" value="${date}"></label>
    <div class="grid2">${F}</div>
    <button class="btn big mt" id="ms-ok">Kaydet</button>`, { full: true });
  $('#ms-ok', s.el).onclick = async () => {
    const d = $('#ms-date', s.el).value || todayKey();
    const rec = { date: d };
    let any = false;
    $$('[data-ms]', s.el).forEach(i => { const v = parseNum(i.value); if (Number.isFinite(v) && v > 0) { rec[i.dataset.ms] = v; any = true; } });
    if (!any) { toast('En az bir ölçü gir', 'err'); return; }
    S.measures = [...S.measures.filter(m => m.date !== d), rec].sort((x, y) => x.date.localeCompare(y.date));
    await save('measures'); s.close(); toast('Ölçüler kaydedildi'); render();
  };
}
const MEASURES = [['waist', 'Bel', 'cm'], ['hip', 'Kalça', 'cm'], ['chest', 'Göğüs', 'cm'], ['arm', 'Kol', 'cm'], ['thigh', 'Uyluk', 'cm'], ['neck', 'Boyun', 'cm'], ['fat', 'Vücut yağı', '%']];

// ---------------------------------------------------------------- porsiyon paneli
function portionPanel(food, { amount, unitIdx = 0, mealId, onOk, okLabel = 'Günlüğe ekle', showMeal = true, onDelete } = {}) {
  const units = unitsOf(food);
  let ui = unitIdx;
  if (amount == null) {
    const fu0 = food.units?.[0];
    const di = fu0 ? units.findIndex(u => u === fu0 || norm(u.name) === norm(fu0.name).split(' (')[0]) : -1;
    if (di > 0) { ui = di; amount = 1; } else { ui = 0; amount = 100; }
  }
  let meal = mealId;
  const el = document.createElement('div');
  el.className = 'portion';
  const noData = !hasData(food);
  const isFav = !!S.favorites[foodKey(food)];
  el.innerHTML = noData ? `<div class="warn warn">${I.info}<span>Bu ürünün besin değerleri veri tabanında yok. Değerleri uydurmamak için etiket okutarak veya elle girerek ekleyebilirsin.</span></div>
      <div class="row gap"><button class="btn grow" data-act="label">${I.label} Etiketi okut</button><button class="btn ghost grow" data-act="manual">Elle gir</button></div>` : `
    <div class="p-src"><span class="badge ${food.est ? 'est' : ''}">${esc(srcLabel(food))}</span>${food.quantity ? `<span class="muted">${esc(food.quantity)}</span>` : ''}<button class="fav ${isFav ? 'on' : ''}" data-act="fav" aria-label="Favori">${isFav ? I.starFill : I.star}</button></div>
    <div class="units">${units.map((u, i) => `<button class="chip ${i === ui ? 'on' : ''}" data-u="${i}">${esc(u.name)}${u.g !== 1 && !/\(/.test(u.name) ? `<small class="ug">${u.approx ? '≈' : ''}${fmt(u.g, u.g < 20 ? 1 : 0)} ${food.base}</small>` : ''}</button>`).join('')}</div>
    <div class="qty"><button class="icon-btn" data-act="minus">−</button><input class="input qty-in" inputmode="decimal" value="${amount}"><button class="icon-btn" data-act="plus">+</button></div>
    <div class="nut"><div class="nut-k"><b data-n="kcal">0</b><small>kcal</small></div>
      <div class="nut-m"><div><b data-n="protein">0</b><small>Protein</small></div><div><b data-n="carbs">0</b><small>Karb.</small></div><div><b data-n="fat">0</b><small>Yağ</small></div></div>
      <div class="nut-x"><span>Şeker <b data-n="sugar">–</b></span><span>Lif <b data-n="fiber">–</b></span><span class="muted" data-n="grams"></span></div></div>
    ${showMeal ? `<div class="meal-sel"><small>Öğün</small><div class="chips-x">${S.meals.map(m => `<button class="chip ${m.id === meal ? 'on' : ''}" data-m="${m.id}">${esc(m.name)}</button>`).join('')}</div></div>` : ''}
    <div class="row gap">${onDelete ? `<button class="btn ghost danger-t" data-act="del">${I.trash}</button>` : ''}<button class="btn big grow" data-act="ok">${okLabel}</button></div>`;
  if (noData) return el;
  const inp = $('.qty-in', el);
  const upd = () => {
    const a = parseNum(inp.value) || 0;
    const g = a * units[ui].g;
    const n = nutrientsFor(food, g);
    $('[data-n=kcal]', el).textContent = fmt(n.kcal);
    for (const k of ['protein', 'carbs', 'fat']) $(`[data-n=${k}]`, el).textContent = n[k] == null ? '–' : fmt(n[k], 1) + ' g';
    for (const k of ['sugar', 'fiber']) $(`[data-n=${k}]`, el).textContent = n[k] == null ? 'veri yok' : fmt(n[k], 1) + ' g';
    $('[data-n=grams]', el).textContent = units[ui].g !== 1 ? `= ${fmt(g)} ${food.base}` : '';
  };
  inp.addEventListener('input', upd);
  inp.addEventListener('focus', () => inp.select());
  el.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    e.stopPropagation();
    if (b.dataset.u != null) {
      const ni = +b.dataset.u;
      if (ni !== ui) { inp.value = units[ni].g === 1 ? round((parseNum(inp.value) || 0) * units[ui].g) || 100 : 1; ui = ni; }
      $$('[data-u]', el).forEach(x => x.classList.toggle('on', +x.dataset.u === ui)); upd(); return;
    }
    if (b.dataset.m) { meal = b.dataset.m; $$('[data-m]', el).forEach(x => x.classList.toggle('on', x.dataset.m === meal)); return; }
    const act = b.dataset.act;
    const step = units[ui].g === 1 ? 10 : 0.5;
    if (act === 'minus') { inp.value = Math.max(0, round((parseNum(inp.value) || 0) - step, 1)); upd(); }
    if (act === 'plus') { inp.value = round((parseNum(inp.value) || 0) + step, 1); upd(); }
    if (act === 'fav') {
      const k = foodKey(food);
      if (S.favorites[k]) delete S.favorites[k]; else S.favorites[k] = slimFood(food);
      save('favorites');
      b.classList.toggle('on', !!S.favorites[k]); b.innerHTML = S.favorites[k] ? I.starFill : I.star;
      toast(S.favorites[k] ? 'Favorilere eklendi' : 'Favorilerden çıkarıldı', 'info');
    }
    if (act === 'del') onDelete?.();
    if (act === 'ok') {
      const a = parseNum(inp.value);
      if (!(a > 0)) { toast('Miktar gir', 'err'); return; }
      onOk?.(a, units[ui], meal);
    }
  });
  upd();
  return el;
}

function editEntrySheet(e) {
  if (!e) return;
  const food = e.food;
  const units = unitsOf(food);
  let ui = units.findIndex(u => u.name === e.unit.name && u.g === e.unit.g);
  let amt = e.amount;
  if (ui < 0) { ui = 0; amt = round(e.grams, 1); } // eski birim artık yoksa gram olarak göster
  const s = sheet(`<div class="sel-h">${foodThumb(food, 'md')}<div><h3>${esc(food.name)}</h3><small class="muted">${esc(food.brand || '')}</small></div></div><div id="pp"></div>`);
  const pp = portionPanel(food, {
    amount: amt, unitIdx: ui, mealId: e.meal, okLabel: 'Kaydet',
    onOk: async (a, u, m) => {
      const list = await getDay(st.date);
      const i = list.findIndex(x => x.id === e.id);
      if (i >= 0) { const g = a * u.g; list[i] = { ...list[i], amount: a, unit: { name: u.name, g: u.g }, grams: g, meal: m, n: nutrientsFor(food, g) }; await setDay(st.date, list); }
      s.close(); toast('Kayıt güncellendi'); renderHome();
    },
    onDelete: async () => { await setDay(st.date, (await getDay(st.date)).filter(x => x.id !== e.id)); s.close(); toast('Kayıt silindi', 'info'); renderHome(); },
  });
  $('#pp', s.el).appendChild(pp);
}

// ---------------------------------------------------------------- ekle / ara
let searchCtl = null, searchTimer = null, curQ = '', curPage = 1, remoteItems = [];
let addListTab = 'recent';
let pendingSelect = null; // tarayıcıdan gelen ürün

function localSearch(q) {
  const qt = tokens(q);
  if (!qt.length) return [];
  const pool = new Map();
  const add = f => { const k = foodKey(f); if (!pool.has(k)) pool.set(k, f); };
  Object.values(S.customFoods).forEach(add);
  S.recipes.forEach(add);
  Object.values(S.favorites).forEach(add);
  S.recents.forEach(add);
  LOCAL_FOODS.forEach(add);
  const scored = [];
  for (const f of pool.values()) {
    const s = Math.max(matchScore(qt, `${f.brand || ''} ${f.name}`), matchScore(qt, f.alias || '') * 0.85);
    if (s > 0) scored.push({ f, s: s + (f.src === 'custom' || f.src === 'recipe' ? 2 : 0) + (S.freq[foodKey(f)]?.count || 0) * 0.3 + (f.def ? 2 : 0) });
  }
  return scored.sort((a, b) => b.s - a.s).slice(0, 8).map(x => x.f);
}

function itemRow(f) {
  const k = f.per100?.kcal;
  const m = f.per100 || {};
  return `<button class="item" data-key="${esc(foodKey(f))}">
    ${foodThumb(f)}
    <div class="it-t"><b>${esc(f.name)}</b><small>${f.brand ? `<span class="brand">${esc(f.brand)}</span>` : ''}${f.quantity ? ` · ${esc(f.quantity)}` : ''}${f.est ? ' · tahmini' : ''}</small>
      ${k != null ? `<span class="it-m">${fmt(k)} kcal · P ${fmt(m.protein ?? 0, 1)} · K ${fmt(m.carbs ?? 0, 1)} · Y ${fmt(m.fat ?? 0, 1)} <em>/${f.perServing ? 'porsiyon' : '100 ' + f.base}</em></span>` : '<span class="it-m nodata">Besin değeri yok</span>'}
    </div>
    <span class="tick">${I.check}</span>
  </button>`;
}

function renderAdd() {
  if (!st.addMeal || !S.meals.some(m => m.id === st.addMeal)) st.addMeal = defaultMealByTime();
  view().innerHTML = `<section class="add">
    <header class="add-h">
      <button class="icon-btn" id="a-back">${I.back}</button>
      <div class="grow"><small class="muted">${st.date === todayKey() ? 'Bugün' : prettyDate(st.date)} · öğüne ekle</small><h1 id="a-meal">${esc(mealName(st.addMeal))}</h1></div>
      ${st.added ? `<span class="added-badge">${st.added} eklendi</span>` : ''}
    </header>
    <div class="chips-x meal-chips">${S.meals.map(m => `<button class="chip ${m.id === st.addMeal ? 'on' : ''}" data-am="${m.id}">${esc(m.name)}</button>`).join('')}</div>
    <div class="search"><span class="s-ic">${I.search}</span><input id="q" type="search" placeholder="Ürün, marka veya yemek ara" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search"><button class="s-clear" id="q-x" hidden>${I.x}</button></div>
    <div class="tools">
      <button data-tool="barcode">${I.barcode}<span>Barkod</span></button>
      <button data-tool="label">${I.label}<span>Etiket</span></button>
      <button data-tool="pack">${I.box}<span>Ambalaj</span></button>
      <button data-tool="meal">${I.camera}<span>Yemek foto</span></button>
      <button data-tool="voice">${I.mic}<span>Söyle</span></button>
      <button data-tool="quick">${I.edit}<span>Hızlı ekle</span></button>
    </div>
    <div id="a-note"></div>
    <div id="results"></div>
  </section>`;
  transition();
  const q = $('#q');
  $('#a-back').onclick = () => setTab('home');
  $$('[data-am]').forEach(b => b.onclick = () => {
    st.addMeal = b.dataset.am;
    $$('[data-am]').forEach(x => x.classList.toggle('on', x === b));
    $('#a-meal').textContent = mealName(st.addMeal);
    $$('.meal-sel [data-m]').forEach(x => x.classList.toggle('on', x.dataset.m === st.addMeal));
  });
  q.addEventListener('input', () => onQuery(q.value));
  q.addEventListener('keydown', e => { if (e.key === 'Enter') { q.blur(); clearTimeout(searchTimer); remoteSearch(q.value, 1); } });
  $('#q-x').onclick = () => { q.value = ''; onQuery(''); q.focus(); };
  $$('[data-tool]').forEach(b => b.onclick = () => ({ barcode: scanBarcode, label: () => scanLabel(), pack: scanPackage, meal: scanMealPhoto, voice: () => voiceSheet(st.addMeal), quick: () => quickAddSheet(st.addMeal) }[b.dataset.tool])());
  if (pendingSelect) { const f = pendingSelect; pendingSelect = null; showSingle(f); }
  else if (curQ) { q.value = curQ; onQuery(curQ, true); }
  else renderEmptyLists();
}

function renderEmptyLists() {
  const tabs = [['recent', 'Son'], ['freq', 'Sık'], ['fav', 'Favori'], ['saved', 'Öğünlerim'], ['recipes', 'Tarifler'], ['mine', 'Ürünlerim']];
  let list = [];
  if (addListTab === 'recent') list = S.recents;
  if (addListTab === 'freq') list = Object.values(S.freq).sort((a, b) => b.count - a.count).slice(0, 30).map(x => x.food);
  if (addListTab === 'fav') list = Object.values(S.favorites);
  if (addListTab === 'recipes') list = S.recipes;
  if (addListTab === 'mine') list = Object.values(S.customFoods);
  if (addListTab === 'saved') return renderSavedMeals(tabs);
  const empty = { recent: 'Eklediğin ürünler burada görünecek.', freq: 'Sık tükettiklerin burada görünecek.', fav: 'Porsiyon ekranındaki yıldızla favori ekleyebilirsin.', recipes: 'Henüz tarif yok.', mine: 'Etiketten veya elle eklediğin ürünler burada görünür.' }[addListTab];
  $('#results').innerHTML = `<div class="seg">${tabs.map(([k, l]) => `<button class="${k === addListTab ? 'on' : ''}" data-lt="${k}">${l}</button>`).join('')}</div>
    ${addListTab === 'recipes' ? `<button class="btn ghost wide" id="new-recipe">${I.plus} Yeni tarif oluştur</button>` : ''}
    ${addListTab === 'mine' ? `<button class="btn ghost wide" id="new-custom">${I.plus} Elle ürün ekle</button>` : ''}
    <div class="list" id="list">${list.length ? list.map(itemRow).join('') : `<div class="empty">${empty}</div>`}</div>`;
  $$('[data-lt]').forEach(b => b.onclick = () => { addListTab = b.dataset.lt; renderEmptyLists(); });
  $('#new-recipe')?.addEventListener('click', () => recipeEditor());
  $('#new-custom')?.addEventListener('click', () => customFoodEditor({}));
  bindList($('#list'), list);
}

function renderSavedMeals(tabs) {
  const tot = sm => sm.items.reduce((a, it) => a + (nutrientsFor(it.food, it.amount * it.unit.g).kcal || 0), 0);
  $('#results').innerHTML = `<div class="seg">${tabs.map(([k, l]) => `<button class="${k === addListTab ? 'on' : ''}" data-lt="${k}">${l}</button>`).join('')}</div>
    <div class="list" id="list">${S.savedMeals.length ? S.savedMeals.map(sm => `<div class="item saved"><div class="thumb md noimg"><span class="ph">${I.food}</span></div>
      <div class="it-t"><b>${esc(sm.name)}</b><small>${sm.items.length} ürün · ${fmt(tot(sm))} kcal</small><span class="it-m">${esc(sm.items.map(i => i.food.name).join(', ')).slice(0, 90)}</span></div>
      <button class="icon-btn sm" data-smx="${sm.id}">${I.trash}</button><button class="add-pill" data-sma="${sm.id}">${I.plus}<span>Ekle</span></button></div>`).join('')
      : `<div class="empty">Ana ekranda bir öğünün ••• menüsünden "Bu öğünü kaydet" diyerek tek dokunuşla eklenebilen öğünler oluşturabilirsin.</div>`}</div>`;
  $$('[data-lt]').forEach(b => b.onclick = () => { addListTab = b.dataset.lt; renderEmptyLists(); });
  $$('[data-sma]').forEach(b => b.onclick = async () => {
    const sm = S.savedMeals.find(x => x.id === b.dataset.sma);
    for (const it of sm.items) await addEntry(it.food, it.amount, it.unit, st.addMeal);
    st.added += sm.items.length;
    toast(`"${sm.name}" ${mealName(st.addMeal)} öğününe eklendi`);
  });
  $$('[data-smx]').forEach(b => b.onclick = async () => {
    if (!await confirmSheet('Kayıtlı öğün silinsin mi?', 'Geçmiş kayıtların etkilenmez.', 'Sil')) return;
    S.savedMeals = S.savedMeals.filter(x => x.id !== b.dataset.smx); await save('savedMeals'); renderEmptyLists();
  });
}

function bindList(container, foods) {
  const map = new Map(foods.map(f => [foodKey(f), f]));
  container.querySelectorAll('.item').forEach(row => {
    row.onclick = () => selectItem(row, map.get(row.dataset.key));
  });
}

function selectItem(row, food) {
  if (!food) return;
  const was = row.classList.contains('sel');
  $$('.item.sel').forEach(r => r.classList.remove('sel'));
  $$('.portion').forEach(p => p.remove());
  if (was) return;
  row.classList.add('sel');
  const pp = portionPanel(food, {
    mealId: st.addMeal,
    onOk: async (a, u, meal) => {
      await addEntry(food, a, u, meal);
      st.added++;
      toast(`${mealName(meal)} öğününe eklendi`);
      row.classList.remove('sel'); pp.remove();
      const h = $('.add-h');
      let badge = $('.added-badge', h);
      if (!badge) { badge = document.createElement('span'); badge.className = 'added-badge'; h.appendChild(badge); }
      badge.textContent = `${st.added} eklendi`;
    },
  });
  pp.addEventListener('click', e => {
    const b = e.target.closest('[data-act=label],[data-act=manual]');
    if (!b) return;
    const init = { name: food.name, brand: food.brand, code: food.code, image: food.image };
    if (b.dataset.act === 'label') scanLabel(init); else customFoodEditor(init);
  });
  row.after(pp);
  setTimeout(() => row.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
}

function showSingle(food, note) {
  $('#q').value = '';
  curQ = '';
  $('#results').innerHTML = `${note ? `<div class="note">${note}</div>` : ''}<div class="list" id="list">${itemRow(food)}</div>`;
  bindList($('#list'), [food]);
  selectItem($('#list .item'), food);
}

function onQuery(q, immediate = false) {
  curQ = q;
  $('#q-x').hidden = !q;
  $('#a-note').innerHTML = '';
  clearTimeout(searchTimer);
  if (!q.trim()) { searchCtl?.abort(); renderEmptyLists(); return; }
  const local = localSearch(q);
  remoteItems = [];
  $('#results').innerHTML = `
    ${local.length ? `<h4 class="lh">Hızlı sonuçlar</h4><div class="list" id="l-local">${local.map(itemRow).join('')}</div>` : ''}
    <h4 class="lh">Türkiye market ürünleri <span class="muted">· Open Food Facts</span></h4>
    <div class="list" id="l-remote">${norm(q).length >= 2 ? skeleton(3) : '<div class="empty sm">En az 2 harf yaz.</div>'}</div>
    <div id="more"></div>`;
  if (local.length) bindList($('#l-local'), local);
  if (norm(q).length >= 2) searchTimer = setTimeout(() => remoteSearch(q, 1), immediate ? 0 : 450);
}

function skeleton(n) { return Array.from({ length: n }, () => '<div class="item skel"><div class="thumb md"></div><div class="it-t"><i></i><i></i></div></div>').join(''); }

async function remoteSearch(q, page) {
  if (!q.trim() || norm(q).length < 2) return;
  searchCtl?.abort();
  const ctl = searchCtl = new AbortController();
  curPage = page;
  const box = $('#l-remote'), more = $('#more');
  if (!box) return;
  if (page > 1) more.innerHTML = `<div class="loading-row"><div class="spinner sm"></div>Yükleniyor…</div>`;
  try {
    const res = await searchProducts(q, {
      page, signal: ctl.signal,
      onWait: ms => { if (box.isConnected && page === 1) box.innerHTML = `<div class="empty sm">Open Food Facts arama sınırı nedeniyle ${Math.ceil(ms / 1000)} sn bekleniyor…</div>`; },
    });
    if (ctl.signal.aborted || q !== curQ || !box.isConnected) return;
    const fresh = res.items.filter(f => !remoteItems.some(x => x.code === f.code));
    remoteItems.push(...fresh);
    if (page === 1) box.innerHTML = '';
    if (!remoteItems.length) box.innerHTML = `<div class="empty sm">Türkiye ürünlerinde eşleşme bulunamadı. Barkod veya etiket okutarak ekleyebilirsin.</div>`;
    else {
      const tmp = document.createElement('div');
      tmp.innerHTML = fresh.map(itemRow).join('');
      bindList(tmp, fresh);
      box.append(...tmp.children);
    }
    more.innerHTML = res.hasMore ? `<button class="btn ghost wide" id="more-btn">Daha fazla sonuç yükle</button>` : '';
    $('#more-btn')?.addEventListener('click', () => remoteSearch(q, curPage + 1));
  } catch (e) {
    if (e.name === 'AbortError' || !box.isConnected) return;
    const msg = e.code === 'offline' ? 'İnternet bağlantısı yok. Yerel sonuçlar ve kayıtlı ürünlerin kullanılabilir.'
      : e.code === 429 ? 'Open Food Facts arama sınırına ulaşıldı (dakikada ~10 arama). Biraz sonra tekrar dene.'
        : 'Ürün veri tabanına şu an ulaşılamadı. Biraz sonra tekrar dene.';
    if (page === 1) box.innerHTML = `<div class="empty sm err">${msg}</div>`; else more.innerHTML = `<div class="empty sm err">${msg}</div>`;
  }
}

// ---------------------------------------------------------------- barkod
function scanBarcode() {
  const ov = document.createElement('div');
  ov.className = 'scanner';
  ov.innerHTML = `<video playsinline muted autoplay></video>
    <div class="sc-frame"><i></i><i></i><i></i><i></i><b class="laser"></b></div>
    <div class="sc-top"><button class="icon-btn dark" id="sc-x">${I.x}</button><span>Barkod tara</span><button class="icon-btn dark" id="sc-t" hidden>${I.flash}</button></div>
    <div class="sc-bot"><p id="sc-s">Kamera açılıyor…</p><button class="btn ghost light" id="sc-m">Kodu elle yaz</button></div>`;
  $('#overlays').appendChild(ov);
  let ctl = null;
  const close = () => { ctl?.stop(); ov.remove(); };
  $('#sc-x', ov).onclick = close;
  $('#sc-m', ov).onclick = async () => {
    close();
    const code = await promptSheet('Barkod numarası', '', '8690000000000');
    if (code) lookupBarcode(code.replace(/\D/g, ''));
  };
  startScanner($('video', ov), code => { close(); lookupBarcode(code); }, t => { const s = $('#sc-s', ov); if (s) s.textContent = t; })
    .then(c => {
      ctl = c;
      if (!ov.isConnected) { c.stop(); return; }
      if (c.hasTorch) { const t = $('#sc-t', ov); t.hidden = false; t.onclick = async () => t.classList.toggle('on', await c.toggleTorch()); }
    })
    .catch(e => {
      const s = $('#sc-s', ov);
      if (!s) return;
      s.textContent = e.name === 'NotAllowedError'
        ? 'Kamera izni verilmedi. iPhone Ayarlar › Safari › Kamera (veya uygulamayı yeniden açıp izin ver) bölümünden izin verebilirsin.'
        : 'Kamera açılamadı: ' + (e.message || e.name);
    });
}

async function lookupBarcode(code) {
  if (!code) return;
  const own = Object.values(S.customFoods).find(f => f.code === code);
  if (own) { showSingle(own, `Barkod ${esc(code)} · kendi kaydın`); return; }
  const b = busy('Ürün aranıyor…');
  try {
    const p = await getProduct(code);
    b.close();
    if (p) { showSingle(p, `Barkod ${esc(code)}${p.tr === false ? ' · bu ürün Türkiye ürünü olarak işaretli değil' : ''}`); return; }
    notFound(code);
  } catch (e) {
    b.close();
    toast(e.code === 'offline' ? 'İnternet bağlantısı yok' : 'Ürün veri tabanına ulaşılamadı', 'err');
  }
}

function notFound(code) {
  const s = sheet(`<h3>Ürün bulunamadı</h3><p class="muted">${esc(code)} barkodlu ürün Open Food Facts'te yok veya besin değerleri girilmemiş. Etiketini okutarak bu barkodla kendi kayıtlarına ekleyebilirsin; bir dahaki taramada doğrudan bulunur.</p>
    <button class="btn big" id="nf-l">${I.label} Etiketi okut</button><button class="btn ghost mt" id="nf-m">Elle gir</button><button class="btn ghost mt" id="nf-r">Tekrar tara</button>`);
  $('#nf-l', s.el).onclick = () => { s.close(); scanLabel({ code }); };
  $('#nf-m', s.el).onclick = () => { s.close(); customFoodEditor({ code }); };
  $('#nf-r', s.el).onclick = () => { s.close(); scanBarcode(); };
}

// ---------------------------------------------------------------- besin etiketi (OCR)
async function scanLabel(init = {}) {
  const file = await pickPhoto({ camera: true });
  if (!file) return;
  const b = busy('Fotoğraf hazırlanıyor…');
  try {
    const img = await downscale(file, 1800, { gray: true });
    b.set('Metin okunuyor (cihaz üzerinde)…', 0.05);
    const text = await ocr(img.canvas, {
      mode: 'block',
      onProgress: (s, p) => b.set(/load|init/i.test(s) ? 'OCR modeli yükleniyor (ilk seferde ~16 MB)…' : 'Metin okunuyor…', p),
    });
    b.close();
    const r = parseNutritionLabel(text);
    customFoodEditor({ ...init, parsed: r, rawText: text });
  } catch (e) {
    b.close();
    toast('Etiket okunamadı: ' + (e.message || e), 'err');
  }
}

function customFoodEditor(init) {
  const r = init.parsed;
  const v = r?.values || init.per100 || {};
  const basis = r?.basis || 'g';
  const fld = (k, label, unit = 'g') => `<label class="fld"><span>${label}</span><div class="numwrap sm"><input class="input" inputmode="decimal" data-f="${k}" value="${v[k] != null ? round(v[k], 2) : ''}" placeholder="–"><span>${unit}</span></div></label>`;
  const s = sheet(`<h3>${r ? 'Etiketten okunan değerler' : 'Ürün bilgileri'}</h3>
    ${r ? `<p class="muted">${r.filled ? `${r.filled} değer otomatik dolduruldu. Lütfen kontrol et, gerekirse düzelt.` : 'Değer okunamadı. Fotoğrafı daha yakından, düz ve iyi ışıkta çekmeyi dene ya da elle gir.'}</p>${(r.warnings || []).map(w => `<div class="warn warn">${I.info}<span>${esc(w)}</span></div>`).join('')}` : ''}
    <label class="fld"><span>Ürün adı</span><input class="input" id="cf-name" value="${esc(init.name || '')}" placeholder="ör. Albeni"></label>
    <div class="row gap"><label class="fld grow"><span>Marka</span><input class="input" id="cf-brand" value="${esc(init.brand || '')}"></label>
      <label class="fld grow"><span>Barkod</span><input class="input" id="cf-code" inputmode="numeric" value="${esc(init.code || '')}"></label></div>
    <label class="fld"><span>Değerler neye göre?</span><div class="seg" id="cf-basis">
      <button data-b="g" class="${basis === '100g' || basis === 'g' ? 'on' : ''}">100 g</button><button data-b="ml" class="${basis === '100ml' ? 'on' : ''}">100 ml</button><button data-b="porsiyon" class="${basis === 'porsiyon' ? 'on' : ''}">1 porsiyon</button></div></label>
    <div class="row gap"><label class="fld grow"><span>Porsiyon miktarı</span><div class="numwrap sm"><input class="input" id="cf-serv" inputmode="decimal" value="${r?.servingG || ''}" placeholder="ör. 30"><span id="cf-su">g</span></div></label>
      <label class="fld grow"><span>Paket miktarı</span><div class="numwrap sm"><input class="input" id="cf-pack" inputmode="decimal" placeholder="ör. 150"><span>g/ml</span></div></label></div>
    <div class="grid2">${fld('kcal', 'Enerji', 'kcal')}${fld('protein', 'Protein')}${fld('carbs', 'Karbonhidrat')}${fld('fat', 'Yağ')}${fld('sugar', 'Şeker')}${fld('fiber', 'Lif')}${fld('salt', 'Tuz')}</div>
    ${r?.kj ? `<p class="fine">Okunan enerji: ${fmt(r.kj)} kJ = ${fmt(r.kj / 4.184)} kcal</p>` : ''}
    ${init.rawText ? `<details class="raw"><summary>Okunan ham metin</summary><pre>${esc(init.rawText)}</pre></details>` : ''}
    <button class="btn big mt" id="cf-ok">Kaydet ve devam et</button>`, { full: true });
  let b = basis === '100ml' ? 'ml' : basis === 'porsiyon' ? 'porsiyon' : 'g';
  $$('#cf-basis button', s.el).forEach(x => x.onclick = () => { b = x.dataset.b; $$('#cf-basis button', s.el).forEach(y => y.classList.toggle('on', y === x)); });
  $('#cf-ok', s.el).onclick = async () => {
    const name = $('#cf-name', s.el).value.trim();
    if (!name) { toast('Ürün adı gir', 'err'); return; }
    const vals = {};
    $$('[data-f]', s.el).forEach(i => { const n = parseNum(i.value); vals[i.dataset.f] = Number.isFinite(n) ? n : null; });
    if (vals.kcal == null) { toast('En azından enerji (kcal) değerini gir', 'err'); return; }
    const serv = parseNum($('#cf-serv', s.el).value), pack = parseNum($('#cf-pack', s.el).value);
    let per100 = vals;
    if (b === 'porsiyon') {
      if (!(serv > 0)) { toast('Porsiyon başı değerler için porsiyon miktarını (g) gir', 'err'); return; }
      per100 = Object.fromEntries(Object.entries(vals).map(([k, x]) => [k, x == null ? null : x * 100 / serv]));
    }
    const base = b === 'ml' ? 'ml' : 'g';
    const units = [];
    if (serv > 0) units.push({ name: `porsiyon (${serv} ${base})`, g: serv });
    if (pack > 0) units.push({ name: `paket (${pack} ${base})`, g: pack });
    const food = { id: init.id || 'cf:' + uid(), src: 'custom', name, brand: $('#cf-brand', s.el).value.trim(), code: $('#cf-code', s.el).value.replace(/\D/g, '') || null, image: init.image || null, per100, base, units };
    // custom ürünler kendi id'leriyle saklanır (barkod olsa bile OFF kaydını ezmez)
    const key = food.id;
    S.customFoods[key] = food; await save('customFoods');
    s.close();
    toast('Ürün kaydedildi');
    if (st.tab === 'add') showSingle(food, 'Kendi kaydın');
  };
}

// ---------------------------------------------------------------- ambalaj fotoğrafı
async function scanPackage() {
  const file = await pickPhoto({ camera: true });
  if (!file) return;
  const b = busy('Ambalaj inceleniyor…');
  try {
    let query = '', how = '';
    if (aiReady()) {
      b.set('Yapay zekâ ambalajı okuyor…');
      const img = await downscale(file, 1024);
      const r = await identifyPackage(img.dataUrl);
      query = (r.searchQuery || `${r.brand || ''} ${r.product || ''}`).trim();
      how = `Yapay zekâ tanıması · ${esc(providerLabel())} (güven: ${esc(r.confidence || '?')})`;
    } else {
      const img = await downscale(file, 1400, { gray: true });
      const text = await ocr(img.canvas, { mode: 'sparse', onProgress: (s, p) => b.set(/load|init/i.test(s) ? 'OCR modeli yükleniyor (ilk seferde ~16 MB)…' : 'Ambalaj yazıları okunuyor…', p) });
      query = queryFromPackageText(text);
      how = 'Ambalajdaki yazılar cihaz üzerinde okundu';
    }
    b.close();
    const s = sheet(`<h3>Ambalajdan okunan</h3><p class="muted">${how}. Kesin tanıma değildir; arama sonuçlarından doğru ürünü sen seç.</p>
      <input class="input" id="pk-q" value="${esc(query)}" placeholder="Okunamadı — marka ve ürün adını yaz">
      <button class="btn big mt" id="pk-ok">${I.search} Olası eşleşmeleri ara</button>`);
    $('#pk-ok', s.el).onclick = () => {
      const q = $('#pk-q', s.el).value.trim(); s.close();
      if (!q) return;
      $('#q').value = q; onQuery(q, true);
      $('#a-note').innerHTML = `<div class="note">Ambalaj fotoğrafından arandı: <b>${esc(q)}</b>. Birden fazla benzer ürün olabilir; ambalajla karşılaştırarak seç.</div>`;
    };
  } catch (e) { b.close(); toast('Ambalaj okunamadı: ' + (e.message || e), 'err'); }
}

function queryFromPackageText(text) {
  const words = text.split(/[\s\n]+/).map(w => w.replace(/[^A-Za-zÇĞİÖŞÜçğıöşü'’-]/g, '')).filter(w => w.length >= 3);
  let brand = null;
  for (const w of words) {
    const nw = norm(w);
    const b = BRANDS_TR.find(x => { const nx = norm(x); return nx.length >= 3 && (nx === nw || (nw.length >= 4 && matchScore([nw], x) >= 4)); });
    if (b) { brand = b; break; }
  }
  const stop = new Set(['net', 'gram', 'icindekiler', 'uretim', 'tarihi', 'son', 'tuketim', 'gida', 'urunu', 'turkiye', 'made', 'with', 'and', 'the', 'kalori', 'enerji', 'yeni', 'new']);
  const rest = words.filter(w => !stop.has(norm(w)) && norm(w) !== norm(brand || '') && /[a-zçğıöşü]/i.test(w))
    .sort((a, b) => (b === b.toUpperCase()) - (a === a.toUpperCase()) || b.length - a.length)
    .slice(0, 2);
  return [brand, ...rest].filter(Boolean).join(' ');
}

// ---------------------------------------------------------------- yemek fotoğrafı
async function scanMealPhoto() {
  if (!aiReady()) {
    const s = sheet(`<h3>Fotoğraftan yemek analizi</h3>
      <p>Bu özellik için yapay zekâ bağlantısı gerekir; şu an kapalı${provider() === 'gemini' ? ' (Gemini anahtarı girilmemiş)' : ''}.</p>
      <p class="muted">Profil › Yapay zekâ bölümünden "Otomatik ücretsiz" seçeneğini açabilirsin. Bu durumda fotoğraf analiz için seçtiğin servise gönderilir.</p>
      <button class="btn big" id="mp-set">Yapay zekâ ayarları</button><button class="btn ghost mt" data-close>Vazgeç</button>`);
    $('#mp-set', s.el).onclick = () => { s.close(); setTab('profile'); setTimeout(() => $('#ai-card')?.scrollIntoView({ behavior: 'smooth' }), 200); };
    return;
  }
  const file = await pickPhoto({ camera: true });
  if (!file) return;
  const b = busy(`Fotoğraf analiz ediliyor (${providerLabel()})…`);
  try {
    const img = await downscale(file, 1024, { quality: 0.8 });
    const r = await analyzeFoodPhoto(img.dataUrl, dbNames());
    b.close();
    resultSheet(resolveItems(r.items || [], foodPool()), { title: 'Fotoğraftaki yemekler', photo: img.dataUrl, note: r.note,
      info: 'Yiyecekler ve gramajlar fotoğraftan tahmin edildi; fotoğraftan kesin gramaj belirlenemez. Kalori ve makrolar besin veritabanından hesaplanır. Gramajları kontrol edip düzelt.' });
  } catch (e) { b.close(); toast(e.message || 'Analiz başarısız', 'err'); }
}

function foodPool() { return [...Object.values(S.customFoods), ...S.recipes, ...LOCAL_FOODS]; }
function dbNames() { return [...LOCAL_FOODS.map(f => f.name), ...Object.values(S.customFoods).map(f => f.name), ...S.recipes.map(f => f.name)]; }

function rowBadge(r) {
  if (r.src === 'db') return `<span class="badge ${r.food.est ? 'est' : ''}">${r.food.src === 'off' ? 'Open Food Facts' : r.food.src === 'custom' ? 'Kendi ürünüm' : r.food.src === 'recipe' ? 'Tarifim' : r.food.est ? 'Veritabanı · ev tarifi ortalaması' : 'Veritabanı'}: ${esc(r.food.name)}</span>`;
  if (r.src === 'est') return `<span class="badge warnb">⚠ Veritabanında yok · YZ tahmini</span>`;
  return `<span class="badge errb">Veritabanında bulunamadı · değiştir veya sil</span>`;
}
function rowLine(r) { return r.kcal == null ? 'Besin değeri yok' : `${fmt(r.kcal)} kcal · P ${fmt(r.protein, 1)} · K ${fmt(r.carbs, 1)} · Y ${fmt(r.fat, 1)}`; }

/** Ortak sonuç ekranı (ses, yazı, fotoğraf): değerler veritabanından, gramaj düzenlenebilir */
function resultSheet(rows, { title = 'Hesaplanan değerler', photo, note, info, mealId } = {}) {
  let meal = mealId || st.addMeal || defaultMealByTime();
  const s = sheet(`<h3>${esc(title)}</h3>
    ${photo ? `<div class="photo-prev"><img src="${photo}" alt=""></div>` : ''}
    ${info ? `<div class="warn info">${I.info}<span>${esc(info)}</span></div>` : ''}
    ${note ? `<p class="fine">${esc(note)}</p>` : ''}
    <div id="rs-list"></div><div id="rs-tot" class="card tot"></div>
    <div class="meal-sel"><small>Öğün</small><div class="chips-x">${S.meals.map(m => `<button class="chip ${m.id === meal ? 'on' : ''}" data-m="${m.id}">${esc(m.name)}</button>`).join('')}</div></div>
    <button class="btn big" id="rs-ok">Öğüne ekle</button>`, { full: true });
  const drawTot = () => {
    const t = totalsOf(rows);
    $('#rs-tot', s.el).innerHTML = `<b>Toplam ${fmt(t.kcal)} kcal</b><span>Protein ${fmt(t.protein)} g · Karbonhidrat ${fmt(t.carbs)} g · Yağ ${fmt(t.fat)} g</span>`;
  };
  const draw = () => {
    $('#rs-list', s.el).innerHTML = rows.length ? rows.map((r, i) => `<div class="mr-item ${r.src}">
      <div class="row gap"><b class="grow">${esc(r.name)}</b><button class="icon-btn sm" data-ch="${i}" title="Değiştir">${I.search}</button><button class="icon-btn sm" data-del="${i}">${I.trash}</button></div>
      <div class="mt-s">${rowBadge(r)}</div>
      <div class="row gap mt-s"><div class="numwrap sm"><input class="input" inputmode="decimal" data-g="${i}" value="${round(r.grams)}"><span>${r.food?.base || 'g'}</span></div>
      <small class="grow" data-line="${i}">${rowLine(r)}</small></div></div>`).join('') : '<div class="empty">Yiyecek bulunamadı.</div>';
    drawTot();
  };
  s.el.addEventListener('input', e => {
    const i = e.target.dataset.g; if (i == null) return;
    recalcItem(rows[i], parseNum(e.target.value) || 0);
    $(`[data-line="${i}"]`, s.el).textContent = rowLine(rows[i]); drawTot();
  });
  s.el.addEventListener('click', async e => {
    const d = e.target.closest('[data-del]'); if (d) { rows.splice(+d.dataset.del, 1); draw(); return; }
    const c = e.target.closest('[data-ch]');
    if (c) {
      const r = rows[+c.dataset.ch];
      const f = await pickFoodSheet(r.name);
      if (f) { r.food = f; r.src = 'db'; r.name = f.name; recalcItem(r, r.grams); draw(); }
      return;
    }
    const m = e.target.closest('[data-m]'); if (m) { meal = m.dataset.m; $$('[data-m]', s.el).forEach(x => x.classList.toggle('on', x === m)); }
  });
  $('#rs-ok', s.el).onclick = async () => {
    if (!rows.length) return;
    const missing = rows.filter(r => r.src === 'none');
    if (missing.length) { toast(`"${missing[0].name}" için değer yok: değiştir veya sil`, 'err'); return; }
    for (const r of rows) {
      if (r.src === 'db') await addEntry(r.food, r.grams, { name: r.food.base === 'ml' ? 'ml' : 'g', g: 1 }, meal);
      else {
        const f = 100 / (r.grams || 100);
        const food = { id: 'ai:' + uid(), src: 'ai', est: true, name: r.name, base: 'g', units: [], per100: { kcal: r.kcal * f, protein: r.protein * f, carbs: r.carbs * f, fat: r.fat * f, sugar: null, fiber: null, salt: null } };
        await addEntry(food, r.grams, { name: 'g', g: 1 }, meal);
      }
    }
    s.close(); toast(`${rows.length} yiyecek ${mealName(meal)} öğününe eklendi`);
    if (st.tab === 'add') { st.added += rows.length; renderAdd(); } else if (st.tab === 'home') renderHome();
  };
  draw();
}

/** Veritabanından yiyecek seçtirir (yerel + Open Food Facts) */
function pickFoodSheet(initial = '') {
  return new Promise(resolve => {
    let picked = null, t = null, ctl = null;
    const s = sheet(`<h3>Yiyecek seç</h3>
      <div class="search sm"><span class="s-ic">${I.search}</span><input id="pf-q" value="${esc(initial)}" placeholder="Yiyecek veya ürün ara"></div>
      <div class="list" id="pf-res"></div>`, { full: true, onClose: () => resolve(picked) });
    const inp = $('#pf-q', s.el), res = $('#pf-res', s.el);
    const draw = list => {
      res.innerHTML = list.length ? list.slice(0, 20).map(itemRow).join('') : '<div class="empty sm">Sonuç yok.</div>';
      res.querySelectorAll('.item').forEach(row => row.onclick = () => { picked = list.find(x => foodKey(x) === row.dataset.key); s.close(); });
    };
    const run = () => {
      const q = inp.value; clearTimeout(t); ctl?.abort();
      const local = localSearch(q).filter(hasData);
      draw(local);
      if (norm(q).length >= 3) t = setTimeout(async () => {
        ctl = new AbortController();
        try { const r = await searchProducts(q, { signal: ctl.signal }); if (inp.value === q) draw([...local, ...r.items.filter(hasData)]); } catch {}
      }, 500);
    };
    inp.addEventListener('input', run);
    run();
  });
}

// ---------------------------------------------------------------- sesle / yazarak ekleme
function voiceSheet(mealId) {
  const s = sheet(`<h3>Ne yedin?</h3>
    <p class="muted">Söyle veya yaz: "iki yumurta, bir dilim ekmek ve 30 gram beyaz peynir yedim". Değerler besin veritabanından hesaplanır.</p>
    <div class="voice-box"><textarea class="input" id="v-text" rows="3" placeholder="Yediklerini yaz veya mikrofona dokun"></textarea>
      <button class="mic" id="v-mic" aria-label="Konuş">${I.mic}</button></div>
    <p class="fine" id="v-hint">${voiceSupported() ? 'Mikrofona dokun, konuş; bitince tekrar dokun.' : 'Bu tarayıcı doğrudan ses tanımayı desteklemiyor: kutuya dokunup klavyedeki 🎤 tuşuyla konuşabilirsin.'}</p>
    <button class="btn big mt" id="v-ok">Hesapla</button>`);
  const ta = $('#v-text', s.el), mic = $('#v-mic', s.el), hint = $('#v-hint', s.el);
  let rec = null, base = '';
  mic.onclick = () => {
    if (rec) { rec.stop(); return; }
    if (!voiceSupported()) { ta.focus(); return; }
    base = ta.value ? ta.value.trim() + ' ' : '';
    rec = startVoice({
      onText: (txt) => { ta.value = base + txt; },
      onEnd: () => { rec = null; mic.classList.remove('on'); hint.textContent = 'Kontrol et, gerekirse düzelt ve "Hesapla"ya bas.'; },
      onError: (m) => { rec = null; mic.classList.remove('on'); hint.textContent = m; ta.focus(); },
    });
    if (rec) { mic.classList.add('on'); hint.textContent = 'Dinliyorum… Susunca kendiliğinden durur; eklemek için tekrar dokun.'; }
  };
  $('#v-ok', s.el).onclick = async () => {
    rec?.stop();
    const text = collapseRepeats(ta.value.trim());
    if (!text) { toast('Ne yediğini yaz veya söyle', 'err'); return; }
    s.close();
    await analyzeText(text, mealId);
  };
}

async function analyzeText(text, mealId) {
  const pool = foodPool();
  const { rows, unknown } = localParse(text, pool);
  let note = '';
  if (unknown.length) {
    if (aiReady()) {
      const b = busy('Anlaşılamayan kısımlar yorumlanıyor…');
      try {
        const r = await extractFoods(unknown.join(', '), dbNames());
        rows.push(...resolveItems(r.items || [], pool));
      } catch (e) {
        unknown.forEach(u => rows.push({ name: u, food: null, grams: 100, src: 'none', kcal: null, protein: null, carbs: null, fat: null }));
        note = 'Yapay zekâya ulaşılamadı: ' + (e.message || '');
      }
      b.close();
    } else unknown.forEach(u => rows.push({ name: u, food: null, grams: 100, src: 'none', kcal: null, protein: null, carbs: null, fat: null }));
  }
  resultSheet(rows, { title: 'Hesaplanan değerler', note, mealId,
    info: 'Kalori ve makrolar besin veritabanındaki 100 g değerlerinden hesaplandı. Belirtmediğin miktarlar için tipik porsiyon varsayıldı; gramajı düzelterek kesinleştirebilirsin.' });
}

// ---------------------------------------------------------------- tarifler
function recipeEditor(existing) {
  const R = existing ? JSON.parse(JSON.stringify(existing.recipe)) : { name: '', servings: 1, cooked: null, items: [] };
  const s = sheet(`<h3>${existing ? 'Tarifi düzenle' : 'Yeni tarif'}</h3>
    <label class="fld"><span>Tarif adı</span><input class="input" id="r-name" value="${esc(R.name)}" placeholder="ör. Annemin mercimek köftesi"></label>
    <div class="row gap"><label class="fld grow"><span>Kaç porsiyon?</span><input class="input" id="r-serv" inputmode="decimal" value="${R.servings}"></label>
      <label class="fld grow"><span>Pişmiş toplam ağırlık (ops.)</span><div class="numwrap sm"><input class="input" id="r-cooked" inputmode="decimal" value="${R.cooked || ''}" placeholder="g"><span>g</span></div></label></div>
    <h4 class="lh">Malzemeler</h4><div id="r-items"></div>
    <div class="search sm"><span class="s-ic">${I.search}</span><input id="r-q" placeholder="Malzeme ara (yerel + market)"></div>
    <div class="list" id="r-res"></div>
    <div class="card tot" id="r-tot"></div>
    <button class="btn big mt" id="r-ok">Tarifi kaydet</button>`, { full: true });
  const drawItems = () => {
    $('#r-items', s.el).innerHTML = R.items.length ? R.items.map((it, i) => `<div class="r-item"><span class="grow">${esc(it.food.name)}</span><div class="numwrap sm"><input class="input" inputmode="decimal" data-rg="${i}" value="${it.grams}"><span>${it.food.base}</span></div><button class="icon-btn sm" data-rd="${i}">${I.x}</button></div>`).join('') : '<div class="empty sm">Malzeme ekle.</div>';
    drawTot();
  };
  const totals = () => R.items.reduce((a, it) => { const n = nutrientsFor(it.food, it.grams); for (const k in a) a[k] += n[k] || 0; a.g += it.grams; return a; }, { kcal: 0, protein: 0, carbs: 0, fat: 0, g: 0 });
  const drawTot = () => {
    const t = totals(); const sv = parseNum($('#r-serv', s.el).value) || 1;
    $('#r-tot', s.el).innerHTML = `<b>Toplam ${fmt(t.kcal)} kcal · ${fmt(t.g)} g</b><span>Porsiyon başı: ${fmt(t.kcal / sv)} kcal · P ${fmt(t.protein / sv, 1)} · K ${fmt(t.carbs / sv, 1)} · Y ${fmt(t.fat / sv, 1)}</span>`;
  };
  let rt = null, rctl = null;
  $('#r-q', s.el).addEventListener('input', e => {
    const q = e.target.value; clearTimeout(rt); rctl?.abort();
    const res = $('#r-res', s.el);
    const local = localSearch(q).filter(f => hasData(f) && f.src !== 'recipe');
    const draw = list => { res.innerHTML = list.slice(0, 12).map(itemRow).join(''); res.querySelectorAll('.item').forEach(row => row.onclick = () => { const f = list.find(x => foodKey(x) === row.dataset.key); R.items.push({ food: slimFood(f), grams: f.units?.[0]?.g || 100 }); e.target.value = ''; res.innerHTML = ''; drawItems(); }); };
    draw(local);
    if (norm(q).length >= 3) rt = setTimeout(async () => {
      rctl = new AbortController();
      try { const r = await searchProducts(q, { signal: rctl.signal }); if (e.target.value === q) draw([...local, ...r.items.filter(hasData)]); } catch {}
    }, 600);
  });
  s.el.addEventListener('input', e => { if (e.target.dataset.rg != null) { R.items[+e.target.dataset.rg].grams = parseNum(e.target.value) || 0; drawTot(); } if (e.target.id === 'r-serv') drawTot(); });
  s.el.addEventListener('click', e => { const d = e.target.closest('[data-rd]'); if (d) { R.items.splice(+d.dataset.rd, 1); drawItems(); } });
  $('#r-ok', s.el).onclick = async () => {
    R.name = $('#r-name', s.el).value.trim(); R.servings = parseNum($('#r-serv', s.el).value) || 1; R.cooked = parseNum($('#r-cooked', s.el).value) || null;
    if (!R.name) { toast('Tarif adı gir', 'err'); return; }
    if (!R.items.length) { toast('En az bir malzeme ekle', 'err'); return; }
    const t = totals();
    const weight = R.cooked || t.g;
    const per100 = { kcal: t.kcal / weight * 100, protein: t.protein / weight * 100, carbs: t.carbs / weight * 100, fat: t.fat / weight * 100, sugar: null, fiber: null, salt: null };
    const food = { id: existing?.id || 'rc:' + uid(), src: 'recipe', name: R.name, brand: '', base: 'g', per100, units: [{ name: `porsiyon (${fmt(weight / R.servings)} g)`, g: weight / R.servings }], recipe: R };
    S.recipes = [...S.recipes.filter(x => x.id !== food.id), food];
    await save('recipes'); s.close(); toast('Tarif kaydedildi');
    render();
  };
  drawItems();
}

// ---------------------------------------------------------------- asistan
function aiContext(entries) {
  const t = sumEntries(entries);
  return `Ad: ${S.profile.name}. Hedef: ${GOALS.find(g => g.id === plan.effectiveGoal)?.label}. Günlük hedef ${plan.calories} kcal, protein ${plan.protein} g, karbonhidrat ${plan.carbs} g, yağ ${plan.fat} g.
Bugün tüketilen: ${fmt(t.kcal)} kcal, protein ${fmt(t.protein)} g, karbonhidrat ${fmt(t.carbs)} g, yağ ${fmt(t.fat)} g.
Kalan: ${fmt(plan.calories - t.kcal)} kcal, protein ${fmt(plan.protein - t.protein)} g. Bugün yenenler: ${entries.map(e => e.food.name).join(', ') || 'henüz yok'}.`;
}

function md(text) {
  return esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^\s*[-*•]\s+(.*)$/gm, '<li>$1</li>').replace(/(<li>[\s\S]*?<\/li>)(?!\s*<li>)/g, '<ul>$1</ul>').replace(/\n/g, '<br>').replace(/<br><ul>/g, '<ul>').replace(/<\/ul><br>/g, '</ul>').replace(/<\/li><br><li>/g, '</li><li>');
}

function mealRows(meal) { return resolveItems(meal.items || [], foodPool()); }
function mealCardHtml(meal, idx) {
  const rows = mealRows(meal);
  const t = totalsOf(rows);
  const anyEst = rows.some(r => r.src !== 'db');
  return `<div class="mcard">
    ${rows.map(r => `<div class="mc-row"><span>${esc(r.src === 'db' ? r.food.name : r.name)} <small>${fmt(r.grams)} ${esc(r.food?.base || 'g')}${r.src === 'est' ? ' · ⚠ YZ tahmini' : r.src === 'none' ? ' · veri yok' : ''}</small></span><b>${r.kcal == null ? '–' : fmt(r.kcal) + ' kcal'}</b></div>`).join('')}
    <div class="mc-tot"><div><b>${fmt(t.kcal)}</b><small>kcal</small></div><div><b>${fmt(t.protein, 1)}</b><small>Protein g</small></div><div><b>${fmt(t.carbs, 1)}</b><small>Karb. g</small></div><div><b>${fmt(t.fat, 1)}</b><small>Yağ g</small></div></div>
    <p class="fine">${anyEst ? 'İşaretli kalemler veritabanında yok, değerleri tahmindir. ' : ''}Değerler besin veritabanından hesaplandı; aynı yemek ve gramaj her zaman aynı sonucu verir.</p>
    <button class="btn sm ghost" data-review="${idx}">${I.edit} Gramajları düzenle ve öğüne ekle</button>
  </div>`;
}

async function renderChat() {
  const ready = aiReady();
  view().innerHTML = `<section class="chat">
    <header class="top"><div><small class="muted">${ready ? esc(providerLabel()) : 'Yerel hesaplayıcı'}</small><h1>Asistan</h1></div>${st.chat.length ? `<button class="icon-btn sm" id="c-clear">${I.trash}</button>` : ''}</header>
    ${ready ? '' : `<div class="card mode">${I.info}<div><b>Yerel hesaplayıcı modundasın</b><p>Bu mod gerçek yapay zekâ değildir. Miktarlı yazımları yerel besin listesiyle hesaplar ve kalan kalorine göre basit öneriler verir. Serbest sorular için yapay zekâyı açabilirsin.</p><button class="btn sm" id="c-set">Yapay zekâ ayarları</button></div></div>`}
    <div class="msgs" id="msgs">${st.chat.map((m, i) => msgHtml(m, i)).join('')}</div>
    ${st.chat.length ? '' : `<div class="sugg">${['Bir tabak kremalı tavuklu makarna kaç kalori?', 'Dışarıda yediğim tavuk dürümün besin değerleri ne olabilir?', '150 gram tavuk, 100 gram pilav ve bir kaşık yağ toplam kaç kalori?', 'Bugün protein hedefimi tamamlamak için ne yiyebilirim?', 'Kalan kalorime göre akşam ne yiyebilirim?'].map(t => `<button class="chip">${t}</button>`).join('')}</div>`}
    <form class="composer" id="c-form"><textarea id="c-in" rows="1" placeholder="Bir yemek veya soru yaz…"></textarea><button class="send" type="submit">${I.send}</button></form>
  </section>`;
  transition();
  const msgs = $('#msgs');
  msgs.lastElementChild?.scrollIntoView();
  $('#c-set')?.addEventListener('click', () => { setTab('profile'); setTimeout(() => $('#ai-card')?.scrollIntoView({ behavior: 'smooth' }), 200); });
  $('#c-clear')?.addEventListener('click', () => { st.chat = []; renderChat(); });
  $$('.sugg .chip').forEach(c => c.onclick = () => { $('#c-in').value = c.textContent; $('#c-form').requestSubmit(); });
  const inp = $('#c-in');
  inp.addEventListener('input', () => { inp.style.height = 'auto'; inp.style.height = Math.min(120, inp.scrollHeight) + 'px'; });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#c-form').requestSubmit(); } });
  msgs.addEventListener('click', async e => {
    const b = e.target.closest('[data-review]'); if (!b) return;
    const meal = st.chat[+b.dataset.review].meal;
    resultSheet(mealRows(meal), { title: meal.name || 'Hesaplanan değerler', mealId: defaultMealByTime(),
      info: 'Değerler besin veritabanından hesaplandı. Gramajı düzelterek kesinleştirebilirsin.' });
  });
  $('#c-form').onsubmit = async e => {
    e.preventDefault();
    const text = inp.value.trim(); if (!text) return;
    inp.value = ''; inp.style.height = 'auto';
    st.chat.push({ role: 'user', text });
    $('.sugg')?.remove();
    msgs.insertAdjacentHTML('beforeend', msgHtml(st.chat.at(-1), st.chat.length - 1) + '<div class="msg bot typing" id="typing"><i></i><i></i><i></i></div>');
    $('#typing').scrollIntoView({ behavior: 'smooth' });
    let reply;
    try {
      const entries = await getDay(todayKey());
      reply = ready ? await aiChat(st.chat.filter(m => !m.local).slice(-16), aiContext(entries)) : localAnswer(text, entries);
    } catch (err) {
      // Yapay zekâya ulaşılamazsa yerel hesaplayıcıyla yanıt ver
      const entries = await getDay(todayKey());
      const loc = localAnswer(text, entries);
      reply = loc.meal ? { ...loc, text: `⚠️ ${err.message || 'Yapay zekâya ulaşılamadı.'}\n\nYerel hesaplayıcı sonucu:\n${loc.text}` } : { text: '⚠️ ' + (err.message || 'Bir hata oluştu.'), error: true };
    }
    st.chat.push({ role: 'bot', ...reply });
    $('#typing')?.remove();
    msgs.insertAdjacentHTML('beforeend', msgHtml(st.chat.at(-1), st.chat.length - 1));
    msgs.lastElementChild.scrollIntoView({ behavior: 'smooth' });
  };
}

function msgHtml(m, i) {
  if (m.role === 'user') return `<div class="msg user">${esc(m.text)}</div>`;
  return `<div class="msg bot ${m.error ? 'err' : ''}">${m.local ? '<span class="badge">Yerel hesaplayıcı</span>' : ''}<div>${md(m.text)}</div>${m.meal ? mealCardHtml(m.meal, i) : ''}</div>`;
}

function localAnswer(text, entries) {
  const n = norm(text);
  const t = sumEntries(entries);
  const remK = plan.calories - t.kcal, remP = plan.protein - t.protein;
  if (/protein/.test(n) && /(ne|neler|oner|tamamla)/.test(n)) {
    if (remP <= 0) return { local: true, text: `Bugünkü protein hedefin (${plan.protein} g) tamamlanmış görünüyor. 👍` };
    const s = suggest({ remainingKcal: Math.max(remK, 200), remainingProtein: remP, mode: 'protein' }, LOCAL_FOODS);
    return { local: true, text: `Protein hedefine **${fmt(remP)} g** kaldı, kalan kalorin **${fmt(remK)} kcal**. Yerel listeden 100 kcal başına proteini yüksek seçenekler:\n` + s.map(o => `- ${o.f.name} (1 ${o.unit.name}, ~${fmt(o.unit.g)} g): ${fmt(o.kcal)} kcal, ${fmt(o.protein, 1)} g protein`).join('\n') };
  }
  if (/(kalan|aksam|ne yiyebilirim|ne yesem|oner)/.test(n)) {
    if (remK <= 100) return { local: true, text: `Bugün için kalan kalorin ${fmt(remK)} kcal. Hafif bir seçenek (salata, yoğurt, sebze) tercih edebilirsin.` };
    const s = suggest({ remainingKcal: remK, remainingProtein: Math.max(remP, 0), mode: 'kcal' }, LOCAL_FOODS);
    return { local: true, text: `Kalan kalorin **${fmt(remK)} kcal**, protein **${fmt(Math.max(remP, 0))} g**. Bu sınıra sığan yerel seçenekler:\n` + s.map(o => `- ${o.f.name} (1 ${o.unit.name}): ${fmt(o.kcal)} kcal, P ${fmt(o.protein, 1)} g`).join('\n') + '\n\nBirkaçını birleştirirken toplamı kalan kalorinin altında tut.' };
  }
  const r = quickCalc(text, LOCAL_FOODS);
  if (!r.items.length) {
    return { local: true, text: `Bunu yerel listede hesaplayamadım${r.unknown.length ? ` (bulunamayan: ${r.unknown.join(', ')})` : ''}. Miktar ve yemek adıyla yazmayı dene, ör. "2 adet yumurta, 1 dilim ekmek". Market ürünleri için Ekle ekranındaki aramayı veya barkodu kullan.` };
  }
  const meal = {
    name: r.items.map(x => x.food.name.split(' (')[0]).join(' + ').slice(0, 60),
    items: r.items.map(x => ({ name: x.food.name, db: x.food.name, grams: x.grams })),
    total: r.total,
  };
  const est = r.items.some(x => x.food.est);
  return { local: true, meal, text: `Yerel listeye göre hesap:${r.items.map(x => `\n- ${x.food.name}: ${x.label}${x.label.includes(x.food.base) ? '' : ` (~${fmt(x.grams)} ${x.food.base})`}`).join('')}${r.unknown.length ? `\n\nBulunamayan: ${r.unknown.join(', ')} (hesaba katılmadı).` : ''}${est ? '\n\nTürk yemeği değerleri ev tarifi ortalamasıdır; yağ ve porsiyona göre değişebilir.' : ''}` };
}

// ---------------------------------------------------------------- geçmiş ve ilerleme
async function renderHistory() {
  view().innerHTML = `<section class="hist"><header class="top"><div><small class="muted">İlerleme</small><h1>Geçmiş</h1></div></header>
    <div class="seg big"><button data-hm="stats" class="${st.histMode === 'stats' ? 'on' : ''}">Grafikler</button><button data-hm="cal" class="${st.histMode === 'cal' ? 'on' : ''}">Takvim (kilo)</button></div>
    <div id="h-body"><div class="loading-row"><div class="spinner sm"></div></div></div></section>`;
  transition();
  $$('[data-hm]').forEach(b => b.onclick = () => { st.histMode = b.dataset.hm; renderHistory(); });
  if (st.histMode === 'cal') return renderCalendar();
  const n = st.histRange;
  const keys = Array.from({ length: n }, (_, i) => addDays(todayKey(), i - n + 1));
  const days = await getDays(keys);
  const sums = days.map(([k, e]) => ({ k, t: sumEntries(e), cnt: e.length }));
  const logged = sums.filter(s => s.cnt);
  const avg = logged.length ? logged.reduce((a, s) => a + s.t.kcal, 0) / logged.length : 0;
  const wk = sums.slice(-7).filter(s => s.cnt);
  const wkAvg = wk.length ? wk.reduce((a, s) => a + s.t.kcal, 0) / wk.length : 0;
  const lbl = k => n <= 7 ? ['Pz', 'Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct'][parseKey(k).getDay()] : String(parseKey(k).getDate());
  const p = S.profile;
  const toGo = round(p.targetWeight - p.weight, 1);
  const ma = movingAverage(S.weights).slice(-30);
  const wts = ma.map(w => ({ label: `${parseKey(w.date).getDate()}.${parseKey(w.date).getMonth() + 1}`, value: w.kg, avg: w.avg }));
  const ms = S.measures;
  const mKey = st.mKey || 'waist';
  const mPts = ms.filter(m => m[mKey] != null).slice(-20).map(m => ({ label: `${parseKey(m.date).getDate()}.${parseKey(m.date).getMonth() + 1}`, value: m[mKey] }));
  const lastM = ms[ms.length - 1], firstM = ms[0];
  const wDays = Array.from({ length: 7 }, (_, i) => addDays(todayKey(), i - 6));
  const mAvg = logged.length ? { p: logged.reduce((a, s) => a + s.t.protein, 0) / logged.length, c: logged.reduce((a, s) => a + s.t.carbs, 0) / logged.length, f: logged.reduce((a, s) => a + s.t.fat, 0) / logged.length } : null;
  $('#h-body').innerHTML = `
    <div class="seg"><button data-r="7" class="${n === 7 ? 'on' : ''}">7 gün</button><button data-r="30" class="${n === 30 ? 'on' : ''}">30 gün</button><button data-r="90" class="${n === 90 ? 'on' : ''}">90 gün</button></div>
    <div class="stats3">
      <div class="card stat"><small>Haftalık ort.</small><b>${fmt(wkAvg)}<small> kcal</small></b></div>
      <div class="card stat"><small>${n} gün ort.</small><b>${fmt(avg)}<small> kcal</small></b></div>
      <div class="card stat"><small>Hedefe kalan</small><b>${toGo > 0 ? '+' : ''}${fmt(toGo, 1)}<small> kg</small></b></div>
    </div>
    <div class="card"><h3>Kalori</h3>${barChart(sums.map(s => ({ label: lbl(s.k), value: s.t.kcal })), { target: plan.calories, labelEvery: n <= 7 ? 1 : n <= 30 ? 5 : 15 })}</div>
    <div class="card"><h3>Makro dağılımı <small class="muted">(kcal)</small></h3>${stackedMacro(n <= 30 ? sums.map(s => ({ label: n <= 7 ? lbl(s.k) : (parseKey(s.k).getDate() % 5 === 0 ? lbl(s.k) : ''), p: s.t.protein, c: s.t.carbs, f: s.t.fat })) : weekly(sums))}
      <div class="legend"><span class="lp">Protein</span><span class="lc">Karbonhidrat</span><span class="lf">Yağ</span></div>
      ${mAvg ? `<p class="fine">Kayıtlı günlerin ortalaması: P ${fmt(mAvg.p)} g / ${plan.protein} · K ${fmt(mAvg.c)} g / ${plan.carbs} · Y ${fmt(mAvg.f)} g / ${plan.fat}</p>` : ''}</div>
    <div class="card"><div class="row between"><h3>Kilo</h3><button class="btn sm ghost" id="h-w">${I.plus} Kilo ekle</button></div>
      ${lineChart(wts, { target: p.targetWeight, avg: true })}
      ${S.weights.length >= 2 ? `<div class="legend"><span class="lw">Tartı</span><span class="la">7 günlük ortalama</span></div><p class="fine">Başlangıçtan bu yana: ${fmt(p.weight - S.weights[0].kg, 1)} kg · Günlük dalgalanma yerine ortalama çizgiye bak.</p>` : ''}
      <details class="wlist"><summary>Kayıtlar (${S.weights.length})</summary>
        ${[...S.weights].reverse().slice(0, 60).map((w, i, arr) => { const prev = arr[i + 1]; const d = prev ? w.kg - prev.kg : null; return `<div class="ml-row"><span class="grow">${prettyDate(w.date)}</span><b>${fmt(w.kg, 1)} kg</b><small class="dlt ${d > 0 ? 'up' : d < 0 ? 'dn' : ''}">${d == null ? '' : (d > 0 ? '+' : '') + fmt(d, 1)}</small><button class="icon-btn sm" data-we="${w.date}">${I.edit}</button><button class="icon-btn sm" data-wx="${w.date}">${I.trash}</button></div>`; }).join('')}
      </details></div>
    <div class="card"><div class="row between"><h3>Vücut ölçüleri</h3><button class="btn sm ghost" id="h-m">${I.plus} Ölçü ekle</button></div>
      ${ms.length ? `<div class="chips-x mt">${MEASURES.map(([k, l]) => `<button class="chip ${k === mKey ? 'on' : ''}" data-mk="${k}">${l}</button>`).join('')}</div>
        ${mPts.length ? lineChart(mPts) : '<div class="empty sm">Bu ölçü için kayıt yok.</div>'}
        <div class="kvs">${MEASURES.filter(([k]) => lastM[k] != null).map(([k, l, u]) => { const f = ms.find(m => m[k] != null); const df = f && f !== lastM ? lastM[k] - f[k] : null; return `<div><span>${l}</span><b>${fmt(lastM[k], 1)} ${u}${df ? ` <small class="dlt ${df > 0 ? 'up' : 'dn'}">${df > 0 ? '+' : ''}${fmt(df, 1)}</small>` : ''}</b></div>`; }).join('')}</div>
        <p class="fine">Son ölçüm: ${prettyDate(lastM.date)}${firstM !== lastM ? ` · değişim ilk ölçüme göre (${prettyDate(firstM.date)})` : ''}</p>`
      : '<p class="muted">Bel, kalça, göğüs, kol, uyluk, boyun ve vücut yağ oranını kaydedip değişimini izleyebilirsin.</p>'}</div>
    <div class="card"><h3>Su <small class="muted">(son 7 gün, L)</small></h3>${barChart(wDays.map(k => ({ label: ['Pz', 'Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct'][parseKey(k).getDay()], value: (S.water[k] || 0) / 1000 })), { target: waterGoal() / 1000, color: 'var(--water)', height: 140 })}</div>`;
  $('#h-m').onclick = () => measureSheet();
  $$('[data-mk]').forEach(b => b.onclick = () => { st.mKey = b.dataset.mk; renderHistory(); });
  $$('[data-we]').forEach(b => b.onclick = () => weightSheet(b.dataset.we));
  $$('[data-wx]').forEach(b => b.onclick = async () => {
    if (S.weights.length <= 1) { toast('Son kilo kaydı silinemez', 'err'); return; }
    if (!await confirmSheet('Kilo kaydı silinsin mi?', prettyDate(b.dataset.wx), 'Sil')) return;
    await deleteWeight(b.dataset.wx); await syncProfileWeight(); renderHistory();
  });
  $$('[data-r]').forEach(b => b.onclick = () => { st.histRange = +b.dataset.r; renderHistory(); });
  $('#h-w').onclick = () => weightSheet();
}
function weekly(sums) {
  const out = [];
  for (let i = 0; i < sums.length; i += 7) {
    const ch = sums.slice(i, i + 7).filter(s => s.cnt); const d = ch.length || 1;
    out.push({ label: `${parseKey(sums[i].k).getDate()}.${parseKey(sums[i].k).getMonth() + 1}`, p: ch.reduce((a, s) => a + s.t.protein, 0) / d, c: ch.reduce((a, s) => a + s.t.carbs, 0) / d, f: ch.reduce((a, s) => a + s.t.fat, 0) / d });
  }
  return out;
}

async function renderCalendar() {
  const base = st.calMonth || todayKey().slice(0, 7);
  const mode = st.calMode || 'kilo';
  const [y, m] = base.split('-').map(Number);
  const first = new Date(y, m - 1, 1), daysIn = new Date(y, m, 0).getDate();
  const offset = (first.getDay() + 6) % 7;
  const keys = Array.from({ length: daysIn }, (_, i) => `${base}-${String(i + 1).padStart(2, '0')}`);
  const today = todayKey();
  const W = Object.fromEntries(S.weights.map(w => [w.date, w.kg]));
  const sortedW = [...S.weights].sort((a2, b2) => a2.date.localeCompare(b2.date));
  const prevKg = k => { const pv = sortedW.filter(w => w.date < k).pop(); return pv ? pv.kg : null; };
  let data = {};
  if (mode === 'kalori') {
    const existing = new Set(await allDayKeys());
    data = Object.fromEntries(await getDays(keys.filter(k => existing.has(k))));
  }
  let cells = '<span></span>'.repeat(offset);
  for (const k of keys) {
    const dis = k > today ? 'disabled' : '';
    if (mode === 'kilo') {
      const kg = W[k];
      const pv = kg != null ? prevKg(k) : null;
      const d = kg != null && pv != null ? kg - pv : null;
      const cls = kg == null ? '' : d == null || Math.abs(d) < 0.05 ? 'wk' : d > 0 ? 'wup' : 'wdn';
      cells += `<button class="cal-d ${cls} ${k === today ? 'today' : ''}" data-d="${k}" ${dis}><span>${+k.slice(8)}</span>${kg != null ? `<small class="kg">${fmt(kg, 1)}</small>${d != null && Math.abs(d) >= 0.05 ? `<small class="dd">${d > 0 ? '+' : ''}${fmt(d, 1)}</small>` : ''}` : ''}</button>`;
    } else {
      const en = data[k]; const kc = en ? sumEntries(en).kcal : 0;
      const cls = !en?.length ? '' : kc > plan.calories * 1.1 ? 'over' : kc >= plan.calories * 0.85 ? 'ok' : 'under';
      cells += `<button class="cal-d ${cls} ${k === today ? 'today' : ''}" data-d="${k}" ${dis}><span>${+k.slice(8)}</span>${en?.length ? `<small>${fmt(kc)}</small>` : ''}</button>`;
    }
  }
  const monthW = sortedW.filter(w => w.date.startsWith(base));
  let summary = '';
  if (mode === 'kilo') {
    if (monthW.length) {
      const f = monthW[0], l = monthW[monthW.length - 1], ch = l.kg - f.kg;
      const mn = Math.min(...monthW.map(w => w.kg)), mx = Math.max(...monthW.map(w => w.kg));
      summary = `<div class="kvs mt">
        <div><span>Ayın ilk kaydı (${+f.date.slice(8)} ${TR_MONTHS[m - 1]})</span><b>${fmt(f.kg, 1)} kg</b></div>
        <div><span>Son kayıt (${+l.date.slice(8)} ${TR_MONTHS[m - 1]})</span><b>${fmt(l.kg, 1)} kg</b></div>
        <div><span>Bu ay değişim</span><b class="${ch > 0 ? 'up' : ch < 0 ? 'dn' : ''}">${ch > 0 ? '+' : ''}${fmt(ch, 1)} kg</b></div>
        <div><span>En düşük / en yüksek</span><b>${fmt(mn, 1)} / ${fmt(mx, 1)} kg</b></div>
        <div><span>Tartıldığın gün</span><b>${monthW.length} gün</b></div></div>
        ${monthW.length >= 2 ? lineChart(movingAverage(S.weights).filter(w => w.date.startsWith(base)).map(w => ({ label: String(+w.date.slice(8)), value: w.kg, avg: w.avg })), { avg: true, height: 160 }) : ''}`;
    } else summary = '<p class="muted mt">Bu ay kilo kaydı yok. Bir güne dokunup o günün kilosunu girebilirsin.</p>';
  }
  $('#h-body').innerHTML = `<div class="seg">${[['kilo', 'Kilo'], ['kalori', 'Kalori']].map(([k2, l]) => `<button data-cm="${k2}" class="${mode === k2 ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="card cal">
    <div class="row between"><button class="icon-btn sm" id="c-prev">${I.left}</button><h3>${TR_MONTHS[m - 1]} ${y}</h3><button class="icon-btn sm" id="c-next" ${base >= today.slice(0, 7) ? 'disabled' : ''}>${I.right}</button></div>
    <div class="cal-g">${['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'].map(d => `<b>${d}</b>`).join('')}${cells}</div>
    ${mode === 'kilo' ? '<div class="legend"><span class="lwdn">Önceki tartıya göre azaldı</span><span class="lwup">Arttı</span></div>' : '<div class="legend"><span class="lok">Hedefe yakın</span><span class="lund">Altında</span><span class="lov">Üstünde</span></div>'}
    ${summary}</div>
    <p class="fine center">${mode === 'kilo' ? 'Bir güne dokunarak o günün kilosunu girebilir veya düzeltebilirsin.' : 'Bir güne dokunarak yemek kayıtlarını görüntüleyebilir ve düzenleyebilirsin.'}</p>`;
  const shift = d => { const dt = new Date(y, m - 1 + d, 1); st.calMonth = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`; renderCalendar(); };
  $('#c-prev').onclick = () => shift(-1);
  $('#c-next').onclick = () => shift(1);
  $$('[data-cm]').forEach(b => b.onclick = () => { st.calMode = b.dataset.cm; renderCalendar(); });
  $$('[data-d]').forEach(b => b.onclick = () => {
    if (mode === 'kilo') weightSheet(b.dataset.d);
    else { st.date = b.dataset.d; setTab('home'); }
  });
}

// ---------------------------------------------------------------- profil ve ayarlar
async function renderProfile() {
  const p = S.profile;
  let persisted = null;
  try { persisted = await navigator.storage?.persisted?.(); } catch {}
  let est = null;
  try { est = await navigator.storage?.estimate?.(); } catch {}
  view().innerHTML = `<section class="prof"><header class="top"><div><small class="muted">Ayarlar</small><h1>Profil</h1></div></header>
    <div class="card">
      <div class="row between"><h3>${esc(p.name)}</h3><button class="btn sm ghost" id="p-edit">${I.edit} Düzenle</button></div>
      <div class="kvs">
        <div><span>Yaş · Cinsiyet</span><b>${p.age} · ${p.sex === 'kadin' ? 'Kadın' : 'Erkek'}</b></div>
        <div><span>Boy · Kilo</span><b>${p.height} cm · ${fmt(p.weight, 1)} kg</b></div>
        <div><span>Hedef</span><b>${GOALS.find(g => g.id === p.goal)?.label} · ${fmt(p.targetWeight, 1)} kg</b></div>
        <div><span>Hedef tarih</span><b>${p.targetDate ? prettyDate(p.targetDate).split(' ').slice(0, 2).join(' ') + ' ' + parseKey(p.targetDate).getFullYear() : 'Belirtilmedi'}</b></div>
        <div><span>Aktivite · Egzersiz</span><b>${ACTIVITY.find(a => a.id === p.activity)?.label} · ${EXERCISE.find(a => a.id === p.exercise)?.label}</b></div>
      </div>
    </div>
    <div class="card">
      <h3>Hesaplanan hedefler</h3>
      <div class="macros3"><div><b>${fmt(plan.calories)}</b><small>kcal</small></div><div><b>${plan.protein} g</b><small>Protein</small></div><div><b>${plan.carbs} g</b><small>Karb.</small></div><div><b>${plan.fat} g</b><small>Yağ</small></div></div>
      <div class="kvs">
        <div><span>BMR</span><b>${fmt(plan.bmr)} kcal</b></div><div><span>TDEE</span><b>${fmt(plan.tdee)} kcal</b></div>
        ${tempoRows(plan)}
        ${bmiRows(plan, p)}
      </div>
      ${p.targetDate && plan.effectiveGoal !== 'koru' ? paceSeg(p.pace, 'p-pace') : ''}
      ${warnHtml(plan.warnings)}
      ${plan.suggestedDate ? `<button class="btn ghost wide" id="p-sug">Önerilen tarihi kullan: ${prettyDate(plan.suggestedDate).split(' ').slice(0, 2).join(' ')} ${parseKey(plan.suggestedDate).getFullYear()}</button>` : ''}
    </div>
    <div class="card"><div class="row between"><h3>Öğünler</h3><button class="btn sm ghost" id="m-add">${I.plus} Ekle</button></div>
      <div class="mlist">${S.meals.map((m, i) => `<div class="ml-row"><span class="grow">${esc(m.name)}</span>
        <button class="icon-btn sm" data-mu="${i}" ${i === 0 ? 'disabled' : ''}>${I.up}</button><button class="icon-btn sm" data-md="${i}" ${i === S.meals.length - 1 ? 'disabled' : ''}>${I.down}</button>
        <button class="icon-btn sm" data-mr="${i}">${I.edit}</button><button class="icon-btn sm" data-mx="${i}">${I.trash}</button></div>`).join('')}</div></div>
    <div class="card"><div class="row between"><h3>Tariflerim</h3><button class="btn sm ghost" id="r-add">${I.plus} Yeni</button></div>
      ${S.recipes.length ? S.recipes.map(r => `<div class="ml-row"><span class="grow">${esc(r.name)} <small class="muted">${fmt(r.per100.kcal)} kcal/100 g</small></span><button class="icon-btn sm" data-re="${r.id}">${I.edit}</button><button class="icon-btn sm" data-rx="${r.id}">${I.trash}</button></div>`).join('') : '<p class="muted">Kendi tariflerini oluştur; malzemelerden besin değeri otomatik hesaplanır.</p>'}</div>
    <div class="card"><h3>Görünüm</h3>
      <div class="seg mt" id="theme-seg">${[['system', 'Sistem'], ['light', 'Açık'], ['dark', 'Koyu']].map(([k, l]) => `<button data-th="${k}" class="${S.settings.theme === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="card"><h3>Su takibi</h3>
      <div class="row gap"><label class="fld grow"><span>Günlük hedef</span><div class="numwrap sm"><input class="input" id="wg" inputmode="decimal" value="${S.settings.waterGoal || ''}" placeholder="${defaultWaterGoal(p.weight)}"><span>ml</span></div></label>
        <label class="fld grow"><span>Bardağın</span><div class="numwrap sm"><input class="input" id="gl" inputmode="decimal" value="${S.settings.glass || 200}"><span>ml</span></div></label></div>
      <p class="fine">Boş bırakırsan kilona göre otomatik hesaplanır (~33 ml/kg).</p></div>
    <div class="card"><h3>Kilo takibi</h3>
      <div class="seg mt" id="wf-seg">${[['gunluk', 'Her gün'], ['haftalik', 'Haftada bir'], ['serbest', 'Serbest']].map(([k, l]) => `<button data-wf="${k}" class="${S.settings.weighFreq === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${S.settings.weighFreq === 'haftalik' ? `<label class="fld"><span>Tartı günü</span><select class="input" id="wd">${['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'].map((d, i) => `<option value="${i}" ${+S.settings.weighDay === i ? 'selected' : ''}>${d}</option>`).join('')}</select></label>` : ''}
      <p class="fine">Tartılma günü geldiğinde ana ekranda hatırlatma kartı çıkar. Her kayıttan sonra değişimin yorumlanır (ör. bir günde ani artış büyük ihtimalle su/ödemdir).</p></div>
    <div class="card"><h3>Ürün arama</h3>
      <div class="seg mt" id="sc-seg"><button data-sc="world" class="${S.settings.searchScope !== 'tr' ? 'on' : ''}">Tüm dünya (Türkiye önce)</button><button data-sc="tr" class="${S.settings.searchScope === 'tr' ? 'on' : ''}">Sadece Türkiye</button></div></div>
    <div class="card" id="ai-card"><h3>Yapay zekâ</h3>
      <p class="muted">Asistan, yemek fotoğrafı analizi ve ambalajdan tanıma bu bağlantıyı kullanır.</p>
      <div class="radios">${PROVIDERS.map(pr => `<label class="radio ${provider() === pr.id ? 'on' : ''}"><input type="radio" name="aip" value="${pr.id}" ${provider() === pr.id ? 'checked' : ''}><div><b>${pr.label}</b><small>${pr.desc}</small></div></label>`).join('')}</div>
      <div id="gem-f" ${provider() === 'gemini' ? '' : 'hidden'}>
        <label class="fld"><span>Gemini API anahtarı</span><input class="input" id="ai-key" type="password" autocomplete="off" value="${esc(S.settings.aiKey)}" placeholder="AIza…"></label>
        <label class="fld"><span>Model</span><input class="input" id="ai-model" value="${esc(S.settings.aiModel)}"></label></div>
      <div class="warn info">${I.info}<span>Bunların hiçbiri OpenAI'ın resmî ücretsiz ChatGPT'si değildir; OpenAI'ın anahtarsız ücretsiz bir bağlantısı yoktur. Açıkken sorduğun sorular ve çektiğin yemek/ambalaj fotoğrafları seçtiğin servise gönderilir. Kişisel bilgi içeren fotoğraf gönderme.</span></div>
      <div class="row gap"><button class="btn grow" id="ai-save">Kaydet</button><button class="btn ghost grow" id="ai-test">Bağlantıyı test et</button></div></div>
    <div class="card"><h3>Telefona yükle</h3>
      ${isStandalone() ? '<p class="muted">NUTRIX şu an uygulama olarak çalışıyor ✓</p>' : `${installEvt ? `<button class="btn big" id="inst">${I.download} Uygulamayı yükle</button>` : ''}
      <p class="muted"><b>iPhone:</b> Safari › Paylaş › Ana Ekrana Ekle.<br><b>Android:</b> Chrome › ⋮ menü › Uygulamayı yükle (veya Ana ekrana ekle).</p>`}</div>
    <div class="card"><h3>Veriler</h3>
      <p class="muted">Bütün kayıtlar sadece bu cihazda tutulur. ${persisted ? 'Kalıcı depolama izni verildi.' : 'Uygulamayı ana ekrana ekleyerek kullan; Safari sekmesindeki veriler iOS tarafından silinebilir.'} ${est ? `Kullanılan alan: ${fmt((est.usage || 0) / 1048576, 1)} MB.` : ''}</p>
      <div class="warn info">${I.info}<span>Safari'de ve ana ekran uygulamasında veriler ayrı tutulur. Düzenli yedek almanı öneririz.</span></div>
      <button class="list-btn" id="bk-exp">${I.download}<span>Yedeği dışa aktar (.json)</span></button>
      <button class="list-btn" id="bk-imp">${I.upload}<span>Yedekten geri yükle</span></button>
      <button class="list-btn" id="bk-cache">${I.trash}<span>Arama önbelleğini temizle</span></button>
      <button class="list-btn danger" id="bk-wipe">${I.trash}<span>Bütün verileri sil</span></button></div>
    <div class="card about"><h3>Hakkında</h3>
      <p>NUTRIX ${VERSION}. Ürün verileri: <b>Open Food Facts</b> (ODbL, topluluk tarafından girilir; hatalı veya eksik olabilir). Yerel liste: genel referans değerler (USDA FoodData Central'a dayalı) ve Türk yemekleri için tahmini ev tarifi ortalamaları. Barkod: ZXing. OCR: Tesseract.js (cihaz üzerinde).</p>
      <p class="fine">Bu uygulama tıbbi tavsiye vermez.</p></div>
  </section>`;
  transition();
  $('#p-edit').onclick = profileEditor;
  $$('#p-pace [data-pace]').forEach(b => b.onclick = async () => { S.profile.pace = b.dataset.pace; await save('profile'); recompute(); renderProfile(); toast(b.dataset.pace === 'safe' ? 'Güvenli tempo seçildi' : 'Hedef tarihine göre hesaplanıyor'); });
  $('#p-sug')?.addEventListener('click', async () => { S.profile.targetDate = plan.suggestedDate; await save('profile'); recompute(); renderProfile(); toast('Hedef tarih güncellendi'); });
  $('#m-add').onclick = async () => { const n = await promptSheet('Yeni öğün', '', 'ör. Spor sonrası'); if (n) { S.meals.push({ id: uid(), name: n }); await save('meals'); renderProfile(); } };
  $$('[data-mu]').forEach(b => b.onclick = async () => { const i = +b.dataset.mu; [S.meals[i - 1], S.meals[i]] = [S.meals[i], S.meals[i - 1]]; await save('meals'); renderProfile(); });
  $$('[data-md]').forEach(b => b.onclick = async () => { const i = +b.dataset.md; [S.meals[i + 1], S.meals[i]] = [S.meals[i], S.meals[i + 1]]; await save('meals'); renderProfile(); });
  $$('[data-mr]').forEach(b => b.onclick = async () => { const m = S.meals[+b.dataset.mr]; const n = await promptSheet('Öğün adı', m.name); if (n) { m.name = n; await save('meals'); renderProfile(); } });
  $$('[data-mx]').forEach(b => b.onclick = async () => {
    if (S.meals.length <= 1) { toast('En az bir öğün kalmalı', 'err'); return; }
    const m = S.meals[+b.dataset.mx];
    if (await confirmSheet('Öğün silinsin mi?', `"${m.name}" öğünü listeden kaldırılacak. Geçmiş kayıtlar silinmez, "Diğer" başlığında görünür.`, 'Sil')) { S.meals = S.meals.filter(x => x !== m); await save('meals'); renderProfile(); }
  });
  $('#r-add').onclick = () => recipeEditor();
  $$('[data-re]').forEach(b => b.onclick = () => recipeEditor(S.recipes.find(r => r.id === b.dataset.re)));
  $$('[data-rx]').forEach(b => b.onclick = async () => { if (await confirmSheet('Tarif silinsin mi?', 'Geçmiş kayıtlar etkilenmez.', 'Sil')) { S.recipes = S.recipes.filter(r => r.id !== b.dataset.rx); await save('recipes'); renderProfile(); } });
  const saveSettings = async () => { await save('settings'); };
  $$('[data-th]').forEach(b => b.onclick = async () => { S.settings.theme = b.dataset.th; await saveSettings(); applyTheme(); $$('[data-th]').forEach(x => x.classList.toggle('on', x === b)); });
  $$('[data-wf]').forEach(b => b.onclick = async () => { S.settings.weighFreq = b.dataset.wf; await saveSettings(); renderProfile(); });
  $('#wd')?.addEventListener('change', async e => { S.settings.weighDay = +e.target.value; await saveSettings(); });
  $$('[data-sc]').forEach(b => b.onclick = async () => { S.settings.searchScope = b.dataset.sc; await saveSettings(); $$('[data-sc]').forEach(x => x.classList.toggle('on', x === b)); toast('Arama kapsamı güncellendi', 'info'); });
  $('#wg').onchange = async e => { const v = parseNum(e.target.value); S.settings.waterGoal = v >= 500 && v <= 8000 ? v : null; await saveSettings(); };
  $('#gl').onchange = async e => { const v = parseNum(e.target.value); if (v >= 30 && v <= 3000) { S.settings.glass = Math.round(v); await saveSettings(); toast('Bardak ölçüsü kaydedildi', 'info'); } else { e.target.value = S.settings.glass || 200; toast('30–3000 ml arası gir', 'err'); } };
  $$('input[name=aip]').forEach(r => r.onchange = () => { $$('.radio').forEach(l => l.classList.toggle('on', l.contains(r) && r.checked)); $('#gem-f').hidden = r.value !== 'gemini'; });
  const saveAi = async () => {
    S.settings.aiProvider = $('input[name=aip]:checked')?.value || 'auto';
    S.settings.aiKey = $('#ai-key').value.trim(); S.settings.aiModel = $('#ai-model').value.trim() || 'gemini-2.5-flash';
    S.settings.aiEnabled = S.settings.aiProvider === 'gemini';
    await saveSettings();
  };
  $('#ai-save').onclick = async () => { await saveAi(); toast('Kaydedildi'); };
  $('#ai-test').onclick = async () => {
    await saveAi();
    if (!aiReady()) { toast(provider() === 'off' ? 'Yapay zekâ kapalı' : 'Önce Gemini anahtarını gir', 'err'); return; }
    const b = busy('Bağlantı test ediliyor…');
    try { await testAi(); b.close(); toast('Bağlantı çalışıyor'); } catch (e) { b.close(); toast(e.message, 'err'); }
  };
  $('#inst')?.addEventListener('click', async () => { installEvt.prompt(); try { await installEvt.userChoice; } catch {} installEvt = null; renderProfile(); });
  $('#bk-exp').onclick = doExport;
  $('#bk-imp').onclick = doImport;
  $('#bk-cache').onclick = async () => { await cache.clear(); toast('Önbellek temizlendi'); };
  $('#bk-wipe').onclick = async () => {
    if (!await confirmSheet('Bütün veriler silinsin mi?', 'Profil, kayıtlar, tarifler ve ayarlar kalıcı olarak silinecek. Geri alınamaz. Önce yedek almanı öneririz.', 'Hepsini sil')) return;
    await wipeAll(); location.reload();
  };
}

function profileEditor() {
  const p = S.profile;
  const opt = (list, cur) => list.map(x => `<option value="${x.id}" ${x.id === cur ? 'selected' : ''}>${x.label}</option>`).join('');
  const s = sheet(`<h3>Profili düzenle</h3>
    <label class="fld"><span>Ad</span><input class="input" id="e-name" value="${esc(p.name)}"></label>
    <div class="row gap"><label class="fld grow"><span>Yaş</span><input class="input" id="e-age" inputmode="numeric" value="${p.age}"></label>
      <label class="fld grow"><span>Cinsiyet</span><select class="input" id="e-sex"><option value="erkek" ${p.sex === 'erkek' ? 'selected' : ''}>Erkek</option><option value="kadin" ${p.sex === 'kadin' ? 'selected' : ''}>Kadın</option></select></label></div>
    <div class="row gap"><label class="fld grow"><span>Boy (cm)</span><input class="input" id="e-h" inputmode="decimal" value="${p.height}"></label>
      <label class="fld grow"><span>Kilo (kg)</span><input class="input" id="e-w" inputmode="decimal" value="${p.weight}"></label></div>
    <label class="fld"><span>Hedef</span><select class="input" id="e-goal">${opt(GOALS, p.goal)}</select></label>
    <div class="row gap"><label class="fld grow"><span>Hedef kilo</span><input class="input" id="e-tw" inputmode="decimal" value="${p.targetWeight}"></label>
      <label class="fld grow"><span>Hedef tarih</span><input class="input" id="e-td" type="date" value="${p.targetDate || ''}"></label></div>
    <label class="fld"><span>Tempo</span><select class="input" id="e-pace"><option value="date" ${(p.pace || 'date') === 'date' ? 'selected' : ''}>Benim tarihime göre</option><option value="safe" ${p.pace === 'safe' ? 'selected' : ''}>Güvenli tempo</option></select></label>
    <label class="fld"><span>Günlük aktivite</span><select class="input" id="e-act">${opt(ACTIVITY, p.activity)}</select></label>
    <label class="fld"><span>Egzersiz sıklığı</span><select class="input" id="e-ex">${opt(EXERCISE, p.exercise)}</select></label>
    <div id="e-prev"></div>
    <button class="btn big mt" id="e-ok">Kaydet ve yeniden hesapla</button>`, { full: true });
  const read = () => ({
    ...p, name: $('#e-name', s.el).value.trim() || p.name, age: parseNum($('#e-age', s.el).value), sex: $('#e-sex', s.el).value,
    height: parseNum($('#e-h', s.el).value), weight: parseNum($('#e-w', s.el).value), goal: $('#e-goal', s.el).value,
    targetWeight: parseNum($('#e-tw', s.el).value), targetDate: $('#e-td', s.el).value || null,
    activity: $('#e-act', s.el).value, exercise: $('#e-ex', s.el).value, pace: $('#e-pace', s.el).value,
  });
  const valid = d => d.age >= 13 && d.age <= 100 && d.height >= 120 && d.height <= 230 && d.weight >= 30 && d.weight <= 300 && d.targetWeight >= 30 && d.targetWeight <= 300;
  const prev = () => {
    const d = read();
    if (!valid(d)) { $('#e-prev', s.el).innerHTML = '<div class="warn warn">Değerleri kontrol et.</div>'; return; }
    const pl = computePlan(d);
    $('#e-prev', s.el).innerHTML = `<div class="card tot"><b>${fmt(pl.calories)} kcal/gün</b><span>${pl.effectiveGoal !== 'koru' ? `Haftalık ${pl.weeklyRate > 0 ? '+' : ''}${fmt(pl.weeklyRate, 2)} kg · ` : ''}P ${pl.protein} g · K ${pl.carbs} g · Y ${pl.fat} g</span></div>${warnHtml(pl.warnings)}`;
  };
  s.el.addEventListener('input', prev); s.el.addEventListener('change', prev); prev();
  $('#e-ok', s.el).onclick = async () => {
    const d = read();
    if (!valid(d)) { toast('Değerleri kontrol et', 'err'); return; }
    if (d.goal === 'koru') d.targetDate = null;
    const wChanged = d.weight !== p.weight;
    S.profile = d; await save('profile');
    if (wChanged) await logWeight(d.weight);
    recompute(); s.close(); toast('Hedefler yeniden hesaplandı'); renderProfile();
  };
}

async function doExport() {
  const data = await exportBackup();
  const json = JSON.stringify(data);
  const name = `nutrix-yedek-${todayKey()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: 'NUTRIX yedeği' }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Yedek hazırlandı');
}

function doImport() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'application/json,.json';
  inp.onchange = async () => {
    const f = inp.files?.[0]; if (!f) return;
    try {
      const obj = JSON.parse(await f.text());
      if (!await confirmSheet('Yedek geri yüklensin mi?', 'Bu cihazdaki mevcut veriler yedekteki verilerle değiştirilecek.', 'Geri yükle', false)) return;
      await importBackup(obj);
      location.reload();
    } catch (e) { toast(e.message || 'Yedek okunamadı', 'err'); }
  };
  inp.click();
}

// ---------------------------------------------------------------- tema ve kurulum
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
function isStandalone() { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }
const darkMq = window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const t = S.settings.theme || 'system';
  const dark = t === 'dark' || (t === 'system' && darkMq.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#121814' : '#F5F1E8');
}
darkMq.addEventListener?.('change', applyTheme);

// ---------------------------------------------------------------- başlatma
function initTabbar() {
  $('#tabbar').innerHTML = [['home', I.home, 'Bugün'], ['add', I.plus, 'Ekle'], ['chat', I.chat, 'Asistan'], ['history', I.chart, 'Geçmiş'], ['profile', I.user, 'Profil']]
    .map(([t, ic, l]) => `<button data-tab="${t}" class="${t === 'add' ? 'center' : ''}"><span class="ic">${ic}</span><span>${l}</span></button>`).join('');
  $$('#tabbar button').forEach(b => b.onclick = () => {
    if (b.dataset.tab === 'add') { if (st.tab !== 'add') { curQ = ''; openAdd(null); } return; }
    if (b.dataset.tab === 'home' && st.tab === 'home') { st.date = todayKey(); }
    setTab(b.dataset.tab);
  });
}

function initSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').then(reg => {
    const show = w => {
      const bar = $('#update');
      bar.hidden = false;
      bar.querySelector('button').onclick = () => w.postMessage('skipWaiting');
    };
    if (reg.waiting && navigator.serviceWorker.controller) show(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) show(w); });
    });
    // uygulama her öne geldiğinde güncelleme kontrolü
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  // İlk kurulumda (clients.claim) yeniden yükleme yapma; sadece güncelleme onaylanınca yenile
  const hadController = !!navigator.serviceWorker.controller;
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !refreshing) { refreshing = true; location.reload(); } });
}

function initNet() {
  const upd = () => { $('#offline').hidden = navigator.onLine; };
  window.addEventListener('online', upd); window.addEventListener('offline', upd); upd();
}

async function boot() {
  initTabbar(); initNet(); initSW();
  try { await loadAll(); applyTheme(); setChatDb(dbNames()); }
  catch (e) { view().innerHTML = `<div class="empty err">Veriler yüklenemedi: ${esc(e.message)}. Özel tarama modunda olabilirsin.</div>`; return; }
  if (!S.profile) { renderOnboarding(); return; }
  recompute();
  // gün değişince ana ekranı yenile
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && st.tab === 'home' && st.date !== todayKey() && st.date === addDays(todayKey(), -1)) { st.date = todayKey(); renderHome(); } });
  setTab('home');
  $('#splash')?.classList.add('hide');
}

boot().finally(() => setTimeout(() => $('#splash')?.remove(), 400));
window.__nutrix = { S, st, plan: () => plan, VERSION };
