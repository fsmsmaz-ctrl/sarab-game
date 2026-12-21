// عراقيب التطعيس: طعوس عالية بحافة حادة، وجه صاعد متدرج تهبّ عليه الريح ووجه منهال شديد.
// تُرفع فوق أرض الصحراء بعيدًا عن الطرق والقرى والواحة والساحل.
import * as THREE from 'three';
import { Simplex2, mulberry32, fbm, lerp, clamp, smoothstep } from '../util/noise.js';
import { HALF, RES, N, OASIS, regionMasks, coastDist } from './worldgen.js';

export const WIND = 0.55; // اتجاه الريح (راديان): خطوط العراقيب وتموجات الرمل عمودية عليه
const rng = mulberry32(19381);
const nA = new Simplex2(rng), nB = new Simplex2(rng);
const SPACING = 265; // المسافة بين عرقوبين

// The crest line for the terrain shader: (cos, sin) of the phase across each dune, zero phase exactly on the crest, and
// the field's strength. Both interpolate smoothly on the 4 m grid, so the shader can draw one clean knife edge.
export const CREST = { map: { value: null }, spacing: SPACING };
let phaseAt = 0; // phase of the last duneShape()

// ارتفاع العرقوب فوق السهل عند نقطة
function duneShape(x, z) {
  const ca = Math.cos(WIND), sa = Math.sin(WIND), u = x * ca + z * sa, v = -x * sa + z * ca;
  const warp = fbm(nA, v * 0.0027, u * 0.0007, 2) * 80 + Math.sin(v * 0.013) * 9; // تعرّج خط الحافة
  const s = (u + warp) / SPACING, k = Math.floor(s);
  // قمم وسروج على امتداد الحافة، وعراقيب أعلى من أخرى
  const h = clamp(39 + fbm(nB, v * 0.0034 + k * 7.3, k * 3.1, 2) * 22 + fbm(nB, x * 0.0011, z * 0.0011, 2) * 10, 21, 55);
  // وجه صاعد يبدأ لينًا ويشتد نحو القمة، فيلتقي بالوجه المنهال المستقيم على حافة حادة كالسكين.
  // طول الوجه المنهال يتبع الارتفاع فيبقى ميله ثابتًا (زاوية استقرار الرمل) ووجهه أملس
  // قدم الوجه المنهال مقعّرة تلين نحو السهل (لا زاوية حادة تعلق فيها السيارة)
  const stoss = 1 - 1.18 * h / (0.6 * SPACING);
  const lee = t => t < 0.7 ? 1 - 1.176 * t : 1.96 * (1 - t) * (1 - t);
  const face = q => { const f = q - Math.floor(q); return f < stoss ? Math.pow(f / stoss, 1.72) : lee((f - stoss) / (1 - stoss)); };
  const q = s - Math.floor(s);
  phaseAt = (q - stoss) * Math.PI * 2;
  const e = 1.1 / SPACING, y = (face(s - e) + 2 * face(s) + face(s + e)) / 4; // الحافة لا تتدرج على شبكة الأرض
  return y * h + fbm(nA, x * 0.006, z * 0.006, 2) * 0.35;
}

// يرفع العراقيب في مصفوفة الارتفاع، ويعيد دالة تعطي قوة الحقل (٠..١) عند أي نقطة
export function raiseDunes(height, roadNodes, sites = []) {
  // بُعد كل عقدة عن أقرب طريق (مسحتان متعاكستان)
  const dist = new Float32Array(N * N).fill(1e9), D = RES * Math.SQRT2;
  for (let c = 0; c < N * N; c++) if (roadNodes[c]) dist[c] = 0;
  const near = (c, o, k) => { const v = dist[o] + k; if (v < dist[c]) dist[c] = v; };
  for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const c = j * N + i; near(c, c - 1, RES); near(c, c - N, RES); near(c, c - N - 1, D); near(c, c - N + 1, D); }
  for (let j = N - 2; j > 0; j--) for (let i = N - 2; i > 0; i--) { const c = j * N + i; near(c, c + 1, RES); near(c, c + N, RES); near(c, c + N + 1, D); near(c, c + N - 1, D); }

  const field = new Float32Array(N * N);
  const crest = new Uint16Array(N * N * 4), half = THREE.DataUtils.toHalfFloat;
  for (let c = 0; c < N * N; c++) crest[c * 4] = half(-1); // far from any crest
  for (let j = 0; j < N; j++) {
    const z = -HALF + j * RES;
    for (let i = 0; i < N; i++) {
      const x = -HALF + i * RES, c = j * N + i;
      if (x < 600 || dist[c] < 70) continue;
      const m = regionMasks(x, z);
      let w = smoothstep(0.7, 1, m.desert) * (1 - m.city);
      if (w <= 0) continue;
      w *= smoothstep(70, 175, dist[c]) * smoothstep(190, 330, coastDist(x, z)) * smoothstep(75, 170, Math.hypot(x - OASIS.x, z - OASIS.z));
      for (const s of sites) w *= smoothstep(105, 200, Math.hypot(x - s.x, z - s.z));
      if (w <= 0) continue;
      const base = 10 + fbm(nA, x * 0.0013 + 9.1, z * 0.0013, 2) * 3.5;
      height[c] = lerp(height[c], base + duneShape(x, z), w);
      field[c] = w;
      crest[c * 4] = half(Math.cos(phaseAt)); crest[c * 4 + 1] = half(Math.sin(phaseAt)); crest[c * 4 + 2] = half(w);
    }
  }
  // زاوية استقرار الرمل: لا ينهال وجه بأكثر من نحو ٣٦° (يُخفَّض الزائد فقط، داخل الحقل وحده)
  const S = RES * 0.74, SD = S * Math.SQRT2;
  const low = (c, o, k) => { const v = height[o] + k; if (field[c] > 0 && height[c] > v) height[c] = v; };
  for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const c = j * N + i; low(c, c - 1, S); low(c, c - N, S); low(c, c - N - 1, SD); low(c, c - N + 1, SD); }
  for (let j = N - 2; j > 0; j--) for (let i = N - 2; i > 0; i--) { const c = j * N + i; low(c, c + 1, S); low(c, c + N, S); low(c, c + N + 1, SD); low(c, c + N - 1, SD); }

  const tex = new THREE.DataTexture(crest, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  CREST.map.value = tex;

  return (x, z) => {
    const i = Math.round((x + HALF) / RES), j = Math.round((z + HALF) / RES);
    return i < 0 || j < 0 || i >= N || j >= N ? 0 : field[j * N + i];
  };
}
