// بيوت القرى المجوّفة: يدخلها اللاعب ويتجول فيها (مجلس وغرفة نوم ومطبخ). الإطار المحلي: u على امتداد الواجهة،
// v نحو داخل البيت، y فوق أرضية البيت. الأبواب من حزمة Building Kit لصاحبها Kenney (رخصة CC0) وتنفتح عند الاقتراب.
import { NIGHT, addNightGlow } from './nightwin.js';
import * as THREE from 'three';
import { DOOR } from './kenneydoor.js';
import { loadFurniture, placeFurniture } from './furniture.js';
import { LOW_DETAIL } from '../controls.js';

const OMANI_WALLS = [[0.97, 0.94, 0.86], [0.93, 0.86, 0.72], [0.96, 0.96, 0.93], [0.89, 0.79, 0.63], [0.94, 0.89, 0.78]]; // ألوان جدران البيوت: أبيض وكريمي ورملي
const T = 0.25;                           // سماكة الجدار
const DW = 1.3, DH = 2.45;                // فتحة الباب
const SIGN_Y0 = 2.5, SIGN_Y1 = 2.86;      // لافتة المحل: أسفل شرفات الطابق الأعلى
const signHalf = cc => Math.min(1.1, cc - 0.3);

function plaster() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'); x.fillStyle = '#e9e9e9'; x.fillRect(0, 0, 256, 256);
  let s = 77; const R = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 2600; i++) { const g = 222 + Math.floor(R() * 34); x.fillStyle = `rgba(${g},${g},${g},0.4)`; x.beginPath(); x.arc(R() * 256, R() * 256, 1 + R() * 5, 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// لون خطي جاهز (لا يُربَّع)، لتفتيح الخامات الحقيقية
const lin = (r, g = r, b = r) => Object.assign([r, g, b], { lin: true });

// خامات الصور الحقيقية الموجودة في اللعبة، والهاتف يأخذ النسخة المصغّرة
function photo(name, srgb) {
  const small = globalThis.matchMedia?.('(pointer: coarse)').matches;
  const t = new THREE.TextureLoader().load(`assets/textures/${small ? 'm/' : ''}${name}.jpg`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = small ? 8 : 16; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function canvasTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t;
}
// بلاط بنجمة ثمانية وفواصل واضحة
const tileTexture = () => canvasTex(512, (x, S) => {
  const n = 4, t = S / n; let s = 5; const R = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  x.fillStyle = '#8d877c'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const g = 214 + Math.floor(R() * 30), cx = i * t + t / 2, cy = j * t + t / 2;
    x.fillStyle = `rgb(${g},${g - 4},${g - 12})`; x.fillRect(i * t + 3, j * t + 3, t - 6, t - 6);
    x.fillStyle = 'rgba(120,96,70,0.55)';
    for (const a of [0, Math.PI / 4]) { x.save(); x.translate(cx, cy); x.rotate(a); x.fillRect(-t * 0.2, -t * 0.2, t * 0.4, t * 0.4); x.restore(); }
    x.fillStyle = `rgb(${g},${g - 4},${g - 12})`; x.beginPath(); x.arc(cx, cy, t * 0.1, 0, 7); x.fill();
    for (let k = 0; k < 60; k++) { x.fillStyle = `rgba(90,80,65,${R() * 0.18})`; x.fillRect(i * t + R() * t, j * t + R() * t, 2, 2); }
  }
});
// نسيج السدو: أشرطة ومثلثات، رمادي يأخذ لون الفرش
const sadu = () => canvasTex(512, (x, S) => {
  x.fillStyle = '#d8d8d8'; x.fillRect(0, 0, S, S);
  const band = (y, h, col) => { x.fillStyle = col; x.fillRect(0, y, S, h); };
  for (let y = 0; y < S; y += 128) {
    band(y, 10, '#3a3a3a'); band(y + 14, 4, '#ffffff'); band(y + 54, 4, '#ffffff'); band(y + 62, 10, '#3a3a3a');
    for (let u = 0; u < S; u += 32) { x.fillStyle = '#f6f6f6'; x.beginPath(); x.moveTo(u, y + 52); x.lineTo(u + 16, y + 20); x.lineTo(u + 32, y + 52); x.fill(); x.fillStyle = '#505050'; x.beginPath(); x.moveTo(u + 8, y + 52); x.lineTo(u + 16, y + 36); x.lineTo(u + 24, y + 52); x.fill(); }
    for (let u = 0; u < S; u += 16) { x.fillStyle = (u / 16) % 2 ? '#2e2e2e' : '#f0f0f0'; x.fillRect(u, y + 84, 16, 14); x.fillStyle = (u / 16) % 2 ? '#f0f0f0' : '#2e2e2e'; x.fillRect(u, y + 98, 16, 14); }
  }
  for (let i = 0; i < S; i += 3) { x.fillStyle = 'rgba(0,0,0,0.10)'; x.fillRect(i, 0, 1, S); x.fillRect(0, i, S, 1); }
});

class Acc {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; }
  quad(P, n, col) {
    const i = this.pos.length / 3;
    const rgb = col.lin || col[0] > 1 ? col : col.map(c => c ** 2); // الألوان مكتوبة بفضاء الشاشة
    for (const p of P) {
      this.pos.push(...p); this.nor.push(...n); this.col.push(...rgb);
      this.uv.push((Math.abs(n[0]) > 0.5 ? p[2] : p[0]) / 2.5, (Math.abs(n[1]) > 0.5 ? p[2] : p[1]) / 2.5);
    }
    const [a, b, c] = P, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    if ((uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] >= 0) this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    else this.idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }
  box(x0, y0, z0, x1, y1, z1, col) {
    // كل صندوق يكبر أجزاء من المليمتر بمقدار مختلف: الأوجه المتطابقة كانت تتنازع الظهور وتومض
    const e = (this.n = ((this.n || 0) + 7) % 17 + 1) * 0.0004; x0 -= e; y0 -= e; z0 -= e; x1 += e; y1 += e; z1 += e;
    this.quad([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [1, 0, 0], col);
    this.quad([[x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1]], [-1, 0, 0], col);
    this.quad([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], [0, 1, 0], col);
    this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], col);
    this.quad([[x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1]], [0, 0, 1], col);
    this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1], col);
  }
  // لافتة: أربع زوايا بترتيب يواجه الشارع، والصف من صورة اللافتات
  sign(P, n, row) {
    const i = this.pos.length / 3, v1 = 1 - row / SHOPS.length, v0 = 1 - (row + 1) / SHOPS.length, uv = [[0, v0], [1, v0], [1, v1], [0, v1]];
    P.forEach((p, k) => { this.pos.push(...p); this.nor.push(...n); this.col.push(1, 1, 1); this.uv.push(...uv[k]); });
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  mesh(mat, shadow) {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = shadow; m.matrixAutoUpdate = false;
    return m;
  }
}

const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

// أنماط المحلات (واجهات الشوارع) ثم أنماط البيوت
const SHOPS = [
  ['بقالة', '#1f6b3a'], ['مقهى', '#6b3a1f'], ['ملابس', '#7a1f4a'], ['مكتبة', '#1f3f6b'],
  ['مخبز', '#a35a12'], ['صيدلية', '#0f7a5a'], ['مكتب', '#3a4250'], ['حلاق', '#8a1f1f'],
];
const HOMES = 3, ROWS = SHOPS.length + HOMES;
const PAINT = [[0.93, 0.88, 0.76], [0.97, 0.96, 0.92], [0.85, 0.66, 0.5], [0.72, 0.8, 0.86], [0.76, 0.84, 0.7], [0.92, 0.78, 0.52], [0.8, 0.7, 0.6], [0.9, 0.72, 0.7]];
const INNER = [[0.95, 0.91, 0.82], [0.96, 0.96, 0.94], [0.84, 0.9, 0.95], [0.95, 0.87, 0.74], [0.86, 0.93, 0.85], [0.96, 0.86, 0.83]];
const FABRIC = [[0.55, 0.08, 0.09], [0.09, 0.2, 0.42], [0.1, 0.32, 0.2], [0.42, 0.2, 0.45], [0.62, 0.38, 0.08], [0.08, 0.34, 0.36], [0.3, 0.3, 0.33]];
const DOORS = [0x6b4020, 0x3f2a18, 0x1f4e3d, 0x1d3f66, 0x7a2a20, 0x8a8f96, 0xa3763c];
const hex = c => '#' + c.toString(16).padStart(6, '0');

// رقم ثابت لكل مبنى من موقعه، فلا يتغير شكله بين مرة وأخرى
function rng(h) {
  let s = (Math.imul(Math.round(h.x0 * 10), 73856093) ^ Math.imul(Math.round(h.z0 * 10), 19349663)) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

function signTexture() {
  const c = document.createElement('canvas'); c.width = 384; c.height = 64 * SHOPS.length;
  const x = c.getContext('2d'); x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = 'bold 42px Tahoma, Arial'; x.direction = 'rtl';
  SHOPS.forEach(([name, bg], i) => {
    const y = i * 64; x.fillStyle = bg; x.fillRect(0, y, 384, 64);
    x.strokeStyle = '#e8d49a'; x.lineWidth = 4; x.strokeRect(5, y + 5, 374, 54);
    x.fillStyle = '#fff8e6'; x.fillText(name, 192, y + 34);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// فتحات البيت (الباب والنوافذ): مصدر واحد للشكل القريب والبعيد حتى لا تتبدل أماكنها أثناء الحركة
function openingsOf(h, W, D, pick) {
  const shop = h.kind < SHOPS.length ? h.kind : -1, home = h.kind - SHOPS.length;
  const cc = W / 2, bars = pick([3, 4, 5]), sill = pick([0.8, 0.95, 1.15]);
  const win = (c, w = 1.4) => ({ a: c - w / 2, b: c + w / 2, y0: sill, y1: 2.3, bars });
  const door = c => ({ a: c - DW / 2, b: c + DW / 2, y0: 0, y1: DH });
  const bay = (cc - DW / 2) / 2, ww = Math.min(3.4, cc - DW / 2 - 0.6);
  const front = shop >= 0
    ? [door(cc), ...[bay, W - bay].map(c => ({ a: c - ww / 2, b: c + ww / 2, y0: 0.45, y1: 2.3, glass: true }))]
    : [door(cc), win(W * 0.2, pick([1.0, 1.4, 1.7])), win(W * 0.8, pick([1.0, 1.4, 1.7]))];
  // لا نافذة خلف رف أو خزانة أو مرآة: المحلات ذات الرفوف على جدارها تبقى جدرانها مصمتة هناك
  const rear = [0, 1, 3, 5].includes(shop) ? [] : [win(W * 0.3, 1.1), win(W * 0.78, 1.1)];
  const side = [0, 3, 4, 5, 7].includes(shop) ? [] : [win(D * 0.3)];
  return { shop, home, cc, door, front, rear, side, ww, bay, sill };
}

// كل فتحة في الشكل البعيد: إطار خشبي ولوح داكن في الموضع نفسه الذي ستظهر فيه عند الاقتراب
function farOpenings(h) {
  const R = rng(h), pick = l => l[Math.floor(R() * l.length)];
  const n = [h.nx, h.nz], r = [-n[1], n[0]], alongX = n[0] !== 0;
  const W = alongX ? h.z1 - h.z0 : h.x1 - h.x0, D = alongX ? h.x1 - h.x0 : h.z1 - h.z0;
  const ox = (h.x0 + h.x1) / 2 - n[0] * D / 2 - r[0] * W / 2, oz = (h.z0 + h.z1) / 2 - n[1] * D / 2 - r[1] * W / 2;
  const flip = !h.upper && R() < 0.5;
  pick(INNER); pick([0.62, 0.45, 1.14]); // نفس تسلسل الأرقام العشوائية في buildHouse
  const wood = pick([[0.36, 0.22, 0.11], [0.24, 0.15, 0.09], [0.55, 0.38, 0.2]]);
  const { front, rear, side } = openingsOf(h, W, D, pick), out = [];
  // القضبان وقوائم الزجاج كما تظهر من قريب
  const bars = (o, y, nx, nz, yaw, pos) => {
    const n = o.glass ? 3 : o.bars ?? 5;
    for (let k = 1; k < n; k++) {
      const [x, z] = pos(o.a + (o.b - o.a) * k / n);
      out.push({ x: x + nx * 0.07, y, z: z + nz * 0.07, yaw, w: o.glass ? 0.07 : 0.056, h: o.y1 - o.y0, col: o.glass ? wood : [0.09, 0.09, 0.1], glass: false });
    }
  };
  const face = (list, pos, nx, nz) => {
    for (const o of list) {
      const m = (o.a + o.b) / 2, w = o.b - o.a, hh = o.y1 - o.y0, y = h.base + (o.y0 + o.y1) / 2, yaw = Math.atan2(nx, nz);
      const [x, z] = pos(flip ? W - m : m);
      out.push({ x: x + nx * 0.03, y, z: z + nz * 0.03, yaw, w: w + 0.2, h: hh + (o.y0 > 0 ? 0.24 : 0.12), col: wood, glass: false });
      out.push({ x: x + nx * 0.055, y, z: z + nz * 0.055, yaw, w, h: hh, col: o.y0 > 0 ? (o.glass ? [0.2, 0.23, 0.26] : [0.62, 0.57, 0.54]) : hex(DOORS[h.door]), glass: o.y0 > 0 });
      if (o.y0 > 0) bars(o, y, nx, nz, yaw, u => pos(flip ? W - u : u));
    }
  };
  const at = (u, v) => [ox + r[0] * u + n[0] * v, oz + r[1] * u + n[1] * v];
  face(front, u => at(u, 0), -n[0], -n[1]);
  face(rear, u => at(u, D), n[0], n[1]);
  // لافتة المحل من بعيد: الرسم نفسه باسم المحل في الموضع نفسه
  if (h.kind < SHOPS.length) {
    const [x, z] = at(W / 2, 0);
    out.push({ x: x - n[0] * 0.13, y: h.base + (SIGN_Y0 + SIGN_Y1) / 2, z: z - n[1] * 0.13, yaw: Math.atan2(-n[0], -n[1]), w: signHalf(W / 2) * 2, h: SIGN_Y1 - SIGN_Y0, col: '#ffffff', sign: h.kind });
  }
  // الجدار الجانبي: v لا ينعكس، أما الجهة (u=0 أو u=W) فتتبع الانعكاس
  for (const o of side) {
    const m = (o.a + o.b) / 2, s = flip ? 1 : -1, [x, z] = at(flip ? W : 0, m), nx = r[0] * s, nz = r[1] * s, y = h.base + (o.y0 + o.y1) / 2, yaw = Math.atan2(nx, nz);
    out.push({ x: x + nx * 0.03, y, z: z + nz * 0.03, yaw, w: o.b - o.a + 0.2, h: o.y1 - o.y0 + 0.24, col: wood, glass: false });
    out.push({ x: x + nx * 0.055, y, z: z + nz * 0.055, yaw, w: o.b - o.a, h: o.y1 - o.y0, col: [0.62, 0.57, 0.54], glass: true });
    bars(o, y, nx, nz, yaw, v => at(flip ? W : 0, v));
  }
  return out;
}

// h = { x0, z0, x1, z1, nx, nz (اتجاه الداخل), base, tint, seed, ch (ارتفاع السقف), upper (فوقه طوابق), res (بيت حي) }
function buildHouse(h, ext, int, lit, sign, woodA, tileA, concA, stoneA, rugA, colliders, doors, rooms, furn, items) {
  const R = rng(h), pick = l => l[Math.floor(R() * l.length)];
  const n = [h.nx, h.nz], r = [-n[1], n[0]], alongX = n[0] !== 0;
  const W = alongX ? h.z1 - h.z0 : h.x1 - h.x0, D = alongX ? h.x1 - h.x0 : h.z1 - h.z0;
  const ox = (h.x0 + h.x1) / 2 - n[0] * D / 2 - r[0] * W / 2, oz = (h.z0 + h.z1) / 2 - n[1] * D / 2 - r[1] * W / 2;
  const flip = !h.upper && R() < 0.5;       // نصف البيوت معكوس التوزيع
  const at = (u, v) => [ox + r[0] * u + n[0] * v, oz + r[1] * u + n[1] * v];
  const P = (u, v) => at(flip ? W - u : u, v);
  const B = h.base, CH = h.ch ?? 3.2;
  const rect = (u0, u1, v0, v1) => { const a = P(u0, v0), b = P(u1, v1); return { x0: Math.min(a[0], b[0]), z0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), z1: Math.max(a[1], b[1]) }; };
  const box = (acc, u0, u1, v0, v1, y0, y1, col) => { const q = rect(u0, u1, v0, v1); acc.box(q.x0, B + y0, q.z0, q.x1, B + y1, q.z1, col); };
  const solid = (u0, u1, v0, v1, y1, y0) => colliders.push({ ...rect(u0, u1, v0, v1), y1: B + y1, y0: y0 === undefined ? -1e9 : B + y0 });
  const outer = h.tint, inner = pick(INNER), trim = shade(h.tint, pick([0.62, 0.45, 1.14])).map(c => Math.min(1, c)), wood = pick([[0.36, 0.22, 0.11], [0.24, 0.15, 0.09], [0.55, 0.38, 0.2]]), iron = [0.09, 0.09, 0.1];

  // جدار بفتحاته؛ axis = 'u' يمتد على u عند v=at، و'v' يمتد على v عند u=at. open = [{a, b, y0, y1, glass}]
  const wall = (acc, axis, at, from, to, col, open = [], top = CH) => {
    const span = (a, b, y0, y1, c = col, out = 0) => axis === 'u' ? box(acc, a, b, at - out, at + T + out, y0, y1, c) : box(acc, at - out, at + T + out, a, b, y0, y1, c);
    const stop = (a, b, y1, y0) => axis === 'u' ? solid(a, b, at, at + T, y1, y0) : solid(at, at + T, a, b, y1, y0);
    let x = from;
    for (const o of [...open].sort((p, q) => p.a - q.a)) {
      if (o.a > x) { span(x, o.a, 0, top); stop(x, o.a, top + 0.9); }
      if (o.y0 > 0) { span(o.a, o.b, 0, o.y0); stop(o.a, o.b, o.y0); }
      span(o.a, o.b, o.y1, top); stop(o.a, o.b, top + 0.9, o.y1);
      span(o.a - 0.1, o.b + 0.1, o.y1, o.y1 + 0.14, wood, 0.03);
      if (o.y0 > 0) {
        // نافذة: إطار، ثم قضبان حديد للبيوت أو قوائم رفيعة لواجهة المحل
        span(o.a - 0.1, o.b + 0.1, o.y0 - 0.1, o.y0, wood, 0.08);
        for (const e of [o.a - 0.08, o.b]) span(e, e + 0.08, o.y0, o.y1, wood, 0.03);
        const bars = o.glass ? 3 : o.bars ?? 5;
        for (let k = 1; k < bars; k++) { const m = o.a + (o.b - o.a) * k / bars, t = o.glass ? 0.035 : 0.028; axis === 'u' ? box(acc, m - t, m + t, at + 0.05, at + 0.09, o.y0, o.y1, o.glass ? wood : iron) : box(acc, at + 0.05, at + 0.09, m - t, m + t, o.y0, o.y1, o.glass ? wood : iron); }
        stop(o.a, o.b, o.y1, o.y0);
      } else for (const e of [o.a - 0.08, o.b]) span(e, e + 0.08, 0, o.y1, wood, 0.03);
      x = o.b;
    }
    if (to > x) { span(x, to, 0, top); stop(x, to, top + 0.9); }
  };

  const { shop, home, cc, door, front, rear, side, ww, bay, sill } = openingsOf(h, W, D, pick);

  // الغلاف الخارجي: حجر ظاهر لبعض المباني ولياسة للباقي
  const stony = R() < (h.upper ? 0.55 : 0.3), shell = stony ? stoneA : ext;
  const skin = stony ? lin(...outer.map(v => Math.min(2, v * v * 2.1))) : outer;
  wall(shell, 'u', 0, 0, W, skin, front);
  wall(shell, 'u', D - T, 0, W, skin, rear);
  wall(shell, 'v', 0, T, D - T, skin, side);
  wall(shell, 'v', W - T, T, D - T, skin, side);
  // البطانة الداخلية الملوّنة (مقطوعة عند الفتحات بارتفاعين: أسفل النوافذ وفوقها)
  const line = (axis, at, from, to, cuts) => {
    const put = (a, b, y0, y1) => { if (b - a > 0.02 && y1 - y0 > 0.02) axis === 'u' ? box(int, a, b, at, at + 0.02, y0, y1, inner) : box(int, at, at + 0.02, a, b, y0, y1, inner); };
    let x = from;
    for (const o of [...cuts].sort((p, q) => p.a - q.a)) { put(x, o.a - 0.08, 0, CH); if (o.y0 > 0) put(o.a - 0.08, o.b + 0.08, 0, o.y0 - 0.1); put(o.a - 0.08, o.b + 0.08, o.y1 + 0.14, CH); x = o.b + 0.08; }
    put(x, to, 0, CH);
  };
  line('u', T, T, W - T, front);
  line('u', D - T - 0.02, T, W - T, rear);
  line('v', T, T, D - T, side);
  line('v', W - T - 0.02, T, D - T, side);

  // الأرضية: ألواح خشب أو بلاط منقوش أو خرسانة مصقولة
  const style = Math.floor(R() * 3), tone = pick([lin(1), lin(1.5, 1.35, 1.15), lin(0.8, 0.75, 0.72)]);
  box([woodA, tileA, concA][style], 0.02, W - 0.02, 0.02, D - 0.02, -0.04, 0.025, style === 0 ? lin(...tone.map(v => v * 2.2)) : tone);
  box(int, 0.05, W - 0.05, 0.05, D - 0.05, CH, CH + 0.06, [0.9, 0.87, 0.8]);
  box(ext, 0, W, 0, D, CH + 0.06, CH + 0.25, shade(outer, 0.88));

  // أعلى البيت: شرفات أو سور بحزام أو أبراج زوايا
  if (!h.upper) {
    const crown = Math.floor(R() * 3), ring = [[0, W, 0, T], [0, W, D - T, D], [0, T, T, D - T], [W - T, W, T, D - T]];
    for (const [a, b, c, d] of ring) box(ext, a, b, c, d, CH + 0.3, CH + 0.85, outer);
    if (crown === 0) {
      for (let u = 0.2; u < W - 0.5; u += 0.9) for (const v of [0, D - T]) { box(ext, u, u + 0.42, v, v + T, CH + 0.85, CH + 1.1, outer); box(ext, u + 0.11, u + 0.31, v, v + T, CH + 1.1, CH + 1.26, outer); }
      for (let v = 0.9; v < D - 1; v += 0.9) for (const u of [0, W - T]) box(ext, u, u + T, v, v + 0.42, CH + 0.85, CH + 1.1, outer);
    } else if (crown === 1) {
      for (const [a, b, c, d] of ring) box(ext, a - 0.06, b + 0.06, c - 0.06, d + 0.06, CH + 0.85, CH + 0.98, trim);
    } else for (const u of [0, W - 0.7]) for (const v of [0, D - 0.7]) { box(ext, u, u + 0.7, v, v + 0.7, CH + 0.85, CH + 1.3, outer); box(ext, u + 0.15, u + 0.55, v + 0.15, v + 0.55, CH + 1.3, CH + 1.55, trim); }
  }
  box(ext, 0, W, -0.04, 0, CH - 0.1, CH + 0.02, trim);
  if (shop < 0) box(ext, 0, W, -0.03, 0, 0, pick([0.35, 0.6, 0.9]) < sill ? 0.35 : 0.3, trim);

  // مظلة مخططة فوق النوافذ
  const cloth = pick(FABRIC), cream = [0.9, 0.82, 0.62];
  const awning = (a, b, y, c) => { for (let u = a, k = 0; u < b - 0.05; u += 0.35, k++) box(ext, u, Math.min(u + 0.35, b), -0.75, 0, y, y + 0.08, k % 2 ? cream : c); };
  if (shop >= 0) {
    const half = signHalf(cc), y0 = SIGN_Y0, y1 = SIGN_Y1,
      edge = cc - half - 0.14;
    if (R() < 0.75) for (const [a, b] of [[bay - ww / 2 - 0.2, Math.min(bay + ww / 2 + 0.2, edge)], [Math.max(W - bay - ww / 2 - 0.2, W - edge), W - bay + ww / 2 + 0.2]]) if (b - a > 0.6) awning(a, b, 2.44, cloth);
    const p = (u, y) => { const [x, z] = at(u, -0.14); return [x, B + y, z]; };
    box(ext, cc - half - 0.06, cc + half + 0.06, -0.12, 0, y0 - 0.04, y1 + 0.04, wood);
    sign.sign([p(cc - half, y0), p(cc + half, y0), p(cc + half, y1), p(cc - half, y1)], [-n[0], 0, -n[1]], shop);
  } else {
    const porch = Math.floor(R() * 3);
    if (porch === 0) for (let k = 0; k < 5; k++) { const hw = 1.0 - k * 0.19; box(ext, cc - hw, cc + hw, -0.07 + k * 0.001, 0, DH + 0.14 + k * 0.1, DH + 0.24 + k * 0.1, k % 2 ? trim : shade(outer, 0.8)); }
    else if (porch === 1) awning(cc - 1.2, cc + 1.2, DH + 0.2, cloth);
    else { for (const s of [-1, 1]) box(ext, cc + s * 1.0 - 0.1, cc + s * 1.0 + 0.1, -0.55, -0.35, 0, DH + 0.3, trim); box(ext, cc - 1.25, cc + 1.25, -0.65, 0, DH + 0.3, DH + 0.46, trim); }
  }

  // إنارة السقف
  for (const [u, v] of [[W * 0.3, D * 0.28], [W * 0.7, D * 0.28], [W * 0.3, D * 0.76], [W * 0.7, D * 0.76]]) box(lit, u - 0.35, u + 0.35, v - 0.12, v + 0.12, CH - 0.05, CH, [1.4, 1.3, 1.05]);

  // الأثاث
  const put = (u0, u1, v0, v1, y0, y1, col, block = false) => {
    const timber = col === wood;   // قطع الخشب تأخذ خامة الألواح الحقيقية
    box(timber ? woodA : int, u0, u1, v0, v1, y0, y1, timber ? lin(...wood.map(v => v * 7)) : col); if (block) solid(u0, u1, v0, v1, y1);
  };
  const fabric = (u0, u1, v0, v1, y0, y1, c, block = false) => { box(rugA, u0, u1, v0, v1, y0, y1, lin(...c.map(v => Math.min(1.6, v * v * 1.7)))); if (block) solid(u0, u1, v0, v1, y1); };
  const back = D - T - 0.05, L = T + 0.05, Rt = W - T - 0.05;
  const goods = () => pick([[0.8, 0.15, 0.1], [0.95, 0.75, 0.1], [0.12, 0.45, 0.75], [0.2, 0.6, 0.25], [0.92, 0.92, 0.88], [0.55, 0.25, 0.6], [0.9, 0.45, 0.1]]);
  // رف ملاصق لجدار جانبي (u0..u1) أو خلفي، عليه بضائع ملونة
  const shelf = (u0, u1, v0, v1, tall = 1.9, board = wood, item = goods, size = 0.3) => {
    put(u0, u1, v0, v1, 0, 0.12, board, true);
    const along = u1 - u0 >= v1 - v0;
    for (let y = 0.45; y <= tall; y += 0.46) {
      put(u0, u1, v0, v1, y, y + 0.04, board);
      for (let t = (along ? u0 : v0) + 0.08; t < (along ? u1 : v1) - size; t += size + 0.08) along ? put(t, t + size, v0 + 0.08, v1 - 0.08, y + 0.04, y + 0.16 + R() * 0.18, item()) : put(u0 + 0.08, u1 - 0.08, t, t + size, y + 0.04, y + 0.16 + R() * 0.18, item());
    }
    for (const [a, b] of along ? [[u0, v0], [u1 - 0.06, v0]] : [[u0, v0], [u0, v1 - 0.06]]) put(a, a + 0.06, b, b + 0.06, 0, tall + 0.3, board);
  };
  const table = (u, v, w, d, top = wood) => { put(u - w / 2, u + w / 2, v - d / 2, v + d / 2, 0.7, 0.76, top, true); put(u - 0.06, u + 0.06, v - 0.06, v + 0.06, 0, 0.7, iron); };
  const chair = (u, v, c, dir = 0) => { put(u - 0.22, u + 0.22, v - 0.22, v + 0.22, 0.4, 0.48, c); put(u - 0.05, u + 0.05, v - 0.05, v + 0.05, 0, 0.4, iron); if (dir) put(u - 0.22, u + 0.22, v + dir * 0.18, v + dir * 0.24, 0.48, 0.95, c); };
  const counter = (u0, u1, v0, v1, c = wood) => { put(u0, u1, v0, v1, 0, 0.95, c, true); put(u0 - 0.04, u1 + 0.04, v0 - 0.04, v1 + 0.04, 0.95, 1.0, [0.82, 0.8, 0.76]); };
  const white = [0.93, 0.93, 0.9], metal = [0.62, 0.64, 0.68];

  // قطعة مصوّرة جاهزة: face اتجاه وجهها ('f' نحو الباب، 'b' للعمق، 'r' نحو +u، 'l' نحو -u)
  const FACE = { f: [0, -1], b: [0, 1], r: [1, 0], l: [-1, 0] };
  const model = (id, u, v, face = 'f', block = true) => {
    const m = furn?.get(id); if (!m) return false;
    const [du, dv] = FACE[face], fu = flip ? -du : du, [x, z] = P(u, v), across = du !== 0;
    items.push({ id, m: new THREE.Matrix4().makeRotationY(Math.atan2(r[0] * fu + n[0] * dv, r[1] * fu + n[1] * dv)).setPosition(x, B + 0.03, z) });
    const hu = (across ? m.d : m.w) / 2, hv = (across ? m.w : m.d) / 2;
    if (block) solid(u - hu, u + hu, v - hv, v + hv, m.h);
    return true;
  };
  const B0 = 0.03;
  const deep = id => furn?.get(id)?.d ?? 0.6, wide = id => furn?.get(id)?.w ?? 1;
  // كتب على رفوف الخزانة: سماكات وأطوال وألوان متفاوتة، وبعضها مائل مكانه فراغ
  const SHELVES = [[0.11, 0.25], [0.39, 0.25], [0.67, 0.26], [0.96, 0.29], [1.28, 0.34], [1.66, 0.36]];
  const SPINES = [[0.5, 0.08, 0.08], [0.08, 0.2, 0.42], [0.08, 0.32, 0.2], [0.42, 0.26, 0.1], [0.75, 0.62, 0.4], [0.16, 0.16, 0.18], [0.55, 0.3, 0.45], [0.85, 0.82, 0.74]];
  const books = (u, v) => {
    for (const [y, room] of SHELVES) for (let t = v - 0.58; t < v + 0.52;) {
      const thick = 0.035 + R() * 0.05, tall = room * (0.62 + R() * 0.3);
      if (R() > 0.07) box(int, u - 0.17, u + 0.14 + R() * 0.04, t, t + thick, B0 + y, B0 + y + tall, pick(SPINES));
      t += thick + 0.006;
    }
  };
  // صف من القطع نفسها على طول جدار جانبي
  const along = (id, side, from, to) => {
    if (!furn?.has(id)) return false;
    const u = side < 0 ? L + deep(id) / 2 : Rt - deep(id) / 2;
    for (let v = from + wide(id) / 2; v + wide(id) / 2 <= to; v += wide(id) + 0.12) {
      model(id, u, v, side < 0 ? 'r' : 'l');
      if (id === 'wooden_bookshelf_worn') books(u, v);
    }
    return true;
  };

  if (shop === 0) { // بقالة
    model('wooden_stool_01', Rt - 1.45, 2.3, 'f');    shelf(L, L + 0.55, 1.0, D - 1.2); shelf(Rt - 0.55, Rt, 2.6, D - 1.2); shelf(1.2, W - 1.2, back - 0.55, back);
    counter(Rt - 2.2, Rt - 0.6, 1.1, 1.75); put(Rt - 1.3, Rt - 0.9, 1.25, 1.55, 1.0, 1.35, iron);
    if (W > 9) shelf(cc - 2.2, cc - 1.7, D * 0.45, D - 2.0, 1.45);
    if (W > 9) shelf(cc + 1.7, cc + 2.2, D * 0.45, D - 2.0, 1.45);
  } else if (shop === 1) { // مقهى
    for (let v = 1.7; v < D - 2.6; v += 2.0) for (const u of [T + 1.3, W - T - 1.3]) {
      if (model('round_wooden_table_01', u, v)) { model('painted_wooden_chair_01', u, v - 0.95, 'b'); model('painted_wooden_chair_01', u, v + 0.95, 'f'); }
      else { table(u, v, 0.9, 0.9); chair(u, v - 0.8, cloth, -1); chair(u, v + 0.8, cloth, 1); put(u - 0.1, u + 0.05, v, v + 0.15, 0.76, 0.9, white); }
    }
    for (const u of [cc - 1.2, cc, cc + 1.2]) model('wooden_stool_01', u, back - 1.75, 'b');
    counter(cc - 1.8, cc + 1.8, back - 1.3, back - 0.7, shade(cloth, 0.9));
    put(cc - 1.4, cc - 0.6, back - 1.2, back - 0.8, 1.0, 1.45, metal); put(cc + 0.6, cc + 0.9, back - 1.15, back - 0.85, 1.0, 1.3, [0.75, 0.55, 0.18]);
    shelf(cc - 1.8, cc + 1.8, back - 0.3, back, 1.9, wood, () => pick([white, [0.75, 0.55, 0.18], cloth]), 0.18);
  } else if (shop === 2) { // ملابس
    for (const u of [T + 0.7, W - T - 0.7]) {
      put(u - 0.03, u + 0.03, 1.2, D - 1.8, 1.6, 1.66, metal); for (const v of [1.2, D - 1.86]) put(u - 0.04, u + 0.04, v, v + 0.06, 0, 1.6, metal);
      for (let v = 1.35; v < D - 2.0; v += 0.17) put(u - 0.3, u + 0.3, v, v + 0.07, 0.65 + R() * 0.3, 1.58, goods());
      solid(u - 0.3, u + 0.3, 1.2, D - 1.8, 1.6);
    }
    for (const u of [cc - 1.6, cc + 1.6]) { const c = goods(); put(u - 0.25, u + 0.25, D * 0.55, D * 0.55 + 0.3, 0, 0.08, wood, true); put(u - 0.13, u + 0.13, D * 0.55 + 0.08, D * 0.55 + 0.2, 0.08, 0.9, iron); put(u - 0.26, u + 0.26, D * 0.55 + 0.05, D * 0.55 + 0.25, 0.9, 1.55, c); put(u - 0.11, u + 0.11, D * 0.55 + 0.06, D * 0.55 + 0.24, 1.58, 1.82, cream); }
    counter(cc - 1.0, cc + 1.0, back - 1.0, back - 0.4);
    model('sofa_02', cc + Math.min(2.6, cc - 1.3), back - deep('sofa_02') / 2, 'f');
    model('wooden_display_shelves_01', cc - Math.min(2.6, cc - 1.3), back - deep('wooden_display_shelves_01') / 2, 'f');
  } else if (shop === 3) { // مكتبة
    const book = () => pick([cloth, goods(), [0.3, 0.16, 0.08], cream]);
    if (!along('wooden_bookshelf_worn', -1, 0.9, D - 0.8)) shelf(L, L + 0.45, 0.9, D - 0.8, 2.2, wood, book, 0.09);
    if (!along('wooden_bookshelf_worn', 1, 0.9, D - 0.8)) shelf(Rt - 0.45, Rt, 0.9, D - 0.8, 2.2, wood, book, 0.09);
    shelf(1.0, W - 1.0, back - 0.45, back, 2.2, wood, book, 0.09);
    if (model('dining_table', cc, D * 0.55)) for (const s of [-1, 1]) for (const o of [-0.55, 0.55]) model('painted_wooden_chair_01', cc + o, D * 0.55 + s * 1.0, s < 0 ? 'b' : 'f', false);
    else { table(cc, D * 0.55, 1.8, 1.1); for (const s of [-1, 1]) { chair(cc - 0.5, D * 0.55 + s * 0.9, cloth, s); chair(cc + 0.5, D * 0.55 + s * 0.9, cloth, s); } }
  } else if (shop === 4) { // مخبز
    const bread = () => pick([[0.78, 0.52, 0.22], [0.66, 0.4, 0.16], [0.86, 0.66, 0.34]]);
    counter(T + 0.6, cc - 0.9, D * 0.42, D * 0.42 + 0.7); counter(cc + 0.9, W - T - 0.6, D * 0.42, D * 0.42 + 0.7);
    for (const [a, b] of [[T + 0.7, cc - 1.2], [cc + 1.0, W - T - 0.9]]) for (let u = a; u < b; u += 0.45) put(u, u + 0.3, D * 0.42 + 0.15, D * 0.42 + 0.55, 1.0, 1.14, bread());
    put(cc - 1.3, cc + 1.3, back - 1.0, back, 0, 1.6, [0.55, 0.24, 0.14], true); put(cc - 0.6, cc + 0.6, back - 1.03, back - 0.95, 0.7, 1.15, iron); put(cc - 0.4, cc + 0.4, back - 1.05, back - 1.0, 0.76, 0.95, [1.0, 0.55, 0.12]); put(cc - 0.3, cc + 0.3, back - 0.7, back - 0.2, 1.6, CH, iron);
    shelf(L, L + 0.5, 1.0, D * 0.38, 1.7, wood, bread, 0.34); shelf(Rt - 0.5, Rt, 1.0, D * 0.38, 1.7, wood, bread, 0.34);
    along('wooden_display_shelves_01', -1, D * 0.55, D - 1.3); along('wooden_display_shelves_01', 1, D * 0.55, D - 1.3);
  } else if (shop === 5) { // صيدلية
    const med = () => pick([white, [0.7, 0.85, 0.95], [0.75, 0.92, 0.78], [0.95, 0.8, 0.8]]);
    shelf(L, L + 0.45, 1.0, D - 0.9, 2.0, white, med, 0.2); shelf(Rt - 0.45, Rt, 1.0, D - 0.9, 2.0, white, med, 0.2); shelf(1.0, W - 1.0, back - 0.4, back, 2.0, white, med, 0.2);
    counter(T + 1.2, cc + 1.2, back - 1.7, back - 1.1, white); put(cc - 0.4, cc, back - 1.55, back - 1.25, 1.0, 1.3, metal);
    for (let v = 1.5; v < 3.2; v += 0.7) if (!model('painted_wooden_chair_01', W - T - 1.3, v, 'l')) chair(W - T - 1.3, v, [0.1, 0.45, 0.35], 0);
  } else if (shop === 6) { // مكتب
    for (let v = 1.9; v < D - 1.6; v += 2.3) for (const u of [T + 1.3, W - T - 1.3]) {
      if (model('SchoolDesk_01', u - 0.36, v, 'f')) { model('SchoolDesk_01', u + 0.36, v, 'f'); model('painted_wooden_chair_01', u, v - 0.75, 'b'); put(u - 0.3, u + 0.3, v + 0.05, v + 0.09, 0.9, 1.3, iron); continue; }
      table(u, v, 1.5, 0.75, white); put(u - 0.3, u + 0.3, v + 0.15, v + 0.2, 0.9, 1.3, iron); put(u - 0.04, u + 0.04, v + 0.14, v + 0.2, 0.76, 0.92, iron); put(u - 0.28, u + 0.12, v - 0.2, v - 0.02, 0.76, 0.79, iron); chair(u, v - 0.75, cloth, -1);
    }
    if (!model('steel_frame_shelves_01', cc - 1.0, back - deep('steel_frame_shelves_01') / 2)) shelf(cc - 1.5, cc + 1.5, back - 0.4, back, 2.0, metal, () => pick([cloth, cream, iron]), 0.09);
    else model('steel_frame_shelves_01', cc + 1.0, back - deep('steel_frame_shelves_01') / 2);
    put(cc - 0.25, cc + 0.25, back - 1.4, back - 0.9, 0, 0.6, [0.35, 0.2, 0.1], true); put(cc - 0.35, cc + 0.35, back - 1.5, back - 0.8, 0.6, 1.2, [0.16, 0.45, 0.18]);
  } else if (shop === 7) { // حلاق
    for (let v = 1.6; v < D - 1.4; v += 1.7) for (const [wall_, dir] of [[L, 1], [Rt, -1]]) {
      const x = d => wall_ + dir * d, span = (a, b) => [Math.min(x(a), x(b)), Math.max(x(a), x(b))];
      put(...span(0, 0.04), v - 0.55, v + 0.55, 0.9, 2.0, [0.62, 0.76, 0.86]); put(...span(0, 0.35), v - 0.6, v + 0.6, 0.82, 0.88, wood, true); put(...span(0.08, 0.18), v - 0.2, v - 0.08, 0.88, 1.1, goods());
      if (model('BarberShopChair_01', x(1.15), v, dir > 0 ? 'l' : 'r')) continue;
      put(...span(0.75, 1.3), v - 0.28, v + 0.28, 0.35, 0.55, cloth, true); put(...span(1.2, 1.32), v - 0.28, v + 0.28, 0.55, 1.25, cloth); put(...span(0.95, 1.1), v - 0.06, v + 0.06, 0, 0.35, metal);
    }
    counter(cc - 0.9, cc + 0.9, back - 0.8, back - 0.3);
  } else {
    // البيوت: ثلاثة توزيعات، كلها بغرفتين خلفيتين
    const vm = D * pick([0.52, 0.56, 0.62]), um = W * pick([0.45, 0.55]);
    wall(int, 'u', vm, T, W - T, inner, [door(W * 0.24), door(W * 0.76)]);
    wall(int, 'v', um, vm + T, D - T, inner);
    const rug = (u0, u1, v0, v1) => { fabric(u0, u1, v0, v1, 0.028, 0.04, cloth); fabric(u0 + 0.3, u1 - 0.3, v0 + 0.25, v1 - 0.25, 0.04, 0.047, cream); };
    if (home === 0) { // مجلس عربي
      for (const [u0, u1, bk] of [[T + 0.02, T + 0.72, T + 0.02], [W - T - 0.72, W - T - 0.02, W - T - 0.24]]) {
        fabric(u0, u1, 0.6, vm - 0.25, 0, 0.32, cloth, true); fabric(bk, bk + 0.22, 0.6, vm - 0.25, 0.32, 0.8, cloth);
        for (let v = 1.3; v < vm - 0.7; v += 1.2) fabric(u0, u1, v, v + 0.14, 0.32, 0.55, cream);
      }
      rug(cc - 1.6, cc + 1.6, 1.5, vm - 1.0);
      if (!model('CoffeeTable_01', cc, vm / 2 + 0.1)) put(cc - 0.55, cc + 0.55, vm / 2 - 0.3, vm / 2 + 0.5, 0.3, 0.37, wood, true);
      put(cc - 0.12, cc + 0.06, vm / 2, vm / 2 + 0.18, 0.37, 0.62, [0.75, 0.55, 0.18]); put(cc + 0.2, cc + 0.28, vm / 2 + 0.05, vm / 2 + 0.13, 0.37, 0.45, white);
    } else if (home === 1) { // صالة بكنب وتلفاز
      if (model('Sofa_01', L + deep('Sofa_01') / 2, vm / 2, 'r')) model('ArmChair_01', cc - 0.4, vm - 0.75, 'f');
      else {
        fabric(T + 0.05, T + 0.95, 1.0, vm - 0.7, 0, 0.45, cloth, true); fabric(T + 0.05, T + 0.3, 1.0, vm - 0.7, 0.45, 1.0, cloth);
        for (const v of [1.0, vm - 0.9]) put(T + 0.05, T + 0.95, v, v + 0.2, 0.45, 0.7, shade(cloth, 0.8));
      }
      put(W - T - 0.5, W - T - 0.05, 1.2, vm - 0.9, 0, 0.55, wood, true); put(W - T - 0.14, W - T - 0.08, vm / 2 - 0.8, vm / 2 + 0.8, 0.85, 1.75, iron);
      rug(cc - 1.3, cc + 1.3, 1.2, vm - 0.6); if (!model('CoffeeTable_01', L + 1.7, vm / 2, 'r')) put(cc - 0.9, cc - 0.3, vm / 2 - 0.5, vm / 2 + 0.5, 0.35, 0.42, wood, true);
      for (const [a, b] of [[T + 0.3, vm - 0.45], [W - T - 0.3, vm - 0.45]]) { put(a - 0.18, a + 0.18, b - 0.18, b + 0.18, 0, 0.4, [0.5, 0.25, 0.14], true); put(a - 0.3, a + 0.3, b - 0.3, b + 0.3, 0.4, 1.05, [0.16, 0.45, 0.18]); }
    } else { // غرفة طعام
      const tu = cc + W * 0.2, tv = vm / 2 + 0.2;
      if (model('dining_table', tu, tv, 'r')) for (const v of [-0.55, 0.55]) { model('painted_wooden_chair_01', tu - 0.95, tv + v, 'r', false); model('painted_wooden_chair_01', tu + 0.95, tv + v, 'l', false); }
      else { table(tu, tv, 1.3, 1.9); for (const v of [-0.55, 0.55]) for (const s of [-1, 1]) chair(tu + s * 0.95, tv + v, cloth, 0); }
      if (!model('painted_wooden_cabinet', L + deep('painted_wooden_cabinet') / 2, vm / 2, 'r')) shelf(L, L + 0.45, 1.0, vm - 0.5, 1.9, wood, () => pick([white, [0.75, 0.55, 0.18], cloth]), 0.22);
      rug(T + 1.0, cc - 0.8, 1.2, vm - 0.8);
    }
    // غرفة النوم
    const two = R() < 0.4 && um > 4.4, bed = u => { if (model('GothicBed_01', u + 0.8, back - deep('GothicBed_01') / 2)) return; put(u, u + 1.6, back - 2.1, back, 0, 0.42, wood, true); put(u + 0.05, u + 1.55, back - 2.05, back - 0.05, 0.42, 0.55, white); put(u + 0.04, u + 1.56, back - 2.06, back - 0.8, 0.55, 0.58, two ? goods() : cloth); put(u + 0.25, u + 1.35, back - 0.55, back - 0.15, 0.55, 0.68, cream); };
    bed(T + 0.1); if (two) bed(T + 2.1);
    else if (!model('painted_wooden_cabinet', um - deep('painted_wooden_cabinet') / 2 - 0.02, back - 0.8, 'l')) put(um - 0.65, um - 0.05, back - 1.4, back, 0, 2.0, shade(wood, 1.15), true);
    // المطبخ
    const cab = pick([[0.5, 0.36, 0.22], [0.9, 0.9, 0.86], [0.25, 0.4, 0.35], [0.3, 0.35, 0.5]]);
    put(um + T + 0.05, W - T - 0.05, back - 0.62, back, 0, 0.86, cab, true); put(um + T + 0.04, W - T - 0.04, back - 0.65, back, 0.86, 0.91, [0.8, 0.8, 0.78]);
    put(um + T + 0.5, um + T + 1.1, back - 0.5, back - 0.12, 0.91, 0.95, iron); put(um + T + 1.4, um + T + 1.7, back - 0.45, back - 0.15, 0.91, 1.15, metal);
    put(W - T - 0.75, W - T - 0.05, vm + T + 0.1, vm + T + 0.8, 0, 1.8, [0.86, 0.87, 0.9], true);
  }

  // الباب لا يتأثر بعكس التوزيع (مكانه في منتصف الواجهة)
  const [dx, dz] = at(cc - DW / 2, T / 2);
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(n[0], 0, n[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(r[0], 0, r[1])).setPosition(dx, B + 0.02, dz);
  const [mx, mz] = at(cc, T / 2);
  doors.push({ m, x: mx, z: mz, y: B, open: 0, target: 0, color: new THREE.Color(DOORS[h.door]) });
  rooms.push({ x0: h.x0, z0: h.z0, x1: h.x1, z1: h.z1, base: B, ceil: B + CH });
}

// آلاف البيوت لا تتسع لها الذاكرة دفعة واحدة: من بعيد صندوق رخيص مصمت، وعند الاقتراب يُبنى البيت المجوّف كاملًا
const NEAR = 45, FAR = 62, GRID = 40, MAXDOORS = 220;

function facadeTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64 * ROWS;
  const x = c.getContext('2d'); x.fillStyle = '#e8e8e8'; x.fillRect(0, 0, 256, c.height);
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = 'bold 13px Tahoma, Arial'; x.direction = 'rtl';
  for (let row = 0; row < ROWS; row++) {
    const y = (ROWS - 1 - row) * 64, shop = SHOPS[row], home = row - SHOPS.length;
    if (!shop) { x.fillStyle = '#b9a98c'; x.fillRect(0, y + (home ? 2 : 60), 256, 4); } // لافتات المحلات تُرسم في مواضعها الحقيقية (farOpenings)
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

const height = h => (h.ch ?? 3.2) + (h.upper ? 0.25 : 0.85);

export function buildHouses(list, statics) {
  const group = new THREE.Group(); group.name = 'houses';
  const out = { group, rooms: [], list, statics, grid: new Map(), live: new Map(), timer: 0, furn: null };
  if (!list.length) return out;
  if (!LOW_DETAIL) loadFurniture(group).then(f => { if (f.size) { out.furn = f; out.stale = true; } });
  const map = plaster();
  const relief = photo('beige_wall_001_nor');
  const std = (opts, indoor) => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, ...opts });
    if (indoor) {
      // إنارة السقف، وتدفأ وتقوى ليلًا فتظهر النوافذ مضاءة من الخارج
      m.onBeforeCompile = sh => { sh.uniforms.uKNight = NIGHT; sh.fragmentShader = 'uniform float uKNight;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (0.26 + uKNight * vec3(1.25, 0.74, 0.3));'); };
      m.customProgramCacheKey = () => 'houseinterior';
    } else {
      m.onBeforeCompile = sh => { sh.uniforms.uKNight = NIGHT; sh.fragmentShader = 'uniform float uKNight;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(0.04, 0.045, 0.07) * uKNight;'); }; // وهج ليلي خافت على الجدران
      m.customProgramCacheKey = () => 'houseouter';
    }
    return m;
  };
  const extMat = std({ map, normalMap: relief, roughness: 0.92 }), intMat = std({ map, normalMap: relief }, true);
  const surfaces = [
    std({ map: photo('weathered_planks_diff', true), normalMap: photo('weathered_planks_nor'), roughness: 0.6 }, true),
    std({ map: tileTexture(), roughness: 0.35 }, true),
    std({ map: photo('concrete_wall_004_diff', true), normalMap: photo('concrete_wall_004_nor'), roughness: 0.5 }, true),
    std({ map: photo('white_sandstone_bricks_diff', true), normalMap: photo('white_sandstone_bricks_nor'), roughness: 0.95 }),
    std({ map: sadu(), roughness: 0.95 }, true),
  ];
  out.mats = [extMat, intMat, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), new THREE.MeshStandardMaterial({ map: signTexture(), roughness: 0.7, emissive: 0x222222 }), ...surfaces];

  // الصناديق البعيدة: دفعة رسم واحدة لكل خلية واسعة، والواجهة (وجه +z) وحدها عليها باب ونوافذ
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), uv = box.attributes.uv;
  for (let i = 0; i < uv.count; i++) if (Math.floor(i / 4) !== 4) uv.setXY(i, 0.03, 0.9);
  const farMat = new THREE.MeshStandardMaterial({ map: facadeTexture(), roughness: 0.92 });
  // الزجاج في رسم الواجهة هو اللون الأزرق الداكن: يضيء بعضه ليلًا
  farMat.onBeforeCompile = sh => { addNightGlow(sh, '0.0'); sh.vertexShader = 'attribute float row;\n' + sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv.y = (vMapUv.y + row) / ${ROWS}.0;`); };
  farMat.customProgramCacheKey = () => 'housefar';
  const quad = new THREE.PlaneGeometry(1, 1);
  const trimMat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  // لافتات البعيد: صف كل محل من خامة اللافتات نفسها
  const signMat = new THREE.MeshStandardMaterial({ map: out.mats[3].map, roughness: 0.7, emissive: 0x222222 });
  signMat.onBeforeCompile = sh => { sh.vertexShader = 'attribute float row;\n' + sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv.y = (vMapUv.y + ${SHOPS.length - 1}.0 - row) / ${SHOPS.length}.0;`); };
  signMat.customProgramCacheKey = () => 'housesign';
  const glassMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.1 });
  glassMat.onBeforeCompile = sh => addNightGlow(sh, '1.0'); glassMat.customProgramCacheKey = () => 'housefarglass';
  const cells = new Map(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  for (const h of list) {
    const R = rng({ x0: h.z1, z0: h.x1 });
    h.kind = h.upper ? Math.floor(R() * SHOPS.length) : SHOPS.length + Math.floor(R() * HOMES);
    h.door = Math.floor(R() * DOORS.length);
    if (h.res) h.tint = OMANI_WALLS[Math.floor(R() * OMANI_WALLS.length)]; // بيوت الأحياء بألوان عمانية
    const k = Math.floor(h.x0 / 240) + ',' + Math.floor(h.z0 / 240);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(h);
    const gk = Math.floor((h.x0 + h.x1) / 2 / GRID) + ',' + Math.floor((h.z0 + h.z1) / 2 / GRID);
    if (!out.grid.has(gk)) out.grid.set(gk, []);
    out.grid.get(gk).push(h);
    statics.addBox(h.x0, h.z0, h.x1, h.z1, h.base + height(h));
    h.solid = statics.items[statics.items.length - 1];
  }
  for (const l of cells.values()) {
    const g = box.clone();
    g.setAttribute('row', new THREE.InstancedBufferAttribute(new Float32Array(l.map(h => h.kind)), 1));
    const m = new THREE.InstancedMesh(g, farMat, l.length);
    l.forEach((h, i) => {
      const alongX = h.nx !== 0, W = alongX ? h.z1 - h.z0 : h.x1 - h.x0, D = alongX ? h.x1 - h.x0 : h.z1 - h.z0;
      M.compose(new THREE.Vector3((h.x0 + h.x1) / 2, h.base, (h.z0 + h.z1) / 2), Q.setFromAxisAngle(Y, Math.atan2(-h.nx, -h.nz)), new THREE.Vector3(W, height(h), D));
      m.setMatrixAt(i, M); m.setColorAt(i, col.setRGB(h.tint[0], h.tint[1], h.tint[2], THREE.SRGBColorSpace));
      h.far = m; h.slot = i; h.farM = M.clone();
    });
    m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); group.add(m);
    // الأبواب والنوافذ البعيدة
    const all = l.map(farOpenings);
    const layer = o => o.sign != null ? 2 : o.glass ? 1 : 0;
    for (const kind of [0, 1, 2]) {
      const items = all.flat().filter(o => layer(o) === kind), count = items.length;
      if (!count) continue;
      let geo = quad;
      if (kind === 2) { geo = quad.clone(); geo.setAttribute('row', new THREE.InstancedBufferAttribute(new Float32Array(items.map(o => o.sign)), 1)); }
      const om = new THREE.InstancedMesh(geo, [trimMat, glassMat, signMat][kind], count);
      let i = 0;
      l.forEach((h, k) => {
        const from = i;
        for (const o of all[k]) if (layer(o) === kind) {
          M.compose(new THREE.Vector3(o.x, o.y, o.z), Q.setFromAxisAngle(Y, o.yaw), new THREE.Vector3(o.w, o.h, 1));
          om.setMatrixAt(i, M);
          om.setColorAt(i, typeof o.col === 'string' ? col.set(o.col) : col.setRGB(o.col[0], o.col[1], o.col[2], THREE.SRGBColorSpace));
          i++;
        }
        (h.farOpen ||= []).push({ mesh: om, from, saved: om.instanceMatrix.array.slice(from * 16, i * 16) });
      });
      om.receiveShadow = true; om.computeBoundingSphere(); group.add(om);
    }
  }

  const part = (d, color, rough, metal) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(d.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(d.n, 3));
    const mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }), MAXDOORS);
    mesh.frustumCulled = false; mesh.count = 0; group.add(mesh); return mesh;
  };
  out.parts = [part(DOOR.leaf, 0xffffff, 0.75, 0), part(DOOR.handle, 0xc9a13b, 0.35, 0.8)];
  group.updateMatrixWorld(true);
  return out;
}

const _m = new THREE.Matrix4(), _rot = new THREE.Matrix4(), _zero = new THREE.Matrix4().makeScale(0, 0, 0), _s = new THREE.Vector3(1, DH / 2.1, DW / 0.9);
function placeDoor(out, d, i) {
  const t = d.open * d.open * (3 - 2 * d.open);
  _m.copy(d.m).multiply(_rot.makeRotationY(t * 1.65)).scale(_s);
  for (const p of out.parts) { p.setMatrixAt(i, _m); p.instanceMatrix.needsUpdate = true; }
  out.parts[0].setColorAt(i, d.color); out.parts[0].instanceColor.needsUpdate = true;
}

function setOpenings(h, show) {
  for (const p of h.farOpen || []) {
    const a = p.mesh.instanceMatrix.array, i = p.from * 16;
    if (show) a.set(p.saved, i); else a.fill(0, i, i + p.saved.length);
    p.mesh.instanceMatrix.needsUpdate = true;
  }
}

function raise(out, h) {
  const acc = out.mats.map(() => new Acc()), colliders = [], doors = [], rooms = [], items = [];
  buildHouse(h, ...acc, colliders, doors, rooms, out.furn, items);
  const meshes = acc.map((a, i) => a.mesh(out.mats[i], i !== 2 && i !== 3)).filter(Boolean);
  for (const m of meshes) { m.updateMatrix(); out.group.add(m); m.updateMatrixWorld(true); }
  // المصادمات تُضاف مرة واحدة ثم تُعطَّل وتُفعَّل
  if (!h.parts) h.parts = colliders.map(c => { out.statics.addBox(c.x0, c.z0, c.x1, c.z1, c.y1, c.y0); const it = out.statics.items[out.statics.items.length - 1]; it.on = it.y1; return it; });
  for (const it of h.parts) it.y1 = it.on;
  h.solid.on ??= h.solid.y1; h.solid.y1 = -1e9;
  h.far.setMatrixAt(h.slot, _zero); h.far.instanceMatrix.needsUpdate = true;
  setOpenings(h, false);
  out.live.set(h, { meshes, door: doors[0], room: rooms[0], items });
  out.dirty = true;
}

function drop(out, h) {
  const v = out.live.get(h);
  for (const m of v.meshes) { out.group.remove(m); m.geometry.dispose(); }
  for (const it of h.parts) it.y1 = -1e9;
  h.solid.y1 = h.solid.on;
  h.far.setMatrixAt(h.slot, h.farM); h.far.instanceMatrix.needsUpdate = true;
  setOpenings(h, true);
  out.live.delete(h);
  out.dirty = true;
}

const gap = (h, p) => Math.hypot(Math.max(h.x0 - p.x, 0, p.x - h.x1), Math.max(h.z0 - p.z, 0, p.z - h.z1));

export function updateHouses(out, pos, dt, audio) {
  if (!out.parts) return;
  if (out.stale) { // اكتمل تحميل الأثاث: تُعاد البيوت القريبة به
    for (const h of [...out.live.keys()]) { drop(out, h); h.parts = null; } // مصادماتها القديمة معطّلة من drop
    out.stale = false; out.timer = 0;
  }
  out.timer -= dt;
  if (out.timer <= 0) {
    out.timer = 0.15;
    for (const h of [...out.live.keys()]) if (gap(h, pos) > FAR) drop(out, h);
    const near = [], gx = Math.floor(pos.x / GRID), gz = Math.floor(pos.z / GRID);
    for (let i = gx - 2; i <= gx + 2; i++) for (let j = gz - 2; j <= gz + 2; j++) for (const h of out.grid.get(i + ',' + j) || []) if (!out.live.has(h)) { const d = gap(h, pos); if (d < NEAR) near.push([d, h]); }
    near.sort((a, b) => a[0] - b[0]);
    for (const [d, h] of near.slice(0, 6)) if (out.live.size < MAXDOORS) raise(out, h);
  }
  let i = 0;
  for (const v of out.live.values()) {
    const d = v.door;
    const want = (pos.x - d.x) ** 2 + (pos.z - d.z) ** 2 < 6.5 && Math.abs(pos.y - d.y) < 2 ? 1 : 0;
    if (want !== d.target) { d.target = want; if (want && d.open < 0.2 && audio) audio.play('door', 0.18, 1.2, new THREE.Vector3(d.x, d.y + 1.5, d.z)); }
    let moved = out.dirty;
    if (d.open !== d.target) { d.open = d.target > d.open ? Math.min(d.target, d.open + dt * 2) : Math.max(d.target, d.open - dt * 1.4); moved = true; }
    if (moved) placeDoor(out, d, i);
    i++;
  }
  if (out.dirty && out.furn) placeFurniture(out.furn, [...out.live.values()].flatMap(v => v.items));
  if (out.dirty) { for (const p of out.parts) p.count = i; out.rooms.length = 0; for (const v of out.live.values()) out.rooms.push(v.room); out.dirty = false; }
}
