// Enerji ve makro hesapları (saf fonksiyonlar)
// BMR: Mifflin-St Jeor (1990). TDEE: BMR × fiziksel aktivite katsayısı (PAL).
// 1 kg vücut ağırlığı değişimi ≈ 7700 kcal varsayımı (yaygın kullanılan yaklaşık değer).

import { todayKey, addDays, daysBetween, round } from './text.js';

export const KCAL_PER_KG = 7700;

export const ACTIVITY = [
  { id: 'sedanter', label: 'Masa başı', desc: 'Günün çoğu oturarak geçiyor', pal: 1.2 },
  { id: 'hafif', label: 'Hafif hareketli', desc: 'Biraz yürüyüş, ayakta işler', pal: 1.3 },
  { id: 'orta', label: 'Hareketli', desc: 'Gün boyu ayakta, sık yürüyüş', pal: 1.45 },
  { id: 'yogun', label: 'Çok hareketli', desc: 'Fiziksel olarak ağır iş', pal: 1.6 },
];

export const EXERCISE = [
  { id: '0', label: 'Hiç', desc: 'Düzenli egzersiz yok', add: 0 },
  { id: '1-2', label: 'Haftada 1–2', desc: 'Hafif/orta antrenman', add: 0.1 },
  { id: '3-4', label: 'Haftada 3–4', desc: 'Düzenli antrenman', add: 0.2 },
  { id: '5-6', label: 'Haftada 5–6', desc: 'Sık ve yoğun antrenman', add: 0.3 },
  { id: '7', label: 'Her gün', desc: 'Günlük yoğun antrenman', add: 0.4 },
];

export const GOALS = [
  { id: 'ver', label: 'Kilo vermek' },
  { id: 'koru', label: 'Kilomu korumak' },
  { id: 'al', label: 'Kilo almak' },
];

// Güvenli hız sınırları
const MAX_LOSS_PCT_WEEK = 0.01;   // vücut ağırlığının %1'i / hafta
const MAX_LOSS_KG_WEEK = 1.0;
const MAX_GAIN_KG_WEEK = 0.5;
const DEFAULT_LOSS_KG_WEEK = 0.5;
const DEFAULT_GAIN_KG_WEEK = 0.25;

export function bmr({ sex, weight, height, age }) {
  const base = 10 * weight + 6.25 * height - 5 * age;
  return sex === 'kadin' ? base - 161 : base + 5;
}

export function palOf(activity, exercise) {
  const a = ACTIVITY.find(x => x.id === activity) || ACTIVITY[0];
  const e = EXERCISE.find(x => x.id === exercise) || EXERCISE[0];
  return Math.min(2.2, a.pal + e.add);
}

export function minCalories(sex) {
  return sex === 'kadin' ? 1200 : 1500;
}

/** Dünya Sağlık Örgütü (WHO) yetişkin VKİ sınıflaması */
export function bmiCategory(b) {
  if (!(b > 0)) return null;
  if (b < 16) return { label: 'Ciddi zayıf', level: 'danger', range: '16 altı' };
  if (b < 18.5) return { label: 'Zayıf', level: 'warn', range: '16–18,4' };
  if (b < 25) return { label: 'Normal', level: 'ok', range: '18,5–24,9' };
  if (b < 30) return { label: 'Fazla kilolu', level: 'warn', range: '25–29,9' };
  if (b < 35) return { label: 'Obez (1. derece)', level: 'danger', range: '30–34,9' };
  if (b < 40) return { label: 'Obez (2. derece)', level: 'danger', range: '35–39,9' };
  return { label: 'Obez (3. derece)', level: 'danger', range: '40 ve üzeri' };
}

/** Boya göre normal VKİ aralığına (18,5–24,9) denk gelen kilo aralığı */
export function healthyWeightRange(heightCm) {
  const h = heightCm / 100;
  return [round(18.5 * h * h, 1), round(24.9 * h * h, 1)];
}

export function bmi(weight, heightCm) {
  const h = heightCm / 100;
  return weight / (h * h);
}

/**
 * Profil → hedefler
 * profile: {sex, age, height, weight, targetWeight, targetDate (YYYY-MM-DD|null), activity, exercise, goal}
 */
export function computePlan(profile, today = todayKey()) {
  const p = profile;
  const B = bmr(p);
  const pal = palOf(p.activity, p.exercise);
  const tdee = B * pal;
  const floor = minCalories(p.sex);
  const warnings = [];

  let goal = p.goal;
  const diffKg = (p.targetWeight ?? p.weight) - p.weight; // + almak, - vermek
  if (goal === 'ver' && diffKg >= 0) warnings.push({ level: 'info', text: 'Hedef kilonuz mevcut kilonuzdan düşük değil. Hedef "kilo vermek" olduğu hâlde hesap koruma olarak yapıldı.' });
  if (goal === 'al' && diffKg <= 0) warnings.push({ level: 'info', text: 'Hedef kilonuz mevcut kilonuzdan yüksek değil. Hesap koruma olarak yapıldı.' });
  if ((goal === 'ver' && diffKg >= 0) || (goal === 'al' && diffKg <= 0)) goal = 'koru';

  const maxLossWeek = Math.min(MAX_LOSS_KG_WEEK, p.weight * MAX_LOSS_PCT_WEEK);
  // Kalori tabanı da kilo verme hızını sınırlar
  const maxDeficitByFloor = Math.max(0, tdee - floor);
  const maxLossWeekByFloor = (maxDeficitByFloor * 7) / KCAL_PER_KG;
  const safeLossWeek = Math.max(0, Math.min(maxLossWeek, maxLossWeekByFloor));
  // Tarih yokken varsayılan tempo: haftada en fazla 0,5 kg ve günlük harcamanın en fazla %20'si kadar açık.
  // (Düşük harcamalı kişileri doğrudan alt sınıra itmemek için.)
  const defaultLossWeek = Math.min(DEFAULT_LOSS_KG_WEEK, maxLossWeek, (tdee * 0.20 * 7) / KCAL_PER_KG, safeLossWeek);

  let dailyDelta = 0;          // kalori farkı (+ fazla, - açık)
  let weeklyRate = 0;          // kg/hafta (+ al, - ver)
  let requestedWeekly = null;
  let suggestedDate = null;
  let unsafe = false;
  let daysLeft = null;

  if (goal !== 'koru') {
    const absKg = Math.abs(diffKg);
    let weekly;
    if (p.targetDate) {
      daysLeft = daysBetween(today, p.targetDate);
      if (daysLeft <= 0) {
        warnings.push({ level: 'warn', text: 'Hedef tarih bugün veya geçmişte. Güvenli bir tempo ile hesaplandı.' });
        weekly = goal === 'ver' ? defaultLossWeek : DEFAULT_GAIN_KG_WEEK;
        unsafe = true;
      } else {
        weekly = absKg / (daysLeft / 7);
        requestedWeekly = weekly;
      }
    } else {
      weekly = goal === 'ver' ? defaultLossWeek : DEFAULT_GAIN_KG_WEEK;
    }

    const limit = goal === 'ver' ? safeLossWeek : MAX_GAIN_KG_WEEK;
    const limitPct = goal === 'ver' ? maxLossWeek : MAX_GAIN_KG_WEEK; // kalori tabanından bağımsız tempo sınırı
    if (requestedWeekly != null && requestedWeekly > limitPct + 1e-9) {
      unsafe = true;
      const days = Math.ceil((absKg / Math.max(limitPct, 0.05)) * 7);
      suggestedDate = addDays(today, days);
      const req = round(requestedWeekly, 2).toLocaleString('tr-TR');
      const lim = round(limitPct, 2).toLocaleString('tr-TR');
      if (p.pace === 'safe') {
        weekly = Math.min(limit, limitPct);
        warnings.push({ level: 'danger', text: goal === 'ver'
          ? `Seçtiğin tarih haftada ~${req} kg kayıp gerektiriyor. "Güvenli tempo" açık olduğu için hesap haftada ~${lim} kg'a göre yapıldı.`
          : `Seçtiğin tarih haftada ~${req} kg alım gerektiriyor. "Güvenli tempo" açık olduğu için hesap haftada ~${lim} kg'a göre yapıldı.` });
      } else {
        warnings.push({ level: 'danger', text: goal === 'ver'
          ? `Hesap senin tarihine göre yapıldı: haftada ~${req} kg. Önerilen üst sınır senin için haftada ~${lim} kg; bu hızda kas kaybı, yorgunluk ve geri kilo alma riski artar.`
          : `Hesap senin tarihine göre yapıldı: haftada ~${req} kg. Sağlıklı üst sınır haftada ~${lim} kg; bu hızda alınan kilonun çoğu yağ olur.`, pace: true });
      }
    }
    weeklyRate = goal === 'ver' ? -weekly : weekly;
    dailyDelta = (weeklyRate * KCAL_PER_KG) / 7;
  }

  let calories = tdee + dailyDelta;
  const requiredCalories = calories;      // tarihe yetişmek için gereken kalori (sınırsız)
  let floorBound = false;
  if (calories < floor) {
    floorBound = true;
    // tempo uyarısı yerine taban açıklaması gösterilecek (çelişkili mesaj olmasın)
    for (let i = warnings.length - 1; i >= 0; i--) if (warnings[i].pace) warnings.splice(i, 1);
    calories = floor;
    dailyDelta = calories - tdee;
    weeklyRate = (dailyDelta * 7) / KCAL_PER_KG;
    const fmtK = v => Math.round(v).toLocaleString('tr-TR');
    var extraBurn = Math.max(0, floor - requiredCalories);
    const walkKcalMin = (4.3 * p.weight * 3.5) / 200; // tempolu yürüyüş ≈ 4,3 MET
    var walkMin = extraBurn / walkKcalMin;
    if (goal === 'ver' && p.targetDate) {
      const etaFloor = addDays(today, Math.ceil((Math.abs(diffKg) / Math.max(Math.abs(weeklyRate), 0.01)) * 7));
      warnings.push({ level: 'danger', text: `Bu tarihe yetişmek için günde yaklaşık ${fmtK(Math.max(requiredCalories, 0))} kcal alman gerekirdi. Bu, ${p.sex === 'kadin' ? 'kadınlar' : 'erkekler'} için uzman gözetimi olmadan önerilen en düşük miktar olan ${floor} kcal'nin altında. Bu yüzden günlük hedefin ${floor} kcal'de tutuldu: haftada ~${round(Math.abs(weeklyRate), 2).toLocaleString('tr-TR')} kg verirsin ve hedefe yaklaşık ${etaFloor.split('-').reverse().join('.')} tarihinde ulaşırsın. Tarihine yine de yetişmek istersen: ${floor} kcal yiyip her gün ek olarak ~${fmtK(extraBurn)} kcal hareketle yakman gerekir (yaklaşık ${fmtK(walkMin)} dakika tempolu yürüyüş). Profil'deki egzersiz sıklığını güncellersen hesap buna göre yenilenir.`, floor: true });
    } else {
      warnings.push({ level: 'warn', text: `Günlük kalori, güvenli alt sınır olan ${floor} kcal'nin altına düşürülmedi.` });
    }
  }

  // Tahmini süre
  let etaDays = null, etaDate = null;
  if (goal !== 'koru' && Math.abs(weeklyRate) > 0.01) {
    etaDays = Math.ceil((Math.abs(diffKg) / Math.abs(weeklyRate)) * 7);
    etaDate = addDays(today, etaDays);
  }

  // Makrolar
  const curBmi = bmi(p.weight, p.height);
  // Yüksek BMI'da protein, BMI 25'e karşılık gelen ağırlık üzerinden
  const refWeight = curBmi > 30 ? 25 * (p.height / 100) ** 2 : p.weight;
  const proteinPerKg = goal === 'koru' ? 1.6 : 1.8;
  const protein = refWeight * proteinPerKg;
  let fat = Math.max((calories * 0.27) / 9, p.weight * 0.6);
  let carbs = (calories - protein * 4 - fat * 9) / 4;
  if (carbs < 50) {
    carbs = 50;
    fat = Math.max(0, (calories - protein * 4 - carbs * 4) / 9);
  }

  const targetBmi = p.targetWeight ? bmi(p.targetWeight, p.height) : null;
  if (targetBmi && targetBmi < 18.5) warnings.push({ level: 'danger', text: `Hedef kilonuz boyunuza göre zayıf aralıkta (VKİ ${round(targetBmi, 1).toLocaleString('tr-TR')}). Bir sağlık uzmanına danışmanızı öneririz.` });
  if (p.age < 18) warnings.push({ level: 'warn', text: '18 yaş altı için bu formüller ve kalori kısıtlaması uygun olmayabilir; bir uzmana danışın.' });

  return {
    bmr: round(B), tdee: round(tdee), pal: round(pal, 2),
    calories: round(calories), protein: round(protein), carbs: round(carbs), fat: round(fat),
    dailyDelta: round(dailyDelta), weeklyRate: round(weeklyRate, 2), effectiveGoal: goal,
    etaDays, etaDate, suggestedDate, unsafe, warnings, pace: p.pace || 'date', bmi: round(curBmi, 1), daysLeft,
    requestedWeekly: requestedWeekly == null ? null : round(goal === 'ver' ? -requestedWeekly : requestedWeekly, 2),
    requiredCalories: round(requiredCalories), floorBound, floor, extraBurn: floorBound ? round(extraBurn) : 0, walkMin: floorBound ? round(walkMin) : 0,
    bmiCat: bmiCategory(curBmi), targetBmi: targetBmi ? round(targetBmi, 1) : null, targetBmiCat: targetBmi ? bmiCategory(targetBmi) : null,
  };
}

export function scaleNutrients(per100, grams) {
  const f = grams / 100;
  const out = {};
  for (const k of ['kcal', 'protein', 'carbs', 'fat', 'sugar', 'fiber', 'salt']) {
    out[k] = per100[k] == null || per100[k] === '' ? null : per100[k] * f;
  }
  return out;
}

export function sumEntries(entries) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0, sugar: 0, fiber: 0 };
  for (const e of entries) for (const k in t) t[k] += e.n?.[k] || 0;
  return t;
}

// ---------------------------------------------------------------- kilo yorumları
const fmt1 = v => (Math.round(v * 10) / 10).toLocaleString('tr-TR');

/** Son girilen kiloyu önceki kayıtlarla karşılaştırıp yorum üretir. weights: [{date, kg}] tarih sıralı */
export function weightInsights(weights, date, profile, plan) {
  const out = [];
  const list = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  const i = list.findIndex(w => w.date === date);
  if (i < 0) return out;
  const cur = list[i], prev = list[i - 1];
  if (!prev) { out.push({ level: 'info', text: 'İlk kilo kaydın alındı. Birkaç kayıttan sonra eğilimini göstereceğim.' }); return out; }
  const days = Math.max(1, daysBetween(prev.date, cur.date));
  const diff = cur.kg - prev.kg;
  const perDay = diff / days;
  const sign = diff > 0 ? '+' : '';
  if (Math.abs(diff) < 0.05) out.push({ level: 'info', text: `Önceki kayda göre değişim yok (${days} gün).` });
  else if (days <= 3 && (Math.abs(diff) >= 0.8 || Math.abs(perDay) >= 0.5)) {
    const kcal = Math.round(Math.abs(diff) * KCAL_PER_KG);
    if (diff > 0) out.push({ level: 'warn', text: `${days} günde ${sign}${fmt1(diff)} kg. Bu kadar kısa sürede bu kadar yağ almak için yaklaşık ${kcal.toLocaleString('tr-TR')} kcal fazladan yemek gerekirdi (1 kg yağ ≈ 7700 kcal). Artışın büyük kısmı büyük ihtimalle su/ödem: tuzlu veya karbonhidratı bol yemek, hormonal döngü, kabızlık, yoğun antrenman sonrası kas onarımı, az uyku veya az su içmek buna yol açabilir. Birkaç gün içinde genelde geri iner; tek güne değil haftalık ortalamaya bak.` });
    else out.push({ level: 'warn', text: `${days} günde ${fmt1(diff)} kg. Bu kadar hızlı düşüşün çoğu yağ değil su kaybıdır (az tuz/karbonhidrat, terleme, sıvı kaybı). Kalıcı olmayabilir; haftalık ortalamaya bak.` });
  } else if (days <= 3) {
    out.push({ level: 'info', text: `Önceki kayda göre ${sign}${fmt1(diff)} kg (${days} gün). Günlük ±0,5–1 kg dalgalanma normaldir.` });
  } else {
    const weekly = perDay * 7;
    out.push({ level: 'info', text: `${days} günde ${sign}${fmt1(diff)} kg (haftalık ~${weekly > 0 ? '+' : ''}${fmt1(weekly)} kg).` });
  }
  // Haftalık ortalama karşılaştırması (son 7 gün vs önceki 7 gün)
  const avgIn = (from, to) => { const xs = list.filter(w => w.date > from && w.date <= to).map(w => w.kg); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; };
  const a1 = avgIn(addDays(cur.date, -7), cur.date), a0 = avgIn(addDays(cur.date, -14), addDays(cur.date, -7));
  if (a1 != null && a0 != null) {
    const wk = a1 - a0;
    out.push({ level: 'info', text: `Haftalık ortalaman: ${fmt1(a1)} kg (önceki hafta ${fmt1(a0)} kg, ${wk > 0 ? '+' : ''}${fmt1(wk)} kg).` });
    if (wk < 0 && Math.abs(wk) > cur.kg * 0.012) out.push({ level: 'warn', text: 'Ortalama kaybın haftada vücut ağırlığının %1\'inden fazla. Sürekli böyle giderse kas kaybı ve yorgunluk riski artar; kalori hedefinin altına çok inmemeye dikkat et.' });
    if (plan && plan.effectiveGoal === 'ver' && wk > 0.3) out.push({ level: 'info', text: 'Bu hafta ortalaman yükselmiş. Tek bir hafta normal olabilir; kayıtlarının eksiksiz olup olmadığına ve hafta sonu öğünlerine göz at.' });
  }
  return out;
}

/** 7 günlük hareketli ortalama: [{date, kg, avg}] */
export function movingAverage(weights, window = 7) {
  const list = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  return list.map(w => {
    const xs = list.filter(x => x.date <= w.date && x.date > addDays(w.date, -window)).map(x => x.kg);
    return { ...w, avg: xs.reduce((a, b) => a + b, 0) / xs.length };
  });
}

export function defaultWaterGoal(weight) {
  return Math.max(1500, Math.min(4000, Math.round((weight * 33) / 250) * 250));
}
