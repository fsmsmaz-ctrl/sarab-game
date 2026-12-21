// World layout: island terrain, regions, and road network. Pure data (no three.js).
import { Simplex2, mulberry32, fbm, ridged, clamp, lerp, smoothstep } from '../util/noise.js';

export const HALF = 2048, RES = 4, N = 1025;
export const CITY_H = 5, BEACH_W = 110, RING_D = 122;
// the city grid reaches out to the island's edges: the ring road in the north, the desert's rim in the east and the
// foot of the southern hills
export const X_LINES = Array.from({ length: 14 }, (_, i) => -1210 + i * 130);
export const Z_LINES = Array.from({ length: 15 }, (_, j) => -780 + j * 130);
export const STREET_HW = 7, SIDEWALK = 4, CURB_H = 0.15;
export const DOWNTOWN = { x: -560, z: -40 };
export const PEAK = { x: -150, z: -1520 };
// «وادي فدى»: وادٍ جبلي خلف القمة؛ الطريق على ضفته الشمالية مستقيم شرقًا (z0)، وفي جنوبه مجرى الوادي ثم البساتين ثم
// قرية مدرّجة من الطين. كل المقاسات أدناه بالمتر نسبةً إلى محور الطريق (s = z - z0، الجنوب موجب)
export const WADI = { z0: -1655, x0: 130, x1: 500, bed: [-125, -10], garden: [6, 36], terrace0: 40, step: 34, flat: 24, rise: 3.6 };
// محور الوادي متعرّج لا مستقيم: الطريق والمجرى والجبلان والقرية كلها تتبعه (z عند كل x)، وعرض المجرى يتسع ويضيق
export const wadiZ = x => WADI.z0 + smoothstep(WADI.x0 - 30, WADI.x0 + 150, x) * (50 * Math.sin((x - WADI.x0) * 0.011) + 14 * Math.sin(x * 0.03 + 1));
export const wadiBedN = x => WADI.bed[0] + 40 * Math.sin(x * 0.017 + 1.3) + 15 * Math.sin(x * 0.05);

const rng = mulberry32(20261206);
const nA = new Simplex2(rng), nB = new Simplex2(rng), nC = new Simplex2(rng), nD = new Simplex2(rng);

function smin(a, b, k) { const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1); return lerp(b, a, h) - k * h * (1 - h); }
export const coastXWest = z => -1400 + 70 * Math.sin(z * 0.0023 + 0.7) + 35 * Math.sin(z * 0.0067 + 2.1);

// signed distance inland from the shoreline (negative = sea)
export function coastDist(x, z) {
  const w = x - coastXWest(z);
  const e = (1890 + 40 * Math.sin(z * 0.003 + 1.0)) - x;
  const no = z - (-1880 + 50 * Math.sin(x * 0.0027 + 0.3));
  const so = (1880 + 60 * Math.sin(x * 0.0021 + 1.7)) - z;
  let d = smin(smin(w, e, 160), smin(no, so, 160), 160);
  const calm = (1 - smoothstep(700, 950, Math.abs(z))) * (1 - smoothstep(-1150, -900, x)); // calm city coast
  d += fbm(nC, x * 0.0024, z * 0.0024, 3) * 55 * (1 - 0.9 * calm);
  return d;
}

export function regionMasks(x, z) {
  const mountain = smoothstep(-900, -1320, z) * (1 - 0.55 * smoothstep(1000, 1600, x));
  const desert = smoothstep(430, 860, x) * (1 - 0.9 * smoothstep(-950, -1250, z));
  const south = smoothstep(760, 1250, z) * (1 - desert);
  const city = smoothstep(565, 495, x) * smoothstep(-872, -806, z) * smoothstep(1125, 1055, z);
  return { mountain, desert, south, city };
}

export function baseHeight(x, z) {
  const d = coastDist(x, z);
  const m = regionMasks(x, z);
  let land = 7 + fbm(nA, x * 0.0011, z * 0.0011, 4) * 13 + fbm(nB, x * 0.0055, z * 0.0055, 3) * 2.2;
  if (m.south > 0) land += m.south * (fbm(nB, x * 0.0019 + 5.3, z * 0.0019, 4) * 0.5 + 0.55) * 48;
  if (m.desert > 0) {
    const a = 0.55, ca = Math.cos(a), sa = Math.sin(a);
    const u = x * ca + z * sa, v = -x * sa + z * ca;
    const warp = fbm(nA, x * 0.0021, z * 0.0021, 2) * 0.7;
    const r1 = ridged(nD, u * 0.0042, v * 0.0015 + warp, 3);
    const dunes = Math.pow(r1, 1.7) * 30 + fbm(nB, x * 0.012, z * 0.012, 2) * 1.2;
    land = lerp(land, 9 + dunes, m.desert);
  }
  if (m.mountain > 0) {
    const corridor = (1 - smoothstep(120, 380, Math.abs(x - PEAK.x))) * smoothstep(-860, -1000, z);
    const r = ridged(nA, x * 0.00115 + 3.7, z * 0.00115 - 1.3, 5);
    let mh = 35 + Math.pow(r, 1.5) * 360 * (1 - 0.55 * corridor) + fbm(nC, x * 0.004, z * 0.004, 3) * 22;
    const px = x - PEAK.x, pz = z - PEAK.z;
    mh += 250 * Math.exp(-(px * px + pz * pz) / (2 * 330 * 330));
    land = lerp(land, mh, m.mountain);
  }
  const bw = lerp(BEACH_W, 28, m.mountain);
  let h;
  if (d < 0) h = Math.max(-34, d * 0.055) - 0.6;
  else if (d < bw) h = -0.6 + (d / bw) * 3.6;
  else { const t = smoothstep(bw, bw + 170, d); h = lerp(3.0 + (d - bw) * 0.02, land, t); }
  // city plateau with a promenade slope behind the beach
  const cm = m.city * smoothstep(BEACH_W - 12, BEACH_W + 12, d);
  return lerp(h, CITY_H, cm);
}

// ---------------------------------------------------------------- road network
function dist2Seg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az; const l2 = dx * dx + dz * dz || 1e-9;
  let t = ((px - ax) * dx + (pz - az) * dz) / l2; t = clamp(t, 0, 1);
  const qx = ax + dx * t - px, qz = az + dz * t - pz;
  return [qx * qx + qz * qz, t];
}

function resample(pts, step, closed = false) {
  const src = closed ? [...pts, pts[0]] : pts;
  const out = [{ x: src[0].x, z: src[0].z }];
  let carry = 0;
  for (let i = 0; i < src.length - 1; i++) {
    const a = src[i], b = src[i + 1];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    let s = step - carry;
    while (s <= L) { const t = s / L; out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }); s += step; }
    carry = L - (s - step);
  }
  if (!closed) { const l = src[src.length - 1]; const p = out[out.length - 1]; if (Math.hypot(l.x - p.x, l.z - p.z) > step * 0.35) out.push({ x: l.x, z: l.z }); else out[out.length - 1] = { x: l.x, z: l.z }; }
  else out.pop();
  return out;
}

function catmull(ctrl, perSeg = 12) {
  const out = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    for (let k = 0; k < perSeg; k++) {
      const t = k / perSeg, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push({ ...ctrl[ctrl.length - 1] });
  return out;
}

// Opens up bends tighter than minR (radius of the circle through each point and its neighbours) by pulling the
// point towards its neighbours' midpoint, which spreads the turn over more of the road. Ends stay where they are.
function relaxBends(pts, minR, iters = 400, closed = false) {
  const p = pts.map(q => ({ x: q.x, z: q.z })), n = p.length;
  for (let it = 0; it < iters; it++) {
    let moved = false;
    for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
      const a = p[(i - 1 + n) % n], b = p[i], c = p[(i + 1) % n];
      const ab = Math.hypot(b.x - a.x, b.z - a.z), bc = Math.hypot(c.x - b.x, c.z - b.z), ac = Math.hypot(c.x - a.x, c.z - a.z);
      const cross = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
      if (cross < 1e-9 || ab * bc * ac / (2 * cross) >= minR) continue;
      b.x += ((a.x + c.x) / 2 - b.x) * 0.35; b.z += ((a.z + c.z) / 2 - b.z) * 0.35; moved = true;
    }
    if (!moved) break;
  }
  return p;
}

// radius of the turn at every point of a polyline (circle through the point and the points `k` steps either side)
function turnRadii(pts, k = 2) {
  const n = pts.length, R = new Float32Array(n).fill(1e6);
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - k)], b = pts[i], c = pts[Math.min(n - 1, i + k)];
    const ab = Math.hypot(b.x - a.x, b.z - a.z), bc = Math.hypot(c.x - b.x, c.z - b.z), ac = Math.hypot(c.x - a.x, c.z - a.z);
    const cross = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    if (cross > 1e-9) R[i] = ab * bc * ac / (2 * cross);
  }
  return R;
}

function computeRing() {
  const M = 1000, raw = [];
  for (let k = 0; k < M; k++) {
    const th = (k / M) * Math.PI * 2, dx = Math.cos(th), dz = Math.sin(th);
    let lo = 250, hi = 2400;
    for (let it = 0; it < 32; it++) { const mid = (lo + hi) / 2; if (coastDist(dx * mid, dz * mid) > RING_D) lo = mid; else hi = mid; }
    let x = dx * lo, z = dz * lo;
    const zd = -885 + 30 * Math.sin(x * 0.004);
    if (z < zd) z = zd;
    raw.push({ x, z });
  }
  let pts = resample(raw, 12, true);
  for (let pass = 0; pass < 14; pass++) {
    const n = pts.length, nxt = new Array(n);
    for (let i = 0; i < n; i++) {
      let sx = 0, sz = 0;
      for (let k = -3; k <= 3; k++) { const p = pts[(i + k + n) % n]; sx += p.x; sz += p.z; }
      nxt[i] = { x: sx / 7, z: sz / 7 };
    }
    // keep the corniche hugging the coast (west side): re-project onto the target contour
    for (let i = 0; i < n; i++) {
      const p = nxt[i];
      if (p.x < -900 && p.z > -820 && p.z < 1150) {
        let lo = p.x - 200, hi = p.x + 200;
        for (let it = 0; it < 24; it++) { const mid = (lo + hi) / 2; if (coastDist(mid, p.z) < RING_D) lo = mid; else hi = mid; }
        p.x = lerp(p.x, (lo + hi) / 2, 0.5);
      }
    }
    pts = nxt;
  }
  // where the coast-following ring meets the levelled south side it kept two near right-angle corners: open every
  // bend to a highway radius
  return resample(relaxBends(resample(pts, 10, true), 70, 3000, true), 10, true);
}

export function buildRoadNetwork(isBlockValid) {
  const nodes = [], edges = [];
  const nodeAt = new Map();
  const addNode = (x, z, kind) => { const n = { id: nodes.length, x, z, y: 0, kind, edges: [] }; nodes.push(n); return n; };
  const addEdge = (a, b, pts, type, hw, lanes, speed) => {
    const e = { id: edges.length, a: a.id, b: b.id, pts, type, hw, lanes, speed };
    edges.push(e); a.edges.push(e.id); b.edges.push(e.id); return e;
  };

  // --- city grid
  const gridNode = (i, j) => {
    const key = i + ',' + j;
    if (!nodeAt.has(key)) nodeAt.set(key, addNode(X_LINES[i], Z_LINES[j], 'grid'));
    return nodeAt.get(key);
  };
  const NI = X_LINES.length, NJ = Z_LINES.length;
  const bv = (i, j) => i >= 0 && j >= 0 && i < NI - 1 && j < NJ - 1 && isBlockValid(i, j);
  for (let j = 0; j < NJ; j++) for (let i = 0; i < NI - 1; i++) {
    if (bv(i, j - 1) || bv(i, j)) { const a = gridNode(i, j), b = gridNode(i + 1, j); addEdge(a, b, [{ x: a.x, z: a.z }, { x: b.x, z: b.z }], 'street', STREET_HW, 2, 13.9); }
  }
  for (let i = 0; i < NI; i++) for (let j = 0; j < NJ - 1; j++) {
    if (bv(i - 1, j) || bv(i, j)) { const a = gridNode(i, j), b = gridNode(i, j + 1); addEdge(a, b, [{ x: a.x, z: a.z }, { x: b.x, z: b.z }], 'street', STREET_HW, 2, 13.9); }
  }

  // --- ring highway (closed), split later at junctions
  const ring = computeRing();
  const junctions = []; // {idx, node}
  const ringJunction = (x, z) => {
    let best = 1e18, bi = 0;
    for (let i = 0; i < ring.length; i++) { const d = (ring[i].x - x) ** 2 + (ring[i].z - z) ** 2; if (d < best) { best = d; bi = i; } }
    for (const j of junctions) if (Math.abs(j.idx - bi) < 3) return j.node;
    const n = addNode(ring[bi].x, ring[bi].z, 'junction');
    junctions.push({ idx: bi, node: n });
    return n;
  };
  const ringCrossZ = (z, xMax) => { // westward crossing of the ring with the line z, nearest to xMax
    let best = null;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      if ((a.z - z) * (b.z - z) <= 0 && a.z !== b.z) {
        const t = (z - a.z) / (b.z - a.z), x = a.x + (b.x - a.x) * t;
        if (x < xMax && (!best || x > best)) best = x;
      }
    }
    return best;
  };

  // west: extend each grid row to the corniche
  for (let j = 0; j < NJ; j++) {
    let i0 = -1;
    for (let i = 0; i < NI; i++) if (nodeAt.has(i + ',' + j)) { i0 = i; break; }
    if (i0 < 0) continue;
    const gn = nodeAt.get(i0 + ',' + j);
    const xr = ringCrossZ(gn.z, gn.x - 20);
    if (xr === null || gn.x - xr > 260) continue;
    const jn = ringJunction(xr, gn.z);
    addEdge(jn, gn, resample([{ x: jn.x, z: jn.z }, { x: gn.x, z: gn.z }], 10), 'street', STREET_HW, 2, 13.9);
  }

  // connectors from the grid edge to the ring (north / south) and highway 7 (east)
  const connectors = [];
  const gridEdgeNode = (x, z) => { let best = null, bd = 1e18; for (const n of nodes) if (n.kind === 'grid') { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; best = n; } } return best; };
  const toRing = (gx, gz, viaX, viaZ) => {
    const g = gridEdgeNode(gx, gz);
    let best = 1e18, bi = 0;
    for (let i = 0; i < ring.length; i++) { const d = (ring[i].x - viaX) ** 2 + (ring[i].z - viaZ) ** 2; if (d < best) { best = d; bi = i; } }
    const r = ring[bi];
    const jn = ringJunction(r.x, r.z);
    // two points on the street's axis first: the spline then leaves the intersection straight (with one, it hooked
    // back and sideways and the asphalt started up to 5 m off the street)
    const sz = Math.sign(viaZ - g.z);
    const ctrl = [{ x: g.x, z: g.z }, { x: g.x, z: g.z + sz * 25 }, { x: g.x, z: g.z + sz * 60 }, { x: lerp(g.x, jn.x, 0.5), z: lerp(g.z, jn.z, 0.5) }, { x: jn.x, z: jn.z }];
    connectors.push(addEdge(g, jn, resample(relaxBends(resample(catmull(ctrl, 10), 5), 40), 10), 'connector', 7.5, 2, 19.4));
  };
  toRing(-820, -780, -860, -900); toRing(-300, -780, -280, -900); toRing(90, -780, 140, -900);
  toRing(-560, 1040, -620, 1600); toRing(90, 1040, 160, 1600); toRing(480, 1040, 560, 1600);

  // highway 7 (city -> east coast)
  {
    const g = gridEdgeNode(480, 0);
    let best = 1e18, bi = 0;
    for (let i = 0; i < ring.length; i++) { const p = ring[i]; if (p.x < 1000) continue; const d = Math.abs(p.z - 10) + Math.abs(p.x - 1700) * 0.2; if (d < best) { best = d; bi = i; } }
    const jn = ringJunction(ring[bi].x, ring[bi].z);
    const ctrl = [{ x: g.x, z: g.z }, { x: 560, z: 2 }, { x: 680, z: 20 }, { x: 900, z: -35 }, { x: 1200, z: 40 }, { x: 1480, z: 5 }, { x: jn.x, z: jn.z }];
    addEdge(g, jn, resample(catmull(ctrl, 14), 10), 'highway', 8.5, 2, 30.5);
  }

  // mountain road to Falcon Peak (dead end with turnaround)
  {
    let best = 1e18, bi = 0;
    for (let i = 0; i < ring.length; i++) { const d = (ring[i].x - PEAK.x) ** 2 + (ring[i].z + 885) ** 2; if (d < best) { best = d; bi = i; } }
    const jn = ringJunction(ring[bi].x, ring[bi].z);
    const ctrl = [{ x: jn.x, z: jn.z }, { x: -150, z: -960 }, { x: -40, z: -1030 }, { x: -265, z: -1095 }, { x: -35, z: -1170 }, { x: -275, z: -1245 },
      { x: -55, z: -1320 }, { x: -250, z: -1390 }, { x: -95, z: -1450 }, { x: PEAK.x, z: PEAK.z + 10 }];
    const top = addNode(PEAK.x, PEAK.z + 10, 'summit');
    // dense points and hairpins opened to a 17 m radius: the old 9 m spacing turned 7 m bends into folded asphalt
    addEdge(jn, top, resample(relaxBends(resample(catmull(ctrl, 16), 3), 17), 3), 'mountain', 5, 1, 13);
    // امتداد الطريق خلف القمة إلى وادي فدى: نزول بمنعطفين ثم مسار مستقيم على ضفة الوادي ينتهي بساحة دوران
    const vctrl = [{ x: PEAK.x, z: PEAK.z + 10 }, { x: -148, z: -1562 }, { x: -105, z: -1603 }, { x: -35, z: -1634 },
      { x: 50, z: WADI.z0 }, ...[100, 160, 230, 300, 370, 440, 500].map(x => ({ x, z: wadiZ(x) }))];
    const vend = addNode(WADI.x1, wadiZ(WADI.x1), 'valley');
    const vpts = resample(relaxBends(resample(catmull(vctrl, 16), 3), 17), 3);
    for (const p of vpts) if (p.x >= WADI.x0 - 30) p.z = wadiZ(p.x); // المقطع الأخير مستقيم تمامًا ليصطف عليه الوادي والقرية
    addEdge(top, vend, vpts, 'mountain', 5, 1, 13);
  }

  // split the ring at junctions
  junctions.sort((a, b) => a.idx - b.idx);
  for (let k = 0; k < junctions.length; k++) {
    const A = junctions[k], B = junctions[(k + 1) % junctions.length];
    const pts = [];
    let i = A.idx;
    for (let guard = 0; guard < ring.length + 1; guard++) { pts.push({ x: ring[i].x, z: ring[i].z }); if (i === B.idx) break; i = (i + 1) % ring.length; }
    addEdge(A.node, B.node, pts, 'highway', 8.5, 2, 29);
  }
  return { nodes, edges, ring };
}

// Height profile along a polyline: smoothed terrain, grade-limited, pinned at the ends.
function profile(pts, sample, h0, h1, maxGrade, win) {
  const n = pts.length; const s = [0];
  for (let i = 1; i < n; i++) s.push(s[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  let h = pts.map(p => sample(p.x, p.z));
  for (let pass = 0; pass < 4; pass++) {
    const o = h.slice();
    for (let i = 0; i < n; i++) { let a = 0, c = 0; for (let k = -win; k <= win; k++) { const j = i + k; if (j < 0 || j >= n) continue; a += h[j]; c++; } o[i] = a / c; }
    h = o;
  }
  // blend the ends to the pinned heights
  const blend = 140;
  for (let i = 0; i < n; i++) {
    if (h0 !== null) { const t = smoothstep(blend, 0, s[i]); h[i] = lerp(h[i], h0, t); }
    if (h1 !== null) { const t = smoothstep(blend, 0, s[n - 1] - s[i]); h[i] = lerp(h[i], h1, t); }
  }
  // grade limit with both ends pinned: first clamp every height into the cones the pinned ends allow, then one
  // forward and one backward pass. The values never leave those cones, so the ends keep their heights and no step
  // is steeper than the grade (pinning afterwards used to leave a cliff in the last segment before a junction).
  // bends stay flatter than the straights (a hairpin is nearly level, as on real mountain roads)
  const RR = turnRadii(pts, 3), gm = new Float32Array(n), gmin = new Float32Array(n);
  for (let i = 0; i < n; i++) gm[i] = lerp(0.4, 1, smoothstep(15, 50, RR[i]));
  for (let i = 0; i < n; i++) { let m = gm[i]; for (let k = Math.max(0, i - 5); k <= Math.min(n - 1, i + 5); k++) m = Math.min(m, gm[k]); gmin[i] = m; }
  const gseg = new Float32Array(n), C = new Float32Array(n); // allowed rise from point i-1 to i, and its running sum
  for (let i = 1; i < n; i++) { gseg[i] = maxGrade * (gmin[i - 1] + gmin[i]) / 2 * (s[i] - s[i - 1]); C[i] = C[i - 1] + gseg[i]; }
  let T = C[n - 1];
  if (h0 !== null && h1 !== null && Math.abs(h1 - h0) > T) { const k = Math.abs(h1 - h0) / T * 1.02; for (let i = 0; i < n; i++) { gseg[i] *= k; C[i] *= k; } T *= k; }
  for (let i = 0; i < n; i++) {
    let lo = -1e9, hi = 1e9;
    if (h0 !== null) { lo = Math.max(lo, h0 - C[i]); hi = Math.min(hi, h0 + C[i]); }
    if (h1 !== null) { lo = Math.max(lo, h1 - (T - C[i])); hi = Math.min(hi, h1 + (T - C[i])); }
    h[i] = clamp(h[i], lo, hi);
  }
  for (let i = 1; i < n; i++) h[i] = clamp(h[i], h[i - 1] - gseg[i], h[i - 1] + gseg[i]);
  for (let i = n - 2; i >= 0; i--) h[i] = clamp(h[i], h[i + 1] - gseg[i + 1], h[i + 1] + gseg[i + 1]);
  return h.map(v => Math.max(v, 1.2));
}

export function generateWorld(isBlockValidFn, onProgress = () => {}) {
  const height = new Float32Array(N * N);
  for (let j = 0; j < N; j++) {
    const z = -HALF + j * RES;
    for (let i = 0; i < N; i++) height[j * N + i] = baseHeight(-HALF + i * RES, z);
  }
  // تعرية الإبر الصخرية: لا يعلو أي موضع جاره بأكثر من ميل نحو ٤٥° (كانت قمم الشمال أعمدة حادة غير واقعية).
  // مسحتان متعاكستان تكفيان لنشر الحد على الشبكة كلها
  {
    const S = RES * 1.0, D = S * Math.SQRT2;
    const low = (c, o, k) => { const v = height[o] + k; if (height[c] > v) height[c] = v; };
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const c = j * N + i; low(c, c - 1, S); low(c, c - N, S); low(c, c - N - 1, D); low(c, c - N + 1, D); }
    for (let j = N - 2; j > 0; j--) for (let i = N - 2; i > 0; i--) { const c = j * N + i; low(c, c + 1, S); low(c, c + N, S); low(c, c + N + 1, D); low(c, c + N - 1, D); }
  }
  // soften the sand and the rock: ridged noise leaves sharp crests and stair-stepped dune faces at 4 m resolution.
  // A few blur passes weighted by region (strong on dunes, lighter on mountains, none in the city or sea).
  {
    const wgt = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = -HALF + i * RES, z = -HALF + j * RES, m = regionMasks(x, z);
      wgt[j * N + i] = Math.min(0.85, m.desert * 0.85 + m.mountain * 0.5) * (1 - m.city) * smoothstep(2, 14, height[j * N + i]);
    }
    let src = height, dst = new Float32Array(N * N);
    for (let pass = 0; pass < 3; pass++) {
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const c = j * N + i, w = wgt[c];
        if (w < 0.01 || i === 0 || j === 0 || i === N - 1 || j === N - 1) { dst[c] = src[c]; continue; }
        const avg = (src[c] * 4 + src[c - 1] * 2 + src[c + 1] * 2 + src[c - N] * 2 + src[c + N] * 2 + src[c - N - 1] + src[c - N + 1] + src[c + N - 1] + src[c + N + 1]) / 16;
        dst[c] = src[c] + (avg - src[c]) * w;
      }
      [src, dst] = [dst, src];
    }
    if (src !== height) height.set(src);
  }
  onProgress(0.5);
  const sampleBase = (x, z) => {
    const fx = clamp((x + HALF) / RES, 0, N - 1.001), fz = clamp((z + HALF) / RES, 0, N - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const a = height[j * N + i], b = height[j * N + i + 1], c = height[(j + 1) * N + i], d = height[(j + 1) * N + i + 1];
    return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
  };
  const net = buildRoadNetwork(isBlockValidFn);
  // node heights
  for (const n of net.nodes) {
    if (n.kind === 'grid') n.y = CITY_H;
    else { let a = 0, c = 0; for (let k = 0; k < 9; k++) { const ang = k / 9 * Math.PI * 2, r = k ? 30 : 0; a += sampleBase(n.x + Math.cos(ang) * r, n.z + Math.sin(ang) * r); c++; } n.y = Math.max(a / c, 1.5); }
  }
  // الشارع القصير بين الكورنيش والشبكة لا يتسع لفرق ارتفاع كبير (كان ميله ١٣٪): نرفع تقاطعه على السريع قرب منسوب المدينة
  for (const e of net.edges) {
    if (e.type !== 'street') continue;
    const A = net.nodes[e.a], B = net.nodes[e.b];
    const j = A.kind === 'junction' && B.kind === 'grid' ? A : B.kind === 'junction' && A.kind === 'grid' ? B : null;
    if (j && Math.hypot(A.x - B.x, A.z - B.z) < 40) j.y = clamp(j.y, CITY_H - 0.35, CITY_H + 0.35);
  }
  for (const e of net.edges) {
    const A = net.nodes[e.a], B = net.nodes[e.b];
    if (e.type === 'street' && A.kind === 'grid' && B.kind === 'grid') { e.pts.forEach(p => p.y = CITY_H); continue; }
    const grade = e.type === 'mountain' ? 0.15 : e.type === 'connector' ? 0.09 : 0.07;
    const win = e.type === 'mountain' ? 12 : 8; // mountain points are 3 m apart: about ±35 m of smoothing either way
    const h = profile(e.pts, sampleBase, A.y, B.kind === 'summit' || B.kind === 'valley' ? null : B.y, grade, win);
    e.pts.forEach((p, i) => p.y = h[i]);
    // طريق الوادي يعبر قمة حادة قرب الحافة فكانت السيارة تطير عندها: نُنعّم منحناه الرأسي بقوة (طرفاه ثابتان)
    if (B.kind === 'valley') for (let pass = 0; pass < 6; pass++) {
      const y = e.pts.map(p => p.y), n = y.length;
      for (let i = 1; i < n - 1; i++) { const w = Math.min(14, i, n - 1 - i); let a = 0; for (let k = -w; k <= w; k++) a += y[i + k]; e.pts[i].y = a / (2 * w + 1); }
    }
    if (B.kind === 'summit' || B.kind === 'valley') B.y = e.pts[e.pts.length - 1].y;
  }
  // نقاط إضافية كل ٣ م على الشوارع والوصلات (على الخط نفسه فلا يتغير الشكل، والارتفاع باستيفاء خطي): الشارع القصير بين
  // الكورنيش والشبكة لا يحمل إلا ٣ نقاط، وقيود الميل التالية تُطبَّق على النقاط فقط فلا تُحل المسافة بينها فيبقى الصعود بطيئًا
  const densify = (pts, step) => {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], m = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
      for (let k = 1; k < m; k++) { const t = k / m; out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }); }
      out.push(b);
    }
    return out;
  };
  // تنعيم المنعطفات: الطرق السريعة والواصلة كانت قطعًا مستقيمة طولها ١٠ م فيظهر خطها الأوسط مكسّرًا بزوايا؛ نمرّر منحنى
  // يعبر النقاط الأصلية نفسها (تبقى الأصلية في e.raw لتوزيع الأعمدة والقرى فلا تتغير أماكنها)
  const curve = (pts, step) => {
    const out = [pts[0]], n = pts.length;
    for (let i = 0; i < n - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
      const m = Math.max(1, Math.ceil(Math.hypot(p2.x - p1.x, p2.z - p1.z) / step));
      for (let k = 1; k < m; k++) {
        const t = k / m, t2 = t * t, t3 = t2 * t;
        const f = c => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t3);
        out.push({ x: f('x'), y: f('y'), z: f('z') });
      }
      out.push(p2);
    }
    return out;
  };
  for (const e of net.edges) {
    if (e.type === 'mountain') continue;
    if (e.type === 'street' && net.nodes[e.a].kind === 'grid' && net.nodes[e.b].kind === 'grid') continue;
    e.raw = e.pts;
    e.pts = e.type === 'street' ? densify(e.pts, 3) : curve(e.pts, 3);
  }
  // a side road leaving a highway at a T-junction stays level with it across the highway's width before it starts to
  // climb (it used to rise at once, lifting the ground under the highway's lanes through the asphalt)
  const hwAt = new Map();
  for (const e of net.edges) if (e.type === 'highway') for (const k of [e.a, e.b]) hwAt.set(k, Math.max(hwAt.get(k) || 0, e.hw));
  for (const e of net.edges) {
    if (e.type === 'highway') continue;
    const A = net.nodes[e.a], B = net.nodes[e.b];
    if (e.type === 'street' && A.kind === 'grid' && B.kind === 'grid') continue;
    const grade = e.type === 'connector' ? 0.09 : 0.07;
    let L = 0; for (let i = 1; i < e.pts.length; i++) L += Math.hypot(e.pts[i].x - e.pts[i - 1].x, e.pts[i].z - e.pts[i - 1].z);
    // المسافة المستوية عند كل طرف: عرض الطريق السريع (+٤ م) أو عرض الشارع المتقاطع عند الشبكة (+١٢ م)؛ وفي الطريق القصير
    // (أقل من ٦٠ م) نقتصر على العرض نفسه وإلا لم تبقَ مسافة للصعود. الشبكة تقطع ٧ م من كل طريق عند عقدتها وترسم مربع التقاطع
    // مستويًا، فيجب أن يصل الطريق إلى ارتفاع الشبكة قبل هذا الحد وإلا ظهرت درجة (٤٠ سم في الشوارع القصيرة قرب الكورنيش)
    const short = L < 60;
    const hold = k => { const nd = net.nodes[k];
      if (nd.kind === 'grid') return STREET_HW + (short ? 0.3 : 12);
      if (hwAt.has(k) && nd.kind === 'junction') return hwAt.get(k) + (short ? 0 : 4);
      return 0; };
    const hA = hold(e.a), hB = hold(e.b), room = L - hA - hB;
    const gEff = room > 2 ? Math.max(grade, Math.abs(A.y - B.y) / room * 1.1) : grade; // ميل أكبر قليلًا إن لزم لبلوغ ارتفاع العقدة الأخرى
    for (const k of [e.a, e.b]) {
      const flat = hold(k); if (!flat) continue;
      const P = k === e.a ? e.pts : e.pts.slice().reverse(), y0 = net.nodes[k].y;
      let s = 0;
      for (let i = 0; i < P.length; i++) {
        if (i) s += Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z);
        const g = Math.max(0, s - flat) * gEff;
        P[i].y = clamp(P[i].y, y0 - g, y0 + g);
        if (g > Math.abs(P[i].y - y0) + 2) break;
      }
    }
  }
  // تنعيم القمم والقيعان المفاجئة في ارتفاع الطريق (متوسط متناظر يضيق عند الطرفين، فلا تتحرك النهايات ولا الأجزاء المستقيمة)
  for (const e of net.edges) {
    if (e.type !== 'connector' && e.type !== 'highway') continue;
    const P = e.pts, n = P.length; if (n < 20) continue;
    for (let pass = 0; pass < 2; pass++) {
      const y = P.map(p => p.y);
      for (let i = 1; i < n - 1; i++) { const w = Math.min(4, i, n - 1 - i); let a = 0; for (let k = -w; k <= w; k++) a += y[i + k]; P[i].y = a / (2 * w + 1); }
    }
  }
  // تثبيت نهايات كل طريق عند ارتفاع عقدته تمامًا، مع تدرج خطي على آخر ١٢ م: بعد مرحلة «البقاء مستويًا مع الطريق السريع»
  // كان طرف الشارع القصير المتصل بالشبكة يبقى أخفض من الشبكة بنحو ١٢ سم (وحتى ٥٠ سم في العجلة)، فتظهر درجة وتهتز السيارة
  for (const e of net.edges) {
    if (e.type === 'street' && net.nodes[e.a].kind === 'grid' && net.nodes[e.b].kind === 'grid') continue;
    for (const k of [e.a, e.b]) {
      const P = k === e.a ? e.pts : e.pts.slice().reverse(), d0 = net.nodes[k].y - P[0].y;
      if (Math.abs(d0) < 0.004) continue;
      let s = 0;
      for (let i = 0; i < P.length; i++) {
        if (i) s += Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z);
        if (s > 12) break;
        const w = 1 - s / 12; P[i].y += d0 * w * w * (3 - 2 * w);
      }
    }
  }
  onProgress(0.7);
  // shape the terrain around non-city roads. Inside the road band the ground takes the road height; beyond it the
  // ground may rise or fall away from EVERY nearby road by at most k metres per metre (cut and embankment slopes),
  // then fades back to the natural terrain. Bounding against all roads at once leaves no spikes between hairpins.
  const UP = new Float32Array(N * N).fill(1e9), LO = new Float32Array(N * N).fill(-1e9);
  const DM = new Float32Array(N * N).fill(1e9), HN = new Float32Array(N * N), EI = new Int32Array(N * N);
  const shape = net.edges.map(e => {
    const mountain = e.type === 'mountain', inner = e.hw + 2.5;
    return { inner, k: mountain ? 1.15 : 0.45, R: inner + (mountain ? 44 : 36) };
  });
  net.edges.forEach((e, ei) => {
    const A = net.nodes[e.a], B = net.nodes[e.b];
    if (e.type === 'street' && A.kind === 'grid' && B.kind === 'grid') return;
    const { inner, k, R } = shape[ei];
    for (let s = 0; s < e.pts.length - 1; s++) {
      const p = e.pts[s], q = e.pts[s + 1];
      const i0 = Math.max(0, Math.floor((Math.min(p.x, q.x) - R + HALF) / RES)), i1 = Math.min(N - 1, Math.ceil((Math.max(p.x, q.x) + R + HALF) / RES));
      const j0 = Math.max(0, Math.floor((Math.min(p.z, q.z) - R + HALF) / RES)), j1 = Math.min(N - 1, Math.ceil((Math.max(p.z, q.z) + R + HALF) / RES));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = -HALF + i * RES, z = -HALF + j * RES;
        const [d2, t] = dist2Seg(x, z, p.x, p.z, q.x, q.z);
        if (d2 > R * R) continue;
        const d = Math.sqrt(d2), y = lerp(p.y, q.y, t), de = Math.max(0, d - inner), c = j * N + i;
        if (y + k * de < UP[c]) UP[c] = y + k * de;
        if (y - k * de > LO[c]) LO[c] = y - k * de;
        if (d < DM[c]) { DM[c] = d; HN[c] = y; EI[c] = ei; }
      }
    }
  });
  for (let c = 0; c < N * N; c++) {
    if (DM[c] > 1e8) continue;
    const { inner, R } = shape[EI[c]], h0 = height[c];
    const tgt = DM[c] <= inner ? HN[c] : LO[c] <= UP[c] ? Math.min(UP[c], Math.max(LO[c], h0)) : (LO[c] + UP[c]) / 2;
    height[c] = lerp(h0, tgt, smoothstep(R, R - 14, DM[c]));
  }
  // the carriageway itself: every height node under a road (plus most of a cell beyond its edge) sits just below the
  // asphalt, so the ground neither pokes through the road nor leaves it hanging over a gap. Each node takes the height
  // of the nearest centre line (on a slope the neighbouring segments' ends are higher or lower than the road there).
  // A little further out (cut side only) nodes are lowered as well: every terrain triangle that reaches the asphalt has
  // its corners within about 1.4 cells of the road edge, and a corner up on the cut slope would lift it over the road.
  const UNDER = new Float32Array(N * N).fill(1e9), UD = new Float32Array(N * N).fill(1e9), UF = new Float32Array(N * N);
  const LOW = new Float32Array(N * N).fill(1e9); // حيث يغطي طريقان العقدة نفسها (التقاطعات) تأخذ الأرض أخفضهما فلا تبرز
  net.edges.forEach(e => {
    const A = net.nodes[e.a], B = net.nodes[e.b];
    if (e.type === 'street' && A.kind === 'grid' && B.kind === 'grid') return;
    const Rf = e.hw + RES * 0.9, R = e.hw + RES * 1.5;
    for (let s = 0; s < e.pts.length - 1; s++) {
      const p = e.pts[s], q = e.pts[s + 1];
      const i0 = Math.max(0, Math.floor((Math.min(p.x, q.x) - R + HALF) / RES)), i1 = Math.min(N - 1, Math.ceil((Math.max(p.x, q.x) + R + HALF) / RES));
      const j0 = Math.max(0, Math.floor((Math.min(p.z, q.z) - R + HALF) / RES)), j1 = Math.min(N - 1, Math.ceil((Math.max(p.z, q.z) + R + HALF) / RES));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const [d2, t] = dist2Seg(-HALF + i * RES, -HALF + j * RES, p.x, p.z, q.x, q.z);
        if (d2 > R * R) continue;
        const c = j * N + i;
        if (d2 < UD[c]) { UD[c] = d2; UNDER[c] = lerp(p.y, q.y, t) - 0.07; UF[c] = Rf * Rf; }
        if (d2 < (e.hw + (e.type === 'highway' ? 2 : 0)) ** 2 && t > 0.001 && t < 0.999) LOW[c] = Math.min(LOW[c], lerp(p.y, q.y, t) - 0.07);
      }
    }
  });
  const roadNodes = new Uint8Array(N * N);
  for (let c = 0; c < N * N; c++) {
    if (UNDER[c] > 1e8) continue;
    if (LOW[c] < UNDER[c] && UNDER[c] - LOW[c] < 0.7) UNDER[c] = LOW[c];
    if (UD[c] <= UF[c]) height[c] = UNDER[c]; else if (height[c] > UNDER[c]) height[c] = UNDER[c]; else continue;
    roadNodes[c] = 1;
  }
  // ممشى الكورنيش على الجانب البحري من الطريق الساحلي: خطه من نقاط الطريق نفسه، والأرض تحته مستوية معه
  {
    const raw = [];
    for (const e of net.edges) if (e.type === 'highway') for (const p of e.pts) if (p.x < -1000 && p.z > -640 && p.z < 1040) raw.push(p);
    raw.sort((a, b) => a.z - b.z);
    const sel = raw.filter((p, i) => !i || p.z - raw[i - 1].z > 0.6);
    const pts = sel.map((p, i) => {
      const a = sel[Math.max(0, i - 2)], b = sel[Math.min(sel.length - 1, i + 2)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
      return { x: p.x, y: p.y, z: p.z, nx: dz / l, nz: -dx / l }; // العمودي على الطريق، ويُقلب أدناه نحو البحر (الغرب)
    });
    for (const p of pts) if (p.nx > 0) { p.nx = -p.nx; p.nz = -p.nz; }
    const hw = 8.5, width = 8, reach = hw + width + 5;
    net.corniche = pts.length > 10 ? { pts, hw, width } : null;
    for (const p of pts) {
      const i0 = Math.max(0, Math.floor((p.x - reach + HALF) / RES)), i1 = Math.min(N - 1, Math.ceil((p.x + reach + HALF) / RES));
      const j0 = Math.max(0, Math.floor((p.z - 4 + HALF) / RES)), j1 = Math.min(N - 1, Math.ceil((p.z + 4 + HALF) / RES));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const dx = -HALF + i * RES - p.x, dz = -HALF + j * RES - p.z;
        if (Math.abs(-p.nz * dx + p.nx * dz) > 3) continue; // أقرب شريحة من الخط فقط
        const u = dx * p.nx + dz * p.nz, c = j * N + i;
        if (u < hw * 0.5 || u > reach || (u < hw + 3.6 && roadNodes[c])) continue; // ما تحت الإسفلت ضُبط أعلاه
        if (u <= hw + width - 1.5) height[c] = p.y - 0.07;
        else height[c] = Math.min(height[c], p.y - 0.4);
        roadNodes[c] = 1;
      }
    }
  }
  // مطلّ القمة: الجبل أعلى من نهاية الطريق بكثير فكانت تنتهي في حفرة محاطة بالصخر. نقصّ ما حولها ساحةً مستوية
  // مكشوفة جنوبًا (نحو المدينة والبحر) ويبقى الجبل جدارًا خلفها شمالًا
  for (const n of net.nodes) {
    if (n.kind !== 'summit') continue;
    const FLAT = 44, reach = 420;
    const i0 = Math.max(0, Math.floor((n.x - reach + HALF) / RES)), i1 = Math.min(N - 1, Math.ceil((n.x + reach + HALF) / RES));
    const j0 = Math.max(0, Math.floor((n.z - reach + HALF) / RES)), j1 = Math.min(N - 1, Math.ceil((n.z + reach + HALF) / RES));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = -HALF + i * RES - n.x, dz = -HALF + j * RES - n.z, d = Math.hypot(dx, dz);
      if (d > reach) continue;
      const south = smoothstep(-0.35, 0.8, dz / (d || 1)), k = lerp(0.75, 0.04, south), c = j * N + i;
      const limit = n.y - 0.08 + k * Math.max(0, d - FLAT);
      if (height[c] > limit) height[c] = limit;
    }
  }
  carveWadi(height, net, roadNodes);
  onProgress(0.85);
  return { height, net, roadNodes };
}

// يحفر وادي فدى: الطريق على الضفة الجنوبية لمجرى حصوي عريض (شمال الطريق)، وراءه جبل ترابي عالٍ، وجنوب الطريق شريط بساتين
// ثم مدرّجات القرية صعودًا إلى الجبل الجنوبي. (s = z - z0، الجنوب موجب)
export function wadiTerrace(s, x, ry) {
  const W = WADI, floor = ry - 2.5, bn = wadiBedN(x);
  if (s < bn) {                                   // الجبل الشمالي: جدار صخري يعلو حتى ٩٥ م فوق القاع بقمم غير منتظمة
    const d = bn - s, cap = 52 + 46 * (0.5 + 0.5 * Math.sin(x * 0.013 + 0.8)) + 12 * Math.sin(x * 0.041), r0 = Math.min(d * 1.15, cap), q = r0 / 6.5, strata = 6.5 * (Math.floor(q) + smoothstep(0.5, 0.92, q - Math.floor(q)));   // طبقات صخرية متدرجة
    const rough = (16 * Math.sin(x * 0.021 + d * 0.05) + 9 * Math.sin(x * 0.05 - d * 0.03) + 5 * Math.sin(x * 0.11 + d * 0.09) + 3.5 * Math.sin(d * 0.21 + x * 0.13)) * smoothstep(5, 50, d);
    return floor + lerp(r0, strata, 0.65) + rough;
  }
  if (s < -12) return floor + 0.35 * Math.sin(s * 0.23 + x * 0.03) + 0.25 * Math.sin(s * 0.61 - x * 0.05) + 1.9 * Math.max(0, Math.sin(x * 0.045 + s * 0.06) * Math.sin(x * 0.03 - s * 0.05) - 0.5) * smoothstep(bn, bn + 14, s);   // مجارٍ متعرّجة وجزر حصوية
  if (s < 4) return lerp(floor, ry - 0.3, smoothstep(-12, -4, s));
  const garden = ry - 0.3 + (s - W.garden[0]) * 0.012, u = s - W.terrace0, row = Math.max(0, Math.floor(u / W.step)), f = u - row * W.step;
  const stairs = u < 0 ? 0 : W.rise * (Math.min(row, 2) + (row < 3 ? smoothstep(W.flat + 2, W.step, f) : 0));
  const wu = u - 3 * W.step, scap = 58 + 40 * (0.5 + 0.5 * Math.sin(x * 0.015 + 3.1)) + 10 * Math.sin(x * 0.037 + 1), wq = Math.min(scap, wu * 1.15) / 6.5, wall = row >= 3 ? lerp(Math.min(scap, wu * 1.15), 6.5 * (Math.floor(wq) + smoothstep(0.5, 0.92, wq - Math.floor(wq))), 0.65) + (14 * Math.sin(x * 0.02 + u * 0.04) + 6 * Math.sin(x * 0.09 - u * 0.07)) * smoothstep(0, 50, wu) : 0;
  return lerp(garden, ry + 2.4 + stairs + wall, smoothstep(W.terrace0 - 8, W.terrace0 + 4, s));
}
export function wadiRoadY(net, x) {
  const a = net.wadiY; if (!a || !a.length) return 0;
  if (x <= a[0][0]) return a[0][1];
  for (let i = 1; i < a.length; i++) if (x <= a[i][0]) { const t = (x - a[i - 1][0]) / ((a[i][0] - a[i - 1][0]) || 1); return lerp(a[i - 1][1], a[i][1], t); }
  const l = a[a.length - 1]; return l[1] - (x - l[0]) * 0.1;   // بعد نهاية الطريق يواصل المجرى انحداره شرقًا
}
function carveWadi(height, net, roadNodes) {
  const W = WADI, e = net.edges.find(q => net.nodes[q.b].kind === 'valley');
  if (!e) return;
  net.wadiY = e.pts.filter(p => p.x >= W.x0 - 40).map(p => [p.x, p.y]).sort((a, b) => a[0] - b[0]);
  if (net.wadiY.length < 4) return;
  const i0 = Math.floor((W.x0 - 125 + HALF) / RES), i1 = Math.ceil((W.x1 + 175 + HALF) / RES), j0 = Math.floor((W.z0 - 420 + HALF) / RES), j1 = Math.ceil((W.z0 + 400 + HALF) / RES);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const c = j * N + i; if (roadNodes[c]) continue;
    const x = -HALF + i * RES, z = -HALF + j * RES, s = z - wadiZ(x);
    const ry = wadiRoadY(net, x);
    const wx = smoothstep(W.x0 - 125, W.x0 - 25, x) * smoothstep(W.x1 + 175, W.x1 + 65, x);
    const ws = smoothstep(-345, -300, s) * smoothstep(330, 250, s);
    const w = wx * ws; if (w <= 0) continue;
    height[c] = lerp(height[c], wadiTerrace(s, x, ry), w);
  }
}

export function makeHeightSampler(height) {
  return (x, z) => {
    const fx = clamp((x + HALF) / RES, 0, N - 1.0001), fz = clamp((z + HALF) / RES, 0, N - 1.0001);
    const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j;
    const o = j * N + i;
    const a = height[o], b = height[o + 1], c = height[o + N], d = height[o + N + 1];
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  };
}

// terrain texture weights per vertex: [grass, dry, beach, desert] (rock comes from slope in the shader)
export function biomeWeights(x, z, h) {
  const nat = biomeNatural(x, z, h);
  if (x < WADI.x0 - 130 || x > WADI.x1 + 180) return nat;
  const s = z - wadiZ(x); if (s < -345 || s > 335) return nat;
  const k = smoothstep(WADI.x0 - 125, WADI.x0 - 25, x) * smoothstep(WADI.x1 + 175, WADI.x1 + 65, x) * smoothstep(-345, -300, s) * smoothstep(335, 280, s);
  if (k <= 0) return nat;
  // قاع حصوي رمادي بمجارٍ فاتحة، بساتين خضراء، مدرّجات ترابية، وجبال ترابية صخرية
  const bn = wadiBedN(x), bed = smoothstep(bn - 3, bn + 7, s) * smoothstep(-6, -14, s), gar = smoothstep(2, 8, s) * smoothstep(40, 32, s), ter = smoothstep(34, 44, s) * smoothstep(150, 135, s);
  const rest = Math.max(0, 1 - bed - gar - ter), pat = 0.5 + 0.5 * Math.sin(s * 0.23 + x * 0.03), nn = fbm(nB, x * 0.02, z * 0.02, 2) * 0.25;
  const ww = [gar * (0.85 + nn), bed * 0.6 + ter * 0.6 + rest * 0.7, bed * 0.3 * pat, bed * 0.1 + ter * 0.3 + rest * 0.3];
  const sum = ww[0] + ww[1] + ww[2] + ww[3] || 1;
  return nat.map((v, i) => lerp(v, ww[i] / sum, k));
}
function biomeNatural(x, z, h) {
  // الواحة: قاع رملي تحت الماء، وحزام أخضر حول الشاطئ
  const ox = x - OASIS.x, oz = z - OASIS.z;
  if (Math.abs(ox) < 44 && Math.abs(oz) < 44) {
    const od = Math.hypot(ox, oz) - oasisRadius(Math.atan2(oz, ox));
    if (od < 18) {
      const g = smoothstep(18, 5, od) * smoothstep(-0.5, 2.5, od), bed = 1 - smoothstep(-0.5, 2.5, od);
      return [g, 0, bed, 1 - g - bed];
    }
  }
  const d = coastDist(x, z);
  const m = regionMasks(x, z);
  const n = fbm(nB, x * 0.004, z * 0.004, 3);
  let beach = (1 - smoothstep(BEACH_W - 15, BEACH_W + 10, d + n * 12)) * (1 - smoothstep(4.5, 7, h));
  let desert = smoothstep(0.25, 0.75, m.desert + n * 0.18);
  let grass = (0.35 + 0.65 * m.south) * (1 - smoothstep(0.1, 0.45, m.desert)) * smoothstep(-0.25, 0.35, n + 0.15);
  grass *= 1 - smoothstep(120, 330, h);
  let dry = 0.35 + 0.65 * smoothstep(40, 160, h) * (1 - m.desert);
  beach = clamp(beach, 0, 1); desert *= 1 - beach; grass *= (1 - beach) * (1 - desert); dry *= (1 - beach) * (1 - desert);
  const lawn = m.city * smoothstep(BEACH_W + 4, BEACH_W + 20, d) * (1 - beach); // watered city lawns between blocks
  grass = grass * (1 - lawn) + lawn; dry *= 1 - lawn * 0.92; desert *= 1 - lawn;
  const s = grass + dry + beach + desert || 1;
  return [grass / s, dry / s, beach / s, desert / s];
}

// «واحة النخيل»: مركزها ونصف قطر ماء غير منتظم
export const OASIS = { x: 1250, z: 520 };
export const oasisRadius = a => 15 + 2.4 * Math.sin(3 * a + 0.7) + 1.4 * Math.sin(5 * a + 2.1);

// يسوّي أرض الواحة ويحفر حوضًا ضحلًا، ويعيد منسوب الماء
export function carveOasis(height, skip = null) {
  const { x: cx, z: cz } = OASIS, REACH = 44;
  let sum = 0, n = 0;
  for (let a = 0; a < 6.28; a += 0.4) { const i = Math.round((cx + Math.cos(a) * 24 + HALF) / RES), j = Math.round((cz + Math.sin(a) * 24 + HALF) / RES); sum += height[j * N + i]; n++; }
  const y = sum / n;
  const i0 = Math.floor((cx - REACH + HALF) / RES), i1 = Math.ceil((cx + REACH + HALF) / RES), j0 = Math.floor((cz - REACH + HALF) / RES), j1 = Math.ceil((cz + REACH + HALF) / RES);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const dx = -HALF + i * RES - cx, dz = -HALF + j * RES - cz, d = Math.hypot(dx, dz), c = j * N + i;
    if (d > REACH || (skip && skip[c])) continue;
    const r = oasisRadius(Math.atan2(dz, dx));
    height[c] = lerp(height[c], y, smoothstep(REACH, 26, d)) - 1.05 * smoothstep(r + 4, r - 8, d);
  }
  return y - 0.3;
}

// Levels a rectangular pad (site of a building off the city grid) into the height field.
export function flattenPad(height, cx, cz, hx, hz, y, blend = 18, skip = null) { // skip: nodes to leave alone (under roads)
  const i0 = Math.max(0, Math.floor((cx - hx - blend + HALF) / RES)), i1 = Math.min(N - 1, Math.ceil((cx + hx + blend + HALF) / RES));
  const j0 = Math.max(0, Math.floor((cz - hz - blend + HALF) / RES)), j1 = Math.min(N - 1, Math.ceil((cz + hz + blend + HALF) / RES));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = -HALF + i * RES, z = -HALF + j * RES;
    const dx = Math.max(0, Math.abs(x - cx) - hx), dz = Math.max(0, Math.abs(z - cz) - hz), d = Math.hypot(dx, dz);
    if (d > blend) continue;
    const w = smoothstep(blend, 0, d), c = j * N + i;
    if (skip && skip[c]) continue;
    height[c] = lerp(height[c], y, w);
  }
}
