// خامة رمال الجزيرة العربية مولَّدة بالشيفرة: تموّجات الرياح وحبيبات الرمل ولونه الذهبي المحمرّ.
// تُكتب فوق طبقة الصحراء في مصفوفة خامات الأرض (اللون + خشونة في قناة ألفا، وخريطة النتوء).

// ضجيج قيمي يتكرر بلا فواصل
function tileNoise(cells, seed) {
  const v = new Float32Array(cells * cells);
  for (let i = 0; i < v.length; i++) { let h = Math.imul(i + 1, 374761393) ^ Math.imul(seed + 7, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); v[i] = ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  return (u, w) => {
    const x = u * cells, y = w * cells, ix = Math.floor(x), iy = Math.floor(y), tx = x - ix, ty = y - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty), m = a => ((a % cells) + cells) % cells;
    const a = v[m(iy) * cells + m(ix)], b = v[m(iy) * cells + m(ix + 1)], c = v[m(iy + 1) * cells + m(ix)], d = v[m(iy + 1) * cells + m(ix + 1)];
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
  };
}

export function paintSand(arrays, layer) {
  const size = arrays.alb.image.width, off = layer * size * size * 4, alb = arrays.alb.image.data, nrm = arrays.nrm.image.data;
  const w1 = tileNoise(5, 1), w2 = tileNoise(13, 2), pick = tileNoise(9, 3), amp = tileNoise(17, 4), clump = tileNoise(96, 6);
  const H = new Float32Array(size * size), TAU = Math.PI * 2;
  const ripple = p => { const s = 0.5 + 0.5 * Math.sin(p + 0.55 * Math.sin(p)); return Math.pow(s, 1.35); };
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const u = i / size, v = j / size;
    const warp = (w1(u, v) - 0.5) * 9 + (w2(u, v) - 0.5) * 2.6;
    // حقلا تموّج بترددين يتبادلان فتتفرّع الخطوط وتلتحم كما في الرمل الحقيقي
    const a = ripple(TAU * (30 * u + 2 * v) + warp), b = ripple(TAU * (27 * u - 3 * v) + warp * 1.15 + 1.7);
    const t = Math.min(1, Math.max(0, (pick(u, v) - 0.42) * 6));
    H[j * size + i] = (a + (b - a) * t) * (0.7 + 0.35 * amp(u, v));
  }
  let seed = 99;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  const k = size / 1024 * 3.1; // شدة الميل مستقلة عن دقة الخامة
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const p = j * size + i, o = off + p * 4, h = H[p], u = i / size, v = j / size;
    const g = rnd(), speck = g > 0.985 ? -34 : g < 0.012 ? 30 : (g - 0.5) * 20;
    const tn = (clump(u, v) - 0.5) * 10;
    const c = Math.min(1, h); // القمم أفتح، والبطون أغمق وأشد حمرة
    // لا تباين أوسع من ذلك داخل الخامة: التباين الكبير تضيفه المظلِّلة في العالم فلا يتكرر
    alb[o] = 197 + 22 * c + speck + tn;
    alb[o + 1] = 128 + 24 * c + speck * 0.8 + tn * 0.8;
    alb[o + 2] = 76 + 21 * c + speck * 0.55 + tn * 0.5;
    alb[o + 3] = 238;
    const dx = (H[j * size + (i + 1) % size] - H[j * size + (i + size - 1) % size]) * k + (rnd() - 0.5) * 0.28;
    const dy = (H[((j + 1) % size) * size + i] - H[((j + size - 1) % size) * size + i]) * k + (rnd() - 0.5) * 0.28;
    const l = Math.hypot(dx, dy, 1);
    nrm[o] = 127.5 - 127.5 * dx / l; nrm[o + 1] = 127.5 - 127.5 * dy / l; nrm[o + 2] = 127.5 + 127.5 / l; nrm[o + 3] = 255;
  }
  arrays.alb.needsUpdate = true; arrays.nrm.needsUpdate = true;
}
