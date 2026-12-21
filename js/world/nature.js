// Vegetation and street furniture: palms, trees, lamps, traffic lights, beach props, rocks, pier, gas station.
import * as THREE from 'three';
import { FOG } from './fogfar.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MODEL_URLS } from '../modelurls.js';
import { mulberry32, lerp } from '../util/noise.js';
import { CITY_H, CURB_H, STREET_HW, coastDist, coastXWest, regionMasks, BEACH_W, OASIS, oasisRadius } from './worldgen.js';
import { seeThrough } from './seethrough.js';
import { scatterFlora, buildFlora, planterGeometry, planterFlowers } from './flora.js';
import { cornicheAt, offsetPoint, atStair, DECK_Y } from './corniche.js';
import { applyWind } from './windsway.js';

const BASE = CITY_H + CURB_H;
const NEAR_LOD = 230; // palm/tree cells closer than this (centre distance) use the detailed Blender models

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4; return t;
}

function frondTexture() {
  return canvasTex(128, 512, (x, w, h) => {
    const r = mulberry32(5);
    x.clearRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) { // leaflets
      const v = 12 + i * 7, len = 52 * Math.sin(Math.min(1, v / h * 1.2) * Math.PI) + 8;
      for (const s of [-1, 1]) {
        const g = 70 + r() * 60, col = `rgb(${40 + r() * 30},${g + 30},${25 + r() * 20})`;
        x.strokeStyle = col; x.lineWidth = 3.2; x.lineCap = 'round';
        x.beginPath(); x.moveTo(w / 2, v); x.quadraticCurveTo(w / 2 + s * len * 0.5, v + 10, w / 2 + s * len, v + 26 + r() * 8); x.stroke();
      }
    }
    x.strokeStyle = '#6b6a3a'; x.lineWidth = 4; x.beginPath(); x.moveTo(w / 2, 0); x.lineTo(w / 2, h); x.stroke();
  });
}

function leafTexture() {
  return canvasTex(256, 256, (x, w, h) => {
    const r = mulberry32(9); x.clearRect(0, 0, w, h);
    for (let i = 0; i < 520; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 118; const px = w / 2 + Math.cos(a) * d, py = h / 2 + Math.sin(a) * d;
      const shade = 0.55 + 0.45 * (1 - py / h) + (r() - 0.5) * 0.25;
      x.fillStyle = `rgb(${(45 + r() * 25) * shade | 0},${(95 + r() * 45) * shade | 0},${(30 + r() * 20) * shade | 0})`;
      x.save(); x.translate(px, py); x.rotate(r() * 6.28); x.beginPath(); x.ellipse(0, 0, 7 + r() * 4, 3.5 + r() * 2, 0, 0, 7); x.fill(); x.restore();
    }
  });
}

function barkTexture() {
  return canvasTex(64, 128, (x, w, h) => {
    const r = mulberry32(3);
    for (let y = 0; y < h; y++) { const b = 95 + 40 * Math.abs(Math.sin(y / h * Math.PI * 8)) + r() * 18; x.fillStyle = `rgb(${b},${b * 0.86 | 0},${b * 0.7 | 0})`; x.fillRect(0, y, w, 1); }
    for (let i = 0; i < 300; i++) { x.fillStyle = `rgba(40,30,20,${r() * 0.3})`; x.fillRect(r() * w, r() * h, 2, 1 + r() * 3); }
  });
}

function palmGeometries() {
  // trunk: curved tapered tube, 10 m tall
  const H = 10, segs = 12, rad = 8, pos = [], uv = [], idx = [], nor = [];
  const curve = t => [Math.sin(t * 1.6) * 0.9 * t, t * H, 0];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, c = curve(t), r = lerp(0.3, 0.17, t) * (i === 0 ? 1.3 : 1);
    for (let k = 0; k <= rad; k++) {
      const a = k / rad * Math.PI * 2, nx = Math.cos(a), nz = Math.sin(a);
      pos.push(c[0] + nx * r, c[1], c[2] + nz * r); nor.push(nx, 0, nz); uv.push(k / rad, t * H / 1.2);
    }
  }
  for (let i = 0; i < segs; i++) for (let k = 0; k < rad; k++) { const a = i * (rad + 1) + k, b = a + rad + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const trunk = new THREE.BufferGeometry();
  trunk.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); trunk.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); trunk.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); trunk.setIndex(idx);
  // fronds
  const top = curve(1), fr = [], r = mulberry32(11);
  const F = 11;
  for (let f = 0; f < F; f++) {
    const ang = f / F * Math.PI * 2 + r() * 0.3, droop = f % 3 === 0 ? 1.4 : 0.6 + r() * 0.5, L = 4.2 + r() * 1.2;
    const p = [], u = [], n = [], ix = []; const S = 5;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    for (let s = 0; s <= S; s++) {
      const t = s / S; const out = t * L, y = 0.6 * t * L * (1 - t) * 1.3 - droop * t * t * L * 0.5;
      const w = Math.sin(Math.min(1, t * 1.1) * Math.PI) * 0.9 + 0.08;
      for (const side of [-1, 0, 1]) {
        const lx = side * w, ly = -Math.abs(side) * w * 0.35; // V fold
        const px = top[0] + ca * out - sa * lx, pz = top[2] + sa * out + ca * lx;
        p.push(px, top[1] + y + ly, pz); u.push((side + 1) / 2, t); n.push(0, 1, 0);
      }
    }
    for (let s = 0; s < S; s++) for (let c = 0; c < 2; c++) { const a = s * 3 + c, b = a + 3; ix.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setIndex(ix);
    g.computeVertexNormals();
    fr.push(g);
  }
  const crown = mergeGeometries(fr);
  // soften lighting: blend normals with upward
  const nn = crown.attributes.normal; for (let i = 0; i < nn.count; i++) { const y = Math.abs(nn.getY(i)); nn.setXYZ(i, nn.getX(i) * 0.4, y * 0.6 + 0.4, nn.getZ(i) * 0.4); }
  return { trunk, crown };
}

function treeGeometries() {
  const trunk = mergeGeometries([new THREE.CylinderGeometry(0.16, 0.28, 4.2, 7).translate(0, 2.1, 0), new THREE.CylinderGeometry(0.06, 0.12, 2.2, 5).rotateZ(0.7).translate(0.7, 3.8, 0), new THREE.CylinderGeometry(0.06, 0.12, 2.0, 5).rotateZ(-0.8).translate(-0.6, 3.6, 0.2)]);
  const r = mulberry32(21), quads = [];
  const center = new THREE.Vector3(0, 5.2, 0);
  for (let c = 0; c < 9; c++) {
    const a = r() * Math.PI * 2, el = (r() - 0.3) * 1.1, d = 1.4 + r() * 0.9;
    const cp = new THREE.Vector3(Math.cos(a) * Math.cos(el) * d, Math.sin(el) * d * 0.8, Math.sin(a) * Math.cos(el) * d).add(center);
    const sz = 2.6 + r() * 1.2;
    for (let k = 0; k < 3; k++) {
      const g = new THREE.PlaneGeometry(sz, sz); g.rotateY(k * Math.PI / 3 + a); g.rotateX((r() - 0.5) * 0.6); g.translate(cp.x, cp.y, cp.z);
      quads.push(g);
    }
  }
  const crown = mergeGeometries(quads);
  const p = crown.attributes.position, n = crown.attributes.normal, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).sub(center).normalize(); n.setXYZ(i, v.x, v.y * 0.8 + 0.25, v.z); }
  return { trunk, crown };
}

function lampGeometry() {
  const pole = new THREE.CylinderGeometry(0.08, 0.14, 8, 8).translate(0, 4, 0);
  const arm = new THREE.CylinderGeometry(0.05, 0.06, 2.2, 6).rotateX(Math.PI / 2).translate(0, 7.85, 1.05);
  const head = new THREE.BoxGeometry(0.42, 0.16, 0.75).translate(0, 7.8, 2.2);
  const base = new THREE.CylinderGeometry(0.22, 0.26, 0.6, 8).translate(0, 0.3, 0);
  const glass = new THREE.BoxGeometry(0.34, 0.05, 0.62).translate(0, 7.71, 2.2);
  return { body: mergeGeometries([pole, arm, head, base]), glass };
}

function benchGeometry() {
  const parts = [];
  for (let k = 0; k < 3; k++) parts.push(new THREE.BoxGeometry(1.8, 0.05, 0.12).translate(0, 0.45, -0.18 + k * 0.15));
  for (let k = 0; k < 2; k++) parts.push(new THREE.BoxGeometry(1.8, 0.12, 0.04).translate(0, 0.65 + k * 0.17, -0.27).rotateX(0));
  for (const s of [-0.75, 0.75]) parts.push(new THREE.BoxGeometry(0.06, 0.45, 0.5).translate(s, 0.22, -0.05), new THREE.BoxGeometry(0.06, 0.5, 0.05).translate(s, 0.65, -0.27));
  return mergeGeometries(parts);
}

function rockGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(1, 2); const p = g.attributes.position; const r = mulberry32(seed); const v = new THREE.Vector3();
  const bumps = Array.from({ length: 6 }, () => [new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), 0.15 + r() * 0.3]);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); let s = 1; for (const [d, a] of bumps) s += Math.max(0, v.dot(d)) ** 3 * a; s *= 0.85 + 0.15 * Math.sin(v.x * 7 + v.z * 5); p.setXYZ(i, v.x * s * 1.3, v.y * s * 0.7, v.z * s); }
  g.computeVertexNormals(); return g;
}

function placeInstanced(geo, mat, list, f, cast = true) {
  if (!list.length) return null;
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
  list.forEach((it, i) => { s.set(1, 1, 1); e.set(0, 0, 0); f(it, p, e, s); q.setFromEuler(e); m.compose(p, q, s); im.setMatrixAt(i, m); });
  im.castShadow = cast; im.receiveShadow = true; im.computeBoundingSphere(); im.frustumCulled = true;
  return im;
}

// Splits a big list of instances into spatial cells so frustum culling works and far cells can be hidden.
let CELL_SCALE = 1; // الوضع الخفيف: خلايا أكبر = أوامر رسم أقل (كل خلية ونوع = أمر رسم)
function cells(list, size = 500) {
  size *= CELL_SCALE;
  const m = new Map();
  for (const it of list) { const k = Math.floor(it.x / size) + ',' + Math.floor(it.z / size); if (!m.has(k)) m.set(k, []); m.get(k).push(it); }
  return [...m.values()];
}

// The gas station site on highway 7 (needed before the terrain is built so the ground can be levelled).
function highway7(net) {
  return net.edges.find(e => e.type === 'highway' && (net.nodes[e.a].kind === 'grid' || net.nodes[e.b].kind === 'grid'));
}
export function siteGas(net) {
  const e7 = highway7(net);
  let best = e7.pts[0]; for (const p of e7.pts) if (Math.abs(p.x - 900) < Math.abs(best.x - 900)) best = p;
  const gas = { x: best.x, z: best.z + 26, y: best.y };
  // المنصة المسطّحة: تشمل المحطة الجديدة (٤٤ × ٢٧ م) وورشة التظليل إلى جانبها
  gas.pad = { x: gas.x - 8, z: gas.z + 11.7, hx: 24.5, hz: 23.5 };
  gas.onPad = (x, z) => Math.abs(x - gas.pad.x) < gas.pad.hx && Math.abs(z - gas.pad.z) < gas.pad.hz;
  // نموذج المحطة (إحداثياته الأصلية x نحو الواجهة و z جانبي) يُدار ٩٠° فتواجه مظلته الطريق
  gas.O = { x: gas.x + 3.5, z: gas.z + 22.8 };
  gas.w = (xm, zm) => [gas.O.x + zm, gas.O.z - xm];
  // مسارا الدخول والخروج: كان بين الطريق وأرضية المحطة رمل تغوص فيه السيارات
  const roadZ = x => {
    let p = e7.pts[0], q = e7.pts[1];
    for (let k = 1; k < e7.pts.length; k++) { const a = e7.pts[k - 1], b = e7.pts[k]; if ((x - a.x) * (x - b.x) <= 0 && Math.abs(a.z - gas.z) < 80) { p = a; q = b; break; } }
    const t = q.x === p.x ? 0 : Math.max(0, Math.min(1, (x - p.x) / (q.x - p.x)));
    return { z: p.z + (q.z - p.z) * t, y: p.y + (q.y - p.y) * t };
  };
  gas.lanes = [-4, 7.5].map(dx => {
    const r = roadZ(gas.x + dx);
    return { x0: gas.x + dx - 4, x1: gas.x + dx + 4, z0: r.z + e7.hw - 0.4, z1: gas.z - 10.8, y0: r.y + 0.08, y1: gas.y + 0.06 };
  });
  gas.lane = (x, z) => {
    for (const l of gas.lanes) if (x > l.x0 && x < l.x1 && z > l.z0 && z < l.z1) return l.y0 + (l.y1 - l.y0) * (z - l.z0) / (l.z1 - l.z0);
    return null;
  };
  return gas;
}

export function buildNature(ctx) {
  CELL_SCALE = ctx.lowDetail ? 2.4 : 1;
  const { city, net, heightAt, urbanMat, arrays } = ctx;
  const group = new THREE.Group();
  const R = mulberry32(4242);
  const colliders = []; // {x,z,r}
  // city props stand on the city slabs; village props carry their own ground height
  const lampsAll = city.props.lamps.map(l => ({ ...l, y: l.y ?? BASE }));
  const palms = city.props.palms.map(p => ({ ...p, y: p.y ?? BASE }));
  const trees = city.props.trees.map(t => ({ ...t, y: t.y ?? BASE }));
  const benches = city.props.benches.map(b => ({ ...b, y: b.y ?? BASE }));
  const beachProps = { umbrellas: [], loungers: [], towers: [] };
  // distance from the nearest road edge (negative = on the carriageway), via a coarse segment grid
  const RG = 40, rgrid = new Map();
  for (const e of net.edges) for (let i = 1; i < e.pts.length; i++) {
    const a = e.pts[i - 1], b = e.pts[i], s = [a.x, a.z, b.x, b.z, e.hw];
    for (let gi = Math.floor((Math.min(a.x, b.x) - 30) / RG); gi <= Math.floor((Math.max(a.x, b.x) + 30) / RG); gi++)
      for (let gj = Math.floor((Math.min(a.z, b.z) - 30) / RG); gj <= Math.floor((Math.max(a.z, b.z) + 30) / RG); gj++) { const k = gi * 9973 + gj; let l = rgrid.get(k); if (!l) rgrid.set(k, l = []); l.push(s); }
  }
  const roadGap = (x, z) => {
    const l = rgrid.get(Math.floor(x / RG) * 9973 + Math.floor(z / RG)); let g = 99; if (!l) return g;
    for (const [ax, az, bx, bz, hw] of l) { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); g = Math.min(g, Math.hypot(x - ax - dx * t, z - az - dz * t) - hw); }
    return g;
  };

  // corniche palms + lamps + benches along the ring road on the city coast, beach umbrellas
  for (let z = -780; z <= 1100; z += 18) {
    let lo = -1700, hi = -900;
    for (let it = 0; it < 24; it++) { const mid = (lo + hi) / 2; if (coastDist(mid, z) < BEACH_W + 2) lo = mid; else hi = mid; }
    const xe = (lo + hi) / 2; // beach top edge
    const pz = z + R() * 4;
    const paved = cornicheAt(net.corniche || { pts: [{ z: 1e9 }, { z: -1e9 }] }, z); // حيث يوجد الممشى يُوزَّع أثاثه أدناه
    if (!paved) {
      palms.push({ x: xe - 5, z: pz, s: 0.85 + R() * 0.4, y: heightAt(xe - 5, pz) - 0.3 });
      if (Math.round(z / 18) % 2 === 0) lampsAll.push({ x: xe - 1.2, z, rot: Math.PI / 2, y: heightAt(xe - 1.2, z) });
    }
    // beach life
    if (R() < 0.55 && Math.abs(z - 200) > 30) {
      const bx = xe - 25 - R() * 55, bz = z + R() * 10;
      beachProps.umbrellas.push({ x: bx, z: bz, y: heightAt(bx, bz), c: Math.floor(R() * 4), tilt: (R() - 0.5) * 0.2 });
      beachProps.loungers.push({ x: bx + 1.2, z: bz + 1.6, y: heightAt(bx + 1.2, bz + 1.6), rot: Math.PI / 2 + (R() - 0.5) * 0.4 });
      if (R() < 0.5) beachProps.loungers.push({ x: bx - 1.2, z: bz + 1.6, y: heightAt(bx - 1.2, bz + 1.6), rot: Math.PI / 2 });
    }
    if (Math.round(z / 18) % 30 === 7) beachProps.towers.push({ x: xe - 45, z, y: heightAt(xe - 45, z) });
  }

  // ممشى الكورنيش: نخيل منتظم قرب الطريق، بينه أعمدة إنارة وأحواض زهور، ومقاعد تطل على البحر قرب الدرابزين
  const planters = [];
  if (net.corniche) {
    const C = net.corniche, a = C.hw, b = C.hw + C.width, z1 = C.pts[C.pts.length - 1].z - 6;
    for (let z = C.pts[0].z + 6, k = 0; z < z1; z += 14, k++) {
      const spot = (dz, u) => { const c = cornicheAt(C, z + dz); if (!c || atStair(z + dz, 1.8)) return null; const p = offsetPoint(c, u); return { x: p.x, z: p.z, y: c.y + DECK_Y, nx: c.nx, nz: c.nz }; };
      const palm = spot(0, a + 1.7); if (palm) palms.push({ x: palm.x, z: palm.z, y: palm.y + 0.2, s: 0.82 + R() * 0.22 });
      const mid = spot(7, k % 2 ? a + 1.7 : a + 0.8);
      if (mid && k % 2) planters.push({ x: mid.x, z: mid.z, y: mid.y, rot: Math.atan2(mid.nz, -mid.nx) });
      else if (mid) lampsAll.push({ x: mid.x, z: mid.z, y: mid.y, rot: Math.atan2(-mid.nx, -mid.nz) });
      const seat = spot(3.5, b - 1.5); if (seat) benches.push({ x: seat.x, z: seat.z, y: seat.y, rot: Math.atan2(seat.nx, seat.nz) });
    }
  }

  // highway street lights near the city and on highway 7 + desert/mountain rocks & shrubs
  const rocks = [], shrubs = [], wildPalms = [];
  for (const e of net.edges) {
    if (e.type === 'street') continue;
    let acc = 0;
    const P = e.raw || e.pts;
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i]; acc += Math.hypot(b.x - a.x, b.z - a.z);
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, rx = -dz / l, rz = dx / l;
      if ((e.type === 'highway' || e.type === 'connector') && acc > 45) {
        acc = 0;
        const side = (i % 2) ? 1 : -1, off = e.hw + 2.4; // خلف حاجز الطريق: كان العمود يخترقه
        const x = b.x + rx * off * side, z = b.z + rz * off * side;
        if (Math.abs(x) < 1900 && Math.abs(z) < 1900 && roadGap(x, z) > 0.8) lampsAll.push({ x, z, rot: Math.atan2(-rx * side, -rz * side), y: Math.min(b.y, heightAt(x, z) + 0.05) }); // لا يطفو العمود فوق منحدر الكتف
      }
    }
  }
  const village = (x, z, pad = 6) => ctx.villages && [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]].some(([a, b]) => ctx.villages.paved(x + a, z + b) != null);
  for (let k = 0; k < 6500; k++) {
    const x = (R() - 0.5) * 3800, z = (R() - 0.5) * 3800;
    const d = coastDist(x, z); if (d < BEACH_W + 30) continue;
    const m = regionMasks(x, z); if (m.city > 0.05) continue;
    // keep away from roads and village squares
    if (roadGap(x, z) < 7 || village(x, z)) continue;
    const y = heightAt(x, z);
    if (m.mountain > 0.4) { // mountains: boulder fields, a few big crags, scrub in the gullies
      const r = R();
      if (r < 0.62) rocks.push({ x, z, y, s: 0.8 + Math.pow(R(), 2) * 6, rot: R() * 6.28, v: k % 3 });
      else if (r < 0.9) shrubs.push({ x, z, y, s: 0.5 + R() * 0.7 });
      else trees.push({ x, z, y, s: 0.6 + R() * 0.4, k: 1 });
    } else if (m.desert > 0.5) { // desert: scattered stones, dry shrubs, lone acacias, palms near the oasis band
      const r = R();
      if (r < 0.4) rocks.push({ x, z, y, s: 0.5 + R() * 1.6, rot: R() * 6.28, v: k % 3 });
      else if (r < 0.88) shrubs.push({ x, z, y, s: 0.45 + R() * 0.7 });
      else trees.push({ x, z, y, s: 0.65 + R() * 0.45, k: 1 });
    } else if (R() < 0.5) trees.push({ x, z, y, s: 0.7 + R() * 0.6, k: m.south > 0.3 && R() < 0.5 ? 1 : 0 }); else shrubs.push({ x, z, y, s: 0.6 + R() * 0.8 });
    if (m.desert > 0.6 && R() < 0.05) wildPalms.push({ x, z, y, s: 0.8 + R() * 0.4 });
  }
  // a palm grove behind every village
  for (const s of ctx.villages ? ctx.villages.sites : []) for (let k = 0; k < 14; k++) {
    const a = R() * 6.28, r = 75 + R() * 45, x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
    if (roadGap(x, z) > 4 && !village(x, z, 4) && coastDist(x, z) > BEACH_W) wildPalms.push({ x, z, y: heightAt(x, z), s: 0.8 + R() * 0.4 });
  }
  // oasis
  for (let k = 0; k < 26; k++) { const a = R() * 6.28, r = 25 + R() * 60, x = 1250 + Math.cos(a) * r, z = 520 + Math.sin(a) * r; wildPalms.push({ x, z, y: heightAt(x, z), s: 0.9 + R() * 0.4 }); }
  palms.push(...wildPalms);
  for (let i = palms.length - 1; i >= 0; i--) { const p = palms[i]; if (benches.some(b => Math.abs(b.x - p.x) < 1.5 && Math.abs(b.z - p.z) < 1.5) || roadGap(p.x, p.z) < 0.6) palms.splice(i, 1); }
  for (let i = trees.length - 1; i >= 0; i--) if (roadGap(trees[i].x, trees[i].z) < 1) trees.splice(i, 1);
  const jNodes = net.nodes.filter(n => n.kind === 'junction');
  for (let i = lampsAll.length - 1; i >= 0; i--) {
    const l = lampsAll[i];
    if (roadGap(l.x, l.z) < 0.15 || jNodes.some(n => Math.hypot(n.x - l.x, n.z - l.z) < 19)) lampsAll.splice(i, 1); // not in a junction's mouth
  }

  // لا شجرة مبتلعة داخل صخرة كبيرة، ولا سعف نخلة يخترق جدارًا. يجب أن يسبق بناء المجسّمات وإلا بقيت مرسومة بلا اصطدام
  // لا صخرة ولا شجرة ولا شجيرة داخل ماء الواحة
  const inPond = p => Math.abs(p.x - OASIS.x) < 30 && Math.abs(p.z - OASIS.z) < 30 && Math.hypot(p.x - OASIS.x, p.z - OASIS.z) < oasisRadius(Math.atan2(p.z - OASIS.z, p.x - OASIS.x)) + 2 + (p.s || 1);
  for (const l of [rocks, palms, trees, shrubs]) for (let i = l.length - 1; i >= 0; i--) if (inPond(l[i])) l.splice(i, 1);
  // العراقيب رمل صافٍ: لا صخور ولا أشجار فيها، وشجيرات قليلة متفرقة، ولا شيء في مخيم التطعيس
  if (ctx.duneAt) {
    const bare = p => ctx.duneAt(p.x, p.z) > 0.25 || Math.hypot(p.x - ctx.camp.x, p.z - ctx.camp.z) < 24;
    for (const l of [rocks, palms, trees]) for (let i = l.length - 1; i >= 0; i--) if (bare(l[i])) l.splice(i, 1);
    for (let i = shrubs.length - 1; i >= 0; i--) if (bare(shrubs[i]) && (i % 9 || Math.hypot(shrubs[i].x - ctx.camp.x, shrubs[i].z - ctx.camp.z) < 24)) shrubs.splice(i, 1);
  }
  const bigRocks = rocks.filter(r => r.s > 2);
  const inRock = p => bigRocks.some(r => Math.abs(p.x - r.x) < r.s * 1.15 && Math.abs(p.z - r.z) < r.s * 1.15 && Math.hypot(p.x - r.x, p.z - r.z) < r.s * 1.15);
  for (const l of [palms, trees]) for (let i = l.length - 1; i >= 0; i--) if (inRock(l[i])) l.splice(i, 1);
  // لا جذع ولا شجيرة ولا صخرة تنبت داخل غرفة
  const ROOMG = 40, roomGrid = new Map();
  for (const h of city.houses || []) for (let i = Math.floor((h.x0 - 1) / ROOMG); i <= Math.floor((h.x1 + 1) / ROOMG); i++) for (let j = Math.floor((h.z0 - 1) / ROOMG); j <= Math.floor((h.z1 + 1) / ROOMG); j++) {
    const k = i + ',' + j; if (!roomGrid.has(k)) roomGrid.set(k, []); roomGrid.get(k).push(h);
  }
  const inRoom = p => (roomGrid.get(Math.floor(p.x / ROOMG) + ',' + Math.floor(p.z / ROOMG)) || []).some(h => p.x > h.x0 - 0.7 && p.x < h.x1 + 0.7 && p.z > h.z0 - 0.7 && p.z < h.z1 + 0.7);
  const outOfRooms = l => { for (let i = l.length - 1; i >= 0; i--) if (inRoom(l[i])) l.splice(i, 1); };
  [rocks, palms, trees, shrubs, lampsAll, planters].forEach(outOfRooms);
  {
    const walls = [...city.buildings, ...(city.houses || []).map(h => ({ tiers: [{ ...h, h1: 4.5 }], base: h.base }))].map(b => ({ ...b.tiers[0], top: (b.base ?? BASE) + b.tiers[0].h1 }));
    for (let i = palms.length - 1; i >= 0; i--) {
      const p = palms[i], reach = 3.4 * (p.s || 1), crown = (p.y ?? BASE) + 6.3 * (p.s || 1);
      if (walls.some(t => p.x > t.x0 - reach && p.x < t.x1 + reach && p.z > t.z0 - reach && p.z < t.z1 + reach && t.top > crown)) palms.splice(i, 1);
    }
  }

  // ---- materials
  const bark = barkTexture(); bark.wrapS = bark.wrapT = THREE.RepeatWrapping;
  const trunkMat = new THREE.MeshStandardMaterial({ map: bark, roughness: 0.95 });
  const frondMat = new THREE.MeshStandardMaterial({ map: frondTexture(), alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.75 });
  const leafMat = new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.8 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x3a3d40, metalness: 0.7, roughness: 0.45 });
  const lampGlass = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffd9a0, emissiveIntensity: 0 });
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x8a6440, roughness: 0.8 });
  const rockMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  rockMat.onBeforeCompile = sh => {
    sh.uniforms.uAlb = { value: ctx.terrainArrays.alb };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRP; varying vec3 vRN;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRP = (modelMatrix * instanceMatrix * vec4(transformed,1.0)).xyz; vRN = normalize(mat3(modelMatrix * instanceMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform highp sampler2DArray uAlb; varying vec3 vRP; varying vec3 vRN;')
      .replace('#include <map_fragment>', `vec3 tw = pow(abs(normalize(vRN)), vec3(3.0)); tw /= tw.x + tw.y + tw.z;
vec3 rc = texture(uAlb, vec3(vRP.zy / 6.0, 2.0)).rgb * tw.x + texture(uAlb, vec3(vRP.xz / 6.0, 2.0)).rgb * tw.y + texture(uAlb, vec3(vRP.xy / 6.0, 2.0)).rgb * tw.z;
diffuseColor.rgb *= rc * vec3(0.85, 0.8, 0.76);`);
  };

  const pg = palmGeometries(), tg = treeGeometries(), lg = lampGeometry(), bench = benchGeometry();
  const rocksG = [rockGeometry(1), rockGeometry(2), rockGeometry(3)];
  const add = (o, maxDist = 0) => { if (o) { group.add(o); if (maxDist) o.userData.maxDist = maxDist; } return o; };

  // palms and trees: Blender-modelled detail near the camera, the light card versions further out (same cells, so
  // exactly one of the two is drawn for every cell)
  const VG = {};
  if (ctx.veg && !ctx.lowDetail) ctx.veg.scene.traverse(o => { if (o.isMesh) { o.updateWorldMatrix(true, false); VG[o.name] = o.geometry.clone().applyMatrix4(o.matrixWorld); } });
  const near = !!(VG.palm_trunk && VG.palm_crown && VG.tree_wood && VG.acacia_wood);
  const vBark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const vFrond = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.78 });
  const vLeaf = new THREE.MeshStandardMaterial({ map: leafMat.map, vertexColors: true, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.82 });
  const vAcacia = new THREE.MeshStandardMaterial({ map: leafMat.map, vertexColors: true, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.85, color: 0xc8c890 });
  // wind: the crowns lean in the gusts and the fronds flutter; trunks follow the lean but do not flutter
  for (const m of [frondMat, leafMat, vFrond, vLeaf, vAcacia]) applyWind(m, 1);
  for (const m of [trunkMat, vBark]) applyWind(m, 0);
  for (const m of [trunkMat, vBark, frondMat, vFrond, leafMat, vLeaf, vAcacia, darkMetal]) seeThrough(m); // لا تحجب اللاعب عن الكاميرا
  const lod = (o, cell, isNear) => { if (o && near) { const cc = cell.reduce((a, it) => (a.x += it.x / cell.length, a.z += it.z / cell.length, a), { x: 0, z: 0 }); o.userData.lod = { near: isNear, x: cc.x, z: cc.z }; } return o; };
  const palmRot = it => (it.x * 13.1 + it.z * 7.7) % 6.28;
  const palmNear = near ? mergeGeometries([VG.palm_trunk, VG.palm_crown]) : null;
  for (const c of cells(palms, 160)) {
    const pf = (it, p, e, s) => { p.set(it.x, it.y - 0.2, it.z); e.set(0, palmRot(it), 0); s.setScalar(it.s); };
    add(lod(placeInstanced(pg.trunk, trunkMat, c, pf), c, false), 1300);
    add(lod(placeInstanced(pg.crown, frondMat, c, pf), c, false), 1300);
    // الجذع والسعف مجسم واحد: نصف أوامر الرسم للنخيل القريب
    if (palmNear) add(lod(placeInstanced(palmNear, vFrond, c, pf), c, true), 1300);
    else if (near) { add(lod(placeInstanced(VG.palm_trunk, vBark, c, pf), c, true), 1300); add(lod(placeInstanced(VG.palm_crown, vFrond, c, pf), c, true), 1300); }
  }
  // wild trees outside the city are acacias, city trees broad shade trees
  for (const t of trees) if (t.k === undefined) t.k = 0; // city and park trees: broad shade trees; wild ones chose above
  for (const c of cells(trees, 160)) {
    const tf = (it, p, e, s) => { p.set(it.x, it.y, it.z); e.set(0, it.x % 6.28, 0); s.setScalar(it.s); };
    add(lod(placeInstanced(tg.trunk, trunkMat, c, tf), c, false), 1000);
    add(lod(placeInstanced(tg.crown, leafMat, c, tf), c, false), 1000);
    if (!near) continue;
    const bt = c.filter(t => !t.k), ac = c.filter(t => t.k);
    if (bt.length) { add(lod(placeInstanced(VG.tree_wood, vBark, bt, tf), c, true), 1000); add(lod(placeInstanced(VG.tree_leaves, vLeaf, bt, tf), c, true), 1000); }
    if (ac.length) { add(lod(placeInstanced(VG.acacia_wood, vBark, ac, tf), c, true), 1000); add(lod(placeInstanced(VG.acacia_leaves, vAcacia, ac, tf), c, true), 1000); }
  }
  // الأشجار والشجيرات الإضافية (flora.js) وأحواض الممشى
  const flora = scatterFlora({ net, heightAt, gap: roadGap, village, corniche: net.corniche, shrubs });
  planterFlowers(planters, flora);
  Object.values(flora).filter(Array.isArray).forEach(outOfRooms);
  // أرضية محطة الوقود خالية: لا صخور ولا شجيرات ولا أشجار فوقها (تُحذف بعد التوزيع فلا تتغير بقية الأماكن)
  {
    const site = siteGas(net), onPad = p => site.onPad(p.x, p.z);
    const clear = l => { for (let i = l.length - 1; i >= 0; i--) if (onPad(l[i])) l.splice(i, 1); };
    [rocks, shrubs, palms, trees, ...Object.values(flora).filter(Array.isArray)].forEach(clear);
  }
  for (const l of [shrubs, ...Object.values(flora).filter(Array.isArray)]) for (let i = l.length - 1; i >= 0; i--) if (inRock(l[i])) l.splice(i, 1); // لا شجيرة داخل صخرة
  for (const l of Object.values(flora).filter(Array.isArray)) for (let i = l.length - 1; i >= 0; i--) if (inPond(l[i])) l.splice(i, 1);
  const built = buildFlora(flora, cells, placeInstanced);
  for (const m of built.meshes) add(m, m.userData.maxDist);
  colliders.push(...built.colliders.map(c => c.s < 1 ? { ...c, brk: { kind: 'tree', x: c.x, z: c.z } } : c));
  // الشجيرات: لا تعترض أحدًا لكن السيارة تقتلعها
  const softs = [];
  for (const k of ['bush', 'rose', 'dry']) for (const it of flora[k]) if (!it.planter) softs.push({ kind: 'bush', x: it.x, z: it.z, r: 0.6 * it.s });
  const stone = new THREE.MeshStandardMaterial({ color: 0xcdbb9a, roughness: 0.9 });
  const boxG = planterGeometry();
  for (const c of cells(planters, 300)) add(placeInstanced(boxG, stone, c, (it, p, e) => { p.set(it.x, it.y, it.z); e.set(0, it.rot, 0); }), 420);
  for (const it of planters) for (const o of [-0.9, 0, 0.9]) colliders.push({ x: it.x + Math.sin(it.rot) * o, z: it.z + Math.cos(it.rot) * o, r: 0.55 });
  for (let v = 0; v < 3; v++) for (const c of cells(rocks.filter(r => r.v === v))) add(placeInstanced(rocksG[v], rockMat, c, (it, p, e, s) => { p.set(it.x, it.y - it.s * 0.25, it.z); e.set(0, it.rot, 0); s.setScalar(it.s); }), 1700);
  const lampMeshes = [];
  for (const c of cells(lampsAll, 900)) {
    add(placeInstanced(lg.body, darkMetal, c, (it, p, e) => { p.set(it.x, it.y, it.z); e.set(0, it.rot, 0); }, false), 1300);
    lampMeshes.push(add(placeInstanced(lg.glass, lampGlass, c, (it, p, e) => { p.set(it.x, it.y, it.z); e.set(0, it.rot, 0); }, false)));
  }
  for (const c of cells(benches, 300)) add(placeInstanced(bench, benchMat, c, (it, p, e) => { p.set(it.x, it.y, it.z); e.set(0, it.rot, 0); }, false), 350);

  // beach umbrellas & loungers & lifeguard towers
  const umbCols = [0xd6402f, 0x2f7fd6, 0xf2c230, 0xffffff];
  const canopy = new THREE.ConeGeometry(1.6, 0.6, 12, 1, true).translate(0, 2.4, 0);
  const pole = new THREE.CylinderGeometry(0.03, 0.03, 2.5, 6).translate(0, 1.25, 0);
  umbCols.forEach((col, ci) => add(placeInstanced(canopy, new THREE.MeshStandardMaterial({ color: col, roughness: 0.7, side: THREE.DoubleSide }), beachProps.umbrellas.filter(u => u.c === ci), (it, p, e) => { p.set(it.x, it.y, it.z); e.set(it.tilt, 0, it.tilt); })));
  add(placeInstanced(pole, darkMetal, beachProps.umbrellas, (it, p) => p.set(it.x, it.y, it.z), false), 600);
  const lounger = mergeGeometries([new THREE.BoxGeometry(0.65, 0.08, 1.4).translate(0, 0.32, 0.2), new THREE.BoxGeometry(0.65, 0.08, 0.6).rotateX(-0.9).translate(0, 0.52, -0.62), new THREE.BoxGeometry(0.6, 0.3, 0.05).translate(0, 0.15, 0.8), new THREE.BoxGeometry(0.6, 0.3, 0.05).translate(0, 0.15, -0.4)]);
  const loungerMat = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.5 });
  for (const c of cells(beachProps.loungers, 300)) add(placeInstanced(lounger, loungerMat, c, (it, p, e) => { p.set(it.x, it.y, it.z); e.set(0, it.rot, 0); }, false), 500);
  const tower = mergeGeometries([new THREE.BoxGeometry(2.4, 2.0, 2.4).translate(0, 3.6, 0), new THREE.BoxGeometry(2.8, 0.15, 2.8).translate(0, 4.7, 0), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => new THREE.CylinderGeometry(0.08, 0.08, 2.6, 6).translate(a, 1.3, b))]);
  add(placeInstanced(tower, new THREE.MeshStandardMaterial({ color: 0xe8e0d0, roughness: 0.6 }), beachProps.towers, (it, p, e) => { p.set(it.x, it.y, it.z); e.set(0, Math.PI / 2, 0); }));

  // pier (wooden boardwalk into the sea)
  const pier = { x0: 0, x1: 0, z0: 196, z1: 204, y: 3.0 };
  {
    let lo = -1700, hi = -900; for (let it = 0; it < 24; it++) { const mid = (lo + hi) / 2; if (coastDist(mid, 200) < BEACH_W - 30) lo = mid; else hi = mid; }
    pier.x1 = (lo + hi) / 2; pier.x0 = pier.x1 - 190;
    const deck = new THREE.BoxGeometry(pier.x1 - pier.x0, 0.3, 8); deck.translate((pier.x0 + pier.x1) / 2, pier.y - 0.15, 200); deck.deleteAttribute('uv');
    const posts = [];
    for (let x = pier.x0 + 2; x < pier.x1; x += 6) for (const z of [196.3, 203.7]) { posts.push(new THREE.CylinderGeometry(0.16, 0.16, 9, 6).translate(x, pier.y - 4.6, z)); posts.push(new THREE.BoxGeometry(0.1, 1.1, 0.1).translate(x, pier.y + 0.55, z)); }
    posts.push(new THREE.BoxGeometry(pier.x1 - pier.x0, 0.08, 0.1).translate((pier.x0 + pier.x1) / 2, pier.y + 1.05, 196.3), new THREE.BoxGeometry(pier.x1 - pier.x0, 0.08, 0.1).translate((pier.x0 + pier.x1) / 2, pier.y + 1.05, 203.7));
    // منحدر المدخل: كان سطح الرصيف أعلى من الرمل بمتر كامل
    pier.ramp = 8; pier.foot = Math.min(pier.y, heightAt(pier.x1 + pier.ramp, 200));
    const drop = pier.y - pier.foot, tilt = -Math.atan2(drop, pier.ramp), slant = Math.hypot(drop, pier.ramp), mid = pier.x1 + pier.ramp / 2;
    const ramp = new THREE.BoxGeometry(slant, 0.3, 8).translate(0, -0.15, 0).rotateZ(tilt).translate(mid, (pier.y + pier.foot) / 2, 200);
    for (const z of [196.3, 203.7]) {
      posts.push(new THREE.BoxGeometry(slant * 0.75, 0.08, 0.1).translate(-slant * 0.125, 1.05, 0).rotateZ(tilt).translate(mid, (pier.y + pier.foot) / 2, z));
      for (const d of [3, 6]) posts.push(new THREE.BoxGeometry(0.1, 1.1, 0.1).translate(pier.x1 + d, pier.y - drop * d / pier.ramp + 0.55, z));
    }
    posts.push(new THREE.BoxGeometry(0.1, 0.08, 7.4).translate(pier.x0 + 0.05, pier.y + 1.05, 200), ramp);
    posts.forEach(g => g.deleteAttribute('uv'));
    const m = new THREE.Mesh(mergeGeometries([deck, ...posts]), ctx.woodMat); m.castShadow = true; m.receiveShadow = true; group.add(m);
  }

  // محطة الوقود (نموذج «محطة نفطال» من مود لـGTA San Andreas بعد تحويله: المبنى والمظلة والمضخات) على الطريق السريع ٧
  const gas = siteGas(net);
  {
    const y = gas.y;
    const white = new THREE.MeshStandardMaterial({ color: 0xf0f0f0, roughness: 0.4 });
    const red = new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.45, emissive: 0x2a1e00 }); // أصفر المحطة (كان أحمر)
    const trim = new THREE.MeshStandardMaterial({ color: 0x55585d, roughness: 0.75 });
    const pane = new THREE.MeshStandardMaterial({ color: 0x1d2a36, roughness: 0.08, metalness: 0.7 });
    // أرضية المحطة
    const P = gas.pad;
    // أرضية خرسانية ببلاطات وفواصل (لوح ٥ م)، لا لون سادة
    const slabTex = canvasTex(256, 256, (x, w, h) => {
      x.fillStyle = '#8d8e8f'; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) { const v = 120 + Math.random() * 40 | 0; x.fillStyle = `rgba(${v},${v},${v + 2},0.35)`; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
      x.fillStyle = '#5f6062'; x.fillRect(0, 0, w, 3); x.fillRect(0, 0, 3, h);
    });
    slabTex.wrapS = slabTex.wrapT = THREE.RepeatWrapping; slabTex.repeat.set(P.hx * 2 / 5, P.hz * 2 / 5); slabTex.anisotropy = 4;
    const slabG = new THREE.BoxGeometry(P.hx * 2, 3, P.hz * 2).translate(P.x, y - 1.45, P.z);
    const sl = new THREE.Mesh(slabG, new THREE.MeshStandardMaterial({ map: slabTex, roughness: 0.9 })); sl.receiveShadow = true; group.add(sl);
    // مسارا الدخول والخروج
    {
      const lanes = gas.lanes.map(l => {
        const q = new THREE.PlaneGeometry(l.x1 - l.x0, l.z1 - l.z0, 4, 10).rotateX(-Math.PI / 2).translate((l.x0 + l.x1) / 2, 0, (l.z0 + l.z1) / 2), p = q.attributes.position;
        for (let i = 0; i < p.count; i++) { const t = (p.getZ(i) - l.z0) / (l.z1 - l.z0); p.setY(i, Math.max(l.y0 + (l.y1 - l.y0) * t, heightAt(p.getX(i), p.getZ(i)) + 0.05)); }
        q.computeVertexNormals(); return q;
      });
      const road = new THREE.Mesh(mergeGeometries(lanes), new THREE.MeshStandardMaterial({ color: 0x4c4e52, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      road.receiveShadow = true; group.add(road);
    }
    // النماذج المحوّلة: كل قطعة في نموذج تُرسم دفعة واحدة (مثيلات) بدل نسخ كثيرة
    const root = new THREE.Group(); root.position.set(gas.O.x, y, gas.O.z); root.rotation.y = Math.PI / 2; group.add(root);
    const loader = new GLTFLoader();
    const inst = async (url, spots, shadow) => {
      const gl = await loader.loadAsync(url);
      gl.scene.updateMatrixWorld(true);
      gl.scene.traverse(o => {
        if (!o.isMesh) return;
        const m = new THREE.InstancedMesh(o.geometry, o.material, spots.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
        spots.forEach(([x, z, yaw], i) => m.setMatrixAt(i, M.compose(V.set(x, 0, z), Q.setFromAxisAngle(up, yaw || 0), new THREE.Vector3(1, 1, 1))));
        m.castShadow = shadow; m.receiveShadow = true; m.frustumCulled = false; root.add(m);
      });
    };
    gas.ready = Promise.all([
      inst(MODEL_URLS['gas:station'] || 'assets/models/naftal/station.glb', [[0, 0, 0]], true),
      // المضخات: جزيرتان ظهرًا لظهر على خط الأعمدة، ووجه كل مضخة نحو السيارة
      inst(MODEL_URLS['gas:pump'] || 'assets/models/naftal/pump.glb', [-9.5, -3.5, 2.5].flatMap(z => [[23, z, Math.PI / 2], [23, z, -Math.PI / 2]]), true),
      inst(MODEL_URLS['gas:vend'] || 'assets/models/naftal/vend.glb', [[10.9, -4.2, Math.PI / 2]], true),
    ]).catch(e => console.warn('المحطة', e));
    // سقف المظلة: ألواح إنارة تتوهج ليلًا (ارتفاع الوجه السفلي ٥٫٢٨ م)
    const ceil = canvasTex(512, 256, (x, w, h) => {
      x.fillStyle = '#3a3b3d'; x.fillRect(0, 0, w, h);
      x.fillStyle = '#2a2b2d'; for (let i = 0; i < w; i += 16) x.fillRect(i, 0, 2, h);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) {
        const cx = (c + 0.5) * w / 6, cy = (r + 0.5) * h / 3;
        const g = x.createRadialGradient(cx, cy, 6, cx, cy, 44); g.addColorStop(0, 'rgba(255,248,230,0.32)'); g.addColorStop(1, 'rgba(255,248,230,0)');
        x.fillStyle = g; x.fillRect(cx - 44, cy - 44, 88, 88);
        x.fillStyle = '#18191a'; x.fillRect(cx - 19, cy - 10, 38, 20);
        x.fillStyle = '#fffaf0'; x.fillRect(cx - 16, cy - 7, 32, 14);
      }
    });
    const [cx0, cz0] = gas.w(24.2, -3.55);
    const under = new THREE.Mesh(new THREE.PlaneGeometry(21, 16.5).rotateX(Math.PI / 2).translate(cx0, y + 5.25, cz0),
      new THREE.MeshStandardMaterial({ map: ceil, color: 0x9a9a9a, roughness: 0.6, emissive: 0xffffff, emissiveMap: ceil, emissiveIntensity: 1.5, transparent: true, opacity: 0.0, depthWrite: false }));
    under.material.opacity = 0; under.visible = false;
    group.add(under); gas.light = under.material; gas.lightMesh = under;
    // إضاءة الأرضية ليلًا
    const poolTex = canvasTex(256, 128, (x, w, h) => {
      x.fillStyle = 'rgba(255,255,255,0.05)';
      for (let i = 0; i < 28; i++) x.fillRect(i * 3.2, i * 1.8, w - i * 6.4, h - i * 3.6);
    });
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(36, 24).rotateX(-Math.PI / 2).translate(cx0, y + 0.07, cz0),
      new THREE.MeshBasicMaterial({ map: poolTex, color: 0xfff0d8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    pool.renderOrder = 1; group.add(pool); gas.pool = pool;
    // المصادمات: المبنى (بما فيه ممر الغسيل) وأعمدة المظلة والمضخات وعمود اللافتة
    {
      const [ax, az] = gas.w(-10.8, 11.5), [bx, bz] = gas.w(10.4, -11.5);
      colliders.push({ box: { x0: Math.min(ax, bx), z0: Math.min(az, bz), x1: Math.max(ax, bx), z1: Math.max(az, bz), y1: y + 4.5 } });
      for (const zm of [-12, -7, 0, 5]) { const [px, pz] = gas.w(23, zm); colliders.push({ x: px, z: pz, r: 0.6 }); }
      for (const zm of [-9.5, -3.5, 2.5]) { const [px, pz] = gas.w(23, zm); colliders.push({ box: { x0: px - 0.55, z0: pz - 0.65, x1: px + 0.55, z1: pz + 0.65, y1: y + 1.6 } }); }
      { const [px, pz] = gas.w(33, -13.4); colliders.push({ x: px, z: pz, r: 0.5 }); }
      { const [px, pz] = gas.w(10.9, -4.2); colliders.push({ box: { x0: px - 0.5, z0: pz - 0.5, x1: px + 0.5, z1: pz + 0.5, y1: y + 2 } }); }
    }
    // window-tint workshop beside the station: an open-front garage the player drives into
    {
      const x0 = gas.x - 30.6, x1 = gas.x - 19.2, z0 = gas.z + 8.6, z1 = gas.z + 18.6, Hh = 5, W = x1 - x0, D = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      const shell = [
        new THREE.BoxGeometry(W, Hh, 0.3).translate(cx, y + Hh / 2, z1 - 0.15),
        new THREE.BoxGeometry(0.3, Hh, D).translate(x0 + 0.15, y + Hh / 2, cz), new THREE.BoxGeometry(0.3, Hh, D).translate(x1 - 0.15, y + Hh / 2, cz),
        new THREE.BoxGeometry(W, 1.1, 0.35).translate(cx, y + Hh - 0.55, z0 + 0.17),
        ...[x0 + 0.35, x1 - 0.35].map(x => new THREE.BoxGeometry(0.5, Hh, 0.5).translate(x, y + Hh / 2, z0 + 0.25)),
      ];
      const roof = [new THREE.BoxGeometry(W + 0.5, 0.35, D + 0.5).translate(cx, y + Hh + 0.17, cz), new THREE.CylinderGeometry(0.33, 0.33, W - 0.8, 12).rotateZ(Math.PI / 2).translate(cx, y + Hh - 0.45, z0 + 0.62)];
      // inside: workbench, film-roll rack, tool board
      const bench = [new THREE.BoxGeometry(5, 0.9, 0.8).translate(cx + 1.5, y + 0.45, z1 - 0.8), new THREE.BoxGeometry(0.1, 1.6, 2.6).translate(x0 + 0.4, y + 1.9, cz + 1)];
      for (let k = 0; k < 6; k++) bench.push(new THREE.CylinderGeometry(0.11, 0.11, 1.55, 10).rotateX(Math.PI / 2).translate(x0 + 0.62, y + 1.2 + (k % 3) * 0.45, cz + 0.4 + Math.floor(k / 3) * 1.2));
      const grey = new THREE.MeshStandardMaterial({ color: 0x14367a, roughness: 0.55, metalness: 0.4 }); // أزرق المحطة
      const shellM = new THREE.Mesh(mergeGeometries(shell), white), roofM = new THREE.Mesh(mergeGeometries(roof), grey), benchM = new THREE.Mesh(mergeGeometries(bench), new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.5, metalness: 0.3 }));
      for (const m of [shellM, roofM, benchM]) { m.castShadow = true; m.receiveShadow = true; group.add(m); }
      // جدران الورشة الخارجية: قاعدة داكنة وشريط أحمر ونوافذ عالية
      {
        const at = (w, h, d, px, py, pz) => new THREE.BoxGeometry(w, h, d).translate(px, y + py, pz);
        const ws = [at(0.06, 0.5, D, x0 - 0.02, 0.25, cz), at(0.06, 0.5, D, x1 + 0.02, 0.25, cz), at(W, 0.5, 0.06, cx, 0.25, z1 + 0.02)];
        const band = [at(0.07, 0.28, D, x0 - 0.02, 4.1, cz), at(0.07, 0.28, D, x1 + 0.02, 4.1, cz), at(W, 0.28, 0.07, cx, 4.1, z1 + 0.02)];
        const win = [];
        for (const pz of [cz - 2.4, cz + 2.4]) win.push(at(0.07, 0.8, 2.2, x0 - 0.01, 3.2, pz), at(0.07, 0.8, 2.2, x1 + 0.01, 3.2, pz));
        for (const px of [cx - 3, cx, cx + 3]) win.push(at(1.8, 0.8, 0.07, px, 3.2, z1 + 0.01));
        group.add(new THREE.Mesh(mergeGeometries(ws), trim), new THREE.Mesh(mergeGeometries(band), red), new THREE.Mesh(mergeGeometries(win), pane));
      }
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.6, D - 0.5).rotateX(-Math.PI / 2).translate(cx, y + 0.04, cz), new THREE.MeshStandardMaterial({ color: 0x55585e, roughness: 0.18, metalness: 0.1 }));
      floor.receiveShadow = true; group.add(floor);
      const strips = new THREE.Mesh(mergeGeometries([-2.5, 0, 2.5].map(dx => new THREE.BoxGeometry(0.25, 0.06, D - 2).translate(cx + dx, y + Hh - 0.05, cz))), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 1.6 }));
      group.add(strips);
      const wsTex = canvasTex(512, 96, (x, w, h) => {
        const g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#101418'); g.addColorStop(1, '#26303a'); x.fillStyle = g; x.fillRect(0, 0, w, h);
        x.fillStyle = '#e8b45a'; x.fillRect(0, h - 6, w, 6);
        x.fillStyle = '#fff'; x.textAlign = 'center'; x.direction = 'rtl'; x.font = 'bold 46px Tahoma, Arial'; x.fillText('ورشة التظليل', w / 2, 52);
        x.fillStyle = '#c9d3dc'; x.font = '22px Tahoma, Arial'; x.fillText('تظليل زجاج السيارات • ادخل بسيارتك', w / 2, 82);
      });
      const wsSign = new THREE.Mesh(new THREE.PlaneGeometry(W - 1.4, 1.0).rotateY(Math.PI).translate(cx, y + Hh - 0.55, z0 - 0.02),
        new THREE.MeshStandardMaterial({ map: wsTex, roughness: 0.4, emissive: 0xffffff, emissiveMap: wsTex, emissiveIntensity: 0.25 }));
      group.add(wsSign); gas.wsSign = wsSign.material;
      colliders.push({ box: { x0, z0: z1 - 0.3, x1, z1, y1: y + Hh } }, { box: { x0, z0, x1: x0 + 0.6, z1, y1: y + Hh } }, { box: { x0: x1 - 0.6, z0, x1, z1, y1: y + Hh } });
      gas.tint = { x0: x0 + 1.4, x1: x1 - 1.4, z0: z0 + 0.6, z1: z1 - 1.4, x: cx, z: cz, y };
    }
  }
  const billboards = [];
  {
    const ads = [['مياه سراب', 'انتعاش الصحراء', '#0d6efd'], ['فندق اللؤلؤة', 'على شاطئ سراب', '#b8860b'], ['تمور الواحة', 'طعم الأصالة', '#6d4c41'], ['راديو الكثبان', '٩٩.٥ إف إم', '#c2185b']];
    const e7 = highway7(net);
    ads.forEach((ad, k) => {
      const p = e7.pts[Math.floor((k + 1) / (ads.length + 1) * e7.pts.length)];
      const tex = canvasTex(512, 256, (x, w, h) => {
        const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, ad[2]); g.addColorStop(1, '#111'); x.fillStyle = g; x.fillRect(0, 0, w, h);
        x.fillStyle = '#fff'; x.textAlign = 'center'; x.direction = 'rtl'; x.font = 'bold 76px Tahoma, Arial'; x.fillText(ad[0], w / 2, 120); x.font = '40px Tahoma, Arial'; x.fillText(ad[1], w / 2, 190);
      });
      // full structure: two steel columns on footings, boxed back frame with trusses, catwalk + rail, flood-light arms
      const side = k % 2 ? 1 : -1, bx = p.x, bz = p.z + side * 24, gy = heightAt(bx, bz);
      const rig = new THREE.Group(); rig.position.set(bx, gy, bz); rig.rotation.y = side > 0 ? Math.PI : 0; rig.rotateY(side * 0.5);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(16, 8), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0 }));
      face.position.set(0, 12, 0.02);
      const steel = [
        new THREE.BoxGeometry(16.5, 8.5, 0.35).translate(0, 12, -0.2),                       // back panel + frame
        new THREE.BoxGeometry(16.7, 0.3, 0.5).translate(0, 16.3, -0.1), new THREE.BoxGeometry(16.7, 0.3, 0.5).translate(0, 7.7, -0.1),
        new THREE.BoxGeometry(0.3, 8.9, 0.5).translate(-8.35, 12, -0.1), new THREE.BoxGeometry(0.3, 8.9, 0.5).translate(8.35, 12, -0.1),
        ...[-5, 5].map(x => new THREE.BoxGeometry(0.6, 16.4, 0.6).translate(x, 8.2, -0.75)), // columns
        ...[-5, 5].map(x => new THREE.BoxGeometry(1.6, 0.5, 1.6).translate(x, 0.05, -0.75)), // footings
        ...[9.5, 12, 14.5].map(y => new THREE.BoxGeometry(15.6, 0.16, 0.16).translate(0, y, -0.6)), // back trusses
        ...[-7.5, -2.5, 2.5, 7.5].map(x => new THREE.BoxGeometry(0.14, 8.2, 0.14).translate(x, 12, -0.55)),
        new THREE.BoxGeometry(16.4, 0.08, 1.3).translate(0, 7.35, 0.55),                    // catwalk grating
        new THREE.BoxGeometry(16.4, 0.06, 0.06).translate(0, 8.35, 1.15), ...[-8, -4, 0, 4, 8].map(x => new THREE.BoxGeometry(0.06, 1, 0.06).translate(x, 7.85, 1.15)),
        ...[-6, 0, 6].map(x => new THREE.BoxGeometry(0.08, 0.08, 1.9).translate(x, 7.3, 1.0)), // lamp arms
      ];
      const lamps = [-6, 0, 6].map(x => new THREE.BoxGeometry(0.7, 0.22, 0.3).rotateX(-0.6).translate(x, 7.45, 1.95));
      rig.add(face, new THREE.Mesh(mergeGeometries(steel), darkMetal));
      const lampM = new THREE.Mesh(mergeGeometries(lamps), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff1d0, emissiveIntensity: 0 })); lampM.material.userData.lamp = true;
      rig.add(lampM); rig.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      group.add(rig); billboards.push(face.material, lampM.material);
      rig.updateMatrixWorld(true);
      for (const x of [-5, 5]) { const w = new THREE.Vector3(x, 0, -0.75).applyMatrix4(rig.matrixWorld); colliders.push({ x: w.x, z: w.z, r: 0.75 }); }
    });
  }

  // summit radio tower
  {
    const top = net.nodes.find(n => n.kind === 'summit');
    const y = heightAt(top.x + 30, top.z - 20);
    // real lattice tower: 4 tapering legs, rings + X-bracing per 5 m panel, concrete pad, equipment hut, dishes
    const mx = top.x + 30, mz = top.z - 20, H = 60, P = 12, up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
    const strut = (a, b, r) => { const d = new THREE.Vector3().subVectors(b, a), L = d.length(); const g = new THREE.CylinderGeometry(r, r, L, 4, 1); g.deleteAttribute('uv'); q.setFromUnitVectors(up, d.normalize()); g.applyQuaternion(q); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); return g; };
    const half = h => lerp(2.4, 0.35, h / H), corner = (h, c) => new THREE.Vector3((c & 1 ? 1 : -1) * half(h), h, (c & 2 ? 1 : -1) * half(h));
    const order = [0, 1, 3, 2], parts = [];
    for (let i = 0; i < P; i++) {
      const h0 = i * H / P, h1 = (i + 1) * H / P, r = lerp(0.14, 0.06, i / P);
      for (let c = 0; c < 4; c++) {
        const ca = order[c], cb = order[(c + 1) % 4];
        parts.push(strut(corner(h0, ca), corner(h1, ca), r * 1.4));               // leg
        parts.push(strut(corner(h1, ca), corner(h1, cb), r * 0.7));               // ring
        parts.push(strut(corner(h0, ca), corner(h1, cb), r * 0.5), strut(corner(h0, cb), corner(h1, ca), r * 0.5)); // X brace
      }
    }
    parts.push(strut(new THREE.Vector3(0, H, 0), new THREE.Vector3(0, H + 6, 0), 0.08)); // antenna whip
    for (const [h, a] of [[38, 0.3], [46, 2.4], [52, 4.3]]) { const dish = new THREE.CylinderGeometry(0.9, 0.5, 0.35, 12).rotateX(Math.PI / 2).rotateY(a).translate(Math.sin(a) * (half(h) + 0.4), h, Math.cos(a) * (half(h) + 0.4)); dish.deleteAttribute('uv'); parts.push(dish); }
    const mast = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ color: 0xb8bcc0, metalness: 0.75, roughness: 0.4 }));
    mast.position.set(mx, y, mz); mast.castShadow = true; group.add(mast);
    const padG = [new THREE.BoxGeometry(6.5, 1.2, 6.5).translate(0, -0.3, 0), new THREE.BoxGeometry(3.2, 2.6, 2.4).translate(5.6, 1.0, 0), new THREE.BoxGeometry(3.4, 0.15, 2.6).translate(5.6, 2.37, 0)];
    padG.forEach(g => g.deleteAttribute('uv'));
    const pad = new THREE.Mesh(mergeGeometries(padG), new THREE.MeshStandardMaterial({ color: 0xa9a49a, roughness: 0.9 }));
    pad.position.set(mx, y, mz); pad.castShadow = true; pad.receiveShadow = true; group.add(pad);
    colliders.push({ box: { x0: mx - 3.25, z0: mz - 3.25, x1: mx + 3.25, z1: mz + 3.25, y1: y + 60 } }, { box: { x0: mx + 4, z0: mz - 1.2, x1: mx + 7.2, z1: mz + 1.2, y1: y + 2.5 } });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 6), new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2200, emissiveIntensity: 4 }));
    bulb.position.set(mx, y + 60.4, mz); group.add(bulb); group.userData.summitBulb = bulb.material;
  }

  // traffic lights at signalised grid nodes
  const signals = [];
  for (const n of net.nodes) {
    if (n.kind !== 'grid' || n.edges.length < 3) continue;
    for (const eid of n.edges) {
      const e = net.edges[eid]; const o = net.nodes[e.a === n.id ? e.b : e.a];
      let ox = o.x - n.x, oz = o.z - n.z; // الشبكة متعامدة: الشارع المائل نحو الكورنيش كان يزيح العمود إلى ممر المشاة
      if (Math.abs(ox) > Math.abs(oz)) { ox = Math.sign(ox); oz = 0; } else { oz = Math.sign(oz); ox = 0; }
      const rx = oz, rz = -ox; // right side of traffic approaching the node (travel dir = -o)
      let px = n.x + ox * (STREET_HW + 1.2) + rx * (STREET_HW + 1.0), pz = n.z + oz * (STREET_HW + 1.2) + rz * (STREET_HW + 1.0);
      // wider roads (highway / connector junctions): slide the pole out until it stands off the carriageway
      for (let k = 0; k < 24 && roadGap(px, pz) < 0.7; k++) { px += rx * 0.5 + ox * 0.5; pz += rz * 0.5 + oz * 0.5; }
      signals.push({ node: n.id, axis: Math.abs(ox) > 0.5 ? 0 : 1, x: px, z: pz, fx: ox, fz: oz, rx, rz });
    }
  }
  const sigPole = mergeGeometries([new THREE.CylinderGeometry(0.1, 0.13, 6, 8).translate(0, 3, 0), new THREE.CylinderGeometry(0.07, 0.07, 4.2, 6).rotateZ(Math.PI / 2).translate(-2.1, 5.8, 0), new THREE.BoxGeometry(0.42, 1.25, 0.32).translate(-3.9, 5.25, 0)]);
  const sigMeshes = [];
  for (const c of cells(signals, 600)) {
    add(placeInstanced(sigPole, darkMetal, c, (it, p, e) => { p.set(it.x, BASE, it.z); e.set(0, Math.atan2(it.fx, it.fz), 0); }, false), 1200);
  }
  const lens = new THREE.IcosahedronGeometry(0.14, 0);
  const lensMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1) });
  const lensList = []; signals.forEach((s, i) => { for (let k = 0; k < 3; k++) lensList.push({ s, k, i }); });
  const lensMesh = placeInstanced(lens, lensMat, lensList, (it, p) => {
    const s = it.s, ang = Math.atan2(s.fx, s.fz), ca = Math.cos(ang), sa = Math.sin(ang);
    const lx = -3.9, lz = 0.17; // local offset of head front
    p.set(s.x + lx * ca + lz * sa, BASE + 5.65 - it.k * 0.4, s.z - lx * sa + lz * ca);
  }, false);
  lensMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(lensList.length * 3), 3);
  group.add(lensMesh);
  signals.forEach((s, i) => colliders.push({ x: s.x, z: s.z, r: 0.25, brk: { kind: 'signal', x: s.x, z: s.z, sig: i } }));

  // brk: ما ينكسر عند الصدم (الأشجار الصغيرة فقط؛ الكبيرة توقف السيارة)
  const brk = (kind, it) => ({ kind, x: it.x, z: it.z });
  for (const l of lampsAll) colliders.push({ x: l.x, z: l.z, r: 0.2, brk: brk('lamp', l) });
  for (const p of palms) colliders.push({ x: p.x, z: p.z, r: 0.32 * p.s }); // النخيل طويل وجذعه ثابت: لا ينكسر
  for (const t of trees) colliders.push({ x: t.x, z: t.z, r: 0.3 * t.s, brk: t.s < 0.95 ? brk('tree', t) : null });
  for (const r of rocks) if (r.s > 0.8) colliders.push({ x: r.x, z: r.z, r: r.s * (r.s > 1.2 ? 1.1 : 0.9) });
  // street & beach furniture that used to be ghost objects
  const pair = (it, half, r, k) => { const c = Math.cos(it.rot || 0), s = Math.sin(it.rot || 0); for (const o of [-half, half]) colliders.push({ x: it.x + c * o, z: it.z - s * o, r, brk: k }); };
  for (const b of benches) pair(b, 0.55, 0.35, brk('bench', b));
  for (const l of beachProps.loungers) colliders.push({ x: l.x, z: l.z, r: 0.45, brk: brk('lounger', l) });
  for (const t of beachProps.towers) for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) colliders.push({ x: t.x + a, z: t.z + b, r: 0.15 });
  for (const u of beachProps.umbrellas) colliders.push({ x: u.x, z: u.z, r: 0.06, brk: brk('umbrella', u) });

  const cull = group.children.filter(o => o.userData.maxDist).map(o => ({ o, c: o.boundingSphere ? o.boundingSphere.center : new THREE.Vector3(), r: o.boundingSphere ? o.boundingSphere.radius : 0 }));
  return { softs, items: { palms, trees, rocks, shrubs, benches, beach: beachProps }, group, colliders, lampsAll, lampMat: lampGlass, signals, lensMesh, lensList, pier, gas, billboards, frondMat, leafMat, cull, sigT: -1 };
}

// per-frame: distance culling of small props, night lighting, traffic lights
export function updateNature(nat, cam, night, t) {
  for (const k of nat.cull) {
    const d = Math.hypot(k.c.x - cam.x, k.c.z - cam.z) - k.r, l = k.o.userData.lod;
    k.o.visible = d < k.o.userData.maxDist && d < FOG.far * 0.8 && (!l || (Math.hypot(l.x - cam.x, l.z - cam.z) < (nat.nearLod || NEAR_LOD)) === l.near);
  }
  const lit = THREE.MathUtils.smoothstep(night, 0.25, 0.6);
  nat.lampMat.emissiveIntensity = lit * 3.2;
  for (const b of nat.billboards) b.emissiveIntensity = lit * (b.userData.lamp ? 3 : 0.55);
  if (nat.gas.light) { nat.gas.light.emissiveIntensity = 0.4 + lit * 1.6; nat.gas.light.opacity = Math.min(1, lit * 3); nat.gas.lightMesh.visible = lit > 0.01; }
  if (nat.gas.pool) { nat.gas.pool.visible = lit > 0.01; nat.gas.pool.material.opacity = lit * 0.32; }
  if (nat.gas.shop) { nat.gas.shop.emissiveIntensity = 0.15 + lit * 1.1; nat.gas.sign.emissiveIntensity = 0.2 + lit * 0.9; }
  if (nat.gas.wsSign) nat.gas.wsSign.emissiveIntensity = 0.25 + lit * 1.0;
  const bulb = nat.group.userData.summitBulb; if (bulb) bulb.emissiveIntensity = (Math.sin(t * 3) > 0.2 ? 5 : 0.2) * (0.3 + lit);
  if (Math.floor(t * 4) !== nat.sigT) { nat.sigT = Math.floor(t * 4); updateSignals(nat, t); }
}

// traffic light phase: axis 0 = east-west, 1 = north-south
export function signalState(nodeId, axis, t) {
  const c = (t + nodeId * 3.7) % 26;
  const s0 = c < 11 ? 'G' : c < 13 ? 'Y' : 'R';
  const s1 = c >= 13 && c < 24 ? 'G' : c >= 24 ? 'Y' : 'R';
  return axis === 0 ? s0 : s1;
}

export function updateSignals(nat, t) {
  const col = nat.lensMesh.instanceColor; const arr = col.array;
  nat.lensList.forEach((it, i) => {
    const st = signalState(it.s.node, it.s.axis, t);
    const on = (it.k === 0 && st === 'R') || (it.k === 1 && st === 'Y') || (it.k === 2 && st === 'G');
    const c = it.k === 0 ? [6, 0.25, 0.15] : it.k === 1 ? [6, 3.2, 0.2] : [0.3, 5.5, 1.4];
    const f = on ? 1 : 0.035;
    arr[i * 3] = c[0] * f; arr[i * 3 + 1] = c[1] * f; arr[i * 3 + 2] = c[2] * f;
  });
  col.needsUpdate = true;
}
