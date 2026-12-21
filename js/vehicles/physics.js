// Custom rigid-body vehicle physics: raycast suspension, slip-based tyres, engine + auto gearbox,
// body/ground contacts and 2D (top-down) collisions against buildings, props and other cars.
import * as THREE from 'three';

const G = 9.81;
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _n = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion();

// ---------- static collision world ----------
export class StaticWorld {
  constructor(cell = 16) { this.cell = cell; this.map = new Map(); this.items = []; this.stamp = 0; }
  key(i, j) { return i * 100003 + j; }
  addBox(x0, z0, x1, z1, y1 = 1e9, y0 = -1e9) { this._add({ type: 0, x0, z0, x1, z1, y0, y1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2 }); }
  addCircle(x, z, r, y1 = 1e9) { this._add({ type: 1, x, z, r, y1, y0: -1e9, x0: x - r, z0: z - r, x1: x + r, z1: z + r }); }
  _add(it) {
    it.id = this.items.length; it.mark = 0; this.items.push(it);
    const c = this.cell;
    for (let i = Math.floor(it.x0 / c); i <= Math.floor(it.x1 / c); i++) for (let j = Math.floor(it.z0 / c); j <= Math.floor(it.z1 / c); j++) {
      const k = this.key(i, j); let a = this.map.get(k); if (!a) this.map.set(k, a = []); a.push(it);
    }
  }
  query(x0, z0, x1, z1, out) {
    out.length = 0; const s = ++this.stamp, c = this.cell;
    for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++) for (let j = Math.floor(z0 / c); j <= Math.floor(z1 / c); j++) {
      const a = this.map.get(this.key(i, j)); if (!a) continue;
      for (const it of a) if (it.mark !== s) { it.mark = s; out.push(it); }
    }
    return out;
  }
}

// ---------- 2D collision primitives (xz plane). OBB = {cx, cz, ux, uz (forward unit), hl (half length), hw (half width)} ----------
function project(o, ax, az) { return Math.abs(o.ux * ax + o.uz * az) * o.hl + Math.abs(-o.uz * ax + o.ux * az) * o.hw; }
export function obbCorners(o, out) {
  const vx = -o.uz, vz = o.ux; let k = 0;
  for (const a of [1, -1]) for (const b of [1, -1]) { out[k++] = o.cx + o.ux * o.hl * a + vx * o.hw * b; out[k++] = o.cz + o.uz * o.hl * a + vz * o.hw * b; }
  return out;
}
const _cA = new Float32Array(8), _cB = new Float32Array(8);

function insideObb(o, x, z) { const dx = x - o.cx, dz = z - o.cz; return Math.abs(dx * o.ux + dz * o.uz) <= o.hl + 0.02 && Math.abs(-dx * o.uz + dz * o.ux) <= o.hw + 0.02; }
// average of the corners of each shape that lie inside the other one
function contactPoint(o, other, isBox, res) {
  let sx = 0, sz = 0, n = 0;
  obbCorners(o, _cA);
  for (let k = 0; k < 4; k++) { const x = _cA[k * 2], z = _cA[k * 2 + 1]; if (isBox ? (Math.abs(x - other.cx) <= other.hx + 0.02 && Math.abs(z - other.cz) <= other.hz + 0.02) : insideObb(other, x, z)) { sx += x; sz += z; n++; } }
  if (isBox) { for (const a of [1, -1]) for (const b of [1, -1]) { const x = other.cx + a * other.hx, z = other.cz + b * other.hz; if (insideObb(o, x, z)) { sx += x; sz += z; n++; } } }
  else { obbCorners(other, _cB); for (let k = 0; k < 4; k++) { const x = _cB[k * 2], z = _cB[k * 2 + 1]; if (insideObb(o, x, z)) { sx += x; sz += z; n++; } } }
  if (n) { res.px = sx / n; res.pz = sz / n; }
  else { res.px = (o.cx + other.cx) / 2; res.pz = (o.cz + other.cz) / 2; }
}

// returns {nx, nz, d, px, pz} with n pointing from B (box) to A (car), or null
export function obbVsBox(o, b, res) {
  const axes = [[1, 0], [0, 1], [o.ux, o.uz], [-o.uz, o.ux]];
  let best = 1e9, bx = 0, bz = 0;
  const dx = o.cx - b.cx, dz = o.cz - b.cz;
  for (const [ax, az] of axes) {
    const ra = project(o, ax, az), rb = Math.abs(ax) * b.hx + Math.abs(az) * b.hz;
    const dist = dx * ax + dz * az, ov = ra + rb - Math.abs(dist);
    if (ov <= 0) return null;
    if (ov < best) { best = ov; const s = dist < 0 ? -1 : 1; bx = ax * s; bz = az * s; }
  }
  res.nx = bx; res.nz = bz; res.d = best; contactPoint(o, b, true, res); return res;
}

export function obbVsCircle(o, cx, cz, r, res) {
  const dx = cx - o.cx, dz = cz - o.cz;
  const lx = dx * o.ux + dz * o.uz, lz = -dx * o.uz + dz * o.ux; // local (forward, left)
  const qx = Math.max(-o.hl, Math.min(o.hl, lx)), qz = Math.max(-o.hw, Math.min(o.hw, lz));
  let ex = lx - qx, ez = lz - qz, d2 = ex * ex + ez * ez;
  let nlx, nlz, d;
  if (d2 > 1e-8) { const dd = Math.sqrt(d2); if (dd >= r) return null; nlx = -ex / dd; nlz = -ez / dd; d = r - dd; }
  else { // centre inside the box
    const px = o.hl - Math.abs(lx), pz = o.hw - Math.abs(lz);
    if (px < pz) { nlx = -Math.sign(lx); nlz = 0; d = px + r; } else { nlx = 0; nlz = -Math.sign(lz); d = pz + r; }
  }
  res.nx = nlx * o.ux - nlz * o.uz; res.nz = nlx * o.uz + nlz * o.ux; res.d = d;
  const wx = qx * o.ux - qz * o.uz, wz = qx * o.uz + qz * o.ux; res.px = o.cx + wx; res.pz = o.cz + wz;
  return res;
}

export function obbVsObb(a, b, res) {
  const axes = [[a.ux, a.uz], [-a.uz, a.ux], [b.ux, b.uz], [-b.uz, b.ux]];
  let best = 1e9, bx = 0, bz = 0; const dx = a.cx - b.cx, dz = a.cz - b.cz;
  for (const [ax, az] of axes) {
    const ov = project(a, ax, az) + project(b, ax, az) - Math.abs(dx * ax + dz * az);
    if (ov <= 0) return null;
    if (ov < best) { best = ov; const s = dx * ax + dz * az < 0 ? -1 : 1; bx = ax * s; bz = az * s; }
  }
  res.nx = bx; res.nz = bz; res.d = best; contactPoint(a, b, false, res); return res;
}

// ---------- the vehicle ----------
export class Vehicle {
  constructor(spec, ground) {
    this.spec = spec; this.ground = ground;
    this.m = spec.mass; this.invM = 1 / this.m;
    const W = spec.W, L = spec.L, H = Math.max(1.3, spec.H * 0.8);
    this.I = new THREE.Vector3(this.m / 12 * (H * H + L * L) * 1.4, this.m / 12 * (W * W + L * L), this.m / 12 * (W * W + H * H) * 1.6);
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.quat = new THREE.Quaternion(); this.angVel = new THREE.Vector3();
    const mw = this.m / 4; this.k = mw * (2 * Math.PI * 1.55) ** 2; this.c = 2 * 0.42 * Math.sqrt(this.k * mw);
    this.L0 = 0.32; const xeq = mw * G / this.k;
    this.ay = spec.r - spec.cgH + this.L0 - xeq;
    // anti-roll bars: tall vehicles (vans, buses) get stiffer ones so they lean without tipping in ordinary turns
    this.kAR = this.k * THREE.MathUtils.clamp(spec.cgH / 0.5, 1, 2.4) * 0.5;
    this.shiftT = 0;
    this.kAR0 = this.kAR; this.setMode(spec.modes ? (spec.mode0 || 'sport') : null);
    this.wheels = spec.wheels.map(w => ({ x: w.x, z: w.z, front: w.front, comp: 0, prev: 0, contact: false, spin: 0, spinV: 0, steer: 0, load: 0, slip: 0, hubY: 0 }));
    this.input = { throttle: 0, steer: 0, handbrake: 0 };
    this.steer = 0; this.gear = 0; this.rpm = 900; this.engineOn = true; this.cranking = 0; this.speed = 0; this.slip = 0; this.airTime = 0; this.braking = 0;
    this.obb = { cx: 0, cz: 0, ux: 0, uz: 1, hl: spec.L / 2, hw: spec.W / 2 };
    this.right = new THREE.Vector3(); this.up = new THREE.Vector3(); this.fwd = new THREE.Vector3();
    this.surface = () => 1;
    this.inWater = 0;
    // محاكاة التضاريس (لسيارة اللاعب): الغوص في الرمل، ضغط الإطارات، عمق الخوض
    this.terrain = null; this.sim = false; this.sink = 0; this.stuck = false; this.flooded = false; this.deflated = false;
    this.wade = 0; this.ground2 = null; this.surf = null; this.lastDir = 0; this.dirT = 9; this.firm = null; this.firmT = 0;
  }

  // نظام القيادة: سبورت (دفع خلفي، ثبات وسرعة للأسفلت) أو دبل خفيف أو دبل ثقيل أوفرود (دفع رباعي: أمامي وخلفي، عزم أعلى وتحمّل أرض وعرة)
  setMode(m) {
    this.mode = m; const b = this.spec;
    if (!m) { this.eff = b; this.gripK = 1; this.kAR = this.kAR0; return; }
    if (m === 'sport') {
      this.eff = Object.assign({}, b, { drive: 'rwd', offroad: 0.1, power: b.power * 1.14, vmax: b.vmax * 1.12, maxF: b.maxF * 0.95 });
      this.gripK = 1.12; this.kAR = this.kAR0 * 1.8; this.steerK = 1.12;
    } else if (m === 'light') { // دبل خفيف: دفع رباعي خفيف متوازن، يصلح للرمال والحصى بسرعة أعلى من الثقيل
      this.eff = Object.assign({}, b, { drive: 'awd', offroad: 0.92, power: b.power * 1.0, vmax: b.vmax * 0.97, maxF: b.maxF * 1.1 });
      this.gripK = 1.04; this.kAR = this.kAR0 * 1.0; this.steerK = 1.04;
    } else {
      this.eff = Object.assign({}, b, { drive: this.dt || 'awd', offroad: (this.dt || 'awd') === 'awd' ? 1 : 0.6, power: b.power * 0.92, vmax: b.vmax * 0.9, maxF: b.maxF * 1.22 });
      this.gripK = 1; this.kAR = this.kAR0 * 0.8; this.steerK = 1;
    }
  }
  // ناقل الحركة داخل دبل ثقيل أوفرود: رباعي ← أمامي ← خلفي
  cycleDrive() { const o = ['awd', 'fwd', 'rwd']; this.dt = o[(o.indexOf(this.dt || 'awd') + 1) % 3]; this.setMode('off'); return this.dt; }
  place(x, z, heading, y = null) {
    const gy = y ?? this.ground(x, z);
    this.quat.setFromAxisAngle(_v1.set(0, 1, 0), heading);
    this.pos.set(x, gy + this.spec.cgH + 0.02, z); this.vel.set(0, 0, 0); this.angVel.set(0, 0, 0);
    for (const w of this.wheels) { w.prev = 0.07; w.comp = 0.07; }
    this.sink = 0; this.stuck = false; this.flooded = false; this.wade = 0; this.jumpT = 0; this.landed = null;
    this.basis();
  }
  basis() {
    this.right.set(1, 0, 0).applyQuaternion(this.quat); this.up.set(0, 1, 0).applyQuaternion(this.quat); this.fwd.set(0, 0, 1).applyQuaternion(this.quat);
    const fl = Math.hypot(this.fwd.x, this.fwd.z) || 1;
    this.obb.cx = this.pos.x + this.fwd.x * (this.spec.zmin + this.spec.zmax) / 2; this.obb.cz = this.pos.z + this.fwd.z * (this.spec.zmin + this.spec.zmax) / 2;
    this.obb.ux = this.fwd.x / fl; this.obb.uz = this.fwd.z / fl;
  }
  heading() { return Math.atan2(this.fwd.x, this.fwd.z); }

  // world-space inverse inertia applied to a vector
  invI(v, out) {
    _qi.copy(this.quat).invert(); out.copy(v).applyQuaternion(_qi);
    out.set(out.x / this.I.x, out.y / this.I.y, out.z / this.I.z).applyQuaternion(this.quat); return out;
  }

  step(dt) {
    const s = this.eff || this.spec, F = _f.set(0, -this.m * G, 0), T = _t.set(0, 0, 0);
    this.basis();
    const v = this.vel.dot(this.fwd); this.speed = v;
    // ---- driver inputs → drive / brake
    // engine off: the pedals only brake, the gearbox sits in Park (holds the car below walking pace)
    const thr = this.input.throttle; let drive = 0, brake = 0;
    if (thr > 0.01) { if (v < -0.8) brake = thr; else if (this.engineOn) drive = thr; }
    else if (thr < -0.01) { if (v > 0.8) brake = -thr; else if (this.engineOn) drive = thr * 0.6; }
    const park = !this.engineOn && Math.abs(v) < 2.5;
    this.braking = brake;
    const av = Math.abs(v);
    let engineF = Math.min(s.maxF, s.power / Math.max(av, 1)) * drive;
    if (this.shiftT > 0) { this.shiftT -= dt; if (drive > 0) engineF *= 0.25; } // clutch / torque cut while changing gear
    if (drive > 0) engineF *= THREE.MathUtils.clamp((s.vmax - v) / 6, 0, 1);
    const floatSand = !!(this.sim && this.deflated && this.surf && this.surf.soft > 0.3); // إطارات منفّسة على الرمل: تطفو وتنطلق بسرعة
    if (drive > 0 && this.deflated) engineF *= THREE.MathUtils.clamp(((floatSand ? 36 : 24) - v) / 5, 0, 1); // لا سرعة عالية بإطارات منفّسة على الأسفلت
    else engineF *= THREE.MathUtils.clamp((12 + v) / 4, 0, 1);
    // قيادة الرمل: سيارة ثقيلة، سقف سرعة أقل، وتوجيه أضيق وأبطأ فلا تنزلق جانبيًا
    const sandy = !!(this.sim && this.surf && this.surf.soft > 0.3);
    if (sandy && drive > 0) engineF *= floatSand ? THREE.MathUtils.clamp((34 - v) / 6, 0, 1) * 1.25 : THREE.MathUtils.clamp((18 - v) / 6, 0, 1) * 0.9;
    const maxSteer = (sandy ? (this.mode === 'light' ? 0.5 : 0.42) : 0.6) * (this.steerK || 1) / (1 + av / (sandy ? 11 : 16));
    // سبورت: مساعد توجيه معاكس يُبقي الانزلاق قابلًا للتحكم (الدرفت)، ويظهر الانزلاق الجانبي beta
    const sport = this.mode === 'sport', light = this.mode === 'light', drifty = sport || light; // دبل خفيف: درفت على الرمل والجبال والضواحي
    this.beta = av > 3 ? Math.atan2(this.vel.dot(this.right), Math.max(av, 3)) : 0;
    let tgt = this.input.steer * maxSteer;
    if (drifty && av > 6 && (!sandy || light)) {
      const ex = Math.max(0, Math.abs(this.beta) - 0.1);
      tgt += -Math.sign(this.beta) * Math.min(0.32, ex * (light ? 1.0 : 1.15)) * (this.input.steer * Math.sign(this.beta) < -0.2 ? 0.4 : 1);
    }
    const sr = light ? (sandy ? 2.8 : 3.0) : sandy ? 1.5 : sport ? 3.2 : 2.4;
    this.steer += THREE.MathUtils.clamp(tgt - this.steer, -sr * dt, sr * dt);
    const hb = this.input.handbrake;
    const driven = s.drive === 'fwd' ? [1, 1, 0, 0] : s.drive === 'rwd' ? [0, 0, 1, 1] : light ? [0.45, 0.45, 1.55, 1.55] : [0.8, 0.8, 1.2, 1.2];
    const dsum = driven.reduce((a, b) => a + b, 0);
    let slipSum = 0, contacts = 0, softSum = 0, softN = 0, depthSum = 0;
    const TR = this.sim ? this.terrain : null, off = s.offroad || 0;
    // الغرز يُضعف الدفع: العجلة تدور والسيارة مكانها
    const trac = 1 - 0.93 * THREE.MathUtils.smoothstep(this.sink, 0.3, 0.68);
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const A = _v1.copy(this.pos).addScaledVector(this.right, w.x).addScaledVector(this.up, this.ay).addScaledVector(this.fwd, w.z);
      let gy = this.ground(A.x, A.z), T0 = null;
      if (TR) {
        T0 = TR.at(A.x, A.z);
        // العجلات الدافعة تحفر أعمق من غيرها
        if (this.sink > 0) gy -= this.sink * (driven[i] ? 0.17 : 0.07);
        // خشونة خفيفة على غير المعبّد، وأنعم على سيارات الدفع الرباعي
        if (T0.rr > 0.02 && T0.name !== 'water') gy += (Math.sin(A.x * 2.7 + A.z * 0.9) * Math.sin(A.z * 3.1 - A.x * 0.6)) * 0.022 * (1 - 0.6 * off);
      }
      let x = this.L0 + s.r - (A.y - gy);
      w.steer = w.front ? this.steer : 0;
      if (x <= 0) { w.contact = false; w.comp = Math.max(-0.15, x); w.prev = 0; w.load = 0; w.spinV *= 0.995; w.spin += w.spinV * dt; w.hubY = this.ay - this.L0 - 0.12; continue; }
      contacts++;
      w.contact = true;
      const cv = (x - w.prev) / dt; w.prev = x; w.comp = x;
      let Fs = this.k * x + this.c * THREE.MathUtils.clamp(cv, -3, 3);
      const mate = this.wheels[i ^ 1]; if (mate.contact) Fs += this.kAR * (x - mate.comp);
      if (x > this.L0 * 0.8) Fs += (x - this.L0 * 0.8) * this.k * 8;
      Fs = Math.max(0, Fs);
      w.hubY = this.ay - this.L0 + Math.min(x, this.L0 + 0.05);
      groundNormal(this.ground, A.x, A.z, _n);
      const P = _v2.set(A.x, gy, A.z);
      const r = _v3.subVectors(P, this.pos);
      const vP = _vp.copy(this.angVel).cross(r).add(this.vel);
      const cs = Math.cos(w.steer), sn = Math.sin(w.steer);
      const fw = _fw.copy(this.fwd).multiplyScalar(cs).addScaledVector(this.right, -sn);
      fw.addScaledVector(_n, -fw.dot(_n)).normalize();
      const sd = _sd.crossVectors(_n, fw).normalize();
      const vL = vP.dot(fw), vS = vP.dot(sd);
      const N = Fs * Math.max(0, this.up.y);
      let mu = 1.1 * this.surface(A.x, A.z) * (this.gripK || 1), rr = 0;
      if (TR) {
        // إطارات الطرق الوعرة تمسك أفضل، والتنفيس يوسّع أثر الإطار فيطفو على الرمل
        const soft = T0.soft * (T0.soft > 0.3 ? TR.patch(A.x, A.z) : 1);
        let m0 = T0.mu + (1 - T0.mu) * 0.35 * off;
        if (this.deflated) m0 = soft > 0.3 ? m0 + 0.1 : m0 * 0.88;
        mu = 1.1 * m0 * (this.gripK || 1);
        rr = T0.rr * (1 - 0.58 * off) * (this.deflated && soft > 0.3 ? 0.5 : 1);
        if (T0.soft > 0) rr += this.sink * this.sink * 0.5;
        const dp = T0.name === 'water' ? TR.depth(A.x, A.z) : 0;
        depthSum += dp; softSum += soft; softN++;
        this.surf = T0;
      }
      const rear = !w.front;
      const alpha = Math.atan2(vS, Math.max(Math.abs(vL), 1.5));
      let latGrip = rear && hb ? (drifty ? 0.3 + 0.55 * THREE.MathUtils.smoothstep(Math.abs(this.beta), 0.45, 0.85) : 0.42) : 1.0; // سبورت: الثبات يعيد التماسك إذا تجاوز الانزلاق نحو 45°
      // سبورت (دفع خلفي): البنزين الكامل مع دوران الدركسون يُفلت المؤخرة تدريجيًا فيبدأ الدرفت
      if (drifty && rear && drive > 0.7 && Math.abs(v) > (light && TR && T0.soft > 0.3 ? 5 : 8)) latGrip *= light ? 1 - 0.8 * THREE.MathUtils.smoothstep(Math.abs(this.steer), 0.03, 0.12) : 1 - 0.3 * THREE.MathUtils.smoothstep(Math.abs(this.steer), 0.08, 0.3);
      // الرمل يزلق: الجوانب أقل تماسكًا، ودعسة البنزين مع الدركسون تُطلق المؤخرة (تفحيط الرمل)
      if (TR && T0.soft > 0.3 && Math.abs(vL) > 4) {
        latGrip *= rear ? (light ? 0.9 : 0.96) : 0.92;
      }
      // smooth tyre saturation: linear for small slip angles, levelling off near the grip limit
      const maxLat = mu * N * latGrip;
      let Fy = -maxLat * Math.tanh(N * (rear ? (light ? 6.5 : 9.5) : 10.5) * alpha / Math.max(maxLat, 1));
      let Fx = engineF * driven[i] / dsum * (TR ? trac * (off >= 0.9 && T0.soft > 0.3 && drive > 0 ? 1.18 : 1) : 1);
      const wantStop = Math.min(1, Math.abs(vL) * 3);
      if (brake > 0) Fx -= Math.sign(vL) * brake * this.m * (w.front ? 2.9 : 1.9) * (s.brakeK || 1) * wantStop; // front-biased brakes
      if (rear && hb) Fx -= Math.sign(vL) * mu * N * 0.7 * wantStop;
      if (park) Fx -= THREE.MathUtils.clamp(vL * this.m * 6, -mu * N, mu * N);                 // P: locked transmission
      else if (drive === 0 && brake === 0 && !hb) {
        // rolling resistance on every wheel + engine braking on the driven ones (stronger in low gears)
        Fx -= vL * this.m * 0.006 + Math.sign(vL) * Math.min(1, Math.abs(vL)) * this.m * 0.12;
        if (this.engineOn && driven[i]) Fx -= Math.sign(vL) * Math.min(1, Math.abs(vL) / 2) * this.m * (0.32 - this.gear * 0.04) * driven[i] / dsum * 4 * 0.25;
      }
      if (rr > 0) Fx -= THREE.MathUtils.clamp(vL * 2.5, -1, 1) * rr * N;
      const ft = Math.hypot(Fx, Fy), fmax = mu * N;
      let sl = 0;
      if (ft > fmax && ft > 0) { sl = ft / fmax - 1; Fx *= fmax / ft; Fy *= fmax / ft; }
      w.slip = Math.min(1, Math.max(0, Math.abs(alpha) - 0.14) * 3 + sl * 0.6 + (rear && hb && Math.abs(vL) > 3 ? 0.6 : 0));
      slipSum += w.slip;
      w.load = N;
      const fx = _fo.copy(this.up).multiplyScalar(Fs).addScaledVector(fw, Fx).addScaledVector(sd, Fy);
      F.add(fx); T.add(_tq.crossVectors(r, fx));
      w.spinV = rear && hb ? 0 : (w.spinV + (vL / s.r - w.spinV) * Math.min(1, dt * 30) + (drive > 0 && sl > 0.2 ? 20 * dt : 0));
      // العجلة الدافعة تدور في مكانها على الرمل
      w.dig = !!(TR && driven[i] && drive !== 0 && T0.soft > 0.3 && Math.abs(v) < 5 && (off < 0.9 || this.sink > 0.15));
      if (w.dig) w.spinV += (drive * (14 + 22 * this.sink) - w.spinV) * Math.min(1, dt * 14);
      w.spin += w.spinV * dt;
    }
    this.slip = slipSum / 4;
    // أطول قفزة وأقوى ارتطام، يلتقطهما العرض ثم يمسحهما
    if (!contacts) { this.jumpT = this.up.y < 0.4 ? -99 : (this.jumpT || 0) + dt; this.fallV = -this.vel.y; } // الانقلاب ليس قفزة
    else {
      if (this.jumpT > 0.35) this.landed = { air: this.jumpT, impact: Math.max(0, this.fallV) };
      this.jumpT = 0;
    }
    this.airTime = contacts ? 0 : this.airTime + dt;
    if (TR) this.terrainStep(dt, TR, drive, v, contacts, softN ? softSum / softN : 0, softN ? depthSum / softN : 0, F, T);
    // aero drag + downforce
    const sp = this.vel.length();
    F.addScaledVector(this.vel, -0.42 * sp);
    F.addScaledVector(this.up, -0.35 * v * v * (this.mode === 'sport' ? 1.5 : 1));
    // body corners vs ground (rollovers, landing on the roof)
    const hx = s.W / 2 - 0.05, y0 = 0.2 - s.cgH, y1 = s.H * 0.92 - s.cgH;
    for (let k = 0; k < 8; k++) {
      const P = _v1.copy(this.pos).addScaledVector(this.right, k & 1 ? hx : -hx).addScaledVector(this.up, k & 2 ? y1 : y0).addScaledVector(this.fwd, k & 4 ? s.zmax - 0.2 : s.zmin + 0.2);
      const gy = this.ground(P.x, P.z), d = gy - P.y;
      if (d <= 0) continue;
      groundNormal(this.ground, P.x, P.z, _n);
      const r = _v3.subVectors(P, this.pos);
      const vP = _vp.copy(this.angVel).cross(r).add(this.vel);
      const vn = vP.dot(_n);
      const fn = Math.max(0, d * this.m * 120 - vn * this.m * 10);
      const vt = _fw.copy(vP).addScaledVector(_n, -vn);
      const fx = _fo.copy(_n).multiplyScalar(fn).addScaledVector(vt, -Math.min(this.m * 3, fn * 0.6 / Math.max(vt.length(), 0.1)));
      F.add(fx); T.add(_tq.crossVectors(r, fx));
    }
    // water: drag + slow sinking
    const sea = 0.0; const sub = THREE.MathUtils.clamp((sea - (this.pos.y - s.cgH)) / 1.2, 0, 1);
    this.inWater = sub;
    if (sub > 0) { F.addScaledVector(this.vel, -this.m * 1.6 * sub); F.y += this.m * G * 0.75 * sub; this.angVel.multiplyScalar(1 - 2 * sub * dt); }
    // integrate
    this.vel.addScaledVector(F, this.invM * dt);
    this.angVel.add(this.invI(T, _v2).multiplyScalar(dt));
    this.angVel.multiplyScalar(1 - 0.4 * dt);
    if (contacts >= 3) { // light yaw stability helper so the arcade feel stays controllable
      const yawRate = this.angVel.dot(this.up);
      const lim = this.sim && this.surf && this.surf.soft > 0.3 ? 0.95 : sport && av > 8 && (hb || Math.abs(this.beta) > 0.15) ? 2.4 : 1.6;
      if (!hb && Math.abs(yawRate) > lim) this.angVel.addScaledVector(this.up, -(yawRate - Math.sign(yawRate) * lim) * Math.min(1, 6 * dt));
    }
    this.pos.addScaledVector(this.vel, dt);
    _q.set(this.angVel.x * dt * 0.5, this.angVel.y * dt * 0.5, this.angVel.z * dt * 0.5, 0).multiply(this.quat);
    this.quat.x += _q.x; this.quat.y += _q.y; this.quat.z += _q.z; this.quat.w += _q.w; this.quat.normalize();
    this.basis();
    // gearbox / rpm (for sound and HUD)
    const tops = [0.24, 0.4, 0.57, 0.74, 0.9, 1.06].map(f => f * s.vmax);
    if (!this.engineOn) { this.gear = 0; this.rpm += ((this.cranking > 0 ? 260 : 0) - this.rpm) * Math.min(1, dt * 4); }
    else if (v < -0.5) { this.gear = -1; this.rpm = 1000 + Math.min(1, av / 12) * 3800; }
    else {
      if (this.gear < 0) this.gear = 0;
      let rpm = 1000 + (av / tops[this.gear]) * 5600;
      if (rpm > 6500 && this.gear < 5) { this.gear++; this.shiftT = 0.14; rpm = 1000 + (av / tops[this.gear]) * 5600; }
      else if (this.gear > 0 && rpm < 2600) { this.gear--; rpm = 1000 + (av / tops[this.gear]) * 5600; }
      if (av < 1.2) rpm = 900 + Math.abs(thr) * 2600;
      const wheelspin = this.slip > 0.4 && drive > 0 ? 1500 : 0;
      this.rpm += (Math.min(7000, rpm + wheelspin) - this.rpm) * Math.min(1, dt * 10);
    }
  }

  // الغرز والخروج منه، والخوض في الماء، وثبات الدفع الرباعي
  terrainStep(dt, TR, drive, v, contacts, soft, depth, F, T) {
    const s = this.eff || this.spec, off = s.offroad || 0, av = Math.abs(v), clamp = THREE.MathUtils.clamp;
    this.wade = depth;
    const eff = soft * (1 - 0.9 * off) * (this.deflated ? 0.22 : 1);
    const slow = 1 - clamp((av - 1.5) / 5, 0, 1);
    // بعد المرجحة يبقى الرمل مرصوصًا لحظة، فيتسنى كسب السرعة
    this.packed = Math.max(0, (this.packed || 0) - dt);
    const hold = this.dirT < 0.6 && this.sink > 0.15 ? 0 : this.packed > 0 ? 0.2 : 1;
    if (contacts && soft > 0.3 && Math.abs(drive) > 0.1 && eff > 0.05 && slow > 0 && !this.deflated) this.sink += eff * 0.5 * slow * Math.abs(drive) * hold * Math.max(0.2, 1 - this.sink) * 1.5 * dt;
    else if (soft < 0.3) this.sink -= 1.6 * dt;               // أرض صلبة
    else if (av > 4) this.sink -= 0.5 * dt;                   // الزخم يُخرج السيارة
    // بعد التنفيس، أو بالدفع الرباعي: الزحف ببطء يُخرجها
    if (Math.abs(drive) > 0.1 && (this.deflated || off >= 0.9)) this.sink -= (this.deflated ? 0.24 : 0.2) * dt;
    // المرجحة: تبديل الأمام والخلف بإيقاع يرصّ الرمل تحت العجلة
    this.dirT += dt;
    const dir = drive > 0.1 ? 1 : drive < -0.1 ? -1 : 0;
    if (dir && dir !== this.lastDir) {
      if (this.lastDir && this.sink > 0.15 && this.dirT > 0.3 && this.dirT < 3) { this.sink -= 0.15; this.packed = 3; }
      this.lastDir = dir; this.dirT = 0;
    }
    this.sink = clamp(this.sink, 0, off >= 0.9 ? 0.3 : 1);
    if (this.sink > 0.62) this.stuck = true; else if (this.sink < 0.38) this.stuck = false;
    // الماء: مقاومة تتناسب مع العمق، والمحرك يغرق إن تجاوز حدّ الخوض
    if (depth > 0.05) {
      F.x -= this.vel.x * this.m * depth * 1.1; F.z -= this.vel.z * this.m * depth * 1.1;
      if (depth > (s.wadeMax || 0.5) && this.engineOn) { this.engineOn = false; this.flooded = true; }
    }
    // الدفع الرباعي يبقى متزنًا على الكثبان: كبح التمايل وإعادة لطيفة نحو ميل الأرض
    if (off >= 0.9 && contacts >= 2 && soft > 0.3 && this.up.y > 0.3) {
      groundNormal(this.ground, this.pos.x, this.pos.z, _n, 1.4);
      T.addScaledVector(_tq.crossVectors(this.up, _n), this.m * 11);
      const roll = this.angVel.dot(this.fwd); this.angVel.addScaledVector(this.fwd, -roll * Math.min(1, 4.5 * dt));
    }
    // القفز من العرقوب: في الهواء يُكبح انقلاب الدفع الرباعي ليهبط على عجلاته
    if (off >= 0.9 && !contacts && this.airTime < 4 && this.surf && this.surf.soft > 0.3 && this.up.y > 0.2) {
      T.addScaledVector(_tq.set(-this.up.z, 0, this.up.x), this.m * 8);
      const k = Math.min(1, 2.6 * dt);
      this.angVel.addScaledVector(this.fwd, -this.angVel.dot(this.fwd) * k).addScaledVector(this.right, -this.angVel.dot(this.right) * k);
    }
    // ثقل الرمل: سحب يزداد مع السرعة، وتخميد للانزلاق الجانبي والدوران
    if (contacts >= 2 && soft > 0.3 && depth < 0.05) {
      const hs = Math.hypot(this.vel.x, this.vel.z);
      const k = this.m * (0.05 + 0.0035 * hs) * (this.deflated ? 0.5 : 1); // الإطار المنفّس يطفو فيقلّ السحب
      F.x -= this.vel.x * k; F.z -= this.vel.z * k;
      const lat = this.vel.dot(this.right);
      if (Math.abs(lat) > 0.3 && av > 3) F.addScaledVector(this.right, -lat * this.m * 2.2);
      const yaw = this.angVel.dot(this.up); this.angVel.addScaledVector(this.up, -yaw * Math.min(1, 1.1 * dt));
      // قمة الطعس: إن كانت الأرض أمامنا تنخفض فجأة تُكبح السيارة كي لا تطير بعيدًا
      // إطارات منفّسة وسرعة عالية: نبحث عن القمة على مسافة تتناسب مع السرعة ونُنزل السرعة تلقائيًا قبل الوصول إليها
      if (this.deflated && av > 12 && v > 0) {
        const px = this.pos.x, pz = this.pos.z, fx = this.fwd.x, fz = this.fwd.z, g = this.ground;
        const d1 = 5 + v * 0.5, d2 = 8 + v * 1.1, d3 = 12 + v * 1.8;
        const h0 = g(px, pz), h1 = g(px + fx * d1, pz + fz * d1), h2 = g(px + fx * d2, pz + fz * d2), h3 = g(px + fx * d3, pz + fz * d3);
        const sUp = (h1 - h0) / d1, sMid = (h2 - h1) / (d2 - d1), sFar = (h3 - h2) / (d3 - d2);
        const drop = Math.max(sUp - sMid, sMid - sFar, sUp - sFar);       // انكسار الميل: صعود ثم هبوط
        const crest = clamp((drop - 0.04) / 0.2, 0, 1) * (sUp > -0.05 ? 1 : 0.6);
        if (crest > 0) {
          const safe = 16 - crest * 7;                                       // من 16 إلى 9 م/ث عند أشد قمة
          if (v > safe) F.addScaledVector(this.fwd, -Math.min((v - safe) * this.m * 1.1, this.m * 7));
          this.crestSlow = crest;
        } else this.crestSlow = 0;
      } else this.crestSlow = 0;
      if (!this.deflated && av > 9 && v > 0) {
        const px = this.pos.x, pz = this.pos.z, fx = this.fwd.x, fz = this.fwd.z, g = this.ground;
        const h0 = g(px, pz), h1 = g(px + fx * 6, pz + fz * 6), h2 = g(px + fx * 16, pz + fz * 16), h3 = g(px + fx * 30, pz + fz * 30);
        const sUp = (h1 - h0) / 6, sNear = (h2 - h1) / 10, sFar = (h3 - h2) / 14;
        const drop = Math.max(sUp - sNear, sNear - sFar, sUp - sFar);   // أشدّ تقوّس سالب أمامنا
        const steep = Math.max(0, -sUp - 0.2);                          // نزول حاد: السرعة الآمنة أقل كي لا تتحرر السيارة من الأرض
        if (drop > 0.05 || steep > 0) {
          const safe = Math.max(6.5, 12.5 - Math.max(0, drop) * 50 - steep * 14);                     // السرعة الآمنة تقل مع حدّة القمة
          if (v > safe) F.addScaledVector(this.fwd, -(v - safe) * this.m * 1.3);
        }
      }
    }
    // آخر موضع على أرض صلبة، لسحب السيارة إليه عند الحاجة
    this.firmT -= dt;
    if (this.firmT <= 0) {
      this.firmT = 1;
      if (soft < 0.3 && depth < 0.05 && contacts >= 3 && this.up.y > 0.93) this.firm = { x: this.pos.x, z: this.pos.z, h: this.heading() };
    }
  }

  // contact impulse against a static obstacle or another vehicle (planar, around the CG height)
  impulse(other, px, pz, nx, nz, depth, e = 0.25) {
    const mA = this.invM, mB = other ? other.invM : 0, tot = mA + mB;
    this.pos.x += nx * depth * mA / tot; this.pos.z += nz * depth * mA / tot;
    if (other) { other.pos.x -= nx * depth * mB / tot; other.pos.z -= nz * depth * mB / tot; }
    const rA = _ra.set(px - this.pos.x, 0, pz - this.pos.z), n = _nn.set(nx, 0, nz);
    const vA = _va.copy(this.angVel).cross(rA).add(this.vel);
    let rB = null, vB = _vb.set(0, 0, 0);
    if (other) { rB = _rb.set(px - other.pos.x, 0, pz - other.pos.z); vB.copy(other.angVel).cross(rB).add(other.vel); }
    const rel = vA.sub(vB), vn = rel.dot(n);
    if (vn >= 0) return 0;
    const kA = mA + this.invI(_t1.crossVectors(rA, n), _t2).cross(rA).dot(n);
    const kB = other ? mB + other.invI(_t1.crossVectors(rB, n), _t2).cross(rB).dot(n) : 0;
    const j = -(1 + e) * vn / (kA + kB);
    const J = _t3.copy(n).multiplyScalar(j);
    this.vel.addScaledVector(J, mA); this.angVel.add(this.invI(_t1.crossVectors(rA, J), _t2));
    if (other) { other.vel.addScaledVector(J, -mB); other.angVel.sub(other.invI(_t1.crossVectors(rB, J), _t2)); }
    // friction
    const tv = rel.addScaledVector(n, -vn); const tl = tv.length();
    if (tl > 1e-3) {
      tv.multiplyScalar(1 / tl);
      const jt = Math.min(tl / (kA + kB), 0.5 * j);
      const Jt = _t3.copy(tv).multiplyScalar(-jt);
      this.vel.addScaledVector(Jt, mA); this.angVel.add(this.invI(_t1.crossVectors(rA, Jt), _t2));
      if (other) { other.vel.addScaledVector(Jt, -mB); other.angVel.sub(other.invI(_t1.crossVectors(rB, Jt), _t2)); }
    }
    return -vn;
  }
}
const _f = new THREE.Vector3(), _t = new THREE.Vector3(), _vp = new THREE.Vector3(), _fw = new THREE.Vector3(), _sd = new THREE.Vector3(), _fo = new THREE.Vector3(), _tq = new THREE.Vector3();
const _ra = new THREE.Vector3(), _rb = new THREE.Vector3(), _nn = new THREE.Vector3(), _va = new THREE.Vector3(), _vb = new THREE.Vector3(), _t1 = new THREE.Vector3(), _t2 = new THREE.Vector3(), _t3 = new THREE.Vector3();

export function groundNormal(ground, x, z, out, e = 0.6) {
  const hx = ground(x + e, z) - ground(x - e, z), hz = ground(x, z + e) - ground(x, z - e);
  return out.set(-hx, 2 * e, -hz).normalize();
}

// collide one dynamic vehicle with the static world; returns the strongest impact speed
const _items = [], _res = {};
export function collideStatic(veh, world) {
  const o = veh.obb, R = o.hl + 0.5;
  world.query(o.cx - R, o.cz - R, o.cx + R, o.cz + R, _items);
  let hit = 0;
  const bottom = veh.pos.y - veh.spec.cgH + 0.3;
  for (const it of _items) {
    // قابل للكسر: صدمة قوية نحوه تسقطه، واللين لا يوقف السيارة أبدًا
    const b = it.brk;
    if (b && !b.broken && world.onBreak) {
      if (obbVsCircle(o, it.x, it.z, it.r, _res)) {
        const dx = it.x - o.cx, dz = it.z - o.cz, toward = (veh.vel.x * dx + veh.vel.z * dz) / (Math.hypot(dx, dz) || 1);
        if (toward > b.K.thr * 0.75 && Math.hypot(veh.vel.x, veh.vel.z) > b.K.thr) { world.onBreak(b, veh); continue; }
      }
    }
    if (bottom > it.y1 || veh.pos.y + 1 < it.y0) continue;
    const r = it.type === 0 ? obbVsBox(o, it, _res) : obbVsCircle(o, it.x, it.z, it.r, _res);
    if (!r) continue;
    hit = Math.max(hit, veh.impulse(null, r.px, r.pz, r.nx, r.nz, r.d, 0.2));
    veh.basis();
  }
  return hit;
}
