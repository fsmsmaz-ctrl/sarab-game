// الأشياء القابلة للكسر: أعمدة الإنارة والإشارات والمقاعد والأشجار الصغيرة والشجيرات وأثاث الشاطئ والأزقة.
// عند صدمة قوية تُخفى نسختها الثابتة ويحل محلها جسم صلب يسقط ويتدحرج بفيزياء حقيقية، ثم تعود لمكانها بعد ابتعادك.
import * as THREE from 'three';

// thr: سرعة الاقتراب (م/ث) اللازمة للكسر، soft: لا يعترض الطريق أصلًا، mass: كغ، grip: ما تأخذه من سرعة السيارة
export const KINDS = {
  lamp: { thr: 8, mass: 220, stub: 0.14, up: 0.9, spin: 1.3, sound: 'metal' },
  signal: { thr: 9, mass: 260, stub: 0.16, up: 0.8, spin: 1.1, sound: 'metal' },
  tree: { thr: 8, mass: 180, stub: 0.2, up: 0.8, spin: 1.0, sound: 'wood' },
  sign: { thr: 4, mass: 25, stub: 0.06, up: 2, spin: 2.4, sound: 'metal' },
  fence: { thr: 12, mass: 90, up: 1.8, spin: 2.2, sound: 'wood' },
  bench: { thr: 4, mass: 60, up: 1.8, spin: 2.2, sound: 'wood' },
  lounger: { thr: 2.5, mass: 14, up: 3, spin: 4, sound: 'light' },
  umbrella: { thr: 2, mass: 8, up: 3.5, spin: 3, sound: 'light' },
  wheelie: { thr: 2, mass: 18, soft: true, up: 3, spin: 4, sound: 'light' },
  pallet: { thr: 2, mass: 20, soft: true, up: 3, spin: 5, sound: 'wood' },
  box: { thr: 1, mass: 2, soft: true, up: 3.5, spin: 8 },
  bag: { thr: 1, mass: 3, soft: true, up: 3, spin: 5 },
  bush: { thr: 2.5, mass: 12, soft: true, up: 2.2, spin: 3 },
};

const RESTORE_AFTER = 45, RESTORE_DIST = 110, MAX_LIVE = 36;
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const _r = new THREE.Vector3(), _v = new THREE.Vector3(), _t = new THREE.Vector3(), _j = new THREE.Vector3(), _w = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export function createBreakables({ scene, statics, ground, roots }) {
  // أين تُرسم كل نسخة: فهرس لمواضع كل المجسمات المكررة (سنتيمترات)
  const index = new Map();
  const key = (x, z) => Math.round(x * 10) + ',' + Math.round(z * 10);
  for (const root of roots) root.traverse(o => {
    if (!o.isInstancedMesh) return;
    const a = o.instanceMatrix.array;
    for (let i = 0; i < o.count; i++) {
      const k = key(a[i * 16 + 12], a[i * 16 + 14]);
      let l = index.get(k); if (!l) index.set(k, l = []);
      l.push(o, i);
    }
  });
  const partsAt = (x, z) => {
    const out = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const l = index.get((Math.round(x * 10) + dx) + ',' + (Math.round(z * 10) + dz));
      if (l) for (let i = 0; i < l.length; i += 2) {
        const a = l[i].instanceMatrix.array, o = l[i + 1] * 16;
        if (Math.abs(a[o + 12] - x) < 0.06 && Math.abs(a[o + 14] - z) < 0.06) out.push({ mesh: l[i], i: l[i + 1] });
      }
    }
    return out;
  };

  const live = [], events = [];
  let clock = 0;

  // نقاط تغطي سطح الشكل الحقيقي (العمود وذراعه ورأسه، لا صندوقه الفارغ): بها يصطدم بالسيارة
  const cloud = new Map();
  function surfacePoints(kind, group, scale, centre) {
    const id = kind + ':' + scale.x.toFixed(1) + ':' + group.children.map(d => d.geometry.id).join(',');
    let pts = cloud.get(id); if (pts) return pts;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), P = new THREE.Vector3();
    for (let size = 0.3; ; size *= 1.35) {
      const vox = new Map();
      for (const d of group.children) {
        const pos = d.geometry.attributes.position, idx = d.geometry.index, n = idx ? idx.count : pos.count;
        for (let i = 0; i + 2 < n; i += 3) {
          [A, B, C].forEach((v, k) => v.fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k).applyMatrix4(d.matrix).multiply(scale));
          const m = Math.min(40, Math.max(1, Math.ceil(Math.max(A.distanceTo(B), A.distanceTo(C), B.distanceTo(C)) / size)));
          for (let a = 0; a <= m; a++) for (let b = 0; a + b <= m; b++) {
            P.copy(A).multiplyScalar(1 - (a + b) / m).addScaledVector(B, a / m).addScaledVector(C, b / m);
            // الشجرة: الجذع هو الصلب، والأوراق تمر خلالها السيارة
            if (kind === 'tree' && Math.hypot(P.x, P.z) > 0.6) continue;
            const key = Math.round(P.x / size) + ',' + Math.round(P.y / size) + ',' + Math.round(P.z / size);
            if (!vox.has(key)) vox.set(key, P.clone().sub(centre));
          }
        }
      }
      if (vox.size <= 130 || size > 1) { pts = [...vox.values()]; break; }
    }
    cloud.set(id, pts);
    return pts;
  }

  // هيكل السيارة صندوق مائل معها: أي نقطة داخله تُدفع خارجه من أقرب وجه، ويأخذ الجسم سرعة السيارة هناك
  const _cq = new THREE.Quaternion(), _l = new THREE.Vector3(), _n = new THREE.Vector3(), _cv = new THREE.Vector3();
  function hitCar(obj, car) {
    const b = obj.broken, p = b.body.position, sp = car.spec;
    const reach = b.reach + sp.L * 0.6;
    if ((p.x - car.pos.x) ** 2 + (p.z - car.pos.z) ** 2 > reach * reach || Math.abs(p.y - car.pos.y) > b.reach + 2) return;
    _cq.copy(car.quat).invert();
    const hw = sp.W / 2, y0 = 0.2, y1 = sp.H, z0 = sp.zmin, z1 = sp.zmax;
    let depth = 0, rx = 0, ry = 0, rz = 0, nx = 0, ny = 0, nz = 0, across = 0;
    for (const q of b.points) {
      _r.copy(q).applyQuaternion(b.body.quaternion);
      _l.copy(_r).add(p).sub(car.pos).applyQuaternion(_cq);
      if (Math.abs(_l.x) >= hw || _l.y <= y0 || _l.y >= y1 || _l.z <= z0 || _l.z >= z1) continue;
      const side = hw - Math.abs(_l.x), top = y1 - _l.y, front = z1 - _l.z, back = _l.z - z0;
      const d = Math.min(side, top, front, back);
      if (d <= depth) continue;
      depth = d; rx = _r.x; ry = _r.y; rz = _r.z; across = _l.x / hw;
      nx = d === side ? Math.sign(_l.x) : 0; ny = d === side ? 0 : d === top ? 1 : 0; nz = d === side || d === top ? 0 : d === front ? 1 : -1;
    }
    if (!depth) return;
    b.asleep = false; b.rest = 0;
    _n.set(nx, ny, nz).applyQuaternion(car.quat);
    p.addScaledVector(_n, Math.min(depth, 0.35));
    // المقدمة مقوّسة ومائلة: ترمي الجسم جانبًا وإلى أعلى بدل أن تدفعه أمامها مسافة طويلة
    if (nz) _n.set((across >= 0 ? 1 : -1) * (0.3 + 0.4 * Math.abs(across)), 0.3, nz).normalize().applyQuaternion(car.quat);
    const veh = car.mode === 'dyn' ? car.veh : null;
    if (veh) _cv.copy(veh.vel); else _cv.set(Math.sin(car.heading) * car.v, 0, Math.cos(car.heading) * car.v);
    _r.set(rx, ry, rz);
    _v.copy(b.ang).cross(_r).add(b.vel).sub(_cv);
    const vn = _v.dot(_n);
    if (vn >= 0) return;
    const I = Math.max(0.05, b.half.lengthSq() * 2 / 9);
    const jn = -1.15 * vn / (1 + _t.copy(_r).cross(_n).lengthSq() / I);
    _j.copy(_n).multiplyScalar(jn).addScaledVector(_v.addScaledVector(_n, -vn), -0.08); // دفع مع احتكاك خفيف على الصاج
    b.vel.add(_j); b.ang.add(_t.copy(_r).cross(_j).divideScalar(I));
    // الثقيل يأخذ من سرعة السيارة
    if (veh && b.took < 3) { const dv = Math.min(0.5, jn * obj.K.mass / veh.m * 0.3, 3 - b.took); b.took += dv; veh.vel.addScaledVector(_n.setY(0).normalize(), -dv); }
  }
  const stubMats = { metal: new THREE.MeshStandardMaterial({ color: 0x3a3d40, metalness: 0.7, roughness: 0.45 }), wood: new THREE.MeshStandardMaterial({ color: 0x6d4f32, roughness: 0.95 }) };
  const stubGeo = new THREE.CylinderGeometry(1, 1.15, 0.34, 8, 1).translate(0, 0.17, 0);

  // spec: {kind, x, z, extra?: [{mesh, i}]} ؛ items = دوائر المصادمة في العالم الثابت (إن وُجدت)
  function add(spec, items) {
    const K = KINDS[spec.kind];
    const obj = { kind: spec.kind, K, x: spec.x, z: spec.z, items, extra: spec.extra, broken: null };
    for (const it of items) {
      it.brk = obj; it.top = it.y1; if (K.soft) it.y1 = -1e9; // اللين لا يوقف أحدًا
    }
    return obj;
  }
  // جسم ليس له مصادمة بعد (شجيرة، صندوق…)
  function addSoft(kind, x, z, r) {
    statics.addCircle(x, z, r);
    return add({ kind, x, z }, [statics.items[statics.items.length - 1]]);
  }

  function smash(obj, veh) {
    if (obj.broken) return;
    const K = obj.K, parts = partsAt(obj.x, obj.z);
    if (obj.extra) parts.push(...obj.extra);
    if (!parts.length) return;
    // نسخة واحدة للعرض الساقط (المفصّلة لا الخفيفة)
    const first = parts[0];
    first.mesh.getMatrixAt(first.i, _m); _m.decompose(_p, _q, _s);
    const base = _p.clone(), quat = _q.clone(), scale = _s.clone();
    const inv = new THREE.Matrix4().compose(base, quat, scale).invert();
    const group = new THREE.Group(), saved = [], box = new THREE.Box3(), tmp = new THREE.Box3();
    for (const part of parts) {
      const { mesh, i } = part, m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); saved.push({ mesh, i, m });
      if (mesh.userData.lod?.near !== false) {
        let mat = mesh.material;
        if (mesh.instanceColor) { mat = mat.clone(); const c = new THREE.Color(); mesh.getColorAt(i, c); mat.color.multiply(c); }
        const d = new THREE.Mesh(mesh.geometry, mat); d.castShadow = true; d.receiveShadow = true;
        d.userData.ownMat = mat !== mesh.material; d.matrixAutoUpdate = false; d.matrix.copy(inv).multiply(m); group.add(d);
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        box.union(tmp.copy(mesh.geometry.boundingBox).applyMatrix4(d.matrix));
      }
      mesh.setMatrixAt(i, ZERO); mesh.instanceMatrix.needsUpdate = true;
    }
    for (const it of obj.items) it.y1 = -1e9;

    // نصف أبعاد الصندوق ومركزه (في إحداثيات العالم المقيّسة)
    const half = box.getSize(new THREE.Vector3()).multiply(scale).multiplyScalar(0.5);
    const centre = box.getCenter(new THREE.Vector3()).multiply(scale);
    // أوراق الشجر لا تلامس الأرض كصندوق مصمت: نضيّق نقاط التلامس
    if (obj.kind === 'tree') { half.x *= 0.45; half.z *= 0.45; }
    half.x = Math.max(half.x, 0.08); half.y = Math.max(half.y, 0.08); half.z = Math.max(half.z, 0.08);
    const body = new THREE.Group(); body.position.copy(centre).applyQuaternion(quat).add(base); body.quaternion.copy(quat);
    group.position.copy(centre).negate(); group.scale.copy(scale); body.add(group); scene.add(body);

    // السرعة من السيارة: إلى الأمام وقليلًا إلى الأعلى، ودوران يرمي أعلى الجسم بعيدًا عنها
    const vx = veh.vel.x, vz = veh.vel.z, sp = Math.hypot(vx, vz) || 1, dx = vx / sp, dz = vz / sp;
    const side = (obj.x - veh.pos.x) * -dz + (obj.z - veh.pos.z) * dx; // أصابته بالطرف: ينحرف إلى ذلك الجانب
    const give = K.mass > 100 ? 0.28 : K.mass > 40 ? 0.45 : 0.75; // الثقيل يميل ويسقط قرب قاعدته، والخفيف يتطاير
    const tall = Math.max(1, half.y);
    const vel = new THREE.Vector3(vx * give - dz * side * 0.8, K.up + sp * 0.07, vz * give + dx * side * 0.8);
    const w = K.spin * Math.min(1.6, sp / 12);
    const ang = new THREE.Vector3(dz * w * (K.mass > 100 ? 2.2 / Math.sqrt(tall) : 1), (Math.random() - 0.5) * w * 1.2, -dx * w * (K.mass > 100 ? 2.2 / Math.sqrt(tall) : 1));

    let stub = null;
    if (K.stub) {
      stub = new THREE.Mesh(stubGeo, stubMats[K.sound === 'wood' ? 'wood' : 'metal']);
      const r = K.stub * (K.sound === 'wood' ? scale.x : 1);
      stub.position.set(obj.x, base.y, obj.z); stub.scale.set(r, 1, r); stub.castShadow = true; scene.add(stub);
    }
    const points = surfacePoints(obj.kind, group, scale, centre);
    const reach = points.reduce((m, q) => Math.max(m, q.length()), 0.3);
    obj.broken = { body, half, vel, ang, saved, stub, points, reach, born: clock, rest: 0, asleep: false, took: 0 };
    live.push(obj);
    // السيارة تفقد من سرعتها بقدر ثقل ما كسرته
    veh.vel.multiplyScalar(1 - Math.min(0.2, K.mass / (veh.m * 1.6)));
    if (K.sound) events.push({ type: 'break', sound: K.sound, x: obj.x, z: obj.z, speed: sp });
    if (live.length > MAX_LIVE) restore(live[0]);
  }

  function restore(obj) {
    const b = obj.broken; if (!b) return;
    for (const s of b.saved) { s.mesh.setMatrixAt(s.i, s.m); s.mesh.instanceMatrix.needsUpdate = true; }
    for (const it of obj.items) it.y1 = obj.K.soft ? -1e9 : it.top;
    b.body.traverse(o => { if (o.userData.ownMat) o.material.dispose(); });
    scene.remove(b.body); if (b.stub) scene.remove(b.stub);
    obj.broken = null;
    const i = live.indexOf(obj); if (i >= 0) live.splice(i, 1);
  }

  // خطوة جسم صلب: جاذبية ثم دفعات عند أركان صندوقه الملامسة للأرض
  function step(b, dt) {
    const body = b.body, p = body.position, h = b.half;
    b.vel.y -= 9.81 * dt;
    p.addScaledVector(b.vel, dt);
    const wl = b.ang.length();
    if (wl > 1e-4) body.quaternion.premultiply(_q.setFromAxisAngle(_w.copy(b.ang).divideScalar(wl), wl * dt)).normalize();
    // عزم القصور (متوسط لمحاور الصندوق، لكل وحدة كتلة)
    const I = Math.max(0.05, (h.x * h.x + h.y * h.y + h.z * h.z) * 2 / 9);
    let deepest = 0, touching = 0;
    const nY = h.y > 1.2 ? 4 : 1; // الأجسام الطويلة تلامس بنقاط على امتدادها
    for (let ix = -1; ix <= 1; ix += 2) for (let iz = -1; iz <= 1; iz += 2) for (let iy = 0; iy <= nY; iy++) {
      _r.set(ix * h.x, -h.y + 2 * h.y * iy / nY, iz * h.z).applyQuaternion(body.quaternion);
      const x = p.x + _r.x, y = p.y + _r.y, z = p.z + _r.z, gy = ground(x, z), depth = gy - y;
      if (depth <= 0) continue;
      deepest = Math.max(deepest, depth); touching++;
      _v.copy(b.ang).cross(_r).add(b.vel); // سرعة النقطة
      if (_v.y >= 0) continue;
      const rxn = _t.copy(_r).cross(UP).lengthSq();
      const jn = -(1.25) * _v.y / (1 + rxn / I);
      _j.set(0, jn, 0);
      const vt = Math.hypot(_v.x, _v.z);
      if (vt > 1e-3) { const jt = Math.min(vt / (1 + _r.lengthSq() / I), jn * 0.7); _j.x = -_v.x / vt * jt; _j.z = -_v.z / vt * jt; }
      b.vel.add(_j); b.ang.add(_t.copy(_r).cross(_j).divideScalar(I));
    }
    if (deepest > 0) p.y += Math.min(deepest, 0.4) * 0.8;
    if (touching) { b.ang.multiplyScalar(1 - Math.min(1, dt * 1.6)); b.vel.x *= 1 - Math.min(1, dt * 2.6); b.vel.z *= 1 - Math.min(1, dt * 2.6); }
    if (b.ang.length() > 14) b.ang.setLength(14);
    if (touching && b.vel.lengthSq() < 0.12 && b.ang.lengthSq() < 0.2) b.rest += dt; else b.rest = 0;
    if (b.rest > 0.6) b.asleep = true;
  }

  function update(dt, focus, cars = []) {
    clock += dt;
    const sub = 4, h = Math.min(dt, 1 / 20) / sub;
    for (let i = live.length - 1; i >= 0; i--) {
      const obj = live[i], b = obj.broken;
      const near = cars.filter(c => Math.abs(c.pos.x - b.body.position.x) < b.reach + 8 && Math.abs(c.pos.z - b.body.position.z) < b.reach + 8);
      for (let k = 0; k < sub; k++) {
        if (!b.asleep) step(b, h);
        for (const c of near) if (!b.asleep || c.mode === 'dyn' || c.v > 0.5) hitCar(obj, c);
      }
      if (clock - b.born > RESTORE_AFTER && Math.hypot(obj.x - focus.x, obj.z - focus.z) > RESTORE_DIST) restore(obj);
    }
  }

  return { add, addSoft, smash, update, restore, live, events };
}
