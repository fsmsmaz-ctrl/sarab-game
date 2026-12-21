// Road surfaces with procedural lane markings, intersections, and sidewalk slabs.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY_H, CURB_H, STREET_HW, X_LINES, Z_LINES } from './worldgen.js';
const X0 = X_LINES[0], Z0 = Z_LINES[0];
import { URBAN } from '../assets.js';
import { PV, PV_GLSL } from './pbrvariety.js';

const TYPE = { street: 0, highway: 1, connector: 2, mountain: 3, plain: 4, paint: 5, gravel: 6 };

export function createRoadMaterial(arrays, noise) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  mat.defines.SAR_GROUND = '';
  if (PV.lite) mat.defines.SAR_PV_LITE = '';
  // T-junctions on the highways (filled by buildRoads): node xz + the point where the side road meets the edge, and its half width
  const uJ = { value: Array.from({ length: 40 }, () => new THREE.Vector4(1e6, 1e6, 1e6, 1e6)) }, uJR = { value: new Array(40).fill(0) };
  mat.userData.junctions = { uJ, uJR };
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uAlb: { value: arrays.alb }, uNrm: { value: arrays.nrm }, uNoise: { value: noise }, uJ, uJR });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aRoad; attribute vec2 aUV; varying vec4 vRoad; varying vec2 vRUV; varying vec3 vWP;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRoad = aRoad; vRUV = aUV; vWP = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform highp sampler2DArray uAlb; uniform highp sampler2DArray uNrm; uniform sampler2D uNoise; uniform vec4 uJ[40]; uniform float uJR[40];
varying vec4 vRoad; varying vec2 vRUV; varying vec3 vWP; vec3 rN; float rR; float sarMetal = 0.0;
${PV_GLSL}
float lineAA(float d, float w){ float fw = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - fw, w + fw, d); }`)
      .replace('#include <map_fragment>', `
vec2 tuv = vWP.xz / 5.0;
vec4 a = texture(uAlb, vec3(tuv, ${URBAN.asphalt}.0));
rN = texture(uNrm, vec3(tuv, ${URBAN.asphalt}.0)).xyz * 2.0 - 1.0;
// a second look at the same asphalt, turned and at another scale, shown here and there: the tile's long cracks
// no longer line up every five metres
mat2 R2 = mat2(0.8, -0.6, 0.6, 0.8);
vec2 tuv2 = R2 * vWP.xz / 7.3 + 0.41;
vec4 a2 = texture(uAlb, vec3(tuv2, ${URBAN.asphalt}.0));
vec3 n2 = texture(uNrm, vec3(tuv2, ${URBAN.asphalt}.0)).xyz * 2.0 - 1.0; n2.xy = n2.xy * R2;
float tm = 0.15 + 0.6 * smoothstep(0.25, 0.75, pvN(vWP.xz / 6.0));
a = mix(a, a2, tm); rN = normalize(mix(rN, n2, tm));
vec4 nz = texture(uNoise, vWP.xz / 60.0);
vec3 col = a.rgb * (0.82 + 0.3 * nz.r);
rR = a.a;
float u = vRUV.x, v = vRUV.y, hw = vRoad.x, lanes = vRoad.y, len = vRoad.z, flags = vRoad.w;
float au = abs(u);
float type = mod(flags, 8.0);
float endA = v, endB = len - v;
float lw = (hw - (type > 0.5 ? 1.0 : 0.0)) / max(lanes, 1.0);
// tyre tracks
float lc = fract(au / lw);
float track = (lineAA(abs(lc - 0.25), 0.08) + lineAA(abs(lc - 0.75), 0.08)) * step(au, hw - 0.5);
col *= 1.0 - 0.12 * track; rR -= 0.12 * track;
vec2 pvT = vec2(0.0);
if (type < 4.5) { pvApply(vWP, type < 0.5 ? 0.0 : 1.0, hw - au, vec2(0.0), uWet[0].x, col, rR, pvT, sarMetal); rN = normalize(rN + vec3(pvT.x, -pvT.y, 0.0)); }
float m = 0.0; vec3 mc = vec3(0.86);
float fadeA = step(16.0, endA) + step(mod(floor(flags / 8.0), 2.0), 0.5);
float fadeB = step(16.0, endB) + step(mod(floor(flags / 16.0), 2.0), 0.5);
float keep = min(1.0, fadeA) * min(1.0, fadeB);
bool street = type < 0.5;
float ends = street ? step(7.5, min(endA, endB)) : keep;
// طرف عند تقاطع الشبكة (طريق موصل أو سريع): تتوقف الخطوط قبل ممر المشاة
float gA = mod(floor(flags / 32.0), 2.0), gB = mod(floor(flags / 64.0), 2.0);
float gridCut = max(gA * step(endA, 7.5), gB * step(endB, 7.5));
if (!street) { ends *= 1.0 - gridCut; keep *= 1.0 - gridCut; }
// near a T-junction on a highway: the solid centre line turns dashed and the edge line breaks across the side road
float jC = 1e6, jE = 1e6;
if (type > 0.5 && type < 1.5) for (int i = 0; i < 40; i++) { jC = min(jC, length(vWP.xz - uJ[i].xy) - uJR[i] - 6.0); jE = min(jE, length(vWP.xz - uJ[i].zw) - uJR[i] - 1.0); }
if (type < 4.0) {
  // centre double yellow (or single dashed on mountain road)
  float cy = type > 2.5 ? lineAA(au, 0.07) * step(fract(v / 10.0), 0.5) : lineAA(abs(au - 0.17), 0.065);
  if (jC < 0.0) cy *= step(fract(v / 6.0), 0.5);
  m = max(m, cy * ends); if (cy * ends > 0.5) mc = vec3(0.9, 0.68, 0.12);
  // lane dashes
  for (float k = 1.0; k < 4.0; k++) { if (k >= lanes) break; float d = lineAA(abs(au - k * lw), 0.07) * step(fract(v / (street ? 9.0 : 12.0)), street ? 0.33 : 0.36); m = max(m, d * ends); }
  // edge lines
  if (!street) m = max(m, lineAA(abs(au - (hw - 0.45)), 0.08) * keep * step(0.0, jE));
  // crosswalks + stop lines at city intersections
  if (street) {
    float e = min(endA, endB);
    float zebra = step(0.5, fract(u / 1.1)) * step(1.2, e) * step(e, 5.0) * step(au, hw - 0.4);
    float stopA = lineAA(abs(endA - 6.0), 0.22) * step(u, -0.3) * step(au, hw - 0.3);
    float stopB = lineAA(abs(endB - 6.0), 0.22) * step(0.3, u) * step(au, hw - 0.3);
    m = max(m, max(zebra, max(stopA, stopB)));
  }
}
if (type > 5.5) col = vec3(0.36, 0.28, 0.18) * (0.55 + 3.0 * dot(a.rgb, vec3(0.333))) * (0.75 + 0.5 * nz.r); // كتف حصوي
else if (type > 4.5) { m = 1.0; if (lanes > 0.5) mc = vec3(0.9, 0.68, 0.12); } // طلاء حر: خطوط وأسهم
m *= 0.75 + 0.25 * smoothstep(0.2, 0.6, nz.g);
col = mix(col, mc, m); rR = mix(rR, 0.55, m); sarMetal *= 1.0 - m;
diffuseColor.rgb *= col;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rR, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = sarMetal;')
      .replace('#include <normal_fragment_maps>', `{ vec3 Nw = vec3(0.0, 1.0, 0.0); vec3 nW = normalize(vec3(rN.x * 0.8, rN.z, -rN.y * 0.8)); normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz); }`);
  };
  return mat;
}

// يقسّم كل مقطع طوله ~١٠ م إلى مقاطع ~٢٫٥ م على منحنى كاتمل-روم المركزي: حواف الطريق تنحني بسلاسة بدل الزوايا
// المتتالية (٨ درجات بين مقطعين على المنعطفات السريعة). الارتفاع خطي بين النقطتين الأصليتين فيبقى مطابقًا لسطح الفيزياء.
function smoothPts(pts, step = 2.5) {
  const n = pts.length; if (n < 3) return pts;
  const out = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    const L = Math.hypot(p2.x - p1.x, p2.z - p1.z), m = Math.max(1, Math.min(8, Math.round(L / step)));
    for (let k = 0; k < m; k++) {
      const t = k / m, t2 = t * t, t3 = t2 * t;
      const cr = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: cr(p0.x, p1.x, p2.x, p3.x), y: p1.y + (p2.y - p1.y) * t, z: cr(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push({ x: pts[n - 1].x, y: pts[n - 1].y, z: pts[n - 1].z });
  return out;
}

function stripGeometry(pts, hw, lanes, type, fadeA, fadeB, yOff, dirA = null, dirB = null) {
  const n = pts.length; if (n < 2) return null;
  const s = [0]; for (let i = 1; i < n; i++) s.push(s[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  const len = s[n - 1];
  const pos = [], uv = [], road = [], nor = [], idx = [];
  const flags = TYPE[type] + (fadeA ? 8 : 0) + (fadeB ? 16 : 0);
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let dx = b.x - a.x, dz = b.z - a.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    if (i === 0 && dirA) [dx, dz] = dirA;
    if (i === n - 1 && dirB) [dx, dz] = dirB;
    const rx = -dz, rz = dx; // right of travel A->B
    for (const side of [-1, 1]) {
      pos.push(p.x + rx * hw * side, p.y + yOff, p.z + rz * hw * side);
      uv.push(hw * side, s[i]); road.push(hw, lanes, len, flags); nor.push(0, 1, 0);
    }
    if (i < n - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aUV', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aRoad', new THREE.Float32BufferAttribute(road, 4));
  g.setIndex(idx);
  return g;
}

// شكل مسطّح من نقاط {x,y,z} (للطلاء ومساحات التقاطع)، بوجه إلى الأعلى
function flatShape(P, type, lanes = 0) {
  const tris = THREE.ShapeUtils.triangulateShape(P.map(p => new THREE.Vector2(p.x, p.z)), []);
  const idx = [];
  for (const [a, b, c] of tris) {
    const up = (P[b].x - P[a].x) * (P[c].z - P[a].z) - (P[b].z - P[a].z) * (P[c].x - P[a].x) < 0;
    idx.push(a, up ? b : c, up ? c : b);
  }
  const n = P.length, g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P.flatMap(p => [p.x, p.y, p.z]), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(n).fill([0, 1, 0]).flat(), 3));
  g.setAttribute('aUV', new THREE.Float32BufferAttribute(Array(n).fill([0, 0]).flat(), 2));
  g.setAttribute('aRoad', new THREE.Float32BufferAttribute(Array(n).fill([1, lanes, 1, TYPE[type]]).flat(), 4));
  g.setIndex(idx);
  return g;
}

// يقص مسافة d من أحد الطرفين
function trim(arr, d, atStart) {
  if (d <= 0) return arr;
  const list = atStart ? arr : arr.slice().reverse();
  let acc = 0, k = 0;
  while (k < list.length - 1) { const seg = Math.hypot(list[k + 1].x - list[k].x, list[k + 1].z - list[k].z); if (acc + seg >= d) break; acc += seg; k++; }
  if (k >= list.length - 1) return arr;
  const t = (d - acc) / Math.hypot(list[k + 1].x - list[k].x, list[k + 1].z - list[k].z);
  const p0 = list[k], p1 = list[k + 1];
  const out = [{ x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t, z: p0.z + (p1.z - p0.z) * t }, ...list.slice(k + 1)];
  return atStart ? out : out.reverse();
}

// ارتفاع أقرب نقطة على خط
function yOn(pts, x, z) {
  let best = 1e18, y = pts[0].y;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const d = (x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2;
    if (d < best) { best = d; y = a.y + (b.y - a.y) * t; }
  }
  return y;
}

export function buildRoads(net, material, heightAt = null) {
  const geos = [], signs = [];
  const nodes = net.nodes;
  const hwAt = new Map(), hwPts = new Map();
  // الطريق «الرئيسي» عند تقاطع T هو الحلقة السريعة؛ والوصلة السريعة نحو المدينة تُعامل كطريق جانبي
  const isRing = e => e.type === 'highway' && nodes[e.a].kind === 'junction' && nodes[e.b].kind === 'junction';
  for (const e of net.edges) if (isRing(e)) for (const k of [e.a, e.b]) {
    hwAt.set(k, Math.max(hwAt.get(k) || 0, e.hw));
    if (!hwPts.has(k)) hwPts.set(k, []);
    hwPts.get(k).push(e);
  }
  const J = material.userData.junctions; let nj = 0;
  const openings = []; // فتحات التقاطعات: لا كتف حصوي فيها
  // تقاطعات T على الطرق السريعة: الطريق الجانبي يلتقي بحافة السريع بزاويتين منحنيتين، لا بقطع مستقيم
  const mouths = new Map(); // `edge index : atStart` ← مقدار القص
  const joint = (e, k) => { // اتجاه الطريق عند العقدة: من جاره إلى هذا الضلع، موجّهًا من a إلى b
    const other = net.edges.find(h => h !== e && isRing(h) && (h.a === k || h.b === k)); if (!other) return null;
    const next = h => h.a === k ? h.pts[1] : h.pts[h.pts.length - 2];
    const p = next(e), q = next(other), s = e.a === k ? 1 : -1;
    const dx = (p.x - q.x) * s, dz = (p.z - q.z) * s, l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  };
  const RAD = 8;
  // حافة مربع التقاطع مستقيمة مع الشبكة، بينما الشارع القادم من السريع مائل قليلًا: ننهيه على الحافة نفسها فلا يبقى مثلث عشب
  const gridEdge = (e, atStart) => {
    const G = nodes[atStart ? e.a : e.b], O = nodes[atStart ? e.b : e.a];
    if (G.kind !== 'grid' || O.kind !== 'junction' || e.type !== 'street') return null;
    const alongX = Math.abs(G.x - O.x) > Math.abs(G.z - O.z);
    const ux = alongX ? Math.sign(G.x - O.x) : 0, uz = alongX ? 0 : Math.sign(G.z - O.z);
    const x = G.x - ux * STREET_HW, z = G.z - uz * STREET_HW;
    return { x, z, y: yOn(e.pts, x, z), ux, uz };
  };
  net.edges.forEach((e, ei) => {
    if (isRing(e)) return;
    for (const atStart of [true, false]) {
      const k = atStart ? e.a : e.b, N0 = nodes[k];
      if (N0.kind !== 'junction' || !hwAt.has(k)) continue;
      const he = hwPts.get(k)[0], q0 = he.a === k ? he.pts[0] : he.pts[he.pts.length - 1], q1 = he.a === k ? he.pts[1] : he.pts[he.pts.length - 2];
      let tx = q1.x - q0.x, tz = q1.z - q0.z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      const far = trim(e.pts, 18, atStart), f = atStart ? far[0] : far[far.length - 1];
      let sx = f.x - N0.x, sz = f.z - N0.z; const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl;
      let nx = -tz, nz = tx; if (nx * sx + nz * sz < 0) { nx = -nx; nz = -nz; }
      const H = hwAt.get(k), sn = Math.max(0.55, sx * nx + sz * nz);
      const corner = sd => { const px = -sz * sd * e.hw, pz = sx * sd * e.hw, l = (H - 0.1 - (nx * px + nz * pz)) / sn; return { x: N0.x + px + sx * l, z: N0.z + pz + sz * l, l, sd }; };
      const C = [corner(-1), corner(1)];
      // الشارع القصير بين السريع وأول تقاطع: مساحة واحدة متصلة بدل قطعة أسفلت متراكبة تترك فراغًا
      let len = 0; for (let i = 1; i < e.pts.length; i++) len += Math.hypot(e.pts[i].x - e.pts[i - 1].x, e.pts[i].z - e.pts[i - 1].z);
      const avail = len - (nodes[atStart ? e.b : e.a].kind === 'grid' ? STREET_HW : 0), lc = Math.max(C[0].l, C[1].l);
      const rad = Math.max(1.5, Math.min(RAD, avail - lc - 0.5));
      let cut = lc + rad * 0.8;
      const short = cut > avail - 9;
      if (short) cut = avail;
      mouths.set(ei + ':' + atStart, { cut, short, rad, avail, lc, N0, k, tx, tz, nx, nz, sx, sz, H, C });
    }
  });
  net.edges.forEach((e, ei) => {
    const A = nodes[e.a], B = nodes[e.b];
    let pts = e.pts.map(p => ({ ...p }));
    if (A.kind === 'grid') pts = trim(pts, STREET_HW, true);
    if (B.kind === 'grid') pts = trim(pts, STREET_HW, false);
    let short = null;
    for (const atStart of [true, false]) {
      const m = mouths.get(ei + ':' + atStart); if (!m) continue;
      if (m.short) short = { atStart, m }; else pts = trim(pts, m.cut, atStart);
    }
    if (e.type === 'street' && pts.length === 2) { // subdivide for nicer lighting
      const p = pts[0], q = pts[1], L = Math.hypot(q.x - p.x, q.z - p.z), k = Math.max(1, Math.round(L / 12));
      pts = Array.from({ length: k + 1 }, (_, i) => ({ x: p.x + (q.x - p.x) * i / k, y: p.y + (q.y - p.y) * i / k, z: p.z + (q.z - p.z) * i / k }));
    }
    const main = e.type === 'highway';
    const gA = gridEdge(e, true), gB = gridEdge(e, false);
    if (gA) pts[0] = { x: gA.x, y: gA.y, z: gA.z };
    if (gB) pts[pts.length - 1] = { x: gB.x, y: gB.y, z: gB.z };
    if (e.type !== 'mountain') pts = smoothPts(pts);
    const gridA = A.kind === 'grid' && e.type !== 'street', gridB = B.kind === 'grid' && e.type !== 'street';
    const ring = isRing(e);
    const g = short ? null : stripGeometry(pts, e.hw, e.lanes, e.type, false, false, main ? 0.07 : 0.05, ring ? joint(e, e.a) : gA ? [-gA.ux, -gA.uz] : null, ring ? joint(e, e.b) : gB ? [gB.ux, gB.uz] : null);
    if (g) {
      if (gridA || gridB) { const a = g.attributes.aRoad; for (let i = 0; i < a.count; i++) a.setW(i, a.getW(i) + (gridA ? 32 : 0) + (gridB ? 64 : 0)); }
      geos.push(g);
    }
    // مدخل تقاطع الشبكة لطريق غير مديني: ممر مشاة وخط توقف مثل شوارع المدينة
    for (const atStart of [true, false]) {
      if (!(atStart ? gridA : gridB)) continue;
      const at = d => { const l = trim(pts, d, atStart); return atStart ? [l[0], l[1]] : [l[l.length - 1], l[l.length - 2]]; };
      const quad = (d0, d1, u0, u1) => { // u: يمين القادم نحو التقاطع موجب
        const P = [];
        for (const [d, us] of [[d0, [u0, u1]], [d1, [u1, u0]]]) {
          const [p, q] = at(d); let sx = q.x - p.x, sz = q.z - p.z; const l = Math.hypot(sx, sz) || 1; sx /= l; sz /= l;
          for (const u of us) P.push({ x: p.x + sz * u, y: p.y + 0.075, z: p.z - sx * u });
        }
        geos.push(flatShape(P, 'paint'));
      };
      for (let u = -e.hw + 0.5; u + 0.55 < e.hw - 0.4; u += 1.1) quad(1.2, 5, u, u + 0.55);
      quad(5.8, 6.25, 0.3, e.hw - 0.4);
    }
    // مساحة التقاطع المنحنية وعلاماتها
    for (const atStart of [true, false]) {
      const m = mouths.get(ei + ':' + atStart); if (!m) continue;
      const { N0, k, tx, tz, nx, nz, H, C } = m;
      let end, nxt;
      if (m.short) { // طرف المساحة هو حافة مربع التقاطع، والشارع يستقيم إليه
        const g = gridEdge(e, !atStart);
        const ux = g ? g.ux : m.sx, uz = g ? g.uz : m.sz;
        end = g || { x: N0.x + m.sx * m.avail, z: N0.z + m.sz * m.avail, y: yOn(e.pts, N0.x + m.sx * m.avail, N0.z + m.sz * m.avail) };
        nxt = { x: end.x + ux * 20, z: end.z + uz * 20, y: end.y };
      } else { end = atStart ? pts[0] : pts[pts.length - 1]; nxt = atStart ? pts[1] : pts[pts.length - 2]; }
      let sx = nxt.x - end.x, sz = nxt.z - end.z; const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl;
      const nd = (x, z) => (x - N0.x) * nx + (z - N0.z) * nz, endN = Math.max(H + 0.1, nd(end.x, end.z));
      // الارتفاع: على السريع ارتفاعه، وخارجه ارتفاع مقطع الشارع الجانبي نفسه (قد يصعد بحدة)، ولا ينزل تحت التراب
      const yAt = (x, z, lift = 0) => {
        let hy = N0.y, best = 1e18;
        for (const h of hwPts.get(k)) { const y = yOn(h.pts, x, z), p = h.pts[h.a === k ? 1 : h.pts.length - 2], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) { best = d; hy = y; } }
        const out = nd(x, z) - H, f = Math.max(0, Math.min(1, out / 2.5));
        let y = hy + (yOn(e.pts, x, z) - hy) * f;
        if (heightAt && out > 0.3) y = Math.max(y, heightAt(x, z) - 0.015);
        return y + 0.047 + lift;
      };
      const bez = (a, c, b) => Array.from({ length: 9 }, (_, i) => { const t = i / 8, u = 1 - t; return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, z: u * u * a.z + 2 * u * t * c.z + t * t * b.z }; });
      const side = C.map(c => {
        // أي طرفي نهاية الطريق الجانبي يقابل هذه الزاوية
        const e0 = { x: end.x - sz * e.hw, z: end.z + sx * e.hw }, e1 = { x: end.x + sz * e.hw, z: end.z - sx * e.hw };
        const E = (e0.x - c.x) ** 2 + (e0.z - c.z) ** 2 < (e1.x - c.x) ** 2 + (e1.z - c.z) ** 2 ? e0 : e1;
        const other = C[c.sd < 0 ? 1 : 0], dir = Math.sign((c.x - other.x) * tx + (c.z - other.z) * tz) || c.sd;
        const Th = { x: c.x + tx * dir * m.rad, z: c.z + tz * dir * m.rad };
        return { c, E, Th, dir };
      });
      const [L, R2] = side;
      // شبكة من صفوف تمتد من حافة إلى حافة فتتبع ميل الأرض (مضلع واحد كبير كان يغوص تحت العشب)
      const edge = s => [...bez(s.E, s.c, s.Th), { x: s.Th.x - nx * 1, z: s.Th.z - nz * 1 }];
      const eL = edge(L), eR = edge(R2), COLS = 10;
      const rows = eL.map((a, i) => Array.from({ length: COLS + 1 }, (_, c) => {
        const t = c / COLS, x = a.x + (eR[i].x - a.x) * t, z = a.z + (eR[i].z - a.z) * t;
        return { x, z, y: yAt(x, z) };
      }));
      for (let i = 0; i < rows.length - 1; i++) for (let c = 0; c < COLS; c++) {
        const q = [rows[i][c], rows[i][c + 1], rows[i + 1][c + 1], rows[i + 1][c]];
        geos.push(flatShape([q[0], q[1], q[2]], 'plain'), flatShape([q[0], q[2], q[3]], 'plain'));
      }
      // خط حافة أبيض يتبع المنحنى
      for (const sdv of side) {
        const inx = x => x, toC = { x: end.x - sdv.E.x, z: end.z - sdv.E.z }, tl2 = Math.hypot(toC.x, toC.z) || 1;
        const E = { x: sdv.E.x + toC.x / tl2 * 0.45, z: sdv.E.z + toC.z / tl2 * 0.45 };
        const Th = { x: sdv.Th.x - nx * 0.35, z: sdv.Th.z - nz * 0.35 };
        const c = { x: sdv.c.x - tx * sdv.dir * 0.45 - nx * 0.35, z: sdv.c.z - tz * sdv.dir * 0.45 - nz * 0.35 };
        const line = bez(inx(E), c, Th), a = [], b = [];
        line.forEach((p, i) => {
          const q = line[Math.min(i + 1, line.length - 1)], r = line[Math.max(i - 1, 0)];
          let dx = q.x - r.x, dz = q.z - r.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
          a.push({ x: p.x - dz * 0.08, z: p.z + dx * 0.08, y: yAt(p.x, p.z, 0.032) }); b.push({ x: p.x + dz * 0.08, z: p.z - dx * 0.08, y: yAt(p.x, p.z, 0.032) });
        });
        geos.push(flatShape([...a, ...b.reverse()], 'paint'));
      }
      openings.push({ x: (L.Th.x + R2.Th.x) / 2, z: (L.Th.z + R2.Th.z) / 2, r: Math.hypot(L.Th.x - R2.Th.x, L.Th.z - R2.Th.z) / 2 });
      if (J && nj < 40) { const o = openings[openings.length - 1]; J.uJ.value[nj].set(N0.x, N0.z, o.x, o.z); J.uJR.value[nj] = Math.max(e.hw, o.r - 1); nj++; }
      // إطار القادم من الطريق الجانبي: d من نهاية الطريق للخلف، u موجب على يمينه
      const P = (d, u) => { const x = end.x + sx * d + sz * u, z = end.z + sz * d - sx * u; return { x, z, y: yOn(m.short ? e.pts : pts, x, z) + 0.082 }; }; // يتبع ميل الطريق
      if (m.short) { // ممر مشاة قبل مربع التقاطع (للمساحة القصيرة بلا خامة شارع)
        if (m.avail - m.lc > 5.5) for (let u = -e.hw + 0.5; u + 0.55 < e.hw - 0.4; u += 1.1) geos.push(flatShape([P(-4.6, u), P(-4.6, u + 0.55), P(-1, u + 0.55), P(-1, u)], 'paint'));
      } else if (e.type !== 'street') { // شوارع المدينة لها خط توقف وممر مشاة من خامتها
        geos.push(flatShape([P(0.6, 0.25), P(0.6, e.hw - 0.45), P(1.15, e.hw - 0.45), P(1.15, 0.25)], 'paint'));
        const u = e.hw * 0.5; // سهم انعطاف يمينًا ويسارًا
        geos.push(flatShape([P(12, u - 0.13), P(12, u + 0.13), P(8.2, u + 0.13), P(8.2, u - 0.13)], 'paint'));
        geos.push(flatShape([P(8.2, u - 0.75), P(8.2, u + 0.75), P(7.9, u + 0.75), P(7.9, u - 0.75)], 'paint'));
        for (const d of [-1, 1]) geos.push(flatShape([P(8.45, u + d * 0.7), P(8.05, u + d * 1.3), P(7.65, u + d * 0.7)], 'paint'));
        const sg = P(1.6, e.hw + 1.5);
        signs.push({ x: sg.x, y: end.y, z: sg.z, rot: Math.atan2(sx, sz) });
      }
    }
  });
  // أكتاف حصوية على جانبي الطرق خارج المدينة: تنحدر قليلًا إلى التراب بدل حافة حادة
  const cellsMap = new Map(), CELL = 24, key = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
  net.edges.forEach((e, ei) => {
    for (const p of smoothPts(e.pts, 3)) { const q = { x: p.x, z: p.z, hw: e.hw, ei }; const k = key(p.x, p.z); if (!cellsMap.has(k)) cellsMap.set(k, []); cellsMap.get(k).push(q); }
    if (e.type === 'street' && e.pts.length === 2) { // الشوارع المستقيمة نقطتان فقط: نملأ ما بينهما
      const [a, b] = e.pts, L = Math.hypot(b.x - a.x, b.z - a.z);
      for (let d = 0; d <= L; d += 3) { const x = a.x + (b.x - a.x) * d / L, z = a.z + (b.z - a.z) * d / L, k = key(x, z); if (!cellsMap.has(k)) cellsMap.set(k, []); cellsMap.get(k).push({ x, z, hw: e.hw, ei }); }
    }
  });
  const onOtherRoad = (x, z, ei) => {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of cellsMap.get((i + a) + ',' + (j + b)) || []) if (q.ei !== ei && (q.x - x) ** 2 + (q.z - z) ** 2 < (q.hw + 1.1) ** 2) return true;
    return openings.some(o => (o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + 1) ** 2);
  };
  net.edges.forEach((e, ei) => {
    if (e.type === 'street') return;
    let pts = e.pts.map(p => ({ ...p }));
    if (nodes[e.a].kind === 'grid') pts = trim(pts, STREET_HW + 7, true);
    if (nodes[e.b].kind === 'grid') pts = trim(pts, STREET_HW + 7, false);
    if (e.type !== 'mountain') pts = smoothPts(pts, 3);
    const lift = e.type === 'highway' ? 0.062 : 0.042;
    for (const side of [-1, 1]) {
      let run = [];
      const flush = () => {
        for (let i = 0; i < run.length - 1; i++) {
          const a = run[i], b = run[i + 1];
          geos.push(flatShape([a.i, b.i, b.o, a.o], 'gravel'));
        }
        run = [];
      };
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        let dx = b.x - a.x, dz = b.z - a.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const rx = -dz * side, rz = dx * side;
        const ox = p.x + rx * (e.hw + 1.3), oz = p.z + rz * (e.hw + 1.3);
        if (onOtherRoad(ox, oz, ei) || onOtherRoad(p.x + rx * e.hw, p.z + rz * e.hw, ei)) { flush(); continue; }
        run.push({ i: { x: p.x + rx * (e.hw - 0.05), y: p.y + lift - 0.004, z: p.z + rz * (e.hw - 0.05) }, o: { x: ox, y: p.y - 0.08, z: oz } });
      }
      flush();
    }
  });
  // intersections (grid nodes): plain asphalt squares
  for (const n of nodes) {
    if (n.kind !== 'grid') continue;
    const pts = [{ x: n.x, y: n.y, z: n.z - STREET_HW }, { x: n.x, y: n.y, z: n.z + STREET_HW }];
    geos.push(stripGeometry(pts, STREET_HW, 0, 'plain', false, false, 0.05));
  }
  const merged = mergeGeometries(geos);
  const mesh = new THREE.Mesh(merged, material);
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.userData.signs = signs;
  return mesh;
}

// لوحات «قف» عند مداخل الطرق الموصلة على السريع
export function buildStopSigns(list) {
  const group = new THREE.Group();
  if (!list.length) return group;
  const oct = (r, d, z) => new THREE.CylinderGeometry(r, r, d, 8).rotateY(Math.PI / 8).rotateX(Math.PI / 2).translate(0, 2.35, z);
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d'); g.fillStyle = '#b3171d'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#fff'; g.font = 'bold 58px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.direction = 'rtl'; g.fillText('قف', 64, 66);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const parts = [
    [new THREE.CylinderGeometry(0.045, 0.055, 2.5, 8).translate(0, 1.25, 0), new THREE.MeshStandardMaterial({ color: 0x8d9297, metalness: 0.6, roughness: 0.45 })],
    [oct(0.46, 0.04, 0.05), new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.6 })],
    [new THREE.CircleGeometry(0.41, 8, Math.PI / 8).translate(0, 2.35, 0.076), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 })],
  ];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
  for (const [geo, mat] of parts) {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((s, i) => im.setMatrixAt(i, m.compose(v.set(s.x, s.y, s.z), q.setFromAxisAngle(up, s.rot), one)));
    im.castShadow = true; im.computeBoundingSphere();
    group.add(im);
  }
  return group;
}

// world-UV material for slabs, curbs, plazas (box projection by normal)
export function createUrbanMaterial(arrays, layerTop, layerSide, scale = 3, tint = [1, 1, 1], kerb = false) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  mat.defines.SAR_GROUND = '';
  if (PV.lite) mat.defines.SAR_PV_LITE = '';
  // asphalt, hexagonal paving and concrete get the surface variety; wood, roofs and the rest keep their plain texture
  const pvKind = layerTop === URBAN.asphalt ? 1 : layerTop === URBAN.paving ? 2 : layerTop === URBAN.concrete ? 3 : -1;
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uAlb: { value: arrays.alb }, uNrm: { value: arrays.nrm } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed,1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform highp sampler2DArray uAlb; uniform highp sampler2DArray uNrm; varying vec3 vWP; varying vec3 vWN; vec3 uN; float uR; float sarMetal = 0.0; float pvEdge = 99.0;
${pvKind >= 0 ? PV_GLSL : ''}`)
      .replace('#include <map_fragment>', `
vec3 Nw = normalize(vWN);
bool top = Nw.y > 0.6;
vec2 uv = top ? vWP.xz / ${scale.toFixed(2)} : (abs(Nw.x) > abs(Nw.z) ? vWP.zy : vWP.xy) / ${(scale * 0.6).toFixed(2)};
float L = top ? ${layerTop}.0 : ${layerSide}.0;
float pvK = ${pvKind}.0; float L2 = L, wmix = 0.0;
${kerb ? `if (top) { // رصف متنوّع: كل بلوك له رصيف مختلف، وداخل البلوك (الأزقة والساحات) أرضية حجر أو طوب أو بلاط
  vec2 id0 = floor((vWP.xz - vec2(${X0}.0, ${Z0}.0)) / 130.0), bl0 = mod(vWP.xz - vec2(${X0}.0, ${Z0}.0), 130.0);
  vec2 de0 = min(bl0 - 7.0, 123.0 - bl0); float e0 = min(de0.x, de0.y);
  float hb = fract(sin(dot(id0, vec2(12.9898, 78.233))) * 43758.5453), hz = fract(sin(dot(id0, vec2(39.346, 11.135))) * 24634.6345);
  // الأرضية الداخلية: حقل ضجيج متصل فتتدرّج بقع الحجر والطوب والرصف بحدود ناعمة غير مستقيمة
  float ff = smoothstep(0.22, 0.78, pvN(vWP.xz / 26.0 + hz * 31.0) * 0.75 + pvN(vWP.xz / 9.0 + 4.0) * 0.25);
  if (e0 > 4.0) {
    if (ff < 0.5) { L = ${URBAN.cobble}.0; L2 = ${URBAN.brick}.0; wmix = smoothstep(0.32, 0.5, ff); }
    else { L = ${URBAN.brick}.0; L2 = ${URBAN.pavers}.0; wmix = smoothstep(0.5, 0.68, ff); }
  }
  else if (hb > 0.72) L = ${URBAN.brick}.0;
  else if (hb > 0.42) L = ${URBAN.pavers}.0;
  if (L != ${layerTop}.0) pvK = 3.0;
}` : ''}
vec2 uvdx = dFdx(uv), uvdy = dFdy(uv);
vec4 a = texture(uAlb, vec3(uv, L));
${kerb ? `if (wmix > 0.002) { vec4 a2_ = textureGrad(uAlb, vec3(uv, L2), uvdx, uvdy); a = mix(a, a2_, wmix); }` : ''}
${kerb ? `if (top && L != ${layerTop}.0) a.rgb *= vec3(1.5, 1.38, 1.2); // الخامات الجديدة أغمق من لوحة المدينة الرملية: نفتحها ونُدفّئها` : ''}
uN = texture(uNrm, vec3(uv, L)).xyz * 2.0 - 1.0; uR = a.a;
${kerb ? `if (wmix > 0.002) { vec3 n2_ = textureGrad(uNrm, vec3(uv, L2), uvdx, uvdy).xyz * 2.0 - 1.0; uN = normalize(mix(uN, n2_, wmix)); }` : ''}
${pvKind === 1 || pvKind === 3 ? `if (top) { // the same texture again, turned and at another scale, so the tile does not repeat\n  mat2 R2 = mat2(0.8, -0.6, 0.6, 0.8); vec2 uv2 = R2 * uv * 0.73 + 0.41;\n  vec4 a2 = texture(uAlb, vec3(uv2, L)); vec3 n2 = texture(uNrm, vec3(uv2, L)).xyz * 2.0 - 1.0; n2.xy = n2.xy * R2;\n  float tm = 0.15 + 0.6 * smoothstep(0.25, 0.75, pvN(vWP.xz / 6.0));\n  a = mix(a, a2, tm); uN = normalize(mix(uN, n2, tm)); uR = a.a;\n}` : ''}
diffuseColor.rgb *= a.rgb * vec3(${tint.map(v => v.toFixed(3)).join(',')});
${kerb ? `if (top) { // city sidewalks: pale kerb stones, a tactile strip, storm drains and tree pits (blocks repeat every 130 m)
  vec2 bl = mod(vWP.xz - vec2(${X0}.0, ${Z0}.0), 130.0);
  vec2 de = min(bl - 7.0, 123.0 - bl); float e = min(de.x, de.y), al = max(de.x, de.y) > 0.0 ? (de.x < de.y ? bl.y : bl.x) : 0.0;
  float fw = fwidth(e) + 1e-4;
  float kb = 1.0 - smoothstep(0.22, 0.22 + fw, e);
  float tac = smoothstep(0.3, 0.3 + fw, e) * (1.0 - smoothstep(0.62, 0.62 + fw, e));
  float gx = step(abs(mod(al, 32.0) - 16.0), 0.6) * (1.0 - smoothstep(0.55, 0.55 + fw, abs(e - 0.5)));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.56), kb * 0.85);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 1.05, 0.7), tac * 0.8);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05), gx * 0.9);
  uR = mix(uR, 0.8, kb);
  // kerb stones: a joint every 1.2 m, chipped arrises where the edge meets the road, grime in the gutter line
  float kj = min(fract(al / 1.2), 1.0 - fract(al / 1.2)) * 1.2;
  float joint = kb * (1.0 - smoothstep(0.006, 0.006 + fw * 1.5, kj)) * step(0.1, e);
  float chipN = sarNoise(vWP.xz * 13.0) * 0.6 + sarNoise(vWP.xz * 41.0) * 0.4;
  float arris = kb * smoothstep(0.17, 0.2, e) * (1.0 - smoothstep(0.2, 0.225, e));      // the worn rounded top edge
  float chip = arris * smoothstep(0.55, 0.7, chipN);
  float grime = (1.0 - smoothstep(0.0, 0.09, e)) * (0.5 + 0.5 * sarNoise(vWP.xz * 5.0));
  diffuseColor.rgb *= 1.0 - 0.45 * joint - 0.22 * grime * kb;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.18 + 0.03, arris * 0.55);     // polished by feet and wheels
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.32, 0.3), chip * 0.8);                // chipped: the darker core
  uR = mix(uR, 0.95, chip);
  uN.xy += vec2(0.0, -1.0) * (chip * 0.35 - arris * 0.1) * kb;
  pvEdge = e; sarMetal = gx * 0.85; // the drain grates are iron
} else if (Nw.y < 0.3) { // the kerb face: stone joints, road grime near the gutter, scrapes from tyres
  float hc = abs(Nw.x) > abs(Nw.z) ? vWP.z : vWP.x;
  float hf = fract(hc / 1.2), kj2 = min(hf, 1.0 - hf) * 1.2;
  float j2 = 1.0 - smoothstep(0.004, 0.011, kj2);
  float fy = clamp((vWP.y - ${CITY_H.toFixed(3)}) / ${CURB_H.toFixed(3)}, 0.0, 1.0);
  float dn = sarNoise(vec2(hc * 2.3, vWP.y * 9.0)) * 0.6 + sarNoise(vec2(hc * 17.0, vWP.y * 60.0)) * 0.4;
  float scrape = smoothstep(0.62, 0.8, dn) * (1.0 - fy);
  diffuseColor.rgb *= 1.0 - 0.4 * j2 - 0.34 * (1.0 - fy) * (0.4 + 0.6 * dn) - 0.25 * scrape;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.08, 1.0) + 0.02, smoothstep(0.78, 1.0, fy) * 0.6);
  uR = mix(uR, 0.95, max(scrape, j2));
}` : ''}
${pvKind >= 0 ? `if (top) { vec2 pvT = vec2(0.0); vec3 pc = diffuseColor.rgb; pvApply(vWP, pvK, pvEdge, vWP.xz / ${scale.toFixed(2)}, uWet[0].x, pc, uR, pvT, sarMetal); diffuseColor.rgb = pc; uN = normalize(uN + vec3(pvT.x, -pvT.y, 0.0)); }` : ''}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = uR;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = sarMetal;')
      .replace('#include <normal_fragment_maps>', `{
  vec3 T = top ? vec3(1.0, 0.0, 0.0) : normalize(vec3(Nw.z, 0.0, -Nw.x));
  vec3 B = top ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
  vec3 nW = normalize(T * uN.x + B * uN.y + Nw * uN.z);
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`);
  };
  // the layers are baked into the shader text: without its own key every urban material would reuse the first one's program
  mat.customProgramCacheKey = () => 'urban:' + PV.lite + ':' + layerTop + ':' + layerSide + ':' + scale + ':' + tint.join(',') + ':' + kerb;
  return mat;
}

// parking lots: an asphalt surface with painted stalls matching the parked-car rows from citygen
export function buildLots(blocks, material) {
  const surf = [], lines = [], y = CITY_H + CURB_H, lerp = (a, b, t) => a + (b - a) * t;
  const flat = (w, d, x, yy, z) => { const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, yy, z); g.deleteAttribute('uv'); return g; };
  for (const b of blocks) {
    if (!b.lot) continue;
    const { x0, z0, x1, z1 } = b.lot;
    surf.push(flat(x1 - x0, z1 - z0, (x0 + x1) / 2, y + 0.012, (z0 + z1) / 2));
    for (let row = 0; row < 4; row++) {
      const zc = lerp(z0 + 12, z1 - 12, row / 3), nose = row % 2 ? 1 : -1; // odd rows face +z
      for (let k = 0; k <= 14; k++) lines.push(flat(0.13, 5.4, lerp(x0 + 6, x1 - 6, k / 14), y + 0.022, zc));
      lines.push(flat(x1 - x0 - 12 + 0.13, 0.13, (x0 + x1) / 2, y + 0.022, zc + nose * 2.7));
    }
  }
  const g = new THREE.Group();
  if (!surf.length) return g;
  material.polygonOffset = true; material.polygonOffsetFactor = -1; material.polygonOffsetUnits = -2;
  const s = new THREE.Mesh(mergeGeometries(surf), material); s.receiveShadow = true; s.matrixAutoUpdate = false;
  const paint = new THREE.MeshStandardMaterial({ color: 0xe8e6df, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -4 });
  paint.defines.SAR_GROUND = '';
  const l = new THREE.Mesh(mergeGeometries(lines), paint); l.receiveShadow = true; l.matrixAutoUpdate = false;
  g.add(s, l);
  return g;
}

export function buildSlabs(blocks, material) {
  const geos = [];
  for (const b of blocks) {
    const w = b.x1 - b.x0, d = b.z1 - b.z0, h = CURB_H + 0.4;
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate((b.x0 + b.x1) / 2, CITY_H + CURB_H - h / 2, (b.z0 + b.z1) / 2);
    g.deleteAttribute('uv');
    geos.push(g);
  }
  const mesh = new THREE.Mesh(mergeGeometries(geos), material);
  mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
  return mesh;
}
