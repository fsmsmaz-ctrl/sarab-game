// Traffic: lane graph from the road network, AI drivers (IDM car-following + traffic lights), parked cars,
// dynamic (physics) cars, car-car collisions, instanced rendering of every car and wheel.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR_MODELS } from './realcars.js';
import { Vehicle, obbVsObb, collideStatic } from './physics.js';
import { signalState } from '../world/nature.js';
import { mulberry32 } from '../util/noise.js';
import { LOW_DETAIL } from '../controls.js';

// ---------------- lane graph ----------------
function polyLen(p) { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z); return L; }
function offsetPoly(src, off) {
  const out = [];
  for (let i = 0; i < src.length; i++) {
    const a = src[Math.max(0, i - 1)], b = src[Math.min(src.length - 1, i + 1)];
    let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    out.push({ x: src[i].x - tz * off, y: src[i].y, z: src[i].z + tx * off });
  }
  return out;
}
// keeps [t0, L - t1] and resamples every ~2 m into a packed path
function cutResample(p, t0, t1, step = 2) {
  const cum = [0]; for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z));
  const L = cum[cum.length - 1], s0 = t0, s1 = L - t1;
  if (s1 - s0 < 3) return null;
  const n = Math.max(2, Math.ceil((s1 - s0) / step) + 1), arr = new Float32Array(n * 3);
  let j = 0;
  for (let k = 0; k < n; k++) {
    const s = s0 + (s1 - s0) * k / (n - 1);
    while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const t = (s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
    arr[k * 3] = p[j].x + (p[j + 1].x - p[j].x) * t; arr[k * 3 + 1] = p[j].y + (p[j + 1].y - p[j].y) * t; arr[k * 3 + 2] = p[j].z + (p[j + 1].z - p[j].z) * t;
  }
  return { pts: arr, n, len: s1 - s0 };
}
function bezierPath(P0, T0, P3, T3, k) {
  const raw = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24, u = 1 - t, b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
    raw.push({ x: b0 * P0.x + b1 * (P0.x + T0.x * k) + b2 * (P3.x - T3.x * k) + b3 * P3.x, y: P0.y + (P3.y - P0.y) * t, z: b0 * P0.z + b1 * (P0.z + T0.z * k) + b2 * (P3.z - T3.z * k) + b3 * P3.z });
  }
  return cutResample(raw, 0, 0, 1.5) || cutResample([raw[0], { ...raw[24], x: raw[24].x + 0.01 }], 0, 0, 1.5);
}
const endPt = (p, last) => { const i = last ? p.n - 1 : 0; return { x: p.pts[i * 3], y: p.pts[i * 3 + 1], z: p.pts[i * 3 + 2] }; };
const endTan = (p, last) => {
  const i = last ? p.n - 2 : 0; let x = p.pts[i * 3 + 3] - p.pts[i * 3], z = p.pts[i * 3 + 5] - p.pts[i * 3 + 2]; const l = Math.hypot(x, z) || 1; return { x: x / l, z: z / l };
};

// لفة كما يقودها السائق: يتقدم مستقيمًا داخل التقاطع ثم يرسم قوسًا نصف قطره ثابت تقريبًا ثم يستقيم
function turnPath(pa, ta, pb, tb, maxT) {
  const cross = ta.x * tb.z - ta.z * tb.x;
  if (Math.abs(cross) < 0.25) return null;
  const dx = pb.x - pa.x, dz = pb.z - pa.z, da = (dx * tb.z - dz * tb.x) / cross, db = (ta.x * dz - ta.z * dx) / cross; // البعد إلى تقاطع الخطين
  if (da < 1.5 || db < 1.5) return null;
  const T = Math.min(da, db, maxT), th = Math.acos(Math.max(-1, Math.min(1, ta.x * tb.x + ta.z * tb.z))), h = T * (4 / 3 * Math.tan(th / 4)) / Math.tan(th / 2);
  const q0 = { x: pa.x + ta.x * (da - T), z: pa.z + ta.z * (da - T) }, q3 = { x: pb.x - tb.x * (db - T), z: pb.z - tb.z * (db - T) };
  const raw = [{ x: pa.x, z: pa.z }];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16, u = 1 - t, b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
    raw.push({ x: b0 * q0.x + b1 * (q0.x + ta.x * h) + b2 * (q3.x - tb.x * h) + b3 * q3.x, z: b0 * q0.z + b1 * (q0.z + ta.z * h) + b2 * (q3.z - tb.z * h) + b3 * q3.z });
  }
  raw.push({ x: pb.x, z: pb.z });
  let L = 0; const cum = raw.map((p, i) => (L += i ? Math.hypot(p.x - raw[i - 1].x, p.z - raw[i - 1].z) : 0));
  raw.forEach((p, i) => { p.y = pa.y + (pb.y - pa.y) * cum[i] / (L || 1); });
  const r = cutResample(raw, 0, 0, 1.5);
  return r && { ...r, radius: T / Math.tan(th / 2) };
}

export function buildLaneGraph(net) {
  const paths = [], nin = new Map(), nout = new Map();
  const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  const signalized = n => n.kind === 'grid' && n.edges.length >= 3;
  const trim = (n, incoming, len) => n.kind === 'grid' ? (incoming ? (signalized(n) ? 13 : 9) : len > 55 ? 11.5 : 9) : n.kind === 'summit' ? 9 : 16;
  const isRing = e => e.type === 'highway' && net.nodes[e.a].kind === 'junction' && net.nodes[e.b].kind === 'junction';
  for (const e of net.edges) {
    const lw = (e.hw - (e.type === 'street' ? 0 : 1)) / e.lanes, elen = polyLen(e.pts);
    for (const dir of [1, -1]) {
      const src = dir > 0 ? e.pts : [...e.pts].reverse();
      const A = net.nodes[dir > 0 ? e.a : e.b], B = net.nodes[dir > 0 ? e.b : e.a];
      for (let k = 0; k < e.lanes; k++) {
        const r = cutResample(offsetPoly(src, (k + 0.5) * lw), trim(A, false, elen), trim(B, true, elen));
        if (!r) continue;
        const path = { id: paths.length, ...r, speed: e.speed, next: [], cars: [], edge: e.id, k, lanes: e.lanes, type: e.type, end: B.id, signal: null, conn: false, ring: isRing(e) };
        path.step = path.len / (path.n - 1);
        if (signalized(B)) { const t = endTan(path, true); path.signal = { node: B.id, axis: Math.abs(t.x) > 0.5 ? 0 : 1 }; }
        paths.push(path);
        push(nin, B.id, path); push(nout, A.id, path);
      }
    }
  }
  const lanes = paths.slice();
  for (const n of net.nodes) {
    const ins = nin.get(n.id) || [], outs = nout.get(n.id) || [];
    const dead = n.edges.length === 1;
    for (const a of ins) {
      const ta = endTan(a, true), pa = endPt(a, true);
      const mk = (b, turn) => {
        const tb = endTan(b, false), pb = endPt(b, false);
        const d = Math.hypot(pb.x - pa.x, pb.z - pa.z);
        const arc = turn === 'L' || turn === 'R' ? turnPath(pa, ta, pb, tb, turn === 'R' ? (n.kind === 'grid' ? 4 : 10) : 14) : null;
        const r = arc || bezierPath(pa, ta, pb, tb, turn === 'U' ? 8 : d * 0.42);
        if (!r) return;
        const ang = Math.acos(Math.max(-1, Math.min(1, ta.x * tb.x + ta.z * tb.z)));
        const R = arc ? arc.radius : ang > 0.05 ? r.len / ang : 1e4;
        const c = { id: paths.length, ...r, speed: Math.max(4, Math.min(Math.max(a.speed, b.speed), Math.sqrt(3.2 * R))), next: [b.id], cars: [], conn: true, end: n.id, signal: null, type: 'conn', from: a.id, turn };
        c.step = c.len / (c.n - 1);
        paths.push(c); a.next.push(c.id);
      };
      for (const b of outs) {
        if (b.edge === a.edge && !dead) continue;
        const tb = endTan(b, false);
        const cross = ta.x * tb.z - ta.z * tb.x, dot = ta.x * tb.x + ta.z * tb.z;
        const turn = b.edge === a.edge ? 'U' : dot > 0.7 ? 'S' : cross > 0 ? 'R' : 'L';
        if (turn === 'S' && Math.min(a.k, b.lanes - 1) !== b.k) continue;
        if (turn === 'R' && !(a.k === a.lanes - 1 && b.k === b.lanes - 1)) continue;
        if ((turn === 'L' || turn === 'U') && !(a.k === 0 && b.k === 0)) continue;
        mk(b, turn);
      }
      if (!a.next.length && outs.length) { // fallback: best continuing lane
        let best = null, bd = -9; for (const b of outs) { const tb = endTan(b, false); const d = ta.x * tb.x + ta.z * tb.z - (b.edge === a.edge ? 3 : 0); if (d > bd) { bd = d; best = b; } }
        mk(best, best.edge === a.edge ? 'U' : 'S');
      }
    }
  }
  // الأولوية: القادم من طريق جانبي إلى الحلقة السريعة يقف عند الخط، واللاف يسارًا ينتظر القادم من الجهة المقابلة
  const meet = new Map();
  for (const p of lanes) push(meet, p.end, p);
  for (const p of lanes) {
    const n = net.nodes[p.end], at = meet.get(p.end);
    if (n.kind === 'junction' && !p.ring) p.yieldTo = at.filter(o => o.ring);
    if (p.signal) { const t = endTan(p, true); p.oncoming = at.filter(o => { const u = endTan(o, true); return t.x * u.x + t.z * u.z < -0.7; }); }
  }
  return { paths, lanes, totalLen: lanes.reduce((s, p) => s + p.len, 0) };
}

function pathPos(p, s, out) {
  const f = Math.max(0, Math.min(p.n - 1.0001, s / p.step)), i = f | 0, t = f - i, a = i * 3, b = a + 3;
  out.x = p.pts[a] + (p.pts[b] - p.pts[a]) * t; out.y = p.pts[a + 1] + (p.pts[b + 1] - p.pts[a + 1]) * t; out.z = p.pts[a + 2] + (p.pts[b + 2] - p.pts[a + 2]) * t;
  return out;
}

// ---------------- car system ----------------
const TYPE_W = [['shas', 35], ['patrol', 25], ['vtc', 40]]; // المركبات في العالم: الشاص والنيسان فقط
// مع طرازين فقط تتكدس النسخ الكاملة: تُرسم للقريب ولعدد محدود، والباقي بالنسخة المبسطة (النيسان نحو ٤٠٠ ألف مثلث)
const HEAVY = { patrol: { nearD: 16, cap: [2, 2, 3, 3] }, shas: { nearD: 30, cap: [6, 8, 10, 14] }, vtc: { nearD: 22, cap: [3, 4, 5, 6] } };
const _m3 = new THREE.Matrix4(), _m4 = new THREE.Matrix4();
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const _a = { x: 0, y: 0, z: 0 }, _b = { x: 0, y: 0, z: 0 }, _res = {}, _col = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const NO_DMG = [0, 0, 0, 0, 0, 0];
const SKIN = [0xf1c9a5, 0xe0ac85, 0xc68e64, 0x9c6b47, 0x7a4e33, 0xf4d6bd].map(c => new THREE.Color(c));

export class CarSystem {
  constructor({ net, ground, surface, statics, scene, quality = 1, types }) {
    this.ground = ground; this.surface = surface; this.statics = statics;
    this.graph = buildLaneGraph(net);
    this.types = types; // model name -> spec
    this.cats = {}; for (const [m, c] of Object.entries(CAR_MODELS)) (this.cats[c] ||= []).push(m);
    this.R = mulberry32(777);
    this.cars = []; this.nextId = 1;
    this.maxAI = Math.round(([28, 45, 65, 80][quality] ?? 45) * (LOW_DETAIL ? 0.45 : 1)); // الآيفون: سيارات أقل (كل سيارة ذكية ≈ ٠٫١ مللي ثانية على الحاسوب وأضعافها على الهاتف)
    this.nearD = [30, 45, 65, 95][quality] ?? 45;
    // per model: full-detail body + wheels for near cars (with shadows), simplified ones for the rest
    this.meshes = {};
    const mk = (geo, mat, cap, shadow) => {
      const im = new THREE.InstancedMesh(geo, mat, cap);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = shadow; im.receiveShadow = true; im.frustumCulled = false; im.count = 0;
      scene.add(im); return im;
    };
    // near cars cast their sun shadow from a light proxy (simplified body + parked wheels in one mesh) instead of
    // the full-detail body and wheels: the shadow looks the same and the shadow pass draws a third of the triangles
    const proxyMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    const posOnly = g => { const o = new THREE.BufferGeometry(); o.setAttribute("position", g.attributes.position); o.setIndex(g.index); return o.index ? o.toNonIndexed() : o; };
    const proxyGeo = sp => mergeGeometries([posOnly(sp.lod), ...sp.wheels.map(w => posOnly(sp.wheelLod[w.x > 0 ? 0 : 1]).clone().translate(w.x, sp.r, w.z))]);
    const shirtMat = new THREE.MeshStandardMaterial({ roughness: 0.8 }), skinMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
    for (const [name, sp] of Object.entries(types)) {
      const big = sp.name === 'bus' || sp.name === 'police' ? 0.5 : 1;
      const nCap = HEAVY[sp.name] ? HEAVY[sp.name].cap[quality] ?? 4 : Math.round(60 * big), fCap = Math.round(240 * big);
      this.meshes[name] = {
        near: mk(sp.geo, sp.bodyMat, nCap, false), far: mk(sp.lod, sp.bodyMat, fCap, false), shadow: mk(proxyGeo(sp), proxyMat, nCap, true),
        wn: [0, 1].map(k => mk(sp.wheelGeo[k], sp.wheelMat, nCap * 2, false)), wf: [0, 1].map(k => mk(sp.wheelLod[k], sp.wheelMat, fCap * 2, false)),
        n: [0, 0, 0, 0, 0, 0],
      };
      // the windows (with their per-car film, see realcars.js) and the cabin behind them: same instances as the body
      const set = this.meshes[name], nm = set.near;
      for (const k of ['aTintA', 'aTintB', 'aDmgA', 'aDmgB']) { const a = new THREE.InstancedBufferAttribute(new Float32Array(nCap * 3), 3); a.setUsage(THREE.DynamicDrawUsage); sp.glassGeo.setAttribute(k, a); }
      set.glass = mk(sp.glassGeo, sp.glassMat, nCap, false); set.glass.receiveShadow = false; set.glass.instanceMatrix = nm.instanceMatrix; set.glass.renderOrder = 3;
      set.cabin = mk(sp.interior, sp.trimMat, nCap, false); set.cabin.instanceMatrix = nm.instanceMatrix;
      // AI drivers (own instances: parked and player cars have none)
      set.shirt = mk(sp.driverGeo.shirt, shirtMat, nCap, false); set.skin = mk(sp.driverGeo.skin, skinMat, nCap, false);
      for (const k of ['shirt', 'skin']) set[k].instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(nCap * 3), 3);
      set.nd = 0;
    }
    // lamp glows: additive soft quads drawn on the head and tail lamps
    const glowTex = (() => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d');
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    this.glow = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide, fog: true }), 3200);
    this.glow.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3200 * 3), 3);
    this.glow.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.glow.frustumCulled = false; this.glow.count = 0; this.glow.renderOrder = 5;
    scene.add(this.glow);
    // soft contact shadow under every car (grounds the far cars that cast no real shadow)
    const blobTex = (() => {
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const g = cv.getContext('2d');
      g.filter = 'blur(9px)'; g.fillStyle = '#000'; g.beginPath(); g.roundRect(14, 14, 36, 100, 14); g.fill();
      return new THREE.CanvasTexture(cv);
    })();
    const bg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.blob = new THREE.InstancedMesh(bg, new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: blobTex, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 700);
    this.blob.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.blob.frustumCulled = false; this.blob.count = 0; this.blob.renderOrder = 1;
    scene.add(this.blob);
    // night: a pool of warm light on the road in front of each car with its lamps on
    const poolTex = (() => {
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const g = cv.getContext('2d');
      const gr = g.createRadialGradient(32, 24, 2, 32, 40, 74); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 128); return new THREE.CanvasTexture(cv);
    })();
    this.pool = new THREE.InstancedMesh(bg, new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: true }), 400);
    this.pool.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(400 * 3), 3);
    this.pool.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.pool.frustumCulled = false; this.pool.count = 0; this.pool.renderOrder = 2;
    scene.add(this.pool);
    // number plates (front + rear) on the cars near the camera
    const plateTex = (() => {
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const g = cv.getContext('2d');
      g.fillStyle = '#f4f4ef'; g.fillRect(0, 0, 256, 64); g.strokeStyle = '#1a1a1a'; g.lineWidth = 4; g.strokeRect(3, 3, 250, 58);
      g.fillStyle = '#0a6b3a'; g.fillRect(6, 6, 52, 52); g.fillStyle = '#fff'; g.font = 'bold 17px Tahoma, Arial'; g.textAlign = 'center'; g.fillText('سراب', 32, 38);
      g.fillStyle = '#111'; g.font = 'bold 38px Tahoma, Arial'; g.fillText('٤٨٢٧ ٣١', 156, 46);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
    })();
    this.plate = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.52, 0.13), new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.35, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), 500);
    this.plate.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.plate.frustumCulled = false; this.plate.count = 0;
    scene.add(this.plate);
    // shards of burst side / rear windows
    const shardG = new THREE.BufferGeometry(); shardG.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.03, 0.028, 0, -0.02, -0.024, 0, -0.018, 0, 0.004, 0.002], 3)); shardG.setIndex([0, 1, 2, 0, 3, 1, 1, 3, 2, 2, 3, 0]); shardG.computeVertexNormals();
    const shardM = new THREE.InstancedMesh(shardG, new THREE.MeshPhysicalMaterial({ color: 0xbfd6dc, roughness: 0.05, metalness: 0.1, transmission: 0, clearcoat: 1, side: THREE.DoubleSide, envMapIntensity: 2 }), 900);
    shardM.instanceMatrix.setUsage(THREE.DynamicDrawUsage); shardM.frustumCulled = false; shardM.count = 0; scene.add(shardM);
    this.shards = { mesh: shardM, list: [], cap: 900 };
    this.grid = new Map(); this.events = []; this.time = 0;
    this.scene = scene; this.openSets = {}; this.openUsed = null;
  }

  // ---------- doors ----------
  // car.door = { side: 'l'|'r', k: 0 shut .. 1 open, to: target, speed }
  openDoor(car, side, to, secs) {
    if (!car.spec.open || !car.spec.open.doors[side]) return false;
    for (const o of this.cars) if (o !== car && o.door && o.type === car.type) o.door = null; // one set of parts per model
    if (!car.door || car.door.side !== side) car.door = { side, k: 0 };
    car.door.to = to; car.door.speed = 1 / Math.max(0.05, secs);
    return true;
  }
  doorAngle(car) { const d = car.door; if (!d) return 0; const e = d.k * d.k * (3 - 2 * d.k); return (d.side === 'l' ? -1 : 1) * 1.13 * e; }
  updateDoors(dt) {
    for (const c of this.cars) {
      const d = c.door; if (!d) continue;
      d.k = d.to > d.k ? Math.min(d.to, d.k + d.speed * dt) : Math.max(d.to, d.k - d.speed * dt);
      if (d.k === 0 && d.to === 0) { c.door = null; this.events.push({ type: 'doorshut', x: c.pos.x, z: c.pos.z, car: c }); }
    }
  }
  // one set of single-instance meshes per model: the car without its doors, and each door with its glass and trim
  openSet(type) {
    if (this.openSets[type]) return this.openSets[type];
    const sp = this.types[type], o = sp.open;
    const one = (geo, mat, order = 0) => {
      if (!geo) return null;
      const im = new THREE.InstancedMesh(geo, mat, 1); im.frustumCulled = false; im.castShadow = mat !== sp.glassMat; im.receiveShadow = mat !== sp.glassMat; im.renderOrder = order; im.visible = false;
      this.scene.add(im); return im;
    };
    const film = geo => { for (const k of ['aTintA', 'aTintB', 'aDmgA', 'aDmgB']) geo.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(3), 3)); return geo; };
    film(o.glass);
    const set = { body: [one(o.rest, sp.bodyMat), one(o.glass, sp.glassMat, 3), one(o.jamb, sp.trimMat), one(o.cabin, sp.trimMat)], doors: {}, films: [o.glass] };
    for (const k in o.doors) {
      const d = o.doors[k]; film(d.glass); set.films.push(d.glass);
      set.doors[k] = { moving: [one(d.panel, sp.bodyMat), one(d.glass, sp.glassMat, 3), one(d.inner, sp.trimMat)] };
    }
    set.all = [...set.body, ...Object.values(set.doors).flatMap(d => d.moving)].filter(Boolean);
    return (this.openSets[type] = set);
  }
  drawOpen(c, tint, dmg, m) {
    const set = this.openSet(c.type), sp = c.spec, side = c.door.side;
    const put = (im, mat) => { if (!im) return; im.visible = true; im.setMatrixAt(0, mat); im.instanceMatrix.needsUpdate = true; };
    for (const geo of set.films) {
      const at = geo.attributes;
      at.aTintA.setXYZ(0, tint[0], tint[1], tint[2]); at.aTintB.setXYZ(0, tint[3], tint[4], tint[5]); at.aDmgA.setXYZ(0, dmg[0], dmg[1], dmg[2]); at.aDmgB.setXYZ(0, dmg[3], dmg[4], dmg[5]);
      for (const k of ['aTintA', 'aTintB', 'aDmgA', 'aDmgB']) at[k].needsUpdate = true;
    }
    for (const im of set.body) put(im, m);
    for (const k in set.doors) {
      if (k !== side) { for (const im of set.doors[k].moving) put(im, m); continue; }
      const [hx, hz] = sp.doors[k].hinge;
      _m3.makeRotationY(this.doorAngle(c)).setPosition(hx, 0, hz);
      _m4.makeTranslation(-hx, 0, -hz); _m3.multiply(_m4).premultiply(m);
      for (const im of set.doors[k].moving) put(im, _m3);
    }
  }

  // a crash cracks the glass nearest the impact: the laminated windscreen crazes, tempered side / rear panes burst
  hitGlass(c, px, pz, speed) {
    if (speed < 5.5 || !c.spec) return;
    const sp = c.spec, g = c.glass || (c.glass = [0, 0, 0, 0, 0, 0]), before = g.slice();
    const dx = px - c.pos.x, dz = pz - c.pos.z, s = Math.sin(c.heading), co = Math.cos(c.heading);
    const lz = dx * s + dz * co, lx = dx * co - dz * s, k = Math.min(1, (speed - 5.5) / 10), left = lx > 0;
    const add = (i, v) => { g[i] = Math.min(1, g[i] + v); };
    if (lz > sp.L * 0.28) { add(0, k * 0.9); add(left ? 2 : 3, k * 0.3); }
    else if (lz < -sp.L * 0.3) { add(1, k * 1.1); add(left ? 4 : 5, k * 0.3); }
    else { const fr = lz > sp.pillar, a = left ? (fr ? 2 : 4) : (fr ? 3 : 5), b = left ? (fr ? 4 : 2) : (fr ? 5 : 3); add(a, k * 1.25); add(b, k * 0.45); add(0, k * 0.2); }
    for (let i = 1; i < 6; i++) if (before[i] <= 0.62 && g[i] > 0.62) {
      // the pane bursts: shards in the car frame -> world
      const wy = sp.belt + 0.4 * (sp.H - sp.belt), lzz = i === 1 ? -sp.L * 0.35 : i === 2 || i === 3 ? sp.cf : sp.pillar - 0.34, lxx = i === 1 ? 0 : (i % 2 === 0 ? 1 : -1) * sp.W * 0.45;
      _p.set(lxx, wy, lzz).applyQuaternion(c.quat).add(c.pos);
      const vx = c.veh ? c.veh.vel.x : Math.sin(c.heading) * c.v, vz = c.veh ? c.veh.vel.z : Math.cos(c.heading) * c.v;
      const ox = i === 1 ? -s : (i % 2 === 0 ? co : -co), oz = i === 1 ? -co : (i % 2 === 0 ? -s : s); // outward normal of that pane
      this.burstShards(_p.x, _p.y, _p.z, vx * 0.6 + ox * 2.5, vz * 0.6 + oz * 2.5, 70);
      this.events.push({ type: 'glass', x: _p.x, z: _p.z });
    }
  }
  burstShards(x, y, z, vx, vz, n) {
    const S = this.shards;
    for (let k = 0; k < n; k++) {
      const p = S.list.length < S.cap ? {} : S.list.shift();
      p.x = x + (Math.random() - 0.5) * 0.6; p.y = y + (Math.random() - 0.5) * 0.35; p.z = z + (Math.random() - 0.5) * 0.6;
      p.vx = vx + (Math.random() - 0.5) * 3; p.vy = 0.5 + Math.random() * 2.5; p.vz = vz + (Math.random() - 0.5) * 3;
      p.rx = Math.random() * 6; p.ry = Math.random() * 6; p.wr = (Math.random() - 0.5) * 30; p.s = 0.3 + Math.random() * 0.7; p.life = 14 + Math.random() * 6; p.rest = false;
      S.list.push(p);
    }
  }
  updateShards(dt) {
    const S = this.shards; let n = 0;
    for (let i = S.list.length - 1; i >= 0; i--) {
      const p = S.list[i]; p.life -= dt; if (p.life <= 0) { S.list.splice(i, 1); continue; }
      if (!p.rest) {
        p.vy -= 9.8 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rx += p.wr * dt; p.ry += p.wr * 0.7 * dt;
        const gy = this.ground(p.x, p.z) + 0.01;
        if (p.y < gy) { p.y = gy; if (Math.abs(p.vy) < 1.2) { p.rest = true; p.rx = Math.PI / 2 + (Math.random() - 0.5) * 0.3; } else { p.vy *= -0.25; p.vx *= 0.5; p.vz *= 0.5; } }
      }
    }
    for (const p of S.list) {
      if (n >= S.cap) break;
      _q.setFromEuler(_e.set(p.rx, p.ry, 0)); const sc = p.s * Math.min(1, p.life / 2);
      _m2.compose(_p.set(p.x, p.y, p.z), _q, _s.set(sc, sc, sc)); S.mesh.setMatrixAt(n++, _m2);
    }
    S.mesh.count = n; if (n) S.mesh.instanceMatrix.needsUpdate = true;
  }

  pickType() { let t = this.R() * 100; for (const [n, w] of TYPE_W) { if ((t -= w) <= 0) return n; } return 'shas'; }
  // a category ("sedan") picks one of its models; a model name is taken as is
  resolve(name) { if (this.types[name]) return name; const l = this.cats[name] || this.cats.shas; return l[Math.floor(this.R() * l.length)]; }

  makeCar(typeName, mode) {
    typeName = this.resolve(typeName);
    const spec = this.types[typeName];
    const car = { id: this.nextId++, spec, type: typeName, mode, color: new THREE.Color(1, 1, 1), pos: new THREE.Vector3(), quat: new THREE.Quaternion(), heading: 0, v: 0, s: 0, path: -1, next: -1,
      v0f: 0.85 + this.R() * 0.25, spin: 0, steer: 0, brake: 0, veh: null, sleep: 0, driver: mode === 'ai' ? 'ai' : null, obb: { cx: 0, cz: 0, ux: 0, uz: 1, hl: spec.L / 2, hw: spec.W / 2 }, honk: 0, pitch: 0, waitT: 0,
      // محور خلفي يلاحق الأمامي (نموذج الدراجة الحركي): rx/rz موضع المحور الخلفي، roll/pitchDyn ميلان الهيكل، acc تسارع IDM
      rx: 0, rz: 0, rinit: false, roll: 0, pitchDyn: 0, acc: 0, offS: 0,
      // العودة إلى الطريق بعد الاصطدام: وقت آخر ضربة وعدد الضربات وحالة السائق
      wasAI: false, wrecked: false, recovering: false, lastHit: -99, nHit: 0, rt: 0, lt: 0, tgt: null, rev: 0, revSteer: 0, stuck: 0, nRev: 0 };
    this.cars.push(car); return car;
  }

  addParked(x, z, rot, typeName = null) {
    const car = this.makeCar(typeName || ['shas', 'shas', 'patrol', 'vtc'][Math.floor(this.R() * 4)], 'parked');
    // sit on the ground under all four tyres: pitch / roll from the ground at the axles and wheel tracks (on a slope a
    // level car would float on one axle and sink the other)
    const sp = car.spec, fx = Math.sin(rot), fz = Math.cos(rot), rx = Math.cos(rot), rz = -Math.sin(rot), tx = sp.track / 2;
    const gF = this.ground(x + fx * sp.axF, z + fz * sp.axF), gR = this.ground(x + fx * sp.axR, z + fz * sp.axR);
    const gL = this.ground(x + rx * tx, z + rz * tx), gRt = this.ground(x - rx * tx, z - rz * tx);
    // a step (kerb, pad edge) under one axle is not a slope: there the car stays level on its highest contact
    // (a slope is smooth: the ground under the middle lies near the average of the ends; a step does not)
    const g0 = this.ground(x, z), step = Math.abs(g0 - (gF + gR) / 2) > 0.15 || Math.abs(g0 - (gL + gRt) / 2) > 0.15;
    const yAx = gR + (gF - gR) * (0 - sp.axR) / ((sp.axF - sp.axR) || 1), lim = v => THREE.MathUtils.clamp(v, -0.45, 0.45);
    car.heading = rot; car.pitch = step ? 0 : lim(-Math.atan2(gF - gR, sp.axF - sp.axR));
    car.pos.set(x, step ? Math.max(gF, gR, gL, gRt, g0) : (yAx + (gL + gRt) / 2) / 2, z);
    _e.set(car.pitch, rot, step ? 0 : lim(Math.atan2(gL - gRt, 2 * tx)), 'YXZ'); car.quat.setFromEuler(_e); this.updateObb(car);
    return car;
  }

  spawnAI(player, minD, maxD, camDir) {
    const g = this.graph;
    for (let attempt = 0; attempt < 12; attempt++) {
      let t = this.R() * g.totalLen, path = null; for (const p of g.lanes) { if ((t -= p.len) <= 0) { path = p; break; } }
      if (!path || !path.next.length) continue;
      const s = this.R() * path.len; pathPos(path, s, _a);
      const dx = _a.x - player.x, dz = _a.z - player.z, d = Math.hypot(dx, dz);
      if (d < minD || d > maxD) continue;
      if (camDir && d < 200 && (dx * camDir.x + dz * camDir.z) / d > 0.35) continue; // don't pop in front of the camera
      if (path.cars.some(c => Math.abs(c.s - s) < 22)) continue;
      const type = path.type === 'mountain' && this.R() < 0.9 ? ['shas', 'shas', 'patrol', 'vtc'][Math.floor(this.R() * 4)] : this.pickType();
      const car = this.makeCar(type, 'ai');
      car.path = path.id; car.s = s; car.v = path.speed * 0.6; path.cars.push(car);
      car.next = this.chooseNext(path);
      this.poseAI(car, 0);
      return car;
    }
    return null;
  }

  chooseNext(path) { return path.next.length ? path.next[Math.floor(this.R() * path.next.length)] : -1; }

  removeCar(car) {
    if (car.mode === 'ai' && car.path >= 0) { const l = this.graph.paths[car.path].cars; const i = l.indexOf(car); if (i >= 0) l.splice(i, 1); }
    const i = this.cars.indexOf(car); if (i >= 0) this.cars.splice(i, 1);
  }

  updateObb(car) {
    const sp = car.spec, fx = Math.sin(car.heading), fz = Math.cos(car.heading), mid = (sp.zmin + sp.zmax) / 2;
    car.obb.cx = car.pos.x + fx * mid; car.obb.cz = car.pos.z + fz * mid; car.obb.ux = fx; car.obb.uz = fz;
  }

  // convert an AI / parked car into a physics body
  toDynamic(car) {
    if (car.mode === 'dyn') { car.sleep = 0; return car.veh; }
    const veh = new Vehicle(car.spec, this.ground); veh.surface = this.surface; veh.terrain = this.terrain;
    veh.place(car.pos.x, car.pos.z, car.heading, this.ground(car.pos.x, car.pos.z));
    veh.vel.set(Math.sin(car.heading) * car.v, 0, Math.cos(car.heading) * car.v);
    if (car.mode === 'ai') { const l = this.graph.paths[car.path].cars; const i = l.indexOf(car); if (i >= 0) l.splice(i, 1); }
    veh.engineOn = car.mode === 'ai' || !!car.engineOn; // a moving traffic car keeps running; a parked one is off, in Park
    const fromAI = car.mode === 'ai';
    car.mode = 'dyn'; car.veh = veh; car.driver = null; car.sleep = 0; car.v = 0;
    if (fromAI) { car.wasAI = true; car.wrecked = false; car.recovering = false; car.nHit = 1; car.nRev = 0; car.rt = 0; car.rev = 0; car.stuck = 0; car.tgt = null; car.lastHit = this.time; }
    return veh;
  }

  // نقطة على مسار السيارة أمام (أو خلف) جسمها بمسافة ds؛ تنتقل إلى المسار التالي إن تجاوزت نهاية الحالي
  pathAhead(car, ds, out) {
    const P = this.graph.paths; let p = P[car.path], s = car.s + ds;
    if (s > p.len && car.next >= 0) {
      s -= p.len; p = P[car.next];
      if (s > p.len && p.next.length) { s -= p.len; p = P[p.next[0]]; }
    }
    return pathPos(p, Math.min(Math.max(s, 0), p.len), out);
  }

  // السيارة الحقيقية تقودها العجلات الأمامية: المحور الأمامي يتبع المسار تمامًا والخلفي يلاحقه على قضيب بطول قاعدة العجلات
  // (منحنى التراكتريكس)، فتلف السيارة تدريجيًا وتقطع العجلات الخلفية الزاوية من الداخل كما في الواقع، بدل أن يلتفت الهيكل فجأة.
  // زاوية المقود = الفرق بين محور الهيكل ومماس المسار عند المحور الأمامي. الميلان الجانبي من التسارع العرضي، والغطس من الفرملة.
  poseAI(car, dt) {
    const sp = car.spec, wb = Math.max(1.6, sp.axF - sp.axR);
    const F = this.pathAhead(car, sp.axF, _a); let fx0 = F.x; const fy0 = F.y; let fz0 = F.z;
    const T = this.pathAhead(car, sp.axF + 1.5, _b), tHead = Math.atan2(T.x - fx0, T.z - fz0);
    const k1 = dt > 0 ? 1 - Math.exp(-dt * 14) : 1, k2 = dt > 0 ? 1 - Math.exp(-dt * 6) : 1;
    // السائق يتّسع قليلًا إلى خارج المنعطف ليبقى المحور الخلفي (الذي يقطع الزاوية من الداخل) على الخط ولا يصعد العجلة على الرصيف:
    // نزيح هدف المحور الأمامي إلى الخارج بقدر قطع المحور الخلفي ≈ wb²·κ/2
    const Tp = this.pathAhead(car, sp.axF - 1.5, _res), t0 = Math.hypot(fx0 - Tp.x, fz0 - Tp.z) > 0.2 ? Math.atan2(fx0 - Tp.x, fz0 - Tp.z) : tHead;
    const kappa = Math.atan2(Math.sin(tHead - t0), Math.cos(tHead - t0)) / 1.5;
    car.offS += (THREE.MathUtils.clamp(0.95 * wb * wb * kappa / 2, -1.5, 1.5) - car.offS) * k2;
    fx0 -= car.offS * Math.cos(tHead); fz0 += car.offS * Math.sin(tHead);
    if (!car.rinit) { const R0 = this.pathAhead(car, sp.axR, _res); car.rx = R0.x; car.rz = R0.z; car.rinit = true; car.heading = tHead; }
    let hx = fx0 - car.rx, hz = fz0 - car.rz; const hl = Math.hypot(hx, hz);
    if (hl < 0.05) { hx = Math.sin(tHead); hz = Math.cos(tHead); } else { hx /= hl; hz /= hl; }
    car.rx = fx0 - hx * wb; car.rz = fz0 - hz * wb;
    const hd = Math.atan2(hx, hz), dpsi = Math.atan2(Math.sin(hd - car.heading), Math.cos(hd - car.heading));
    const delta = Math.atan2(Math.sin(tHead - hd), Math.cos(tHead - hd));
    car.steer += (-THREE.MathUtils.clamp(delta, -0.6, 0.6) - car.steer) * k1;
    const aLat = dt > 0 ? car.v * dpsi / dt : 0; // موجب في المنعطف إلى اليسار: الهيكل يميل نحو الخارج (يمينًا)
    car.roll += (THREE.MathUtils.clamp(aLat * 0.012, -0.055, 0.055) - car.roll) * k2;
    car.pitchDyn += (THREE.MathUtils.clamp(-car.acc * 0.0055, -0.05, 0.06) - car.pitchDyn) * k2; // الفرملة تغطس بالمقدمة
    car.heading = hd;
    const yR = this.pathAhead(car, sp.axR, _res).y, fr = -sp.axR / wb;
    car.pitch = -Math.atan2(fy0 - yR, wb) + car.pitchDyn;
    car.pos.set(car.rx - hx * sp.axR, yR + (fy0 - yR) * fr + 0.04, car.rz - hz * sp.axR);
    _e.set(car.pitch, hd, car.roll, 'YXZ'); car.quat.setFromEuler(_e);
    this.updateObb(car);
  }

  // ---------- العودة إلى الطريق بعد الاصطدام ----------
  // فهرس شبكي لنقاط كل المسارات (يُبنى عند أول اصطدام): أقرب نقطة مسار لأي سيارة في وقت ثابت تقريبًا
  buildLaneIndex() {
    const G = 16, X0 = -2300, Z0 = -2300, W = Math.ceil(4600 / G), paths = this.graph.paths;
    const cell = (x, z) => { const i = Math.floor((x - X0) / G), j = Math.floor((z - Z0) / G); return i < 0 || j < 0 || i >= W || j >= W ? -1 : j * W + i; };
    const cnt = new Int32Array(W * W + 1);
    for (const p of paths) { if (!p.next.length) continue; for (let k = 0; k < p.n; k++) { const c = cell(p.pts[k * 3], p.pts[k * 3 + 2]); if (c >= 0) cnt[c + 1]++; } }
    for (let i = 0; i < W * W; i++) cnt[i + 1] += cnt[i];
    const items = new Int32Array(cnt[W * W]), fill = cnt.slice(0, W * W);
    for (const p of paths) { if (!p.next.length) continue; for (let k = 0; k < p.n; k++) { const c = cell(p.pts[k * 3], p.pts[k * 3 + 2]); if (c >= 0) items[fill[c]++] = p.id * 4096 + k; } }
    this.laneIdx = { G, X0, Z0, W, start: cnt, items };
  }
  // أنسب مسار قريب: المسافة مع عقوبة على اختلاف الاتجاه (المسار المعاكس يكلّف ٢٨ م) وعلى الوصلات داخل التقاطعات
  laneNearest(x, z, heading, R = 42) {
    if (!this.laneIdx) this.buildLaneIndex();
    const L = this.laneIdx, P = this.graph.paths, fx = Math.sin(heading), fz = Math.cos(heading);
    const i0 = Math.max(0, Math.floor((x - R - L.X0) / L.G)), i1 = Math.min(L.W - 1, Math.floor((x + R - L.X0) / L.G));
    const j0 = Math.max(0, Math.floor((z - R - L.Z0) / L.G)), j1 = Math.min(L.W - 1, Math.floor((z + R - L.Z0) / L.G));
    let best = null, bs = 1e9;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = j * L.W + i;
      for (let q = L.start[c]; q < L.start[c + 1]; q++) {
        const it = L.items[q], p = P[it >> 12], k = it & 4095;
        const d = Math.hypot(p.pts[k * 3] - x, p.pts[k * 3 + 2] - z); if (d > R) continue;
        const k1 = Math.max(0, k - 1), k2 = Math.min(p.n - 1, k + 1);
        let tx = p.pts[k2 * 3] - p.pts[k1 * 3], tz = p.pts[k2 * 3 + 2] - p.pts[k1 * 3 + 2]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
        const cs = tx * fx + tz * fz, score = d + 14 * (1 - cs) + (p.conn ? 4 : 0);
        if (score < bs) { bs = score; best = { p, k, d, cs, tx, tz }; }
      }
    }
    if (best) { // المسافة العمودية الحقيقية إلى الخط (لا إلى أقرب نقطة فقط)
      const { p, k } = best; let lat = best.d;
      for (const [a, b] of [[Math.max(0, k - 1), k], [k, Math.min(p.n - 1, k + 1)]]) {
        const ax = p.pts[a * 3], az = p.pts[a * 3 + 2], dx = p.pts[b * 3] - ax, dz = p.pts[b * 3 + 2] - az, l2 = dx * dx + dz * dz;
        if (l2 < 1e-6) continue; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
        lat = Math.min(lat, Math.hypot(x - ax - dx * t, z - az - dz * t));
      }
      best.lat = lat;
    }
    return best;
  }
  laneAhead(p, k, dist, out) {
    const P = this.graph.paths; let s = k * p.step + dist, q = p;
    for (let hop = 0; hop < 2 && s > q.len && q.next.length; hop++) { s -= q.len; q = P[q.next[0]]; }
    return pathPos(q, Math.min(s, q.len), out);
  }
  // يعيد السيارة المصدومة إلى مسار الزحام الكينماتيكي عند نقطة المسار s
  toAI(car, p, s) {
    const veh = car.veh, sp = car.spec, hd = veh.heading();
    car.mode = 'ai'; car.driver = 'ai'; car.veh = null; car.sleep = 0; car.wasAI = false; car.recovering = false; car.tgt = null; car.rev = 0;
    car.path = p.id; car.s = s; car.v = Math.max(0, veh.speed); car.heading = hd; car.waitT = 0;
    car.rx = car.pos.x + Math.sin(hd) * sp.axR; car.rz = car.pos.z + Math.cos(hd) * sp.axR; car.rinit = true;
    car.steer = veh.steer; car.roll = 0; car.pitchDyn = 0; car.acc = 0; car.offS = 0;
    p.cars.push(car); car.next = this.chooseNext(p);
  }
  // سائق السيارة المصدومة: يتمالك نفسه بعد ثانية ونصف، يكبح، ثم يتجه بملاحقة نقطة أمامية على أقرب مسار (pure pursuit)،
  // يرجع إلى الخلف إن علق في جدار أو التفّ بالعرض، وحين يستقيم على المسار ويجد فراغًا يعود إلى الزحام. يرجع true عند العودة.
  recoverDrive(c, dt) {
    const v = c.veh, sp = c.spec, inp = v.input, speed = v.speed, av = Math.abs(speed), since = this.time - c.lastHit;
    c.rt += dt;
    if (v.up.y < 0.45 || v.inWater > 0.2 || c.rt > 90 || c.nHit > 9 || c.nRev > 7) { c.wrecked = true; c.recovering = false; inp.throttle = 0; inp.steer = 0; inp.handbrake = 1; return false; }
    v.engineOn = true; c.recovering = true; inp.handbrake = 0;
    if (since < 1.4) { inp.throttle = speed > 0.8 ? -0.8 : speed < -0.8 ? 0.8 : 0; inp.steer = 0; return false; } // مذهول: يكبح
    c.lt -= dt;
    if (c.lt <= 0 || !c.tgt) {
      c.tgt = this.laneNearest(v.pos.x, v.pos.z, c.heading, 42); c.lt = 0.4;
      const t = c.tgt;
      if (t && t.lat < 1.7 && t.cs > 0.93 && speed > 0.8 && since > 2.2) { // مستقيم على المسار: يعود إلى الزحام إن كان فيه فراغ
        const s = t.k * t.p.step; let free = true;
        for (const o of t.p.cars) if (Math.abs(o.s - s) < 7 + (o.spec.L + sp.L) / 2) { free = false; break; }
        if (free) { this.toAI(c, t.p, s); return true; }
      }
    }
    if (!c.tgt) { c.wrecked = true; return false; }
    if (c.rev > 0) { c.rev -= dt; inp.throttle = -0.75; inp.steer = c.revSteer; return false; } // رجوع للخلف بمقود معاكس
    const t = c.tgt, hd = c.heading, fx = Math.sin(hd), fz = Math.cos(hd);
    const Ld = THREE.MathUtils.clamp(4.5 + 1.2 * av, 5, 16), Q = this.laneAhead(t.p, t.k, Ld, _a);
    const dx = Q.x - v.pos.x, dz = Q.z - v.pos.z, lon = dx * fx + dz * fz, lat = dx * fz - dz * fx; // lat موجب = الهدف إلى يسار السيارة
    const alpha = Math.atan2(lat, lon), dl = Math.atan(2 * (sp.axF - sp.axR) * Math.sin(alpha) / Math.max(Math.hypot(dx, dz), 3));
    const steer = THREE.MathUtils.clamp(-dl / (0.6 / (1 + av / 16)), -1, 1); // مقود الفيزياء: موجب = يمين
    const vt = Math.abs(alpha) > 1.0 ? 3 : t.lat > 3 ? 4.5 : 6.5;
    inp.steer = steer; inp.throttle = THREE.MathUtils.clamp((vt - speed) * 0.7, -1, 0.65);
    if (av < 0.5) c.stuck += dt; else c.stuck = 0;
    if (c.stuck > 1.3) { // علقت (جدار أو عمود): رجوع للخلف؛ المحاولة الأولى بمقود معاكس، والتالية بمقود عشوائي ولمدة أطول
      c.rev = 1.6 + 0.4 * c.nRev; c.revSteer = c.nRev === 0 ? THREE.MathUtils.clamp(-steer * 2, -1, 1) : (Math.random() < 0.5 ? -1 : 1);
      c.stuck = 0; c.nRev++;
    }
    return false;
  }

  // spatial hash of everything that drives or stands on roads
  rebuildGrid(extra) {
    const pool = this.gridPool || (this.gridPool = []); // نعيد استعمال المصفوفات بدل إنشاء المئات كل إطار (أقل قمامة وتقطيعًا)
    for (const a of this.grid.values()) { a.length = 0; pool.push(a); }
    this.grid.clear();
    const add = (o, x, z) => { const k = Math.floor(x / 24) * 4099 + Math.floor(z / 24); let a = this.grid.get(k); if (!a) this.grid.set(k, a = pool.pop() || []); a.push(o); };
    for (const c of this.cars) add(c, c.pos.x, c.pos.z);
    for (const o of extra) add(o, o.x, o.z);
  }
  near(x, z, r, out) {
    out.length = 0; const i0 = Math.floor((x - r) / 24), i1 = Math.floor((x + r) / 24), j0 = Math.floor((z - r) / 24), j1 = Math.floor((z + r) / 24);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const a = this.grid.get(i * 4099 + j); if (a) for (const o of a) out.push(o); }
    return out;
  }

  // مسارات العبور التي تقطع هذا المسار داخل التقاطع، ومع كل منها آخر موضع للتقاطع عليه (تُحسب مرة وتُحفظ)
  crossing(path) {
    if (path.cross) return path.cross;
    const out = [], A = path.pts;
    for (const o of this.graph.paths) {
      if (!o.conn || o === path) continue;
      const B = o.pts, d0 = Math.hypot(B[0] - A[0], B[2] - A[2]);
      if (d0 < 1.5 || d0 > 70) continue; // الحارة نفسها أو تقاطع بعيد
      let s = 0, last = -1;
      for (let j = 0; j < o.n; j++) {
        if (j) s += Math.hypot(B[j * 3] - B[j * 3 - 3], B[j * 3 + 2] - B[j * 3 - 1]);
        for (let i = 0; i < path.n; i++) if ((A[i * 3] - B[j * 3]) ** 2 + (A[i * 3 + 2] - B[j * 3 + 2]) ** 2 < 4.4) { last = s; break; }
      }
      if (last >= 0) out.push({ o, last });
    }
    return (path.cross = out);
  }

  // هل تقترب من هذا المسار سيارة سريعة تصله خلال نحو أربع ثوانٍ؟ (نرجع قطعتين إلى الخلف لأن مداخل بعض التقاطعات قصيرة)
  approaches(id) {
    if (!this.preds) { this.preds = new Map(); for (const p of this.graph.paths) for (const n of p.next) { if (!this.preds.has(n)) this.preds.set(n, []); this.preds.get(n).push(p); } }
    return this.preds.get(id) || [];
  }
  claimed(conn, me) { return this.approaches(conn.id).some(p => p.cars.some(c => c !== me && c.claim === conn.id)); }
  comingFast(conn) {
    const look = (id, dist, depth) => this.approaches(id).some(p =>
      p.cars.some(c => c.v > 9 && p.len - c.s + dist < c.v * 4) || (depth > 0 && dist + p.len < 100 && look(p.id, dist + p.len, depth - 1)));
    return look(conn.id, 0, 2);
  }

  updateAI(car, dt, t) {
    const P = this.graph.paths;
    const path = P[car.path];
    let v0 = path.speed * car.v0f;
    const rem = path.len - car.s;
    const nxt = car.next >= 0 ? P[car.next] : null;
    if (nxt) v0 = Math.min(v0, Math.sqrt(nxt.speed * nxt.speed * car.v0f + 2 * 2.2 * rem));
    let gap = 1e9, vl = 0;
    const half = car.spec.L / 2;
    for (const o of path.cars) if (o !== car && o.s > car.s) { const g = o.s - car.s - half - o.spec.L / 2; if (g < gap) { gap = g; vl = o.v; } }
    if (nxt) {
      for (const o of nxt.cars) { const g = rem + o.s - half - o.spec.L / 2; if (g < gap) { gap = g; vl = o.v; } }
      if (nxt.conn && nxt.next.length) { const n2 = P[nxt.next[0]]; for (const o of n2.cars) { const g = rem + nxt.len + o.s - half - o.spec.L / 2; if (g < gap) { gap = g; vl = o.v; } } }
    }
    if (path.signal) {
      const st = signalState(path.signal.node, path.signal.axis, t);
      // المنتظر للانعطاف يسارًا يعبر عند الأصفر حين يتوقف القادمون (كان يبقى دورة بعد دورة ويقف خلفه طابور)
      if (st === 'Y' && car.leftW > 2 && car.leftAt === path.id && rem < 8) car.clearAt = path.id;
      if (car.clearAt !== path.id && (st === 'R' || (st === 'Y' && rem > car.v * car.v / 7 + 2))) { const g = rem - 1 - half; if (g < gap) { gap = Math.max(0.1, g); vl = 0; } }
    }
    if (!path.conn) {
      const hold = () => { const g = rem - 0.6 - half; if (g < gap) { gap = Math.max(0.1, g); vl = 0; } };
      // هل يقترب من العقدة أحد على هذه المسارات (أو يعبرها الآن)؟
      const busy = (list, reach) => list.some(o => o.cars.some(c => c.v > 1.2 && o.len - c.s < Math.max(reach, c.v * 4) && !(c.next >= 0 && P[c.next].turn === 'L' && path.oncoming))
        || o.next.some(id => !(path.oncoming && P[id].turn === 'L') && P[id].cars.some(c => c.v > 1)));
      if (path.yieldTo && rem < 30) { // مدخل الطريق السريع: وقفة كاملة ثم الدخول حين يخلو
        if (car.stopAt !== path.id) { hold(); if (car.v < 0.4 && rem - half < 3) { car.stopAt = path.id; car.stopT = 0; } }
        else if (rem > 1 && busy(path.yieldTo, 55) && (car.stopT += dt) < 14) hold();
      } else if (path.oncoming && car.next >= 0 && P[car.next].turn === 'L' && rem < 14 && rem > 1.5 && busy(path.oncoming, 30)) {
        hold();
        if (car.leftAt !== path.id) { car.leftAt = path.id; car.leftW = 0; }
        car.leftW += dt;
      }
    }
    // لا يدخل التقاطع ومسار متقاطع معه مشغول (بعد ٨ ثوانٍ انتظار يمضي كي لا يتجمّد أحد)
    if (!path.conn && nxt && nxt.conn) {
      const d = rem - half;
      if (d > car.v * car.v / 14 - 0.5 && d < car.v * car.v / 5 + 5 && (car.boxW || 0) < 8
        && this.crossing(nxt).some(({ o, last }) => o.cars.some(c => c !== car && c.s - c.spec.L / 2 < last) || this.claimed(o, car) || (nxt.turn === 'L' && o.turn === 'S' && this.comingFast(o)))) {
        const g = rem - 0.6 - half; if (g < gap) { gap = Math.max(0.1, g); vl = 0; }
        // مهلة الانتظار لا تُحسب أثناء الإشارة الحمراء، وإلا نفدت قبل أن يأتي دوره
        const red = path.signal && car.clearAt !== path.id && signalState(path.signal.node, path.signal.axis, t) !== 'G';
        if (car.v < 1 && !red) car.boxW = (car.boxW || 0) + dt;
        if (nxt.turn === 'L' && path.signal) { // يحق له العبور عند الأصفر كالمنتظر للقادم من أمامه
          if (car.leftAt !== path.id) { car.leftAt = path.id; car.leftW = 0; }
          if (!red) car.leftW += dt;
        }
      }
    } else if (path.conn) car.boxW = 0;
    // obstacles: player, physics cars, pedestrians, crossing traffic near junctions
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const near = this.near(car.pos.x + fx * 14, car.pos.z + fz * 14, 22, _near);
    for (const o of near) {
      if (o === car) continue;
      const ox = o.pos ? o.pos.x : o.x, oz = o.pos ? o.pos.z : o.z;
      const dx = ox - car.pos.x, dz = oz - car.pos.z, lon = dx * fx + dz * fz;
      if (lon <= 0 || lon > 34) continue;
      const lat = Math.abs(-dx * fz + dz * fx);
      if (o.spec) {
        if (o.mode === 'ai') {
          if (o.path === car.path || o.path === car.next) continue;
          const dot = fx * Math.sin(o.heading) + fz * Math.cos(o.heading);
          if (dot > 0.6) { // مساران يندمجان: من في الخلف يتبع من أمامه
            if (lon < 18 && lat < (car.spec.W + o.spec.W) / 2 + 0.1) { const g = lon - half - o.spec.L / 2; if (g < gap) { gap = g; vl = o.v; } }
            continue;
          }
          if (dot < -0.6 || (!path.conn && rem > 24) || o.id > car.id) continue;
        }
        if (lat > car.spec.W / 2 + o.spec.W / 2 + 0.2) continue;
        const g = lon - half - o.spec.L / 2; if (g < gap) { gap = g; vl = 0; }
      } else {
        if (lat > car.spec.W / 2 + (o.r || 0.5) + 0.3) continue;
        const g = lon - half - (o.r || 0.5) - 1; if (g < gap) { gap = g; vl = 0; if (o.isPlayer && g < 12 && car.v < 2) car.honk += dt; }
      }
    }
    // من لا يعترضه شيء قبل خط التقاطع يحجز مساره، فلا يدخل معه في اللحظة نفسها من يقاطعه
    car.claim = !path.conn && nxt && nxt.conn && rem - half < car.v * car.v / 5 + 5 && gap > rem - half + 0.5 ? nxt.id : -1;
    // IDM
    const A = 1.6, B = 2.8, s0 = 2.4, T = 1.15, v = car.v;
    const ss = s0 + Math.max(0, v * T + v * (v - vl) / (2 * Math.sqrt(A * B)));
    let acc = A * (1 - Math.pow(v / Math.max(v0, 0.1), 4) - (gap < 1e8 ? (ss / Math.max(gap, 0.2)) ** 2 : 0));
    acc = Math.max(-9, acc);
    car.brake = acc < -1.2 ? 1 : 0; car.acc = acc;
    car.v = Math.max(0, v + acc * dt);
    if (gap < 0.3) car.v = Math.min(car.v, 0.5);
    car.waitT = car.v < 0.3 ? car.waitT + dt : 0;
    car.s += car.v * dt;
    car.spin += car.v / car.spec.r * dt;
    while (car.s > P[car.path].len) {
      const cur = P[car.path];
      if (car.next < 0) { car.dead = true; return; }
      car.s -= cur.len;
      const l = cur.cars; l.splice(l.indexOf(car), 1);
      car.path = car.next; P[car.path].cars.push(car);
      car.next = this.chooseNext(P[car.path]);
    }
    this.poseAI(car, dt);
  }

  update(dt, ctx) {
    this.time += dt; const t = ctx.time;
    this.updateShards(dt);
    this.updateDoors(dt);
    const player = ctx.focus; // {x,z}
    this.rebuildGrid(ctx.obstacles);
    // spawn / despawn AI
    let ai = 0; for (const c of this.cars) if (c.mode === 'ai') ai++;
    const want = ctx.inCity ? this.maxAI : Math.round(this.maxAI * 0.55);
    for (let k = 0; k < 3 && ai < want; k++) if (this.spawnAI(player, ctx.initial ? 25 : 110, 400, ctx.initial ? null : ctx.camDir)) ai++;
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      const d = Math.hypot(c.pos.x - player.x, c.pos.z - player.z);
      if (c.dead || (c.mode === 'ai' && (d > 460 || c.waitT > 60 && d > 120)) || (c.mode === 'dyn' && c.driver !== 'player' && d > 520)) this.removeCar(c);
    }
    // AI
    for (const c of this.cars) if (c.mode === 'ai') this.updateAI(c, dt, t);
    // physics cars
    const dyn = this.cars.filter(c => c.mode === 'dyn' && !c.sleep);
    const sub = 3, h = dt / sub;
    for (let k = 0; k < sub; k++) {
      for (const c of dyn) { c.veh.sim = c.driver === 'player' || c.veh.sink > 0.02; c.veh.step(h); }
      for (const c of dyn) {
        const hit = collideStatic(c.veh, this.statics);
        if (hit > 1.2) { if (this.time - c.lastHit > 1.0) c.nHit++; c.lastHit = this.time; }
        if (hit > 3) { const v = c.veh, sg = v.speed >= 0 ? 1 : -1, x = v.pos.x + v.fwd.x * sg * c.spec.L * 0.5, z = v.pos.z + v.fwd.z * sg * c.spec.L * 0.5; this.events.push({ type: 'crash', car: c, speed: hit, x, z }); this.hitGlass(c, x, z, hit); }
        c.obb = c.veh.obb;
      }
      // car vs car
      for (const c of dyn) {
        const near = this.near(c.veh.pos.x, c.veh.pos.z, 10, _near);
        for (const o of near) {
          if (o === c || !o.spec) continue;
          if (o.mode === 'dyn' && o.id < c.id && !o.sleep) continue; // pair handled once
          const r = obbVsObb(c.veh.obb, o.obb, _res);
          if (!r) continue;
          let other = null;
          if (o.mode === 'dyn') { other = o.veh; o.sleep = 0; }
          else {
            const rel = Math.abs((c.veh.vel.x - Math.sin(o.heading) * o.v) * r.nx + (c.veh.vel.z - Math.cos(o.heading) * o.v) * r.nz);
            if (rel > 2.5 || o.mode === 'parked') { other = this.toDynamic(o); if (!dyn.includes(o)) dyn.push(o); }
          }
          const imp = c.veh.impulse(other, r.px, r.pz, r.nx, r.nz, r.d, 0.25);
          if (imp > 1.2) for (const q of [c, o]) if (q.mode === 'dyn') { if (this.time - q.lastHit > 1.0) q.nHit++; q.lastHit = this.time; }
          c.veh.basis(); if (other) { other.basis(); o.obb = other.obb; }
          if (imp > 2.5) { this.events.push({ type: 'crash', car: c, other: o, speed: imp, x: r.px, z: r.pz }); this.hitGlass(c, r.px, r.pz, imp); this.hitGlass(o, r.px, r.pz, imp); }
        }
      }
    }
    for (const c of dyn) {
      const v = c.veh;
      // sync render pose (body origin = CG - up * cgH)
      c.pos.copy(v.pos).addScaledVector(v.up, -c.spec.cgH); c.quat.copy(v.quat); c.heading = v.heading(); c.v = v.speed; c.obb = v.obb;
      if (c.driver === 'player') { c.wasAI = false; c.recovering = false; }
      else if (c.wasAI && !c.wrecked) { if (this.recoverDrive(c, dt)) continue; } // سيارة زحام مصدومة: تعود إلى الطريق وتكمل
      else {
        v.input.throttle = 0; v.input.steer = 0; v.input.handbrake = v.vel.lengthSq() < 4 ? 1 : 0;
        if (v.vel.lengthSq() < 0.01 && v.angVel.lengthSq() < 0.01) { c.rest = (c.rest || 0) + dt; if (c.rest > 1.5) c.sleep = 1; } else c.rest = 0;
      }
      const lim = 3400; if (Math.abs(v.pos.x) > lim) v.vel.x = -Math.sign(v.pos.x) * 5; if (Math.abs(v.pos.z) > lim) v.vel.z = -Math.sign(v.pos.z) * 5;
    }
    this.render(ctx);
  }

  render(ctx) {
    for (const n in this.meshes) { this.meshes[n].n.fill(0); this.meshes[n].nd = 0; }
    let ng = 0, nb = 0, np = 0, npl = 0; const plate = this.plate, plCap = plate.instanceMatrix.count; const glow = this.glow, gCap = glow.instanceMatrix.count, blob = this.blob, bCap = blob.instanceMatrix.count, pool = this.pool, pCap = pool.instanceMatrix.count;
    const P = this.graph.paths;
    const cam = ctx.camPos, night = ctx.night, nearD2 = this.nearD * this.nearD;
    const headOn = THREE.MathUtils.smoothstep(night, 0.3, 0.6);
    for (const k in this.openSets) for (const im of this.openSets[k].all) im.visible = false;
    const addGlow = (lx, ly, lz, sx, sy, back, r, g, b) => {
      if (ng >= gCap) return;
      _p.set(lx, ly, lz); _q2.setFromAxisAngle(UP, back ? Math.PI : 0);
      _m2.compose(_p, _q2, _s.set(sx, sy, 1)).premultiply(_m);
      glow.setMatrixAt(ng, _m2); glow.setColorAt(ng++, _col.setRGB(r, g, b));
    };
    for (const c of this.cars) {
      const dx = c.pos.x - cam.x, dz = c.pos.z - cam.z, d2 = dx * dx + dz * dz; if (d2 > 650 * 650) continue;
      // خلف الكاميرا لا تُرسم (القريبة تبقى لأجل ظلها، وسيارة بابها مفتوح تبقى دائمًا)
      const v = ctx.view; if (v && !c.door && d2 > 24 * 24 && dx * v.x + dz * v.z < v.cos * Math.sqrt(d2)) continue;
      const set = this.meshes[c.type], cnt = set.n;
      const opened = !!c.door;
      const h = HEAVY[c.spec.name], cap = set.near.instanceMatrix.count, mine = c.driver === 'player';
      // the player's own car always gets full detail: one slot of a heavy model is kept for it
      const near = opened || (mine ? cnt[0] < cap : d2 < (h ? h.nearD * h.nearD : nearD2) && cnt[0] < cap - (h ? 1 : 0));
      if (!near && cnt[1] >= set.far.instanceMatrix.count) continue;
      const im = near ? set.near : set.far, i = opened ? -1 : cnt[near ? 0 : 1]++;
      _m.compose(c.pos, c.quat, _s.set(1, 1, 1));
      if (!opened) im.setMatrixAt(i, _m);
      if (near) {
        // factory film: most cars clear, some with darker rear windows, a few fully tinted
        const t = c.tint || (c.tint = (() => { const h = (c.id * 2654435761 >>> 0) % 100; return h < 60 ? [0, 0, 0, 0, 0, 0] : h < 88 ? [0, 0.55, 0, 0, 0.55, 0.55] : [0, 0.7, 0.6, 0.6, 0.7, 0.7]; })());
        const at = set.glass.geometry.attributes, g = c.glass || NO_DMG;
        if (opened) this.drawOpen(c, t, g, _m);
        else { at.aTintA.setXYZ(i, t[0], t[1], t[2]); at.aTintB.setXYZ(i, t[3], t[4], t[5]); at.aDmgA.setXYZ(i, g[0], g[1], g[2]); at.aDmgB.setXYZ(i, g[3], g[4], g[5]); }
        if (c.mode !== 'parked' && !c.empty && c.driver !== 'player' && set.nd < set.shirt.instanceMatrix.count) { // someone at the wheel
          const j = set.nd++, h = c.id * 2654435761 >>> 0;
          set.shirt.setMatrixAt(j, _m); set.skin.setMatrixAt(j, _m);
          set.shirt.setColorAt(j, _col.setHSL((h % 360) / 360, 0.35 + (h >>> 9) % 40 / 100, 0.25 + (h >>> 13) % 45 / 100));
          set.skin.setColorAt(j, _col.copy(SKIN[(h >>> 5) % SKIN.length]));
        }
      }
      if (near && !opened) set.shadow.setMatrixAt(i, _m);
      const sp = c.spec, veh = c.veh;
      if (d2 < 220 * 220 && nb < bCap) {
        _p.set(0, 0.04, 0); _m2.compose(_p, _q2.identity(), _s.set(sp.W * 1.12, 1, sp.L * 1.06)).premultiply(_m);
        blob.setMatrixAt(nb++, _m2);
      }
      // lamps
      const lit = c.mode === 'parked' || (c.mode === 'dyn' && c.driver !== 'player' && !c.recovering) ? 0 : headOn;
      const brake = c.mode === 'ai' ? c.brake : c.mode === 'dyn' && (c.driver === 'player' || c.recovering) ? (c.veh.braking > 0.1 ? 1 : 0) : 0;
      if (d2 < 420 * 420) {
        const L = sp.lamps, dist = Math.sqrt(d2), far = Math.min(2.4, 1 + dist / 240);
        // each lamp = a hot core sitting on the lens + a soft halo that only grows with distance (no oversized blobs up close)
        const lamp = (x, y, z, w, h, back, r, g, b, k) => {
          k *= sp.lampK;
          addGlow(x, y, z, w, h, back, r * k, g * k, b * k);
          addGlow(x, y, z + (back ? -0.01 : 0.01), w * 1.6 * far * sp.halo, h * 1.6 * far * sp.halo, back, r * k * 0.35, g * k * 0.35, b * k * 0.35);
        };
        if (lit > 0.02) for (const sx of [1, -1]) lamp(sx * L.head.x, L.head.y, L.head.z, L.head.w * 0.85, L.head.h * 0.9, false, 2.6, 2.45, 2.15, lit);
        const tl = lit * 0.5 + brake * 1.5;
        if (tl > 0.02) for (const sx of [1, -1]) lamp(sx * L.tail.x, L.tail.y, L.tail.z, L.tail.w * 0.85, L.tail.h * 0.85, true, 2.4, 0.07, 0.04, tl);
        if (veh && veh.gear < 0) for (const sx of [1, -1]) lamp(sx * (L.tail.x - Math.min(0.16, L.tail.w * 0.3)), L.tail.y - Math.min(0.06, L.tail.h * 0.25), L.tail.z - 0.005, 0.1, 0.07, true, 2.4, 2.4, 2.3, 1);
        if (d2 < 90 * 90 && npl + 1 < plCap && sp.name !== 'bus') {
          _m2.compose(_p.set(L.plateF.x || 0, L.plateF.y, L.plateF.z), _q2.identity(), _s.set(1, 1, 1)).premultiply(_m); plate.setMatrixAt(npl++, _m2);
          _m2.compose(_p.set(L.plateR.x || 0, L.plateR.y, L.plateR.z), _q2.setFromAxisAngle(UP, Math.PI), _s.set(1, 1, 1)).premultiply(_m); plate.setMatrixAt(npl++, _m2);
        }
        // turn signals: AI drivers blink before and through a turn (right = the car's -x side)
        if (c.mode === 'ai') {
          const cur = P[c.path], nx = c.next >= 0 ? P[c.next] : null;
          const turn = cur.conn ? cur.turn : nx && nx.conn && cur.len - c.s < 32 ? nx.turn : null;
          if ((turn === 'L' || turn === 'R') && (this.time * 1.5 + c.id * 0.37) % 1 < 0.5) {
            const sx = turn === 'R' ? -1 : 1;
            lamp(sx * (L.head.x + L.head.w * 0.4), L.head.y, L.head.z - 0.04, 0.12, 0.08, false, 2.8, 1.2, 0.05, 1);
            lamp(sx * (L.tail.x + L.tail.w * 0.25), L.tail.y - L.tail.h * 0.2, L.tail.z + 0.02, 0.12, 0.08, true, 2.8, 1.2, 0.05, 1);
          }
        }
        if (lit > 0.02 && c.driver !== 'player' && d2 < 260 * 260 && np < pCap) {
          _p.set(0, 0.07, sp.L / 2 + 5.6); _m2.compose(_p, _q2.identity(), _s.set(4.2, 1, 10.5)).premultiply(_m);
          pool.setMatrixAt(np, _m2); pool.setColorAt(np++, _col.setRGB(0.34 * lit, 0.3 * lit, 0.22 * lit));
        }
      }
      if (d2 > 260 * 260) continue; // wheels are lost in the body's silhouette that far
      for (let k = 0; k < 4; k++) {
        const w = sp.wheels[k];
        let hubY = sp.r, spin = c.spin, steer = w.front ? c.steer : 0;
        if (veh) { const vw = veh.wheels[k]; hubY = vw.hubY + sp.cgH; spin = vw.spin; steer = vw.steer; }
        _q.setFromEuler(_e.set(spin, -steer, 0, 'YXZ'));
        _m2.compose(_p.set(w.x, hubY, w.z), _q, _s.set(1, 1, 1)).premultiply(_m);
        const side = w.x > 0 ? 0 : 1, wm = (near ? set.wn : set.wf)[side], slot = (near ? 2 : 4) + side;
        if (cnt[slot] < wm.instanceMatrix.count) wm.setMatrixAt(cnt[slot]++, _m2);
      }
    }
    for (const n in this.meshes) {
      const set = this.meshes[n], cnt = set.n;
      [[set.near, 0], [set.far, 1], [set.wn[0], 2], [set.wn[1], 3], [set.wf[0], 4], [set.wf[1], 5], [set.shadow, 0]].forEach(([im, k]) => {
        im.count = cnt[k]; if (cnt[k]) im.instanceMatrix.needsUpdate = true;
      });
      set.glass.count = set.cabin.count = cnt[0];
      if (cnt[0]) for (const a of ['aTintA', 'aTintB', 'aDmgA', 'aDmgB']) set.glass.geometry.attributes[a].needsUpdate = true;
      for (const k of ['shirt', 'skin']) { const m = set[k]; m.count = set.nd; if (set.nd) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; } }
    }
    blob.count = nb; if (nb) blob.instanceMatrix.needsUpdate = true;
    pool.count = np; if (np) { pool.instanceMatrix.needsUpdate = true; pool.instanceColor.needsUpdate = true; }
    plate.count = npl; if (npl) plate.instanceMatrix.needsUpdate = true;
    glow.count = ng; if (ng) { glow.instanceMatrix.needsUpdate = true; glow.instanceColor.needsUpdate = true; }
  }

  nearestCar(x, z, maxD) {
    let best = null, bd = maxD;
    for (const c of this.cars) { const d = Math.hypot(c.obb.cx - x, c.obb.cz - z) - c.spec.W / 2; if (d < bd) { bd = d; best = c; } }
    return best;
  }
}
const _near = [];
