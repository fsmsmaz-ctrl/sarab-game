// حواجز الحماية: توضع حيث ينخفض التراب عن الطريق أو على خارج المنعطف الحاد، وشكلها حسب المكان:
// معدني عصري على السريع، خرساني عصري قرب المدينة، حجري قديم في الجبل وقرب قرى السهل، وخشبي قديم في الصحراء.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { STREET_HW, regionMasks } from './worldgen.js';

const SEG = 3;       // طول القطعة
const OFFSET = 1.75; // البعد عن حافة الأسفلت (خارج الكتف الحصوي)

function geometries() {
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  // المحور المحلي: z على امتداد الطريق، و x الموجب نحو الطريق
  const steel = mergeGeometries([
    box(0.09, 1.8, 0.07, 0, -0.13, -SEG / 2 + 0.1), box(0.09, 1.8, 0.07, 0, -0.13, 0), // الأعمدة تغوص كي لا تطفو على المنحدر
    box(0.04, 0.1, SEG + 0.04, 0.09, 0.72, 0), box(0.02, 0.1, SEG + 0.04, 0.065, 0.63, 0), box(0.04, 0.1, SEG + 0.04, 0.09, 0.54, 0),
  ]);
  const concrete = mergeGeometries([box(0.58, 1.1, SEG - 0.04, 0, -0.325, 0), box(0.4, 0.2, SEG - 0.04, 0, 0.32, 0), box(0.24, 0.42, SEG - 0.04, 0, 0.62, 0)]);
  const stone = (() => {
    const parts = [box(0.5, 1.6, SEG, 0, -0.35, 0)];
    for (let i = 0; i < 4; i++) parts.push(box(0.56, 0.16 + (i % 2) * 0.07, SEG / 4 - 0.06, 0, 0.52 + (i % 2) * 0.035, -SEG / 2 + SEG / 8 + i * SEG / 4));
    const g = mergeGeometries(parts.map(p => p.toNonIndexed())), p = g.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = Math.sin(x * 31 + y * 17 + z * 7.3) * 43.17;
      const j = n - Math.floor(n) - 0.5;
      if (Math.abs(Math.abs(z) - SEG / 2) > 0.02) p.setXYZ(i, x + j * 0.05, y + j * 0.04, z);
      const k = 0.82 + 0.3 * Math.abs(Math.sin(Math.floor((i / 36)) * 12.9898)) % 1;
      col.set([k, k, k], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  })();
  const wood = mergeGeometries([
    new THREE.CylinderGeometry(0.09, 0.11, 1.9, 7).translate(0, -0.175, -SEG / 2 + 0.12), new THREE.CylinderGeometry(0.085, 0.1, 1.85, 7).translate(0, -0.195, 0.05),
    box(0.07, 0.14, SEG + 0.02, 0.1, 0.66, 0), box(0.07, 0.12, SEG + 0.02, 0.1, 0.35, 0),
  ]);
  return { steel, concrete, stone, wood };
}

export function buildGuardrails({ net, heightAt, villages, statics }) {
  const nodes = net.nodes;
  // شبكة مكانية لنقاط كل الطرق: لا حاجز فوق طريق آخر ولا أمام تقاطع
  const CELL = 24, map = new Map();
  const put = (x, z, r, ei) => { const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL); let a = map.get(k); if (!a) map.set(k, a = []); a.push({ x, z, r, ei }); };
  net.edges.forEach((e, ei) => {
    for (let i = 0; i < e.pts.length - 1; i++) {
      const a = e.pts[i], b = e.pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(L / 3));
      for (let k = 0; k <= n; k++) put(a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n, e.hw + 1.2, ei);
    }
  });
  for (const n of nodes) if (n.kind === 'junction') put(n.x, n.z, 22, -1);
  const blocked = (x, z, ei) => {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of map.get((i + a) + ',' + (j + b)) || []) if (q.ei !== ei && (q.x - x) ** 2 + (q.z - z) ** 2 < q.r * q.r) return true;
    const c = net.corniche;
    if (c && x < -900) for (const p of c.pts) if (Math.abs(p.z - z) < 8 && Math.abs(p.x - x) < c.hw + c.width + 3) return true;
    return villages.paved(x, z) != null || villages.sites.some(v => Math.hypot(v.x - x, v.z - z) < 45) || heightAt(x, z) < 0.3;
  };
  const styleAt = (e, x, z) => {
    if (e.type === 'mountain') return 'stone';
    const m = regionMasks(x, z);
    if (m.desert > 0.5) return 'wood';
    if (villages.sites.some(v => Math.hypot(v.x - x, v.z - z) < 230)) return 'stone';
    if (m.mountain > 0.45) return 'stone';
    if (x > -1000 && x < 900 && z > -1150 && z < 1400) return 'concrete';
    return 'steel';
  };

  const segs = { steel: [], concrete: [], stone: [], wood: [] };
  net.edges.forEach((e, ei) => {
    if (e.type === 'street') return;
    // إعادة تقطيع الخط إلى نقاط كل ٣ أمتار
    const pts = [e.pts[0]];
    let carry = 0;
    for (let i = 0; i < e.pts.length - 1; i++) {
      const a = e.pts[i], b = e.pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
      let d = SEG - carry;
      while (d <= L) { const t = d / L; pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }); d += SEG; }
      carry = L - (d - SEG);
    }
    const n = pts.length; if (n < 8) return;
    const dir = i => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)]; const l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / l, (b.z - a.z) / l]; };
    const skipA = nodes[e.a].kind === 'grid' ? STREET_HW + 22 : 8, skipB = nodes[e.b].kind === 'grid' ? STREET_HW + 22 : 8;
    for (const side of [-1, 1]) {
      const need = new Array(n).fill(false), at = [];
      for (let i = 0; i < n; i++) {
        const p = pts[i], [dx, dz] = dir(i), rx = -dz * side, rz = dx * side;
        const x = p.x + rx * (e.hw + OFFSET), z = p.z + rz * (e.hw + OFFSET), g = heightAt(x, z);
        const ok = i * SEG > skipA && (n - 1 - i) * SEG > skipB && g < p.y + 0.55 && !blocked(x, z, ei);
        at.push({ x, y: p.y, z, g, ok });
        if (!ok) continue;
        const drop = p.y - heightAt(p.x + rx * (e.hw + 6), p.z + rz * (e.hw + 6));
        // الانحناء على ٢٤ مترًا؛ الخارج هو عكس جهة الدوران
        const [ax, az] = dir(Math.max(0, i - 4)), [bx, bz] = dir(Math.min(n - 1, i + 4));
        const turn = Math.atan2(ax * bz - az * bx, ax * bx + az * bz); // موجب: الدوران نحو اليمين (+r)
        need[i] = drop > (e.type === 'mountain' ? 1.4 : 1.0) || (Math.abs(turn) > 0.14 && Math.sign(turn) === -side);
      }
      // سد الفجوات القصيرة ثم حذف القطع القصيرة جدًا
      const full = need.slice();
      for (let i = 0; i < n; i++) if (need[i]) for (let k = -2; k <= 2; k++) if (at[i + k] && at[i + k].ok) full[i + k] = true;
      for (let i = 0; i < n;) {
        if (!full[i]) { i++; continue; }
        let j = i; while (j < n && full[j]) j++;
        if (j - i >= 6) {
          const style = styleAt(e, at[(i + j) >> 1].x, at[(i + j) >> 1].z);
          for (let k = i; k < j - 1; k++) {
            let a = at[k], b = at[k + 1];
            if (side < 0) [a, b] = [b, a]; // الطريق دائمًا على +x المحلي
            const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
            if (len < 0.5 || len > SEG * 2) continue;
            segs[style].push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, yaw: Math.atan2(dx, dz), pitch: -Math.atan2(b.y - a.y, len), s: len / SEG, a, b, first: k === i, last: k === j - 2 });
          }
        }
        i = j;
      }
    }
  });

  const G = geometries();
  const mats = {
    steel: new THREE.MeshStandardMaterial({ color: 0xaab0b6, metalness: 0.75, roughness: 0.38 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0xb9b6ae, roughness: 0.92 }),
    stone: new THREE.MeshStandardMaterial({ color: 0xa8977c, roughness: 0.96, vertexColors: true, flatShading: true }),
    wood: new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.95 }),
  };
  const meshes = [], woodBreaks = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), eu = new THREE.Euler(0, 0, 0, 'YXZ'), v = new THREE.Vector3(), sc = new THREE.Vector3();
  for (const [style, list] of Object.entries(segs)) {
    const groups = new Map();
    for (const s of list) { const k = Math.floor(s.x / 220) + ',' + Math.floor(s.z / 220); let a = groups.get(k); if (!a) groups.set(k, a = []); a.push(s); }
    for (const part of groups.values()) {
      const im = new THREE.InstancedMesh(G[style], mats[style], part.length);
      part.forEach((s, i) => { eu.set(s.pitch, s.yaw, 0); im.setMatrixAt(i, m.compose(v.set(s.x, s.y, s.z), q.setFromEuler(eu), sc.set(1, 1, s.s))); });
      im.castShadow = style === 'stone' || style === 'concrete'; im.receiveShadow = true;
      im.computeBoundingSphere();
      im.userData.maxDist = 520;
      meshes.push(im);
    }
    // المصادمة: سلسلة دوائر متلاصقة، محدودة الارتفاع كي لا تعيق طريقًا أسفلها
    for (const s of list) {
      const items = [];
      for (let k = 0; k < 4; k++) {
        const t = (k + 0.5) / 4;
        statics.addCircle(s.a.x + (s.b.x - s.a.x) * t, s.a.z + (s.b.z - s.a.z) * t, 0.32, s.y + 1.1);
        const it = statics.items[statics.items.length - 1];
        it.y0 = s.y - 1.5; items.push(it);
      }
      if (style === 'wood') woodBreaks.push({ x: s.x, z: s.z, items }); // الخشب القديم ينكسر بالصدمة القوية
    }
  }
  return { meshes, woodBreaks, segs };
}
