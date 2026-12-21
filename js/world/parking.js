// مواقف السيارات أمام المباني. نوعان حسب المساحة الفعلية:
//  • ساحة أمامية: ارتداد المبنى ٦٫٤ م فأكثر بعد الرصيف، فتُرسم أرضية أسفلت ومواقف متعامدة (ومع ١١ م فأكثر ممر ومدخل).
//  • مواقف موازية على حافة الرصيف: حيث الارتداد ضيّق، بين أعمدة الإنارة والنخيل، ويبقى ممر للمشاة.
// التخطيط يجري مع توليد المدينة، والرسم هنا، والسيارات تُنشأ حول اللاعب فقط (ParkingLife) حفاظًا على الأداء.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY_H, CURB_H, SIDEWALK } from './worldgen.js';

const SW = 2.7, SD = 5.0;       // عرض الموقف المتعامد وعمقه
const AISLE = 6.0;              // ممر المناورة
const PL = 6.2, PD = 2.25;      // طول الموقف الموازي وعمقه
const CORNER = 11;              // لا مواقف قرب الزوايا (خط الوقوف وممر المشاة وأعمدة الإشارات)

const hit = (a, b) => a.x0 < b.x1 - 0.01 && a.x1 > b.x0 + 0.01 && a.z0 < b.z1 - 0.01 && a.z1 > b.z0 + 0.01;
const inRect = (r, p, m = 0) => p.x > r.x0 - m && p.x < r.x1 + m && p.z > r.z0 - m && p.z < r.z1 + m;

// إطار الجهة: a على امتداد الشارع، d عمقًا من حافة الأرض نحو المبنى. الجهات: 0=غرب 1=شرق 2=شمال 3=جنوب
function frame(side, edge) {
  const along = side < 2 ? 'z' : 'x', s = side % 2 ? -1 : 1;
  const P = (a, d) => (side < 2 ? { x: edge + s * d, z: a } : { x: a, z: edge + s * d });
  const rect = (a0, a1, d0, d1) => { const p = P(a0, d0), q = P(a1, d1); return { x0: Math.min(p.x, q.x), x1: Math.max(p.x, q.x), z0: Math.min(p.z, q.z), z1: Math.max(p.z, q.z) }; };
  const nose = [Math.PI / 2, -Math.PI / 2, 0, Math.PI][side];   // مقدمة السيارة نحو المبنى
  const flow = [Math.PI, 0, Math.PI / 2, -Math.PI / 2][side];   // موازية لاتجاه السير (على يمين السائق)
  return { P, rect, nose, flow, along };
}

export function planParking({ blocks, buildings, props }) {
  const out = { bays: [], aprons: [], lines: [], stops: [], curbs: [], signs: [], sides: new Set() };
  const taken = [];
  const solid = buildings.map(b => b.tiers[0]);
  const clearOfWalls = r => !solid.some(t => hit(r, t));
  const posts = [...props.lamps, ...props.palms];

  // ---- الساحات الأمامية
  const forecourt = (side, edge, a0, a1, gap) => {
    const F = frame(side, edge), aisle = gap >= AISLE + SD + 1.4, d0 = aisle ? AISLE : 0.15, d1 = d0 + SD;
    if (gap < d1 + 1.2) return false;
    const n = Math.floor((a1 - a0) / SW); if (n < 3) return false;
    const start = (a0 + a1) / 2 - n * SW / 2;
    const ok = [];
    for (let k = 0; k < n; k++) { const r = F.rect(start + k * SW, start + (k + 1) * SW, 0, d1); const behind = !aisle && posts.some(q => inRect(F.rect(start + k * SW + 0.25, start + (k + 1) * SW - 0.25, -SIDEWALK, 0), q, 0)); ok.push(clearOfWalls(r) && !behind && !taken.some(t => hit(t, r))); } // لا موقف خلفه عمود يمنع خروجه
    let made = false;
    for (let k = 0; k < n;) {
      if (!ok[k]) { k++; continue; }
      let e = k; while (e < n && ok[e]) e++;
      if (e - k >= 3) {
        const A = start + k * SW, B = start + e * SW, apron = F.rect(A - 0.3, B + 0.3, 0, d1);
        taken.push(apron); out.aprons.push(apron); made = true;
        for (let i = 0; i <= e - k; i++) out.lines.push(F.rect(A + i * SW - 0.06, A + i * SW + 0.06, d0, d1));
        out.lines.push(F.rect(A, B, d1 - 0.12, d1));
        for (let i = 0; i < e - k; i++) {
          const c = A + (i + 0.5) * SW, p = F.P(c, d0 + SD / 2 - 0.05);
          out.bays.push({ x: p.x, z: p.z, rot: F.nose, lot: true });
          out.stops.push(F.rect(c - 0.8, c + 0.8, d1 - 0.62, d1 - 0.44));
        }
        // مدخل عبر الرصيف لساحة ذات ممر، في فرجة خالية من الأعمدة والنخيل
        if (aisle) {
          // مدخل بعرض ٦ م، وإن ضاقت الفرجة بين الأعمدة فبعرض ٤ م حتى لا تبقى ساحة بلا مدخل
          let free, half;
          for (half of [3, 2]) {
            for (let a = A + half; a <= B - half; a += 0.5) if (!posts.some(q => inRect(F.rect(a - half, a + half, -SIDEWALK, 0), q, 0.4))) { free = a; break; }
            if (free !== undefined) break;
          }
          if (free !== undefined) { out.aprons.push(F.rect(free - half, free + half, -SIDEWALK + 0.25, 0)); const s = F.P(free + half + 0.5, -0.9); out.signs.push({ x: s.x, z: s.z, rot: F.flow }); }
          else out.noEntry = (out.noEntry || 0) + 1;
        } else {
          // مواقف على الرصيف مباشرة: لا بد من منحدر يعبر الرصيف أمامها، وإلا حجزتها السيارات الموازية
          out.aprons.push(F.rect(A - 0.3, B + 0.3, -SIDEWALK + 0.25, 0));
          const s = F.P(A - 0.75, 0.5); out.signs.push({ x: s.x, z: s.z, rot: F.flow });
        }
      }
      k = e;
    }
    return made;
  };

  for (const b of buildings) {
    if (!b.lot) continue;
    const t = b.tiers[0], L = b.lot;
    const sides = [[0, L.x0, L.z0, L.z1, t.x0 - L.x0], [1, L.x1, L.z0, L.z1, L.x1 - t.x1], [2, L.z0, L.x0, L.x1, t.z0 - L.z0], [3, L.z1, L.x0, L.x1, L.z1 - t.z1]];
    for (const [side, edge, a0, a1, gap] of sides) {
      if (L.inner[side] || gap < 6.4) continue;
      if (forecourt(side, edge, a0 + 4, a1 - 4, gap)) out.sides.add(b.seed + ':' + side);
    }
  }
  for (const bl of blocks) { // المساجد: مواقف من ثلاث جهات (الجنوبية فيها صف النخيل)
    if (bl.kind !== 'mosque') continue;
    const x0 = bl.x0 + SIDEWALK, x1 = bl.x1 - SIDEWALK, z0 = bl.z0 + SIDEWALK, z1 = bl.z1 - SIDEWALK;
    forecourt(0, x0, z0 + 14, z1 - 14, 25); forecourt(1, x1, z0 + 14, z1 - 14, 25); forecourt(2, z0, x0 + 14, x1 - 14, 25);
  }

  // ---- مواقف موازية على حافة الرصيف
  for (const bl of blocks) {
    if (!['downtown', 'midtown', 'residential', 'hotel'].includes(bl.kind)) continue;
    const mine = buildings.filter(b => b.lot && b.lot.x0 > bl.x0 && b.lot.x1 < bl.x1 && b.lot.z0 > bl.z0 && b.lot.z1 < bl.z1);
    const sides = [[0, bl.x0, bl.z0, bl.z1], [1, bl.x1, bl.z0, bl.z1], [2, bl.z0, bl.x0, bl.x1], [3, bl.z1, bl.x0, bl.x1]];
    for (const [side, edge, a0, a1] of sides) {
      const F = frame(side, edge);
      const entries = out.aprons.filter(r => hit(r, F.rect(a0, a1, 0.3, SIDEWALK - 0.3)));
      let run = [];
      const flush = () => {
        if (run.length) {
          const A = run[0], B = run[run.length - 1] + PL;
          out.aprons.push(F.rect(A - 0.15, B + 0.15, 0.24, PD));
          out.curbs.push(F.rect(A - 0.27, B + 0.27, PD, PD + 0.14), F.rect(A - 0.27, A - 0.15, 0.24, PD), F.rect(B + 0.15, B + 0.27, 0.24, PD));
          for (let i = 0; i <= run.length; i++) out.lines.push(F.rect(A + i * PL - 0.05, A + i * PL + 0.05, 0.35, PD - 0.1));
          for (const a of run) { const p = F.P(a + PL / 2, 1.17); out.bays.push({ x: p.x, z: p.z, rot: F.flow }); }
        }
        run = [];
      };
      for (let a = a0 + CORNER; a + PL <= a1 - CORNER;) {
        // لا بد من مبنى خلف هذا الموضع بينه وبين الرصيف متران على الأقل
        const room = mine.some(b => {
          const t = b.tiers[0], lo = F.along === 'z' ? t.z0 : t.x0, hi = F.along === 'z' ? t.z1 : t.x1;
          const gap = [t.x0 - bl.x0, bl.x1 - t.x1, t.z0 - bl.z0, bl.z1 - t.z1][side];
          return a + PL > lo && a < hi && gap >= SIDEWALK + 1.9 && gap < SIDEWALK + 20;
        });
        const blocked = posts.some(q => inRect(F.rect(a - 1.9, a + PL + 1.9, 0, PD + 0.2), q, 0.35)) || entries.some(e => hit(e, F.rect(a - 0.5, a + PL + 0.5, 0, SIDEWALK))); // فسحة أمام العمود وخلفه ليخرج السائق
        if (room && !blocked) { run.push(a); a += PL; } else { flush(); a += 0.8; }
      }
      flush();
    }
  }

  // النخيل داخل أرضيات المواقف يُزال (أعمدة الإنارة خارجها أصلًا)
  const kept = props.palms.filter(p => !out.aprons.some(r => inRect(r, p, 0.4)));
  props.palms.length = 0; props.palms.push(...kept);
  return out;
}

// ---------------------------------------------------------------- الرسم: مقسّم إلى خلايا ليُحجب ما خلف الكاميرا
export function buildParking(plan, asphalt) {
  const g = new THREE.Group(), y = CITY_H + CURB_H, CELL = 260;
  if (!plan || !plan.bays.length) return g;
  const flat = (r, yy) => { const q = new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0).rotateX(-Math.PI / 2).translate((r.x0 + r.x1) / 2, yy, (r.z0 + r.z1) / 2); q.deleteAttribute('uv'); return q; };
  const block = (r, h) => { const q = new THREE.BoxGeometry(r.x1 - r.x0, h, r.z1 - r.z0).translate((r.x0 + r.x1) / 2, y + h / 2, (r.z0 + r.z1) / 2); q.deleteAttribute('uv'); return q; };
  const cells = list => { const m = new Map(); for (const r of list) { const k = Math.floor((r.x0 ?? r.x) / CELL) + ',' + Math.floor((r.z0 ?? r.z) / CELL); (m.get(k) || m.set(k, []).get(k)).push(r); } return [...m.values()]; };
  const surf = asphalt.clone(); surf.onBeforeCompile = asphalt.onBeforeCompile; surf.customProgramCacheKey = asphalt.customProgramCacheKey;
  surf.polygonOffset = true; surf.polygonOffsetFactor = -1; surf.polygonOffsetUnits = -2;
  const paint = new THREE.MeshStandardMaterial({ color: 0xe8e6df, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -4 });
  const stone = new THREE.MeshStandardMaterial({ color: 0xbdb9ae, roughness: 0.9 });
  const add = (list, mat, make) => {
    for (const part of cells(list)) {
      const m = new THREE.Mesh(mergeGeometries(part.map(make)), mat); m.receiveShadow = true; m.matrixAutoUpdate = false;
      g.add(m);
    }
  };
  add(plan.aprons, surf, r => flat(r, y + 0.012));
  add(plan.lines, paint, r => flat(r, y + 0.022));
  add(plan.curbs, stone, r => block(r, 0.07));
  add(plan.stops, stone, r => block(r, 0.1));
  // لوحة «P» عند كل ساحة
  if (plan.signs.length) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const x = cv.getContext('2d'); x.fillStyle = '#1457b8'; x.fillRect(0, 0, 64, 64); x.strokeStyle = '#fff'; x.lineWidth = 4; x.strokeRect(5, 5, 54, 54);
    x.fillStyle = '#fff'; x.font = 'bold 44px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('P', 32, 35);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 });
    const pole = new THREE.CylinderGeometry(0.045, 0.045, 2.2, 8).translate(0, 1.1, 0);
    const plate = mergeGeometries([new THREE.PlaneGeometry(0.55, 0.55).translate(0, 2.4, 0.03), new THREE.PlaneGeometry(0.55, 0.55).rotateY(Math.PI).translate(0, 2.4, -0.03)]);
    const metal = new THREE.MeshStandardMaterial({ color: 0x8d9297, metalness: 0.6, roughness: 0.45 });
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
    for (const part of cells(plan.signs)) for (const [geo, mat] of [[pole, metal], [plate, face]]) {
      const im = new THREE.InstancedMesh(geo, mat, part.length);
      part.forEach((s, i) => im.setMatrixAt(i, m4.compose(v.set(s.x, y, s.z), q.setFromAxisAngle(up, s.rot), one)));
      im.computeBoundingSphere(); g.add(im);
    }
  }
  return g;
}

// ---------------------------------------------------------------- السيارات الواقفة: تُنشأ قرب اللاعب وتُزال بعيدًا عنه
const TYPES = ['shas', 'shas', 'patrol', 'vtc'];

export class ParkingLife {
  constructor(plan, cars, { mobile = false, quality = 2 } = {}) {
    this.cars = cars; this.t = 0;
    // كل سيارة نحو ١١ ألف مثلث: العدد حسب الجودة، وأقل على الهاتف
    this.near = mobile ? 85 : 120; this.far = this.near + 45; this.max = Math.round([16, 26, 40, 56][quality] * (mobile ? 0.6 : 1));
    this.C = 60; this.grid = new Map();
    plan.bays.forEach((b, i) => {
      const h = Math.imul(i + 7, 2654435761) >>> 0;
      if (h % 100 >= (b.lot ? 48 : 34)) return; // لا تمتلئ المواقف كلها
      const spot = { ...b, type: TYPES[(h >>> 8) % TYPES.length], car: null };
      const k = Math.floor(b.x / this.C) + ',' + Math.floor(b.z / this.C);
      (this.grid.get(k) || this.grid.set(k, []).get(k)).push(spot);
    });
    this.live = new Set();
  }
  // focus: موضع اللاعب. first: عند البدء تُملأ حتى القريبة (لا أحد يراها بعد)
  update(dt, focus, first = false) {
    // بعد الانتقال السريع تُملأ المواقف القريبة فورًا كما عند البدء
    if (this.last && Math.hypot(focus.x - this.last.x, focus.z - this.last.z) > 80) first = true;
    this.last = { x: focus.x, z: focus.z };
    this.t -= dt; if (this.t > 0 && !first) return; this.t = 0.6;
    const list = this.cars.cars;
    for (const s of this.live) {
      const c = s.car, gone = !list.includes(c);
      // سيارة لم يلمسها أحد وصارت بعيدة: تُزال. أما المأخوذة أو المصدومة فتبقى حتى يزيلها نظام المرور
      if (!gone && c.mode === 'parked' && Math.hypot(s.x - focus.x, s.z - focus.z) > this.far) { this.cars.removeCar(c); s.car = null; this.live.delete(s); }
      else if (gone) { s.car = null; this.live.delete(s); }
    }
    const n = Math.ceil(this.near / this.C), ci = Math.floor(focus.x / this.C), cj = Math.floor(focus.z / this.C), want = [];
    for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++) for (const s of this.grid.get(i + ',' + j) || []) {
      if (s.car) continue;
      const d = Math.hypot(s.x - focus.x, s.z - focus.z);
      if (d < this.near && (first || d > 55)) want.push([d, s]); // لا تظهر سيارة فجأة أمام اللاعب
    }
    want.sort((a, b) => a[0] - b[0]);
    let added = 0;
    for (const [, s] of want) {
      if (this.live.size >= this.max || !first && added >= 6) break;
      if (list.some(c => Math.abs(c.pos.x - s.x) < 5 && Math.abs(c.pos.z - s.z) < 5 && Math.hypot(c.pos.x - s.x, c.pos.z - s.z) < 4.6)) continue;
      s.car = this.cars.addParked(s.x, s.z, s.rot, s.type); this.live.add(s); added++;
    }
  }
}
