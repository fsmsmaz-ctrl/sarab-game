// قرية وادي فدى: بيوت طينية متلاصقة على مدرّجات الجبل جنوب مجرى الوادي، يتقدمها شريط بساتين نخيل، وفيها مسجد صغير وبرجان
// للمراقبة. تُبنى بعد حفر الوادي (worldgen.carveWadi) وقبل بناء مجسّم التضاريس، فتُرسم وتُصطدم كبقية مباني المدينة.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, lerp } from '../util/noise.js';
import { WADI, wadiZ, wadiBedN } from './worldgen.js';

const CLAY = [[1.0, 0.8, 0.58], [0.95, 0.74, 0.52], [1.0, 0.86, 0.66], [0.88, 0.7, 0.5], [0.96, 0.84, 0.7]];
const GLASS = [[0.12, 0.1, 0.09], [0.16, 0.13, 0.1]];

export function planWadi(world, heightAt, city) {
  const net = world.net, W = WADI, R = mulberry32(7741);
  if (!net.wadiY || net.wadiY.length < 4) return { sites: [], towers: [], x: 0, z: 0 };
  const pick = a => a[Math.floor(R() * a.length)];
  const rowS = k => W.terrace0 + W.step * k + 3;                       // بداية أرض الصف المستوية (s)
  const footprints = [];
  const place = (x0, x1, s0, s1, floors, opt = {}) => {
    const zc = wadiZ((x0 + x1) / 2), z0 = zc + s0, z1 = zc + s1;
    const base = Math.min(heightAt(x0, z0), heightAt(x1, z0), heightAt(x0, z1), heightAt(x1, z1), heightAt((x0 + x1) / 2, (z0 + z1) / 2)) - 0.05;
    const h = floors * 3.1 + 0.5;
    const b = { tiers: [{ x0, z0, x1, z1, h0: 0, h1: h }], height: h, base, style: 3, cellW: 3.2 + R() * 0.8, floorH: 3.1, wall: 1, tint: opt.tint || pick(CLAY), glass: pick(GLASS), parapet: true, seed: R() * 1000 };
    // غرفة صغيرة على السطح (مجلس/مخزن) كما في البيوت التقليدية، فتتنوع الواجهة وتتكسر الصناديق المتماثلة
    if (!opt.extra && R() < 0.4) { const rw = (x1 - x0) * (0.3 + R() * 0.25), rd = (z1 - z0) * (0.35 + R() * 0.2), rx = x0 + R() * ((x1 - x0) - rw), rz = z0 + R() * ((z1 - z0) - rd); b.tiers.push({ x0: rx, z0: rz, x1: rx + rw, z1: rz + rd, h0: h, h1: h + 2.9 }); b.height = h + 2.9; }
    if (opt.extra) opt.extra(b, base);
    city.buildings.push(b);
    city.colliders.push({ x0, z0, x1, z1, y1: base + h + 0.2 });
    footprints.push({ x0, x1, z0, z1 });
    if (!opt.noDish && R() < 0.35) city.props.dishes.push({ x: lerp(x0 + 1, x1 - 1, R()), z: lerp(z0 + 1, z1 - 1, R()), y: base + h, rot: R() * 6.28 });
    return b;
  };
  const x0 = W.x0 + 30, x1 = W.x1 - 40;
  const towers = [];
  // المسجد في الصف الأول عند الوسط، وبرج مراقبة في الغرب على الصف الثالث وآخر في الشرق على الثاني
  const mx = 300;
  for (let k = 0; k < 3; k++) {
    const sk = rowS(k);
    for (let x = x0 + R() * 4; x < x1; ) {
      const w = 6.5 + R() * 6, d = 8 + R() * 9, fl = k === 0 ? 1 + (R() < 0.45 ? 1 : 0) : k === 1 ? 1 + (R() < 0.6 ? 1 : 0) + (R() < 0.15 ? 1 : 0) : 2 + (R() < 0.5 ? 1 : 0);
      if (k === 0 && x + w > mx - 12 && x < mx + 12) { x = mx + 12; continue; }
      if (k === 1 && x + w > 440 && x < 466) { x = 466; continue; }
      if (k === 2 && x + w > 190 && x < 214) { x = 214; continue; }
      if (k === 2 && x + w > 316 && x < 352) { x = 352; continue; }   // موضع الحصن
      place(x, x + w, sk + 1 + R() * 3, sk + 1 + R() * 3 + d, fl);
      x += w + 2.2 + R() * 1.6 + (R() < 0.18 ? 5 : 0);   // أزقة ضيقة وبينها أزقة أعرض عرضية
    }
  }
  // المسجد (قبة صغيرة ومئذنة) في ساحة بين بيوت الصف الأول
  {
    const s = 16, sk = rowS(0) + 2, x = mx - s / 2, z = wadiZ(mx) + sk, base = Math.min(heightAt(x, z), heightAt(x + s, z), heightAt(x, z + s), heightAt(x + s, z + s)) - 0.05;
    const cx = x + s / 2, cz = z + s / 2;
    city.buildings.push({ tiers: [{ x0: x, z0: z, x1: x + s, z1: z + s, h0: 0, h1: 7 }], height: 7, base, style: 3, cellW: 4, floorH: 3.5, wall: 0, tint: [0.9, 0.84, 0.72], glass: [0.15, 0.13, 0.1],
      dome: { x: cx, z: cz, r: 5.2, y: 7, base }, minaret: { x: x + s + 2.6, z: z + 2.6, h: 17, base }, seed: R() * 1000 });
    city.colliders.push({ x0: x, z0: z, x1: x + s, z1: z + s, y1: base + 12 });
    city.colliders.push({ x0: x + s + 1, z0: z + 1, x1: x + s + 4.2, z1: z + 4.2, y1: base + 20 });
  }
  // برجا المراقبة: جسم مربع من طابقين ثم طابق أصغر بسور
  const tower = (cx, k) => {
    const s = 8.5, s0 = rowS(k) + 3, z = wadiZ(cx) + s0, x = cx - s / 2;
    place(x, x + s, s0, s0 + s, 4, { noDish: true, tint: [0.7, 0.57, 0.4], extra: (b, base) => {
      b.tiers.push({ x0: x + 1.4, z0: z + 1.4, x1: x + s - 1.4, z1: z + s - 1.4, h0: b.height, h1: b.height + 3.4 }); b.height += 3.4;
    } });
    towers.push({ x: cx, z: z + s / 2 });
  };
  tower(202, 2); tower(453, 1);
  // الحصن: كتلة مستطيلة بأربعة أبراج في الزوايا على المدرّج الأعلى يطل على الوادي كله
  {
    const fw = 24, fd = 17, fx = 334 - fw / 2, fz = wadiZ(334) + rowS(2) + 3, sx = 5.6;
    const base = Math.min(heightAt(fx, fz), heightAt(fx + fw, fz), heightAt(fx, fz + fd), heightAt(fx + fw, fz + fd)) - 0.05;
    const tiers = [{ x0: fx, z0: fz, x1: fx + fw, z1: fz + fd, h0: 0, h1: 8 }];
    for (const [cx, cz] of [[fx - 1.2, fz - 1.2], [fx + fw - sx + 1.2, fz - 1.2], [fx - 1.2, fz + fd - sx + 1.2], [fx + fw - sx + 1.2, fz + fd - sx + 1.2]]) {
      tiers.push({ x0: cx, z0: cz, x1: cx + sx, z1: cz + sx, h0: 0, h1: 12 });
      city.colliders.push({ x0: cx, z0: cz, x1: cx + sx, z1: cz + sx, y1: base + 12.5 });
    }
    city.buildings.push({ tiers, height: 12, base, style: 3, cellW: 5, floorH: 4, wall: 1, tint: [1.0, 0.88, 0.7], glass: [0.1, 0.09, 0.08], parapet: true, seed: R() * 1000 });
    city.colliders.push({ x0: fx, z0: fz, x1: fx + fw, z1: fz + fd, y1: base + 8.5 });
    towers.push({ x: 334, z: fz + fd / 2 });
  }
  // صخور وجلاميد في قاع الوادي
  const rocks = [];
  for (let k = 0; k < 230; k++) { const x = W.x0 + 4 + R() * (W.x1 - W.x0 - 10), s = wadiBedN(x) + 3 + R() * (W.bed[1] - wadiBedN(x) - 8), z = wadiZ(x) + s; rocks.push({ x, z, y: heightAt(x, z), sc: 0.45 + Math.pow(R(), 2.2) * 1.9, rot: R() * 6.28, sq: 0.55 + R() * 0.4 }); }
  // قناة فلج (جدول ريّ) تجري بين المجرى والبساتين، وحافتاها من الحجر
  const falaj = []; for (let x = W.x0 + 8; x <= W.x1 - 20; x += 4) falaj.push({ x, z: wadiZ(x) + W.garden[0] + 3 + Math.sin(x * 0.045) * 0.8 });
  // بساتين النخيل بين الطريق والقرية: صفّان متناوبان على شريط البساتين، ونخلات متفرقة على حافة المجرى
  const palm = (x, z, s) => city.props.palms.push({ x, z, s, y: heightAt(x, z) });
  for (let row = 0; row < 3; row++) {
    const s = W.garden[0] + 6 + row * 10;
    for (let x = W.x0 + 6; x < W.x1 - 6; x += 6 + R() * 2.5) { if (R() < 0.18) continue; palm(x + (row & 1) * 3, wadiZ(x) + s + (R() - 0.5) * 2.5, 0.85 + R() * 0.4); }
  }
  for (let x = x0; x < x1; x += 40 + R() * 40) palm(x, wadiZ(x) + rowS(0) - 5 + R() * 3, 0.8 + R() * 0.3);
  return { sites: [], towers, x: 310, z: wadiZ(310) + 100, rocks, falaj, heightAt };
}

// مجسّمات الوادي: جلاميد القاع وقناة الفلج بمائها وحافتيها
export function buildWadiMeshes(plan) {
  const g = new THREE.Group();
  if (!plan.rocks || !plan.rocks.length) return g;
  const rockGeo = new THREE.IcosahedronGeometry(1, 1), pa = rockGeo.attributes.position;
  for (let i = 0; i < pa.count; i++) { const k = 1 + 0.22 * Math.sin(pa.getX(i) * 5.1 + pa.getY(i) * 3.7) * Math.cos(pa.getZ(i) * 4.3); pa.setXYZ(i, pa.getX(i) * k, pa.getY(i) * k, pa.getZ(i) * k); }
  rockGeo.computeVertexNormals();
  const rm = new THREE.MeshStandardMaterial({ color: 0x8b8173, roughness: 0.95, flatShading: true });
  const im = new THREE.InstancedMesh(rockGeo, rm, plan.rocks.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3();
  plan.rocks.forEach((r, i) => { Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r.rot); S.set(r.sc, r.sc * r.sq, r.sc * (0.8 + 0.3 * r.sq)); P.set(r.x, r.y + r.sc * r.sq * 0.35, r.z); im.setMatrixAt(i, M.compose(P, Q, S)); });
  im.castShadow = true; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true; g.add(im);
  // شريط يتبع الأرض: عرضه w، ارتفاعه y فوق السطح
  const ribbon = (pts, w, dy) => {
    const pos = [], idx = [];
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l * w / 2, nz = dx / l * w / 2;
      pos.push(p.x + nx, plan.heightAt(p.x + nx, p.z + nz) + dy, p.z + nz, p.x - nx, plan.heightAt(p.x - nx, p.z - nz) + dy, p.z - nz);
      if (i) { const o = i * 2; idx.push(o - 2, o - 1, o, o - 1, o + 1, o); }
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals(); return geo;
  };
  const side = s => plan.falaj.map((p, i, a) => { const q = a[Math.min(a.length - 1, i + 1)], r = a[Math.max(0, i - 1)], dx = q.x - r.x, dz = q.z - r.z, l = Math.hypot(dx, dz) || 1; return { x: p.x - dz / l * s, z: p.z + dx / l * s }; });
  const rims = mergeGeometries([ribbon(side(0.72), 0.34, 0.3), ribbon(side(-0.72), 0.34, 0.3)]);
  const rim = new THREE.Mesh(rims, new THREE.MeshStandardMaterial({ color: 0xb59f7c, roughness: 0.9, side: THREE.DoubleSide })); rim.receiveShadow = true; rim.matrixAutoUpdate = false;
  const water = new THREE.Mesh(ribbon(plan.falaj, 1.1, 0.14), new THREE.MeshStandardMaterial({ color: 0x4f94a3, roughness: 0.12, metalness: 0.15, side: THREE.DoubleSide })); water.matrixAutoUpdate = false;
  g.add(rim, water);
  return g;
}
