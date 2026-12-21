// Villages out on the island beyond the city: a paved square beside a highway, an access road from the highway,
// flat-roofed houses round the square (sand-coloured in the desert), a small mosque, palms, lamps and benches.
// planVillages runs before the terrain mesh is built: it levels each site and adds the houses to the city data so
// they are drawn, lit and collided with like the city's own buildings.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, lerp } from '../util/noise.js';
import { regionMasks, coastDist, flattenPad, BEACH_W } from './worldgen.js';

const W = 110, D = 78, GAP = 10; // square size along / away from the road, distance from the road edge

export function planVillages(world, heightAt, city) {
  const net = world.net, R = mulberry32(5150);
  const segs = [];
  for (const e of net.edges) for (let i = 1; i < e.pts.length; i++) segs.push([e.pts[i - 1], e.pts[i], e.hw]);
  const roadGap = (x, z) => {
    let g = 1e9;
    for (const [a, b, hw] of segs) {
      if (Math.abs(a.x - x) > 260 && Math.abs(b.x - x) > 260) continue;
      if (Math.abs(a.z - z) > 260 && Math.abs(b.z - z) > 260) continue;
      const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      g = Math.min(g, Math.hypot(x - a.x - dx * t, z - a.z - dz * t) - hw);
    }
    return g;
  };
  const junctions = net.nodes.filter(n => n.kind !== 'grid');
  const cands = [];
  for (const e of net.edges) {
    if (e.type !== 'highway' && e.type !== 'connector') continue;
    const P = e.raw || e.pts;
    for (let i = 2; i < P.length - 2; i += 2) {
      const p = P[i], a = P[i - 1], b = P[i + 1];
      let tx = b.x - a.x, tz = b.z - a.z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      const alongX = Math.abs(tx) > 0.94, alongZ = Math.abs(tz) > 0.94;
      if (!alongX && !alongZ) continue;
      if (junctions.some(n => Math.hypot(n.x - p.x, n.z - p.z) < 90)) continue;
      for (const side of [-1, 1]) {
        // axis-aligned square: its front edge faces the road
        const nx = alongZ ? side : 0, nz = alongX ? side : 0;
        const front = e.hw + GAP;
        const hx = (alongX ? W : D) / 2, hz = (alongX ? D : W) / 2;
        const ccx = alongZ ? p.x + nx * (front + hx) : p.x, ccz = alongX ? p.z + nz * (front + hz) : p.z;
        let ok = true, lo = 1e9, hi = -1e9, desert = 0, south = 0, mount = 0;
        for (let u = -1; u <= 1 && ok; u += 0.25) for (let v = -1; v <= 1 && ok; v += 0.25) {
          const x = ccx + u * hx, z = ccz + v * hz, m = regionMasks(x, z);
          if (m.city > 0.01 || m.mountain > 0.45 || coastDist(x, z) < BEACH_W + 35 || roadGap(x, z) < 2) ok = false;
          const h = heightAt(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h);
          desert += m.desert; south += m.south; mount += m.mountain;
        }
        if (!ok || hi - lo > 16 || Math.abs(p.y - (lo + hi) / 2) > 9) continue;
        if (Math.hypot(ccx - 900, ccz - 30) < 230) continue; // leave the gas station alone
        cands.push({ x: ccx, z: ccz, hx, hz, nx, nz, road: p, hw: e.hw, y: p.y, desert: desert / 81, south: south / 81, mount: mount / 81, r: R() });
      }
    }
  }
  // spread them out: greedy, the first one in each landscape, then farthest from the ones chosen
  const chosen = [];
  const far = c => Math.min(...chosen.map(o => Math.hypot(o.x - c.x, o.z - c.z)), 1e9);
  const kinds = [c => c.desert > 0.6, c => c.south > 0.4, c => c.mount > 0.08, c => c.desert > 0.3 && c.z > 600, c => c.desert < 0.2];
  for (const k of kinds) { const l = cands.filter(c => k(c) && far(c) > 520).sort((a, b) => a.r - b.r); if (l.length) chosen.push(l[0]); }
  while (chosen.length < 7) { let best = null, bd = 520; for (const c of cands) { const d = far(c); if (d > bd) { bd = d; best = c; } } if (!best) break; chosen.push(best); }

  const pads = [], aprons = [], rects = [];
  for (const v of chosen) {
    const y = v.y;
    flattenPad(world.height, v.x, v.z, v.hx + 4, v.hz + 4, y, 24, world.roadNodes);
    // the strip between the road and the square, levelled too
    const ax = v.road.x + v.nx * (v.hw + GAP / 2), az = v.road.z + v.nz * (v.hw + GAP / 2);
    flattenPad(world.height, ax, az, v.nx ? GAP / 2 + 2 : 9, v.nz ? GAP / 2 + 2 : 9, y, 10, world.roadNodes);
    pads.push({ x0: v.x - v.hx, x1: v.x + v.hx, z0: v.z - v.hz, z1: v.z + v.hz, y });
    aprons.push(v);
    // footprint of the access road (road centre to the square's front), for the grass and the ground height
    const fx = v.nx ? v.x - v.nx * v.hx : v.road.x, fz = v.nz ? v.z - v.nz * v.hz : v.road.z;
    rects.push({ x0: Math.min(v.road.x, fx) - (v.nx ? 0 : 12), x1: Math.max(v.road.x, fx) + (v.nx ? 0 : 12), z0: Math.min(v.road.z, fz) - (v.nz ? 0 : 12), z1: Math.max(v.road.z, fz) + (v.nz ? 0 : 12), y, apron: true });
    buildVillage(v, city, mulberry32(Math.floor(v.x * 7 + v.z * 13)));
  }
  const all = [...pads, ...rects];
  // حيث يمر طريق منخفض تحت طرف الساحة تبقى زاويتها معلّقة: نبني تحتها جدارًا ظاهرًا وصلبًا
  const walls = [];
  for (const p of pads) {
    let drop = 0;
    for (let x = p.x0; x < p.x1; x += 1.5) for (let z = p.z0; z < p.z1; z += 1.5) {
      const xa = Math.min(x + 1.5, p.x1), za = Math.min(z + 1.5, p.z1);
      const d = p.y - Math.min(heightAt(x, z), heightAt(xa, z), heightAt(x, za), heightAt(xa, za));
      if (d > 0.45) { walls.push({ x0: x, z0: z, x1: Math.min(x + 1.5, p.x1), z1: Math.min(z + 1.5, p.z1), y1: p.y - 0.05 }); drop = Math.max(drop, d); }
    }
    p.depth = Math.max(0.7, drop + 0.9);
  }
  // paved ground: the squares sit 4 cm above the levelled terrain; null outside every village
  // طرف المدخل عند الطريق يتبع ميل الطريق (كان مستويًا فتظهر درجة حيث ينحدر الطريق)
  for (const v of aprons) {
    const at = s => heightAt(v.road.x + v.nx * (v.hw - 0.8) + (v.nx ? 0 : s), v.road.z + v.nz * (v.hw - 0.8) + (v.nx ? s : 0)) + 0.115;
    v.ya = at(-12); v.yb = at(12);
  }
  // المدخل شبه منحرف يميل من الطريق إلى الساحة كما يُرسم تمامًا (كان مستطيلًا مستويًا أعرض منه فتظهر درجات خفية)
  const paved = (x, z) => {
    for (const r of pads) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return Math.max(r.y + 0.04, heightAt(x, z)); // حيث يعلو التراب البلاط نقف على التراب
    for (const v of aprons) {
      const dx = x - v.road.x, dz = z - v.road.z, d = dx * v.nx + dz * v.nz, side = Math.abs(v.nx ? dz : dx);
      if (side > 12) continue;
      const front = v.nx ? (v.x - v.nx * v.hx - v.road.x) * v.nx : (v.z - v.nz * v.hz - v.road.z) * v.nz, s0 = v.hw - 0.8;
      if (d < s0 || d > front) continue;
      const k = (d - s0) / Math.max(0.1, front - s0);
      const half = 12 - 5 * k;
      if (side > half) continue;
      const y0 = v.ya + (v.yb - v.ya) * ((v.nx ? dz : dx) / half + 1) / 2;
      return Math.max(y0 + (v.y + 0.035 - y0) * k, heightAt(x, z) + 0.03);
    }
    return null;
  };
  return { pads, aprons, rects, walls, heightAt, paved, sites: chosen.map(v => ({ x: v.x, z: v.z, desert: v.desert > 0.5 })) };
}

const SAND = [[0.93, 0.85, 0.71], [0.88, 0.79, 0.64], [0.96, 0.9, 0.78], [0.85, 0.74, 0.6], [0.97, 0.94, 0.88]];
const WHITE = [[0.97, 0.96, 0.93], [0.93, 0.9, 0.84], [0.9, 0.92, 0.94], [0.95, 0.88, 0.78]];
const GLASS = [[0.25, 0.32, 0.34], [0.3, 0.36, 0.4], [0.22, 0.26, 0.28]];

function buildVillage(v, city, R) {
  const base = v.y + 0.03, pick = a => a[Math.floor(R() * a.length)];
  // local frame: u along the road, w away from it (front of the square at w = 0)
  const U = v.nx ? [0, 1] : [1, 0], Wd = [v.nx, v.nz];
  const halfU = v.nx ? v.hz : v.hx, depth = v.nx ? v.hx * 2 : v.hz * 2;
  const P = (u, w) => ({ x: v.x + U[0] * u + Wd[0] * (w - depth / 2), z: v.z + U[1] * u + Wd[1] * (w - depth / 2) });
  const box = (u0, u1, w0, w1) => { const a = P(u0, w0), b = P(u1, w1); return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) }; };
  const tints = v.desert > 0.5 ? SAND : WHITE;
  // n = اتجاه داخل البيت؛ واجهته تطل على الساحة
  const house = (u0, u1, w0, w1, n) => {
    const r = box(u0, u1, w0, w1), top = base + 3.5;
    (city.houses ||= []).push({ ...r, nx: n[0], nz: n[1], base, tint: pick(tints), seed: R() });
    for (let k = 0; k < 1 + Math.floor(R() * 2); k++) city.props.tanks.push({ x: lerp(r.x0 + 1.5, r.x1 - 1.5, R()), z: lerp(r.z0 + 1.5, r.z1 - 1.5, R()), y: top });
    if (R() < 0.7) city.props.acs.push({ x: lerp(r.x0 + 1.5, r.x1 - 1.5, R()), z: lerp(r.z0 + 1.5, r.z1 - 1.5, R()), y: top, rot: R() * Math.PI });
    if (R() < 0.4) city.props.dishes.push({ x: lerp(r.x0 + 1, r.x1 - 1, R()), z: lerp(r.z0 + 1, r.z1 - 1, R()), y: top, rot: R() * 6.28 });
  };
  // back row and the two sides, with gaps for lanes; the middle of the back row is the mosque
  const mosque = R() < 0.85;
  for (let u = -halfU + 3; u < halfU - 12; ) {
    const len = 11 + R() * 8, mid = Math.abs(u + len / 2) < 16;
    if (!(mosque && mid)) house(u, Math.min(u + len, halfU - 3), depth - 3 - (12 + R() * 5), depth - 3, Wd);
    u += len + 3 + R() * 3;
  }
  for (const s of [-1, 1]) for (let w = 6; w < depth - 24; ) {
    const len = 10 + R() * 7;
    const u0 = s < 0 ? -halfU + 3 : halfU - 3 - (11 + R() * 4), u1 = s < 0 ? -halfU + 3 + 11 + R() * 4 : halfU - 3;
    house(u0, u1, w, Math.min(w + len, depth - 24), [U[0] * s, U[1] * s]);
    w += len + 3 + R() * 2;
  }
  if (mosque) {
    const c = P(0, depth - 15), s = 20;
    city.buildings.push({ tiers: [{ x0: c.x - s / 2, z0: c.z - s / 2, x1: c.x + s / 2, z1: c.z + s / 2, h0: 0, h1: 8 }], height: 8, base, style: 3, cellW: 4, floorH: 4, wall: 0, tint: [0.98, 0.96, 0.92], glass: [0.3, 0.4, 0.4], dome: { x: c.x, z: c.z, r: 6.5, y: 8, base }, minaret: { x: c.x + s / 2 + 3, z: c.z - s / 2 - 3, h: 26, base }, seed: R() * 1000 });
    city.colliders.push({ x0: c.x - s / 2, z0: c.z - s / 2, x1: c.x + s / 2, z1: c.z + s / 2, y1: base + 14 });
    city.colliders.push({ x0: c.x + s / 2 + 0.7, z0: c.z - s / 2 - 5.3, x1: c.x + s / 2 + 5.3, z1: c.z - s / 2 - 0.7, y1: base + 28 });
  }
  // the square: palms, benches, lamps along the front and round the middle; a few parked cars
  for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2, c = P(Math.cos(a) * 14, depth * 0.42 + Math.sin(a) * 10); city.props.palms.push({ x: c.x, z: c.z, s: 0.8 + R() * 0.35, y: base }); }
  for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + 0.4, c = P(Math.cos(a) * 7, depth * 0.42 + Math.sin(a) * 5); city.props.benches.push({ x: c.x, z: c.z, rot: Math.atan2(Math.cos(a), Math.sin(a)), y: base }); }
  const face = Math.atan2(-Wd[0], -Wd[1]);
  for (let u = -halfU + 8; u <= halfU - 8; u += 24) { const c = P(u, 1.2); if (Math.abs(u) > 8.5) /* لا عمود وسط المدخل */ city.props.lamps.push({ x: c.x, z: c.z, rot: face, y: base }); }
  for (const s of [-1, 1]) for (let w = 14; w < depth - 20; w += 22) { const c = P(s * (halfU - 22), w); city.props.lamps.push({ x: c.x, z: c.z, rot: s < 0 ? Math.atan2(U[0], U[1]) : Math.atan2(-U[0], -U[1]), y: base }); }
  for (let k = 0; k < 5; k++) { if (R() < 0.3) continue; const c = P(-halfU + 22 + k * 7, 9); city.props.parked.unshift({ x: c.x, z: c.z, rot: Math.atan2(Wd[0], Wd[1]) + (R() - 0.5) * 0.1 }); }
  for (let k = 0; k < 6; k++) { const c = P((R() - 0.5) * (halfU * 2 - 10), depth - 1.5); city.props.palms.push({ x: c.x, z: c.z, s: 0.7 + R() * 0.4, y: base }); }
}

// paving for the squares and the access roads (drawn with the city's paving / asphalt materials)
export function buildVillageMeshes(plan, pavingMat, asphaltMat) {
  const g = new THREE.Group();
  if (!plan.pads.length) return g;
  const slabs = plan.pads.map(p => { const b = new THREE.BoxGeometry(p.x1 - p.x0, p.depth, p.z1 - p.z0); b.translate((p.x0 + p.x1) / 2, p.y + 0.04 - p.depth / 2, (p.z0 + p.z1) / 2); b.deleteAttribute('uv'); return b; });
  const pave = new THREE.Mesh(mergeGeometries(slabs), pavingMat); pave.receiveShadow = true; pave.matrixAutoUpdate = false;
  const quads = plan.aprons.map(v => {
    // from just under the highway's edge to the square's front edge, 14 m wide, flared at the road
    const tU = v.nx ? [0, 1] : [1, 0], n = [v.nx, v.nz], r = v.road, y1 = v.y + 0.035;
    const fr = v.nx ? v.x - v.nx * v.hx : r.x, fz = v.nz ? v.z - v.nz * v.hz : r.z; // square front at the road's point
    const ex = r.x + n[0] * (v.hw - 0.8), ez = r.z + n[1] * (v.hw - 0.8);
    const fx = v.nx ? fr : r.x, fzz = v.nz ? fz : r.z;
    const pts = [[ex - tU[0] * 12, v.ya, ez - tU[1] * 12], [ex + tU[0] * 12, v.yb, ez + tU[1] * 12], [fx + tU[0] * 7, y1, fzz + tU[1] * 7], [fx - tU[0] * 7, y1, fzz - tU[1] * 7]];
    // شبكة بدل مضلع واحد: ترتفع فوق التراب حيث يعلو فلا يخترق الأسفلت
    const q = new THREE.BufferGeometry(), NU = 16, NW = 10, pos = [], nor = [], idx = [];
    for (let j = 0; j <= NW; j++) for (let i = 0; i <= NU; i++) {
      const t = i / NU, k = j / NW;
      const [x, y, z] = [0, 1, 2].map(c => { const a = pts[0][c] + (pts[1][c] - pts[0][c]) * t, b = pts[3][c] + (pts[2][c] - pts[3][c]) * t; return a + (b - a) * k; });
      pos.push(x, Math.max(y, plan.heightAt(x, z) + 0.03), z); nor.push(0, 1, 0);
    }
    const cr = (pts[1][0] - pts[0][0]) * (pts[2][2] - pts[0][2]) - (pts[1][2] - pts[0][2]) * (pts[2][0] - pts[0][0]);
    for (let j = 0; j < NW; j++) for (let i = 0; i < NU; i++) {
      const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 2, d = a + NU + 1;
      idx.push(...(cr < 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
    }
    q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    q.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    q.setIndex(idx);
    return q;
  });
  const road = new THREE.Mesh(mergeGeometries(quads), asphaltMat); road.receiveShadow = true; road.matrixAutoUpdate = false;
  g.add(pave, road);
  return g;
}
