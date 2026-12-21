// ممشى الكورنيش: رصيف مبلّط بمحاذاة الطريق الساحلي، حاجز بحري ودرابزين وأدراج تنزل إلى الشاطئ.
// خط الكورنيش (net.corniche) تُحسب نقاطه في worldgen.js، حيث تُسوّى الأرض تحته أيضًا.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createUrbanMaterial } from './roads.js';

export const DECK_Y = 0.19; // فوق ارتفاع محور الطريق: سطح الطريق عند ‎+0.07 وارتفاع حافة الرصيف ‎0.12
const GAP = 2.6; // نصف عرض فتحة الدرج
const STAIR_RUN = 3.2, STAIR_DROP = 2.0;

// أماكن الأدراج على امتداد الممشى: أولها أمام الرصيف البحري ثم كل ١١٠ م
export const STAIRS = [-570, -460, -350, -240, -130, -20, 90, 200, 310, 420, 530, 640, 750, 860, 970];
export const atStair = (z, pad = 0) => STAIRS.some(s => Math.abs(z - s) < GAP + pad);

// نقطة على الخط عند z معينة: الموضع والاتجاه نحو البحر
export function cornicheAt(line, z) {
  const P = line.pts; if (z < P[0].z || z > P[P.length - 1].z) return null;
  let lo = 0, hi = P.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m].z <= z) lo = m; else hi = m; }
  const a = P[lo], b = P[hi], t = (z - a.z) / (b.z - a.z || 1);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z, nx: a.nx + (b.nx - a.nx) * t, nz: a.nz + (b.nz - a.nz) * t };
}

// موضع على بعد u من محور الطريق نحو البحر
export const offsetPoint = (c, u) => ({ x: c.x + c.nx * u, z: c.z + c.nz * u });

// ارتفاع سطح الممشى أو الدرج تحت نقطة، أو null خارجه
export function cornicheSurface(line, x, z) {
  if (!line) return null;
  const z0 = line.pts[0].z, z1 = line.pts[line.pts.length - 1].z;
  if (x > -1000 || z < z0 - 20 || z > z1 + 20) return null;
  let c = cornicheAt(line, Math.min(z1, Math.max(z0, z))); if (!c) return null;
  // الخط مائل قليلًا: نصحّح z حتى تقع النقطة على العمود من المحور. وإن وقع العمود خارج طرفي الخط فلا ممشى هنا
  // (كان يبقى عند الطرف الشمالي سطح غير مرئي يرفع من يمر تحته)
  const u0 = (x - c.x) * c.nx + (z - c.z) * c.nz;
  c = cornicheAt(line, z - c.nz * u0); if (!c) return null;
  const u = (x - c.x) * c.nx + (z - c.z) * c.nz, a = line.hw + 0.1, b = line.hw + line.width;
  if (u >= a && u <= b) return c.y + DECK_Y;
  if (u > b && u <= b + STAIR_RUN && atStair(c.z)) return c.y + DECK_Y - (Math.floor((u - b) / (STAIR_RUN / 8)) + 1) * (STAIR_DROP / 8);
  return null;
}

// شريط بين بعدين عن المحور (u0,h0) → (u1,h1)، مقطّع إلى قطع طولها ٢٤٠ م حتى يعمل إخفاء ما لا تراه الكاميرا
function ribbon(pts, u0, h0, u1, h1) {
  const pos = [], idx = [];
  pts.forEach(c => { pos.push(c.x + c.nx * u0, c.y + h0, c.z + c.nz * u0, c.x + c.nx * u1, c.y + h1, c.z + c.nz * u1); });
  for (let i = 0; i < pts.length - 1; i++) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  // الوجه المرئي إلى الأعلى أو نحو الخارج
  const n = g.attributes.normal;
  const flat = Math.abs(u1 - u0) > Math.abs(h1 - h0);
  const bad = flat ? n.getY(0) < 0 : (n.getX(0) * pts[0].nx + n.getZ(0) * pts[0].nz) * Math.sign(u0 - (pts.mid || 0)) < 0;
  if (bad) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
  return g;
}

export function buildCorniche(line, urban, URBAN) {
  const group = new THREE.Group(), colliders = [];
  if (!line) return { group, colliders };
  const paving = createUrbanMaterial(urban, URBAN.paving, URBAN.paving, 1.8, [1.22, 1.04, 0.82]); // حجر رملي دافئ
  const border = createUrbanMaterial(urban, URBAN.concrete, URBAN.concrete, 2.0, [1.25, 1.2, 1.1]);
  const wall = createUrbanMaterial(urban, URBAN.concrete, URBAN.concrete, 2.4, [1.05, 0.95, 0.8]);
  const band = createUrbanMaterial(urban, URBAN.brick, URBAN.paving, 2.0, [1.25, 0.95, 0.8]); // شريط زخرفي من طوب
  for (const m of [paving, border, wall, band]) m.side = THREE.DoubleSide;
  const railMat = new THREE.MeshStandardMaterial({ color: 0x2f3b45, roughness: 0.45, metalness: 0.6 });
  const a = line.hw + 0.1, b = line.hw + line.width, mid = (a + b) / 2;
  const P = line.pts, CH = 80; // نحو ٢٤٠ م
  for (let s = 0; s < P.length - 1; s += CH) {
    const pts = P.slice(s, s + CH + 1); if (pts.length < 2) break; pts.mid = mid;
    const D = DECK_Y;
    const parts = [
      [border, [ribbon(pts, a, D, a + 0.45, D), ribbon(pts, a, D, a, -0.15), ribbon(pts, b - 0.45, D + 0.002, b + 0.12, D + 0.002), ribbon(pts, b + 0.12, D, b + 0.12, D - 0.18)]],
      [paving, [ribbon(pts, a + 0.45, D, mid - 0.35, D), ribbon(pts, mid + 0.35, D, b - 0.45, D)]],
      [band, [ribbon(pts, mid - 0.35, D, mid + 0.35, D)]],
      [wall, [ribbon(pts, b, D - 0.18, b, D - 2.6)]],
    ];
    for (const [mat, geos] of parts) { const m = new THREE.Mesh(mergeGeometries(geos), mat); m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m); }
    // الدرابزين: أعمدة كل ٢ م وقضيبان، مقطوع عند الأدراج
    const rail = []; const u = b - 0.2;
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1], dx = q.x + q.nx * u - (p.x + p.nx * u), dz = q.z + q.nz * u - (p.z + p.nz * u), dy = q.y - p.y, L = Math.hypot(dx, dz);
      if (L < 0.05 || atStair((p.z + q.z) / 2, 0.2)) continue;
      const cx = p.x + p.nx * u + dx / 2, cz = p.z + p.nz * u + dz / 2, cy = (p.y + q.y) / 2 + D, yaw = Math.atan2(dx, dz), pitch = -Math.atan2(dy, L);
      for (const [h, t] of [[1.02, 0.08], [0.55, 0.04]]) rail.push(new THREE.BoxGeometry(t, t, L + 0.02).rotateX(pitch).rotateY(yaw).translate(cx, cy + h, cz));
      rail.push(new THREE.BoxGeometry(0.07, 1.05, 0.07).rotateY(yaw).translate(p.x + p.nx * u, p.y + D + 0.52, p.z + p.nz * u));
      const r = pts[i + 2]; // آخر قطعة قبل فتحة الدرج: عمود يسند طرفها
      if (r && atStair((q.z + r.z) / 2, 0.2)) rail.push(new THREE.BoxGeometry(0.07, 1.05, 0.07).rotateY(yaw).translate(q.x + q.nx * u, q.y + D + 0.52, q.z + q.nz * u));
      for (let k = 0; k < L; k += 0.7) colliders.push({ x: p.x + p.nx * u + dx * k / L, z: p.z + p.nz * u + dz * k / L, r: 0.12 });
    }
    if (rail.length) { const m = new THREE.Mesh(mergeGeometries(rail), railMat); m.castShadow = true; m.matrixAutoUpdate = false; group.add(m); }
  }
  // الأدراج: ثماني درجات من الممشى إلى الرمل
  const steps = [];
  for (const z of STAIRS) {
    const c = cornicheAt(line, z); if (!c) continue;
    const yaw = Math.atan2(c.nx, c.nz), run = STAIR_RUN / 8, drop = STAIR_DROP / 8;
    for (let k = 0; k < 8; k++) {
      const top = c.y + DECK_Y - (k + 1) * drop, p = offsetPoint(c, b + run * (k + 0.5));
      const g = new THREE.BoxGeometry(GAP * 2, 1.2, run + 0.02).rotateY(yaw).translate(p.x, top - 0.6, p.z); g.deleteAttribute('uv'); steps.push(g);
    }
  }
  // ثلاثة أعمدة قصيرة عند رأس كل درج: تمر بينها المشاة ولا تعبرها سيارة
  const posts = [];
  for (const z of STAIRS) {
    for (const d of [-1.35, 0, 1.35]) {
      const c = cornicheAt(line, z + d); if (!c) continue;
      const p = offsetPoint(c, b - 0.2), y = c.y + DECK_Y;
      posts.push(new THREE.CylinderGeometry(0.09, 0.11, 0.9, 10).translate(p.x, y + 0.45, p.z), new THREE.SphereGeometry(0.11, 10, 6).translate(p.x, y + 0.92, p.z));
      colliders.push({ x: p.x, z: p.z, r: 0.12 });
    }
  }
  // جداران جانبيان لكل درج: كان من يلامسه من الرمل يُقذف إلى أعلى
  const cheeks = [];
  for (const z of STAIRS) {
    for (const d of [-GAP - 0.12, GAP + 0.12]) {
      const c = cornicheAt(line, z + d); if (!c) continue;
      const slant = Math.hypot(STAIR_RUN, STAIR_DROP), top = c.y + DECK_Y, m = offsetPoint(c, b + STAIR_RUN / 2);
      const g = new THREE.BoxGeometry(0.24, 0.75, slant).rotateX(Math.atan2(STAIR_DROP, STAIR_RUN)).rotateY(Math.atan2(c.nx, c.nz)).translate(m.x, top - STAIR_DROP / 2 - 0.1, m.z);
      g.deleteAttribute('uv'); cheeks.push(g);
      for (let u = b + 0.1; u <= b + STAIR_RUN; u += 0.4) { const p = offsetPoint(c, u); colliders.push({ x: p.x, z: p.z, r: 0.14, y1: top + 0.3 }); }
    }
  }
  // طرفا الممشى: درابزين وجدار يغلقان الحافة المرتفعة فوق الرمل
  const caps = [], capRail = [];
  for (const end of [line.pts[0], line.pts[line.pts.length - 1]]) {
    const yaw = Math.atan2(end.nx, end.nz), top = end.y + DECK_Y, w = b - a, m = offsetPoint(end, a + w / 2);
    const wallG = new THREE.BoxGeometry(0.3, 2.6, w).rotateY(yaw).translate(m.x, top - 1.32, m.z); wallG.deleteAttribute('uv'); caps.push(wallG);
    for (const [h, t] of [[1.02, 0.08], [0.55, 0.04]]) { const mm = offsetPoint(end, (a + 0.4 + b - 0.2) / 2); capRail.push(new THREE.BoxGeometry(t, t, b - 0.6 - a).rotateY(yaw).translate(mm.x, top + h, mm.z)); }
    for (let u = a + 0.4; u <= b - 0.2; u += 0.65) {
      const p = offsetPoint(end, u);
      capRail.push(new THREE.BoxGeometry(0.07, 1.05, 0.07).rotateY(yaw).translate(p.x, top + 0.52, p.z));
      colliders.push({ x: p.x, z: p.z, r: 0.34 });
    }
  }
  for (const [list, mat] of [[cheeks, border], [caps, wall], [capRail, railMat]]) if (list.length) { const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m); }
  if (posts.length) { const m = new THREE.Mesh(mergeGeometries(posts), railMat); m.castShadow = true; m.matrixAutoUpdate = false; group.add(m); }
  if (steps.length) { const m = new THREE.Mesh(mergeGeometries(steps), border); m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m); }
  return { group, colliders };
}
