// حاكم الأداء: يقيس معدل الإطارات أثناء اللعب، وعند الهبوط يخفّف الأثقل أولًا (تنعيم إضافي ← إظلام محيطي ← دقة
// ← مسافات ← توهج)، وعند الاستقرار يعيد الجودة تدريجيًا. لا يتأرجح: محاولة صعود فاشلة توقف المحاولات مدة طويلة.
const LEVELS = [
  { ao: true,  smaa: true,  bloom: true,  pr: 1,    far: 1,    half: false },
  { ao: true,  smaa: false, bloom: true,  pr: 0.9,  far: 1,    half: false },
  { ao: false, smaa: false, bloom: true,  pr: 0.92, far: 0.85, half: true },
  { ao: false, smaa: false, bloom: true,  pr: 0.85, far: 0.72, half: true },
  { ao: false, smaa: false, bloom: true,  pr: 0.76, far: 0.6,  half: true },
  { ao: false, smaa: false, bloom: false, pr: 0.62, far: 0.52, half: true },
  { ao: false, smaa: false, bloom: false, pr: 0.58, far: 0.42, half: true },
  { ao: false, smaa: false, bloom: false, pr: 0.52, far: 0.34, half: true },
];
const PIN_PR = [1, 1, 0.85, 0.67, 0.67, 0.6, 0.55, 0.5]; // دقة Full HD المثبّتة تنزل بحسب المستوى
import { isIOS } from './controls.js';
import { FOG } from './world/fogfar.js';
const KEY = 'sarab.perf3';

export function createGovernor({ pinPr, fixedLevel = null, renderer, quality, prCap, resize, ao, bloom, smaa, nature, grass, shops }) {
  const baseDist = nature.cull.map(k => k.o.userData.maxDist), baseNear = nature.nearLod || 230, baseLeaf = Math.sqrt(shops.leafR2 || 100 * 100);
  let level = 0, acc = 0, n = 0, settle = 1, good = 0, wait = 0, rose = 0, tick = 0, floorL = LEVELS.length - 1, before = 0;
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.q === quality) level = Math.max(0, Math.min(LEVELS.length - 1, s.level - 1)); } catch (_) { /* ignore */ }
  const api = {
    far: 1,
    get level() { return level; },
    set(l) {
      level = Math.max(0, Math.min(LEVELS.length - 1, l));
      const L = LEVELS[level];
      if (ao) ao.occlude = L.ao;
      if (smaa) smaa.enabled = L.smaa;
      if (bloom) bloom.enabled = L.bloom;
      api.far = L.far; FOG.k = isIOS ? Math.min(1, L.far / 0.85 + 0.2) : 1; // الآيفون: مسافة المباني والأشجار تقصر مع المستوى
      nature.cull.forEach((k, i) => { k.o.userData.maxDist = baseDist[i] * L.far; });
      nature.nearLod = baseNear * L.far;
      shops.leafR2 = (baseLeaf * L.far) ** 2;
      grass.setThin(L.far * L.far);
      renderer.shadowMap.autoUpdate = !L.half; renderer.shadowMap.needsUpdate = true;
      const cap = prCap(), pr = pinPr ? cap * (fixedLevel !== null ? 1 : PIN_PR[level]) : Math.max(Math.min(isIOS ? 1 : 0.6, cap), cap * L.pr); // Full HD تبقى ما دام الأداء جيدًا؛ إن هبط عن ٨٢٪ من الهدف تنزل تدريجيًا حتى ٧٢٠
      if (Math.abs(pr - renderer.getPixelRatio()) > 0.01) resize(pr);
      try { localStorage.setItem(KEY, JSON.stringify({ q: quality, level })); } catch (_) { /* ignore */ }
    },
    // كل إطار: في المستويات الأخف تُعاد الظلال كل إطارين
    frame() { if (!renderer.shadowMap.autoUpdate && (tick++ & 1) === 0) renderer.shadowMap.needsUpdate = true; },
    sample(raw, hz) {
      if (fixedLevel !== null) return; // وضع ثابت لكل جودة: لا يتغير أثناء اللعب
      if (raw <= 0 || raw > 0.4) return; // تبويب مخفي أو تعليقة عابرة
      acc += raw; n++; wait = Math.max(0, wait - raw); rose = Math.max(0, rose - raw);
      if (acc < 2) return;
      const fps = n / acc, target = Math.min(hz, isIOS ? 60 : 45); acc = 0; n = 0;
      if (settle > 0) { settle--; return; } // أول نافذة بعد أي تغيير لا تُحسب
      // جهاز عائقه الأشكال لا البكسلات: إن لم يرفع آخر تخفيف للدقة معدلَ الإطارات فلا داعي لصورة أنعم بلا فائدة
      if (before && level >= 4 && fps < before * 1.05) { floorL = level - 1; before = 0; settle = 1; api.set(floorL); return; }
      before = 0;
      if (fps < target * 0.82 && level < floorL) {
        if (rose > 0) wait = 120; // الصعود الأخير لم يصمد
        good = 0; settle = 1; before = fps; api.set(Math.min(floorL, level + (fps < target * 0.5 ? 2 : 1)));
      } else if (fps > target * 0.94) {
        if (++good >= 5 && level > 0 && wait <= 0) { good = 0; settle = 1; rose = 12; api.set(level - 1); }
      } else good = 0;
    },
  };
  if (fixedLevel !== null) level = fixedLevel; else if (isIOS && level < 2) level = 2; // الآيفون: نبدأ بدقة أخف قليلًا بدل المرور بإطارات منخفضة أول ثوانٍ
  api.set(level);
  return api;
}
