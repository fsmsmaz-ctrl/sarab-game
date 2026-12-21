// أشجار وشجيرات إضافية: زيتون وسرو وبونسيانا مزهرة وشجيرات خضراء ومزهرة ويابسة.
// كل صنف مجسم واحد (جذع وأوراق معًا) بخامة واحدة، بنسختين: مفصّلة قرب الكاميرا وخفيفة بعيدًا.
import { seeThrough } from './seethrough.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../util/noise.js';
import { regionMasks, coastDist, BEACH_W } from './worldgen.js';
import { cornicheAt, offsetPoint, atStair } from './corniche.js';

// أوراق رمادية فاتحة تُلوَّن بألوان الرؤوس؛ ومربع أبيض معتم في الزاوية يستعمله الخشب
function leafSheet() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'), r = mulberry32(31);
  for (let i = 0; i < 430; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 116, px = 128 + Math.cos(a) * d, py = 128 + Math.sin(a) * d;
    const v = 170 + r() * 80 + (128 - py) * 0.25 | 0;
    x.fillStyle = `rgb(${v},${v},${v})`;
    x.save(); x.translate(px, py); x.rotate(r() * 6.28); x.beginPath(); x.ellipse(0, 0, 8 + r() * 4, 3.6 + r() * 2, 0, 0, 7); x.fill(); x.restore();
  }
  x.fillStyle = '#fff'; x.fillRect(0, 0, 14, 14); x.fillRect(0, 242, 14, 14);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

const paint = (g, col, jitter, r) => {
  const n = g.attributes.position.count, a = new Float32Array(n * 3), k = 1 + (r() - 0.5) * jitter;
  for (let i = 0; i < n; i++) a.set([col[0] * k, col[1] * k, col[2] * k], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
};

// غصن أو جذع: أسطوانة من نقطة إلى أخرى
function limb(a, b, r0, r1, sides = 6) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, L, sides, 1, true);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.02, 0.98);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return g;
}

// بطاقات أوراق موزعة داخل كتلة بيضوية؛ الأعمدة تشير إلى خارج الكتلة فتبدو الإضاءة ناعمة ومجسّمة
function clump(parts, r, [cx, cy, cz], [rx, ry, rz], count, size, col, jitter = 0.35) {
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2, u = r() * 2 - 1, d = 0.45 + 0.55 * Math.sqrt(r()), s = Math.sqrt(1 - u * u);
    const ox = Math.cos(a) * s * d, oy = u * d, oz = Math.sin(a) * s * d, w = size * (0.75 + r() * 0.5);
    const g = new THREE.PlaneGeometry(w, w);
    g.rotateX((r() - 0.5) * 1.6); g.rotateY(r() * Math.PI * 2); g.rotateZ((r() - 0.5) * 1.2);
    g.translate(cx + ox * rx, cy + oy * ry, cz + oz * rz);
    const n = g.attributes.normal, l = Math.hypot(ox, oy + 0.45, oz) || 1;
    for (let k = 0; k < n.count; k++) n.setXYZ(k, ox / l, (oy + 0.45) / l, oz / l);
    // الأسفل والداخل أغمق (ظل ذاتي)
    const shade = 0.72 + 0.28 * Math.max(0, oy * 0.7 + d * 0.5);
    parts.push(paint(g, [col[0] * shade, col[1] * shade, col[2] * shade], jitter, r));
  }
}

const BARK = [0.16, 0.1, 0.055];

// far = نسخة خفيفة: ربع البطاقات بحجم أكبر
function species(far) {
  const k = far ? 0.24 : 1, big = far ? 1.75 : 1, sides = far ? 4 : 6;
  const make = (seed, build) => {
    const r = mulberry32(seed), parts = [];
    const wood = (a, b, r0, r1) => parts.push(paint(limb(a, b, r0, r1, sides), BARK, 0.15, r));
    const leaves = (c, rad, n, size, col, j) => clump(parts, r, c, rad, Math.max(3, Math.round(n * k)), size * big, col, j);
    build(wood, leaves, r);
    return mergeGeometries(parts);
  };
  return {
    olive: make(101, (wood, leaves) => {
      wood([0, -0.2, 0], [0.18, 1.2, 0.05], 0.26, 0.2); wood([0.18, 1.2, 0.05], [-0.5, 2.5, 0.2], 0.16, 0.08); wood([0.18, 1.2, 0.05], [0.8, 2.6, -0.3], 0.15, 0.07); wood([0.18, 1.2, 0.05], [0.1, 2.9, 0.6], 0.1, 0.05);
      for (const c of [[-0.7, 3.0, 0.2], [0.9, 3.1, -0.4], [0.15, 3.6, 0.2], [0.1, 2.9, 0.9]]) leaves(c, [1.15, 0.85, 1.15], 34, 0.75, [0.2, 0.27, 0.15]);
    }),
    cypress: make(102, (wood, leaves) => {
      wood([0, -0.2, 0], [0, 6.5, 0], 0.2, 0.05);
      for (let i = 0; i < 8; i++) { const t = i / 7, rad = 1.05 * Math.sin(Math.PI * (0.18 + t * 0.74)) * (1 - t * 0.35); leaves([0, 1.1 + t * 6.6, 0], [rad, 0.75, rad], 24, 0.62, [0.06, 0.17, 0.08], 0.3); }
    }),
    flame: make(103, (wood, leaves, r) => {
      wood([0, -0.2, 0], [0.1, 2.2, 0], 0.3, 0.2);
      const tips = [[-2.1, 4.0, 0.4], [2.2, 4.1, -0.2], [0.2, 4.3, 2.0], [-0.3, 4.2, -2.1], [0.1, 4.9, 0]];
      for (const t of tips) { wood([0.1, 2.2, 0], t, 0.15, 0.05); leaves(t, [1.8, 0.65, 1.8], 30, 0.95, [0.13, 0.3, 0.07]); leaves([t[0], t[1] + 0.45, t[2]], [1.5, 0.35, 1.5], 13, 0.75, [0.75, 0.07, 0.015], 0.4); }
    }),
    bush: make(104, (wood, leaves) => { leaves([0, 0.42, 0], [0.85, 0.52, 0.85], 36, 0.55, [0.14, 0.27, 0.075]); leaves([0.45, 0.3, 0.3], [0.5, 0.35, 0.5], 12, 0.4, [0.2, 0.34, 0.08]); }),
    rose: make(105, (wood, leaves) => { leaves([0, 0.42, 0], [0.85, 0.52, 0.85], 28, 0.55, [0.11, 0.24, 0.07]); leaves([0, 0.62, 0], [0.8, 0.4, 0.8], 15, 0.34, [0.72, 0.045, 0.24], 0.45); }),
    dry: make(106, (wood, leaves, r) => {
      for (let i = 0; i < (far ? 3 : 7); i++) { const a = r() * 6.28; wood([0, -0.05, 0], [Math.cos(a) * 0.5, 0.35 + r() * 0.35, Math.sin(a) * 0.5], 0.035, 0.012); }
      leaves([0, 0.45, 0], [0.75, 0.4, 0.75], 24, 0.45, [0.34, 0.27, 0.12], 0.45);
    }),
  };
}

// يوزّع الأصناف على العالم. gap = البعد عن حافة أقرب طريق، village = ساحة قرية، corniche = خط الممشى
export function scatterFlora({ net, heightAt, gap, village, corniche, shrubs }) {
  const R = mulberry32(8675);
  const out = { olive: [], cypress: [], flame: [], bush: [], rose: [], dry: [] };
  const add = (k, x, z, s, y) => out[k].push({ x, z, y: y ?? heightAt(x, z), s, rot: R() * 6.28 });
  const slope = (x, z) => Math.hypot(heightAt(x + 2, z) - heightAt(x - 2, z), heightAt(x, z + 2) - heightAt(x, z - 2)) / 4;
  const free = (x, z, g) => Math.abs(x) < 1950 && Math.abs(z) < 1950 && coastDist(x, z) > BEACH_W + 14 && gap(x, z) > g && !village(x, z, 3) && slope(x, z) < 0.65 && heightAt(x, z) > 2.5;

  // الشجيرات البرية القديمة: يابسة في الصحراء والجبل، وخضراء في الأراضي المعشبة
  for (const s of shrubs) { const m = regionMasks(s.x, s.z); if (gap(s.x, s.z) > 1.5) add(m.desert > 0.45 || m.mountain > 0.4 ? 'dry' : 'bush', s.x, s.z, s.s * 1.05, s.y); }

  // بساتين وأحراج في الأراضي الخضراء، وسرو على سفوح الجبال
  for (let n = 0; n < 1500; n++) {
    const cx = (R() - 0.5) * 3800, cz = (R() - 0.5) * 3800, m = regionMasks(cx, cz);
    if (m.city > 0.02 || m.desert > 0.4) continue;
    const kind = m.mountain > 0.35 ? 'cypress' : R() < 0.68 ? 'olive' : 'cypress';
    const count = 2 + (R() * 6 | 0);
    for (let i = 0; i < count; i++) {
      const x = cx + (R() - 0.5) * 34, z = cz + (R() - 0.5) * 34;
      if (!free(x, z, 4)) continue;
      add(kind, x, z, 0.75 + R() * 0.55);
      if (R() < 0.7) { const bx = x + (R() - 0.5) * 6, bz = z + (R() - 0.5) * 6; if (free(bx, bz, 1.6)) add('bush', bx, bz, 0.55 + R() * 0.8); }
    }
  }
  // شجيرات متفرقة تكسر فراغ السهول
  for (let n = 0; n < 3200; n++) {
    const x = (R() - 0.5) * 3800, z = (R() - 0.5) * 3800, m = regionMasks(x, z);
    if (m.city > 0.02 || m.desert > 0.45 || m.mountain > 0.5 || !free(x, z, 2)) continue;
    add(R() < 0.1 ? 'rose' : 'bush', x, z, 0.5 + R() * 0.9);
  }
  // شجيرات على أكتاف الطرق في المناطق الخضراء
  for (const e of net.edges) {
    if (e.type === 'street') continue;
    const P = e.pts; let acc = 0;
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i], L = Math.hypot(b.x - a.x, b.z - a.z) || 1; acc += L;
      if (acc < 11) continue; acc = 0;
      const side = R() < 0.5 ? 1 : -1, off = e.hw + 4 + R() * 7, x = b.x - (b.z - a.z) / L * off * side, z = b.z + (b.x - a.x) / L * off * side;
      const m = regionMasks(x, z);
      if (m.city > 0.05 || !free(x, z, 2.6)) continue;
      add(m.desert > 0.45 ? 'dry' : R() < 0.18 ? 'rose' : 'bush', x, z, 0.6 + R() * 0.7);
    }
  }
  // الكورنيش من جهة المدينة: صف بونسيانا مزهرة بينها سياج شجيرات
  if (corniche) {
    const P = corniche.pts, z0 = P[0].z + 4, z1 = P[P.length - 1].z - 4;
    for (let z = z0, k = 0; z < z1; z += 5, k++) {
      const c = cornicheAt(corniche, z); if (!c) continue;
      const tree = k % 5 === 0, p = offsetPoint(c, -(corniche.hw + (tree ? 5.2 : 3.2)));
      if (gap(p.x, p.z) < (tree ? 4 : 2.2)) continue;
      if (tree) add('flame', p.x, p.z, 0.85 + R() * 0.3);
      else add(k % 5 === 2 || k % 5 === 3 ? 'rose' : 'bush', p.x, p.z, 0.9 + R() * 0.35);
    }
  }
  return out;
}

// أحواض الزهور على الممشى: صندوق حجري تعلوه شجيرتان مزهرتان
export function planterGeometry() {
  return new THREE.BoxGeometry(1.1, 0.5, 3).translate(0, 0.22, 0);
}
export function planterFlowers(list, out) {
  for (const p of list) for (const o of [-0.75, 0.75]) {
    const x = p.x + Math.sin(p.rot) * o, z = p.z + Math.cos(p.rot) * o;
    out.rose.push({ x, z, y: p.y + 0.35, s: 0.62, rot: p.x + o * 3, planter: true });
  }
}

const REACH = { olive: 850, cypress: 950, flame: 800, bush: 380, rose: 380, dry: 420 };
const SOLID = { olive: 0.28, cypress: 0.35, flame: 0.34 };

export function buildFlora(lists, cells, placeInstanced) {
  const mat = new THREE.MeshStandardMaterial({ map: leafSheet(), vertexColors: true, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.85 });
  seeThrough(mat); // لا يحجب الورق اللاعب عن الكاميرا
  const nearG = species(false), farG = species(true), meshes = [], colliders = [];
  for (const [kind, list] of Object.entries(lists)) {
    const tree = !!SOLID[kind];
    if (SOLID[kind]) for (const it of list) colliders.push({ x: it.x, z: it.z, r: SOLID[kind] * it.s, s: it.s });
    for (const c of cells(list, 180)) {
      const cx = c.reduce((a, it) => a + it.x, 0) / c.length, cz = c.reduce((a, it) => a + it.z, 0) / c.length;
      const f = (it, p, e, s) => { p.set(it.x, it.y - 0.04, it.z); e.set(0, it.rot, 0); s.setScalar(it.s); };
      for (const isNear of [true, false]) {
        const m = placeInstanced((isNear ? nearG : farG)[kind], mat, c, f, tree && isNear);
        if (!m) continue;
        m.userData.lod = { near: isNear, x: cx, z: cz }; m.userData.maxDist = REACH[kind];
        meshes.push(m);
      }
    }
  }
  return { meshes, colliders };
}
