// Walk-in shops: grocery, supermarket, jewellery, phones, pharmacy, bakery, perfume, clothes and electronics.
// Each shop is a real room (floor, walls, ceiling, shelves, counters, cash desk, lights) behind a glass front with
// automatic sliding doors that open when the player (or the camera, when driving past) comes close and close again.
// citygen.js decides where the shops stand (block.shops); this file turns them into meshes and colliders.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY_H, CURB_H } from './worldgen.js';

const BASE = CITY_H + CURB_H;
const CELL = 1 / 8;                      // atlas cells: 0 flat, 1 grocery, 2 tech, 3 jewellery, 4 clothes, 5 pharmacy, 6 bakery, 7 perfume
const GROC = 1, TECH = 2, JEW = 3, CLO = 4, PHA = 5, BAK = 6, PER = 7;
const CH = 3.6;                          // ceiling height inside

export const SHOP_TYPES = {
  grocery:     { name: 'بقالة الحيل',            wall: [0.95, 0.93, 0.85], floor: [0.82, 0.80, 0.74], frame: [0.12, 0.12, 0.13], sign: ['#1b7a3a', '#ffffff'] },
  supermarket: { name: 'مركز لولو الشرقية',      wall: [0.96, 0.96, 0.94], floor: [0.72, 0.72, 0.70], frame: [0.10, 0.12, 0.14], sign: ['#c8202d', '#ffffff'] },
  jewelry:     { name: 'فضيات وخناجر عُمان',       wall: [0.10, 0.12, 0.25], floor: [0.90, 0.88, 0.84], frame: [0.72, 0.55, 0.18], sign: ['#0d1230', '#e9c46a'] },
  phones:      { name: 'عالم الجوالات',         wall: [0.92, 0.94, 0.97], floor: [0.80, 0.82, 0.85], frame: [0.10, 0.10, 0.12], sign: ['#0a4fa8', '#ffffff'] },
  pharmacy:    { name: 'صيدلية الشفاء',         wall: [0.93, 0.97, 0.94], floor: [0.85, 0.90, 0.86], frame: [0.12, 0.45, 0.25], sign: ['#ffffff', '#12894a'] },
  bakery:      { name: 'مخبز وحلوى عُمانية',   wall: [0.95, 0.85, 0.70], floor: [0.60, 0.45, 0.32], frame: [0.35, 0.2, 0.1],   sign: ['#7a3e12', '#ffe9b8'] },
  perfume:     { name: 'مبخرة اللبان العماني',     wall: [0.15, 0.10, 0.07], floor: [0.25, 0.20, 0.15], frame: [0.62, 0.45, 0.15], sign: ['#1a120b', '#e0b252'] },
  clothes:     { name: 'دشاديش وكمم الأصالة',         wall: [0.96, 0.90, 0.92], floor: [0.75, 0.65, 0.55], frame: [0.10, 0.10, 0.12], sign: ['#8a1c5a', '#ffffff'] },
  electronics: { name: 'إلكترونيات النخبة',     wall: [0.08, 0.10, 0.14], floor: [0.30, 0.32, 0.35], frame: [0.08, 0.08, 0.1],  sign: ['#10151f', '#35c2ff'] },
};
const TYPE_KEYS = Object.keys(SHOP_TYPES);

// ------------------------------------------------------------------------------------------------ textures
function rng32(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

function makeAtlas() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 256;
  const x = c.getContext('2d'), R = rng32(91);
  const hsl = (h, s, l) => `hsl(${Math.floor(h)},${Math.floor(s)}%,${Math.floor(l)}%)`;
  const cell = (i, bg, fn) => { x.save(); x.translate(i * 256, 0); x.beginPath(); x.rect(0, 0, 256, 256); x.clip(); x.fillStyle = bg; x.fillRect(0, 0, 256, 256); fn(); x.restore(); };
  const rows = (n, fn) => { const h = 256 / n; for (let r = 0; r < n; r++) { fn(r, r * h, h); x.fillStyle = 'rgba(0,0,0,0.55)'; x.fillRect(0, r * h + h - 5, 256, 5); } };
  cell(0, '#ffffff', () => {});
  cell(1, '#3a342c', () => rows(6, (r, y, h) => { let u = 4; while (u < 250) { const w = 12 + R() * 16; x.fillStyle = hsl(R() * 360, 60 + R() * 35, 38 + R() * 28); x.fillRect(u, y + 8 + R() * 6, w - 2, h - 18); x.fillStyle = 'rgba(255,255,255,0.35)'; x.fillRect(u + 2, y + h * 0.4, w - 6, 6); u += w; } }));
  cell(2, '#15181d', () => rows(7, (r, y, h) => { let u = 4; while (u < 250) { const w = 15 + R() * 8; const k = R(); x.fillStyle = k < 0.35 ? '#e9ecf2' : k < 0.6 ? '#20242c' : k < 0.8 ? '#1d6fe0' : '#8a8f99'; x.fillRect(u, y + 6, w - 3, h - 14); x.fillStyle = k < 0.35 ? '#1a1d24' : '#5fd0ff'; x.fillRect(u + 2, y + 9, w - 7, (h - 20) * 0.55); u += w; } }));
  cell(3, '#22307a', () => rows(4, (r, y, h) => { x.fillStyle = '#3a4a9c'; x.fillRect(0, y, 256, h - 5); for (let k = 0; k < 14; k++) { const u = 8 + k * 18 + R() * 4, g = R() < 0.65; x.fillStyle = g ? '#f1c453' : '#dfe6ef'; x.beginPath(); x.arc(u, y + h * 0.5 + R() * 6, 4 + R() * 4, 0, 7); x.fill(); x.strokeStyle = g ? '#fff3b0' : '#ffffff'; x.lineWidth = 1.5; x.stroke(); if (R() < 0.4) { x.fillStyle = '#ff3b6b'; x.fillRect(u - 2, y + h * 0.5 - 12, 4, 4); } } }));
  cell(4, '#2b2622', () => { for (let u = 0; u < 256; u += 11) { const w = 8 + R() * 6; x.fillStyle = hsl(R() * 360, 35 + R() * 50, 45 + R() * 30); x.fillRect(u, 20 + R() * 20, w, 150 + R() * 40); } x.fillStyle = '#c9ccd2'; x.fillRect(0, 12, 256, 5); });
  cell(5, '#e9efec', () => rows(6, (r, y, h) => { let u = 4; while (u < 250) { const w = 12 + R() * 14; const k = R(); x.fillStyle = k < 0.4 ? '#ffffff' : k < 0.7 ? '#2d9d5b' : k < 0.88 ? '#3f7fd0' : '#f0b13a'; x.fillRect(u, y + 8, w - 2, h - 18); x.fillStyle = 'rgba(0,120,70,0.4)'; x.fillRect(u + 2, y + h * 0.45, w - 6, 5); u += w; } }));
  cell(6, '#6a4524', () => rows(4, (r, y, h) => { for (let u = 6; u < 252; u += 28) { x.fillStyle = hsl(24 + R() * 18, 55 + R() * 25, 36 + R() * 26); x.beginPath(); x.ellipse(u + 12, y + h * 0.58, 12 + R() * 4, 9 + R() * 3, 0, 0, 7); x.fill(); x.fillStyle = 'rgba(255,240,200,0.4)'; x.fillRect(u + 6, y + h * 0.4, 10, 3); } x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(0, y, 256, 6); }));
  cell(7, '#1b130c', () => rows(4, (r, y, h) => { for (let u = 6; u < 252; u += 17) { const bh = 24 + R() * 22; x.fillStyle = hsl(30 + R() * 30, 55 + R() * 30, 36 + R() * 25); x.fillRect(u, y + h - 8 - bh, 11, bh); x.fillStyle = '#e9c46a'; x.fillRect(u + 3, y + h - 12 - bh, 5, 5); x.fillStyle = 'rgba(255,255,255,0.35)'; x.fillRect(u + 2, y + h - 6 - bh, 2, bh - 6); } }));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

function makeSignAtlas(shops) {
  const rows = Math.max(1, Math.ceil(shops.length / 2));
  const c = document.createElement('canvas'); c.width = 1024; c.height = rows * 96;
  const x = c.getContext('2d');
  shops.forEach((s, i) => {
    const T = SHOP_TYPES[s.type], cx = (i % 2) * 512, cy = Math.floor(i / 2) * 96;
    x.fillStyle = T.sign[0]; x.fillRect(cx, cy, 512, 96);
    x.strokeStyle = T.sign[1]; x.lineWidth = 3; x.strokeRect(cx + 7, cy + 7, 498, 82);
    x.fillStyle = T.sign[1]; x.font = 'bold 50px Tahoma, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'rtl';
    x.fillText(T.name, cx + 256, cy + 50, 470);
    s.signUV = [cx / 1024, 1 - (cy + 96) / c.height, (cx + 512) / 1024, 1 - cy / c.height];
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// ------------------------------------------------------------------------------------------------ geometry
class Acc {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; }
  quad(a, b, c, d, n, cell, col, uvr) {
    const i = this.pos.length / 3;
    for (const p of [a, b, c, d]) { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.col.push(col[0], col[1], col[2]); }
    if (uvr) this.uv.push(uvr[0], uvr[1], uvr[2], uvr[1], uvr[2], uvr[3], uvr[0], uvr[3]);
    else if (cell === 0) this.uv.push(0.03, 0.5, 0.03, 0.5, 0.03, 0.5, 0.03, 0.5);
    else { const u0 = cell * CELL + 0.002, u1 = (cell + 1) * CELL - 0.002; this.uv.push(u0, 0.01, u1, 0.01, u1, 0.99, u0, 0.99); }
    // wind the triangles so the front faces the way the normal says, whichever order the corners came in
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
    if (gx * n[0] + gy * n[1] + gz * n[2] >= 0) this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    else this.idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }
  // an axis aligned box: goods = { px|nx|py|pz|nz: cell }, the bottom is never drawn
  box(x0, y0, z0, x1, y1, z1, col, goods = {}) {
    // كل صندوق يكبر أجزاء من المليمتر بمقدار مختلف: الأوجه المتطابقة كانت تتنازع الظهور وتومض
    const e = (this.n = ((this.n || 0) + 7) % 17 + 1) * 0.0004; x0 -= e; y0 -= e; z0 -= e; x1 += e; y1 += e; z1 += e;
    const g = k => goods[k] || 0;
    this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], g('px'), col);
    this.quad([x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [-1, 0, 0], g('nx'), col);
    this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0], g('py'), col);
    this.quad([x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [0, 0, 1], g('pz'), col);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], g('nz'), col);
  }
  geometry() {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

// ------------------------------------------------------------------------------------------------ one shop
// local frame: u across the front (to the right of someone standing outside), v into the shop, y up from BASE
function buildShop(shop, A, GL, LT, SG, colliders, doors) {
  const T = SHOP_TYPES[shop.type];
  const { W, D } = shop, n = shop.n, r = [-n[1], n[0]];
  const fx = shop.fx, fz = shop.fz;                     // middle of the front edge
  const ox = fx - r[0] * W / 2, oz = fz - r[1] * W / 2; // front, left corner
  const P = (u, v) => [ox + r[0] * u + n[0] * v, oz + r[1] * u + n[1] * v];
  const fa = { '+u': r, '-u': [-r[0], -r[1]], '+v': n, '-v': [-n[0], -n[1]] };
  const key = f => { if (f === 'top') return 'py'; const d = fa[f]; return d[0] > 0.5 ? 'px' : d[0] < -0.5 ? 'nx' : d[1] > 0.5 ? 'pz' : 'nz'; };
  // a box in local coordinates (solid ones also stop the player)
  const lb = (u0, u1, v0, v1, y0, y1, col, goods = [], solid = true, acc = A) => {
    const [ax, az] = P(u0, v0), [bx, bz] = P(u1, v1);
    const gx0 = Math.min(ax, bx), gx1 = Math.max(ax, bx), gz0 = Math.min(az, bz), gz1 = Math.max(az, bz);
    const gd = {}; for (const g of goods) gd[key(g.f)] = g.cell;
    acc.box(gx0, BASE + y0, gz0, gx1, BASE + y1, gz1, col, gd);
    if (solid && y1 - y0 > 0.25) colliders.push({ x0: gx0, z0: gz0, x1: gx1, z1: gz1, y1: BASE + y1 });
  };
  const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
  const wall = T.wall, frame = T.frame, dark = [0.07, 0.07, 0.08], wood = [0.45, 0.30, 0.17], white = [0.93, 0.93, 0.92];
  const cc = W / 2, DW = 1.3;                           // door centre and half opening

  // floor, ceiling, roof, perimeter walls
  lb(0, W, 0, D, -0.02, 0.02, T.floor, [], false);
  lb(0, W, 0, D, CH, CH + 0.3, shade(wall, 0.85), [], false);
  lb(0, W, 0, D, CH + 0.3, CH + 0.34, [0.35, 0.35, 0.36], [], false);
  { // the underside of the ceiling (boxes have no bottom face)
    const c0 = P(0, 0), c1 = P(W, 0), c2 = P(W, D), c3 = P(0, D), yc = BASE + CH, cl = shade(wall, 0.95);
    A.quad([c0[0], yc, c0[1]], [c1[0], yc, c1[1]], [c2[0], yc, c2[1]], [c3[0], yc, c3[1]], [0, -1, 0], 0, cl);
  }
  lb(0, 0.15, 0, D, 0, CH + 1.2, wall); lb(W - 0.15, W, 0, D, 0, CH + 1.2, wall); lb(0.15, W - 0.15, D - 0.2, D, 0, CH + 1.2, wall);
  lb(0.15, W - 0.15, 0, 0.3, CH - 0.2, CH + 1.2, shade(frame, 1), [], false);       // sign band
  lb(0, cc - DW, 0, 0.25, 0, 0.45, shade(frame, 1.4), [], false);                   // stall riser, either side of the doorway
  lb(cc + DW, W, 0, 0.25, 0, 0.45, shade(frame, 1.4), [], false);
  // ceiling light strips
  for (let k = 1; k <= 3; k++) lb(1.2, W - 1.2, D * k / 4 - 0.08, D * k / 4 + 0.08, CH - 0.06, CH, [1.5, 1.42, 1.22], [], false, LT);

  // الظهر المطل على الساحة: باب خدمة ونافذتان عاليتان ومكيّف بدل جدار أصمّ
  {
    const trim = [0.3, 0.31, 0.33], glass = [0.1, 0.15, 0.2];
    lb(0, W, D, D + 0.03, 0, 0.5, shade(frame, 1.4), [], false);
    lb(cc - 0.55, cc + 0.55, D, D + 0.05, 0, 2.2, trim, [], false);
    for (const u of [W * 0.22, W * 0.78]) { lb(u - 0.7, u + 0.7, D, D + 0.04, 2.1, 2.9, glass, [], false); lb(u - 0.78, u + 0.78, D, D + 0.1, 2.02, 2.1, trim, [], false); }
    lb(W * 0.22 - 0.45, W * 0.22 + 0.45, D, D + 0.32, 3.2, 3.85, [0.7, 0.71, 0.72], [], false);
  }
  // الجدار الجانبي لمحل الركن: واجهة زجاجية ولافتة الاسم كي لا يقابل الشارعَ جدارٌ أبيض
  if (shop.end) {
    const high = r[0] * shop.end > 0.5, o = high ? W : -0.0, d = high ? 1 : -1; // الجهة الخارجية على محور u
    const out = (a, b, v0, v1, y0, y1, col) => lb(Math.min(o + a * d, o + b * d), Math.max(o + a * d, o + b * d), v0, v1, y0, y1, col, [], false);
    out(0, 0.05, 0, D, 0, 0.55, shade(frame, 1.4)); out(0, 0.1, 0, D, CH - 0.2, CH + 0.05, frame);
    for (const v of [2.6, 6.8, 11]) {
      out(0, 0.03, v - 1.6, v + 1.6, 0.9, 2.8, [0.1, 0.17, 0.23]);
      for (const m of [v - 1.6, v, v + 1.6]) out(0, 0.07, m - 0.05, m + 0.05, 0.85, 2.85, frame);
      out(0, 0.07, v - 1.65, v + 1.65, 0.82, 0.9, frame); out(0, 0.07, v - 1.65, v + 1.65, 2.8, 2.88, frame);
    }
    const us = o + d * 0.04, a = P(us, high ? 3 : 11), b = P(us, high ? 11 : 3), ya = BASE + CH + 0.05, yb = BASE + CH + 1.1, nn = [r[0] * d, 0, r[1] * d];
    SG.quad([a[0], ya, a[1]], [b[0], ya, b[1]], [b[0], yb, b[1]], [a[0], yb, a[1]], nn, 0, [1, 1, 1], shop.signUV);
  }

  // glass front: fixed panes either side of the door and above it, with mullions
  const gz = 0.12, y0 = 0.45, y1 = CH - 0.2;
  const gpane = (u0, u1, ya, yb) => { const a = P(u0, gz), b = P(u1, gz); GL.quad([a[0], BASE + ya, a[1]], [b[0], BASE + ya, b[1]], [b[0], BASE + yb, b[1]], [a[0], BASE + yb, a[1]], [-n[0], 0, -n[1]], 0, [1, 1, 1]); };
  gpane(0.15, cc - DW, y0, y1); gpane(cc + DW, W - 0.15, y0, y1); gpane(cc - DW, cc + DW, 2.5, y1);
  const mull = u => lb(u - 0.04, u + 0.04, 0.06, 0.2, 0.4, y1, frame, [], false);
  const nL = Math.max(1, Math.round((cc - DW) / 1.9)), nR = nL;
  for (let k = 0; k <= nL; k++) mull(0.15 + (cc - DW - 0.15) * k / nL);
  for (let k = 0; k <= nR; k++) mull(cc + DW + (W - 0.15 - cc - DW) * k / nR);
  lb(cc - DW, cc + DW, 0.05, 0.2, 2.5, 2.6, frame, [], false);                       // door header
  // front collisions: two solid pieces and the open doorway between them
  const [qa, qb] = [P(0, 0), P(cc - DW, 0.3)], [qc, qd] = [P(cc + DW, 0), P(W, 0.3)];
  colliders.push({ x0: Math.min(qa[0], qb[0]), z0: Math.min(qa[1], qb[1]), x1: Math.max(qa[0], qb[0]), z1: Math.max(qa[1], qb[1]), y1: BASE + CH + 1.2 });
  colliders.push({ x0: Math.min(qc[0], qd[0]), z0: Math.min(qc[1], qd[1]), x1: Math.max(qc[0], qd[0]), z1: Math.max(qc[1], qd[1]), y1: BASE + CH + 1.2 });
  // cut the stall riser out of the doorway: draw a threshold strip over it
  lb(cc - DW, cc + DW, 0, 0.3, 0, 0.03, shade(T.floor, 0.8), [], false);

  // sign
  {
    const [sa, sb] = [P(0.5, -0.03), P(W - 0.5, -0.03)], ya = BASE + CH - 0.1, yb = BASE + CH + 1.0, u = shop.signUV;
    SG.quad([sa[0], ya, sa[1]], [sb[0], ya, sb[1]], [sb[0], yb, sb[1]], [sa[0], yb, sa[1]], [n[0] * -1, 0, n[1] * -1], 0, [1, 1, 1], u);
  }

  // furniture --------------------------------------------------------------------------------------------
  const shelf = (u0, u1, v0, v1, h, cell, faces, col = shade(wall, 0.7)) => lb(u0, u1, v0, v1, 0, h, col, faces.map(f => ({ f, cell })));
  const counter = (u0, u1, v0, v1, col, cell = 0, faces = []) => lb(u0, u1, v0, v1, 0, 1.0, col, faces.map(f => ({ f, cell })));
  const desk = (u, v) => { lb(u - 0.3, u + 0.3, v - 0.25, v + 0.25, 1.0, 1.1, dark, [], false); lb(u - 0.27, u + 0.27, v - 0.02, v + 0.02, 1.1, 1.45, dark, [{ f: '-v', cell: TECH }, { f: '+v', cell: TECH }], false); };
  const wallsAll = (h, cell, vs = 3.2) => {
    shelf(0.4, W - 0.4, D - 0.7, D - 0.2, h, cell, ['-v']);
    shelf(0.15, 0.65, vs, D - 0.7, h * 0.85, cell, ['+u']); shelf(W - 0.65, W - 0.15, vs, D - 0.7, h * 0.85, cell, ['-u']);
  };
  const till = (u, v) => { counter(u - 1.6, u + 1.6, v - 0.4, v + 0.4, wood); desk(u, v); };

  switch (shop.type) {
    case 'grocery': case 'supermarket': {
      wallsAll(2.5, GROC, 3.6);
      const nI = shop.type === 'supermarket' ? 3 : 2;
      for (let k = 1; k <= nI; k++) { const u = W * k / (nI + 1); shelf(u - 0.5, u + 0.5, 4.4, D - 3.2, 1.6, GROC, ['+u', '-u'], [0.72, 0.62, 0.45]); }
      shelf(0.15, 0.75, 1.0, 3.3, 2.1, PHA, ['+u'], [0.85, 0.9, 0.95]);
      counter(W - 5, W - 2, 1.5, 2.4, wood); desk(W - 3.5, 1.9);
      lb(W - 1.6, W - 1.1, 1.0, 1.5, 0, 0.8, [0.9, 0.5, 0.1]);
      break;
    }
    case 'jewelry': {
      shelf(0.4, W - 0.4, D - 0.7, D - 0.2, 2.6, JEW, ['-v'], wood); shelf(0.15, 0.6, 3.5, D - 0.7, 2.3, JEW, ['+u'], wood); shelf(W - 0.6, W - 0.15, 3.5, D - 0.7, 2.3, JEW, ['-u'], wood);
      lb(2, W - 2, 3.4, 4.4, 0, 1.05, dark, [{ f: 'top', cell: JEW }, { f: '-v', cell: JEW }, { f: '+v', cell: JEW }]);
      lb(2.5, W - 2.5, 7.2, 8.2, 0, 1.05, dark, [{ f: 'top', cell: JEW }, { f: '-v', cell: JEW }, { f: '+v', cell: JEW }]);
      till(cc, D - 2.2);
      break;
    }
    case 'phones': {
      wallsAll(2.4, TECH, 3.2);
      for (const v of [3.6, 6.6, 9.6]) for (const u of [2.6, W / 2, W - 2.6]) lb(u - 1.1, u + 1.1, v - 0.5, v + 0.5, 0, 0.95, white, [{ f: 'top', cell: TECH }]);
      till(cc, D - 2.6);
      break;
    }
    case 'pharmacy': {
      wallsAll(2.4, PHA, 5.2);
      lb(1, W - 1, 3.6, 4.5, 0, 1.0, white, [{ f: '-v', cell: PHA }, { f: 'top', cell: PHA }]);
      for (const u of [W / 3, 2 * W / 3]) shelf(u - 0.45, u + 0.45, 6.2, D - 2.6, 1.8, PHA, ['+u', '-u'], white);
      desk(cc, 5.0);
      break;
    }
    case 'bakery': {
      shelf(0.4, W - 0.4, D - 0.7, D - 0.2, 2.4, BAK, ['-v'], wood); shelf(0.15, 0.65, 4, D - 0.7, 2.0, BAK, ['+u'], wood);
      lb(1, W - 3.5, 3.0, 4.0, 0, 1.1, wood, [{ f: '-v', cell: BAK }, { f: 'top', cell: BAK }]);
      lb(W - 3.2, W - 1, 2.2, 3.0, 0, 1.0, wood); desk(W - 2.1, 2.6);
      for (const u of [3.5, 8.5]) lb(u - 0.6, u + 0.6, 7.5, 8.5, 0, 0.8, wood, [{ f: 'top', cell: BAK }]);
      break;
    }
    case 'perfume': {
      wallsAll(2.6, PER, 3.2);
      lb(cc - 2.2, cc + 2.2, 5.8, 7.4, 0, 0.95, dark, [{ f: 'top', cell: PER }, { f: '-v', cell: PER }, { f: '+v', cell: PER }]);
      till(cc, D - 2.4);
      break;
    }
    case 'clothes': {
      wallsAll(2.4, CLO, 3.2);
      for (const v of [4.4, 7.2, 10.0]) for (const u of [3, W - 3]) lb(u - 1.4, u + 1.4, v - 0.1, v + 0.1, 0.25, 1.95, [0.7, 0.7, 0.72], [{ f: '-v', cell: CLO }, { f: '+v', cell: CLO }]);
      till(W - 3.2, 1.9);
      break;
    }
    default: { // electronics
      wallsAll(2.6, TECH, 3.2);
      for (const v of [4.0, 7.0]) for (const u of [3, W / 2, W - 3]) lb(u - 1.0, u + 1.0, v - 0.5, v + 0.5, 0, 0.9, [0.15, 0.17, 0.2], [{ f: 'top', cell: TECH }]);
      till(cc, D - 2.6);
    }
  }

  // automatic doors: two glass leaves that slide apart behind the fixed panes
  const [dx, dz] = P(cc, 0.1);
  // الورقتان موضعان فقط؛ رسمهما دفعة واحدة مع كل الأبواب (انظر drawLeaves)
  const L = { position: new THREE.Vector3() }, Rr = { position: new THREE.Vector3() };
  // the leaves are modelled along local +x: turn that onto the shop's u axis
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-r[1], r[0]));
  const color = new THREE.Color(...SHOP_TYPES[shop.type].frame);
  const base = [P(cc - DW / 2, 0.1), P(cc + DW / 2, 0.1)];
  L.position.set(base[0][0], BASE, base[0][1]); Rr.position.set(base[1][0], BASE, base[1][1]);
  doors.push({ L, R: Rr, q, color, seen: true, bx: [base[0], base[1]], r, n, ox, oz, cc, open: 0, hold: 0, x: dx, z: dz, was: 0 });
}

// ------------------------------------------------------------------------------------------------ everything
export function buildShops(city) {
  const shops = [];
  for (const b of city.blocks) if (b.shops) for (const s of b.shops) shops.push(s);
  const group = new THREE.Group(); group.name = 'shops';
  const out = { group, colliders: [], doors: [], count: shops.length };
  if (!shops.length) return out;

  const atlas = makeAtlas(), signTex = makeSignAtlas(shops);
  const A = new Acc(), GL = new Acc(), LT = new Acc(), SG = new Acc();
  const opaque = new THREE.MeshStandardMaterial({ map: atlas, vertexColors: true, roughness: 0.72, metalness: 0.0 });
  opaque.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.34; // lit from inside by the ceiling lights'); };
  opaque.customProgramCacheKey = () => 'shopinterior';
  const glassMat = new THREE.MeshPhysicalMaterial({ forceSinglePass: true, color: 0xbfe2ee, roughness: 0.04, metalness: 0.0, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6, clearcoat: 1 });
  glassMat.defines.KEEP_SPEC = ''; // اللمعان يبقى في الوضع الخفيف
  const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const signMat = new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false });

  // door leaf geometry, modelled along +x from its middle
  const pw = 1.3, ph = 2.5, fr = 0.07;
  const panelGlass = new THREE.PlaneGeometry(pw - 2 * fr, ph - 2 * fr); panelGlass.translate(0, ph / 2, 0);
  const fb = (w, h, x, y) => { const g = new THREE.BoxGeometry(w, h, 0.05); g.translate(x, y, 0); return g; };
  const panelFrame = mergeGeometries([fb(pw, fr, 0, fr / 2), fb(pw, fr, 0, ph - fr / 2), fb(fr, ph, -pw / 2 + fr / 2, ph / 2), fb(fr, ph, pw / 2 - fr / 2, ph / 2), fb(0.04, 0.9, 0, 1.0)]);
  const frameMat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.7 });

  for (const s of shops) buildShop(s, A, GL, LT, SG, out.colliders, out.doors);
  const leaves = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, out.doors.length * 2); m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(m); return m; };
  out.leafGlass = leaves(panelGlass, glassMat); out.leafFrame = leaves(panelFrame, frameMat);
  out.leafGlass.renderOrder = 3;
  drawLeaves(out);

  const mk = (acc, mat, shadow) => { const g = acc.geometry(); if (!g) return; const m = new THREE.Mesh(g, mat); m.castShadow = shadow; m.receiveShadow = shadow; group.add(m); return m; };
  mk(A, opaque, true); mk(LT, lightMat, false); mk(SG, signMat, false);
  const gm = mk(GL, glassMat, false); if (gm) gm.renderOrder = 3;
  group.updateMatrixWorld(true);
  out.signMat = signMat; out.lightMat = lightMat;
  return out;
}

const _m = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1);
// يرص أوراق الأبواب القريبة وحدها في أول الدفعتين
function drawLeaves(sh) {
  let n = 0;
  for (const d of sh.doors) {
    if (!d.seen) continue;
    for (let k = 0; k < 2; k++) {
      const leaf = k ? d.R : d.L;
      if (!d.open) leaf.position.set(d.bx[k][0], CITY_H + CURB_H, d.bx[k][1]);
      _m.compose(leaf.position, d.q, _one);
      sh.leafGlass.setMatrixAt(n, _m); sh.leafFrame.setMatrixAt(n, _m); sh.leafFrame.setColorAt(n, d.color); n++;
    }
  }
  for (const m of [sh.leafGlass, sh.leafFrame]) { m.count = n; m.instanceMatrix.needsUpdate = true; }
  if (sh.leafFrame.instanceColor) sh.leafFrame.instanceColor.needsUpdate = true;
}

const SPEED = 2.4;       // metres per second each leaf slides
const TRAVEL = 1.15;     // how far a leaf slides
export function updateShops(sh, pos, dt, audio) {
  if (!sh || !sh.doors.length) return;
  let dirty = false;
  for (const d of sh.doors) {
    const dx = pos.x - d.x, dz = pos.z - d.z;
    const seen = dx * dx + dz * dz < (sh.leafR2 || 100 * 100); // ورقتا الباب البعيد لا تُرسمان
    if (d.seen !== seen) { d.seen = seen; dirty = true; }
    let want = 0;
    if (dx * dx + dz * dz < 36 * 36) {
      const du = dx * d.r[0] + dz * d.r[1], dv = dx * d.n[0] + dz * d.n[1];
      if (Math.abs(du) < 3.2 && dv > -3.4 && dv < 2.6 && Math.abs(pos.y - (CITY_H + CURB_H)) < 3) want = 1;
    }
    if (want) d.hold = 0.9; else d.hold = Math.max(0, d.hold - dt);
    const target = want || d.hold > 0 ? 1 : 0;
    if (target > 0.5 && d.was < 0.5 && d.open < 0.2 && audio) audio.play('door', 0.18, 1.5, new THREE.Vector3(d.x, CITY_H + 1.5, d.z));
    d.was = target;
    const prev = d.open;
    d.open += Math.sign(target - d.open) * Math.min(Math.abs(target - d.open), dt * SPEED / TRAVEL);
    if (d.open !== prev) {
      dirty = true;
      const o = d.open * d.open * (3 - 2 * d.open) * TRAVEL;
      d.L.position.set(d.bx[0][0] - d.r[0] * o, CITY_H + CURB_H, d.bx[0][1] - d.r[1] * o);
      d.R.position.set(d.bx[1][0] + d.r[0] * o, CITY_H + CURB_H, d.bx[1][1] + d.r[1] * o);
    }
  }
  if (dirty) drawLeaves(sh);
}
