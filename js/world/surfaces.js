// أسطح العالم: ما تحت العجلة أو القدم يحدد التماسك ومقاومة الدوران والغوص وسرعة المشي والصوت
import { regionMasks, coastDist, BEACH_W, OASIS, oasisRadius } from './worldgen.js';

// mu تماسك الإطار، rr مقاومة الدوران (نسبة من الوزن)، soft قابلية الغرز، walk سرعة المشي، jump قوة القفز
const T = (name, label, mu, rr, soft, walk, jump, step) => Object.freeze({ name, label, mu, rr, soft, walk, jump, step });
export const SURFACES = {
  asphalt: T('asphalt', 'أسفلت', 1, 0, 0, 1, 1, 'concrete'),
  paved: T('paved', 'رصيف', 0.96, 0, 0, 1, 1, 'concrete'),
  rock: T('rock', 'صخور', 0.82, 0.03, 0, 0.9, 0.97, 'concrete'),
  grass: T('grass', 'عشب', 0.78, 0.045, 0.05, 0.95, 0.97, 'grass'),
  dirt: T('dirt', 'تربة', 0.74, 0.04, 0.1, 0.94, 0.97, 'sand'),
  sand: T('sand', 'رمال ناعمة', 0.6, 0.13, 1, 0.7, 0.84, 'sand'),
  beach: T('beach', 'رمل الشاطئ', 0.62, 0.11, 0.75, 0.76, 0.86, 'sand'),
  wetsand: T('wetsand', 'رمل رطب', 0.8, 0.05, 0.12, 0.9, 0.95, 'sand'),
  water: T('water', 'ماء', 0.55, 0.06, 0.2, 0.9, 0.72, 'water'),
};

export function createSurfaces({ heightAt, isPaved, isAsphalt, oasisLevel }) {
  // عمق الماء: البحر عند الصفر، وبحيرة الواحة بمنسوبها
  const depth = (x, z) => {
    const h = heightAt(x, z);
    const ox = x - OASIS.x, oz = z - OASIS.z;
    if (Math.abs(ox) < 24 && Math.abs(oz) < 24 && Math.hypot(ox, oz) < oasisRadius(Math.atan2(oz, ox)) + 3.5) return Math.max(0, oasisLevel - h);
    return h < 0 ? -h : 0;
  };
  const at = (x, z) => {
    if (isAsphalt(x, z)) return SURFACES.asphalt;
    if (isPaved(x, z)) return SURFACES.paved;
    if (depth(x, z) > 0.04) return SURFACES.water;
    const h = heightAt(x, z), ox = x - OASIS.x, oz = z - OASIS.z;
    if (Math.abs(ox) < 40 && Math.abs(oz) < 40) {
      const d = Math.hypot(ox, oz) - oasisRadius(Math.atan2(oz, ox));
      if (d < 3) return SURFACES.wetsand;
      if (d < 13) return SURFACES.grass;
    }
    const m = regionMasks(x, z);
    if (h < 4.5 && coastDist(x, z) < BEACH_W + 4) return h < 0.7 ? SURFACES.wetsand : SURFACES.beach;
    if (m.desert > 0.5) return SURFACES.sand;
    if (m.city > 0.6) return SURFACES.grass;
    if (m.mountain > 0.55 && h > 60) return SURFACES.rock;
    return m.south > 0.3 ? SURFACES.grass : SURFACES.dirt;
  };
  // الرمل ليس متساويًا: بقع أطرى من غيرها (من ٠٫٧ إلى ١٫٣)
  const patch = (x, z) => 1 + 0.3 * Math.sin(x * 0.19 + 1.7 * Math.sin(z * 0.07)) * Math.sin(z * 0.23 + 1.3 * Math.sin(x * 0.05));
  return { at, depth, patch };
}
