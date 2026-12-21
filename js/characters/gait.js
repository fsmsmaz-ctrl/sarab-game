// Body movement, built on top of the idle clip so it works on every rig: walking, jogging and sprinting with planted
// feet (two-bone IK), pelvis and shoulder motion, arm swing, standing with weight shifts, take-off, flight and landing.
import * as THREE from 'three';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
// turn `bone` so that the line to `child` points along `dir` (world space)
export function aimBone(bone, child, dir) {
  bone.updateWorldMatrix(true, false); child.updateWorldMatrix(false, false);
  const a = bone.getWorldPosition(_v1), b = child.getWorldPosition(_v2).sub(a).normalize();
  _q1.setFromUnitVectors(b, dir);
  bone.getWorldQuaternion(_q2).premultiply(_q1);
  bone.parent.getWorldQuaternion(_q3).invert();
  bone.quaternion.copy(_q3.multiply(_q2));
  bone.updateMatrixWorld(true);
}
// turn `bone` about a world axis
export function turnBone(bone, axis, angle) {
  bone.updateWorldMatrix(true, false);
  _q1.setFromAxisAngle(axis, angle);
  bone.getWorldQuaternion(_q2).premultiply(_q1);
  bone.parent.getWorldQuaternion(_q3).invert();
  bone.quaternion.copy(_q3.multiply(_q2));
  bone.updateMatrixWorld(true);
}
function setWorldQuat(bone, q) {
  bone.parent.getWorldQuaternion(_q3).invert();
  bone.quaternion.copy(_q3.multiply(q));
  bone.updateMatrixWorld(true);
}

const NAMES = ['Hips', 'Spine', 'Neck', 'Head', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot', 'LeftArm', 'LeftForeArm', 'RightArm', 'RightForeArm'];
export function rig(act) {
  if (act.rig !== undefined) return act.rig;
  const B = {};
  act.model.traverse(o => { if (o.isBone) for (const k of NAMES) if (o.name.endsWith(k) && !B[k]) B[k] = o; });
  if (!NAMES.every(k => k === 'Neck' || k === 'Head' || B[k])) return (act.rig = null);
  act.saved = Object.values(B).map(b => [b, b.quaternion.clone()]);
  act.hipsAt = B.Hips.position.clone();
  return (act.rig = { B });
}

const X = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(), O = new THREE.Vector3();
const world = (g, x, y, z, out) => out.set(0, 0, 0).addScaledVector(X, x).addScaledVector(Y, y).addScaledVector(Z, z).add(g.position);

// one foot of the cycle at phase p (0 = this foot touches down): offsets along the way, height and toe pitch
function foot(p, G, out) {
  const A = G.duty * G.stride / 2; // half the ground it covers while planted: exactly the body's travel, so no sliding
  if (p < G.duty) {
    const u = p / G.duty;
    out.z = G.centre + A * (1 - 2 * u);
    const off = smooth(0.62, 1, u);
    out.pitch = -G.heel * (1 - smooth(0, 0.16, u)) + G.toe * off;
    out.y = 0.14 * Math.sin(Math.max(0, out.pitch)) * off; // rolling up onto the toes lifts the ankle
  } else {
    const w = (p - G.duty) / (1 - G.duty), w2 = w * w, w3 = w2 * w;
    const m = -2 * A * (1 - G.duty) / G.duty * 0.55; // leaves and arrives already moving with the ground
    out.z = G.centre + (-A) * (2 * w3 - 3 * w2 + 1) + m * (w3 - 2 * w2 + w) + A * (-2 * w3 + 3 * w2) + m * (w3 - w2);
    out.y = G.lift * Math.pow(Math.sin(Math.PI * Math.pow(w, G.kick)), 1.25) + 0.14 * Math.sin(G.toe) * (1 - smooth(0, 0.35, w));
    out.pitch = mix(G.toe + G.fold * Math.sin(Math.PI * Math.min(1, w * 1.6)), -G.heel, smooth(0.35, 1, w));
  }
  return out;
}

const _f = {}, _hip = new THREE.Vector3(), _knee = new THREE.Vector3(), _ankle = new THREE.Vector3(), _dir = new THREE.Vector3(), _pole = new THREE.Vector3(), _t = new THREE.Vector3(), _p = new THREE.Vector3();
const _fq = [new THREE.Quaternion(), new THREE.Quaternion()], _idle = [new THREE.Vector3(), new THREE.Vector3()], _qa = new THREE.Quaternion();

function legIK(B, side, target, outward) {
  const up = B[side + 'UpLeg'], lo = B[side + 'Leg'], ft = B[side + 'Foot'];
  up.getWorldPosition(_hip); lo.getWorldPosition(_knee); ft.getWorldPosition(_ankle);
  const a = _hip.distanceTo(_knee), b = _knee.distanceTo(_ankle);
  _dir.subVectors(target, _hip);
  const d = Math.min(a + b - 0.002, Math.max(Math.abs(a - b) + 0.02, _dir.length()));
  _dir.normalize();
  // the knee always bends forwards, a touch outwards
  _pole.copy(Z).addScaledVector(X, outward * 0.12).addScaledVector(_dir, -Z.dot(_dir)).normalize();
  const cos = (a * a + d * d - b * b) / (2 * a * d), sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  _t.copy(_dir).multiplyScalar(cos).addScaledVector(_pole, sin).normalize();
  aimBone(up, lo, _t);
  lo.getWorldPosition(_knee);
  _t.copy(_hip).addScaledVector(_dir, d).sub(_knee).normalize();
  aimBone(lo, ft, _t);
}

// o: air, vy, crouch (0..1 before a jump), land (0..1 knees giving), accel, ground(x, z) for kerbs and steps
export function gaitPose(act, speed, dt, o = {}) {
  const r = rig(act);
  if (!r) return false;
  const B = r.B, g = act.group;
  // the mixer rewrites a bone only when its value changes: give it back its own last pose first
  for (const [b, q] of act.saved) b.quaternion.copy(q);
  B.Hips.position.copy(act.hipsAt);
  const A = act.actions;
  A.Idle.setEffectiveWeight(1); A.Walk.setEffectiveWeight(0); A.Run.setEffectiveWeight(0);
  act.mixer.update(dt);
  for (const [b, q] of act.saved) q.copy(b.quaternion);
  act.hipsAt.copy(B.Hips.position);
  g.updateMatrixWorld(true);
  X.set(1, 0, 0).applyQuaternion(g.quaternion); Z.set(0, 0, 1).applyQuaternion(g.quaternion);

  // blend factors: m moving at all, j walk -> jog, s jog -> sprint
  const air = o.air ? 1 : 0;
  act.airK = (act.airK || 0) + (air - (act.airK || 0)) * Math.min(1, dt * 14);
  if (act.airK < 0.001) act.airK = 0;
  const fly = act.airK;
  // مراحل القفز والسقوط: launch = تمدد الدفع عند مغادرة الأرض، up = صعود، reach = على وشك الهبوط، fall = سقوط طويل، heavy = هبوط ثقيل
  const vy = o.vy || 0, up = smooth(-3.5, 3.5, vy), desc = 1 - up, airT = o.airT || 0;
  const launch = (o.launch || 0) * fly, fall = (o.fall || 0) * fly, heavy = o.heavy || 0;
  const reach = fly * desc * (1 - smooth(0.2, 1.0, o.hAbove ?? 1)) * (1 - fall * 0.7);
  act.spd = (act.spd || 0) + (speed - (act.spd || 0)) * Math.min(1, dt * 12);
  const v = act.spd, m = smooth(0.08, 0.9, v) * (1 - fly), j = smooth(1.85, 3.1, v), s = smooth(4.1, 5.9, v);
  const pick = (w, jog, run) => mix(mix(w, jog, j), run, s);
  const G = {
    duty: pick(0.62, 0.4, 0.3), stride: Math.max(0.7, pick(Math.min(1.5, 0.75 + v * 0.45), 2.35, 3.5)), lift: pick(0.1, 0.27, 0.46),
    heel: pick(0.32, 0.12, 0.0), toe: pick(0.55, 0.65, 0.78), fold: pick(0.15, 0.55, 0.88), kick: pick(1.0, 0.8, 0.7), centre: pick(0.02, 0.0, -0.05),
  };
  if (!air) act.phase = (act.phase + dt * v / G.stride) % 1;
  const ph = act.phase, TAU = Math.PI * 2, c = Math.cos(TAU * ph);
  act.t = (act.t || (ph * 20)) + dt;

  // where the idle clip put the feet (flat on the ground): the standing targets, and the flat-foot orientation
  const sides = ['Left', 'Right'];
  for (let i = 0; i < 2; i++) {
    B[sides[i] + 'Foot'].getWorldPosition(_idle[i]).sub(g.position);
    B[sides[i] + 'Foot'].getWorldQuaternion(_fq[i]);
  }

  // pelvis
  const crouch = o.crouch || 0, land = o.land || 0;
  const mid = G.duty / 2, bob = Math.cos(2 * TAU * (ph - mid));
  const idleSway = Math.sin(act.t * 0.55) * 0.028 * (1 - m), breath = Math.sin(act.t * 1.7);
  const dy = m * mix(-0.035 + 0.022 * bob, mix(-0.065, -0.095, s) - mix(0.035, 0.065, s) * bob, j) - 0.24 * crouch - (0.27 + 0.1 * heavy) * land - Math.abs(idleSway) * 0.25;
  const dx = m * 0.028 * (1 - j * 0.8) * Math.cos(TAU * (ph - mid)) + idleSway;
  // the idle clip stands with bent knees: bring the pelvis up until the legs are all but straight
  const ankle = Math.min(_idle[0].y, _idle[1].y);
  B.LeftUpLeg.getWorldPosition(_hip); B.LeftLeg.getWorldPosition(_knee); B.LeftFoot.getWorldPosition(_ankle);
  const legLen = _hip.distanceTo(_knee) + _knee.distanceTo(_ankle);
  const stand = THREE.MathUtils.clamp(legLen * 0.985 - (_hip.y - g.position.y - ankle), 0, 0.16);
  B.Hips.getWorldPosition(_p).addScaledVector(Y, dy + stand).addScaledVector(X, dx).addScaledVector(Z, -0.1 * (crouch + land));
  B.Hips.parent.worldToLocal(_p); B.Hips.position.copy(_p); B.Hips.updateMatrixWorld(true);
  const twist = m * pick(0.07, 0.1, 0.13) * c;
  turnBone(B.Hips, Y, -twist);
  turnBone(B.Hips, Z, m * 0.035 * (1 - j) * Math.sin(TAU * ph)); // the free hip drops a little

  // torso: lean into speed and acceleration, shoulders against the hips, head level
  const accel = THREE.MathUtils.clamp(o.accel || 0, -8, 10);
  const run = smooth(1.5, 3.5, v);
  const flyLean = fly * ((0.07 + 0.1 * run) * up + (0.12 + 0.12 * run) * desc + 0.16 * reach) - 0.16 * launch - 0.1 * fall; // صدر مرفوع عند الدفع، وميل للأمام قبل الهبوط
  const lean = m * pick(0.05, 0.19, 0.4) + accel * 0.012 * m + 0.5 * crouch + (0.42 + 0.16 * heavy) * land + flyLean + 0.006 * breath * (1 - m);
  turnBone(B.Spine, X, lean);
  turnBone(B.Spine, Y, twist * 2.1);
  turnBone(B.Spine, Z, -idleSway * 0.8);
  const head = B.Neck || B.Head;
  if (head) { turnBone(head, X, -lean * 0.75); turnBone(head, Y, -twist * 0.9 + Math.sin(act.t * 0.23) * Math.sin(act.t * 0.11) * 0.35 * (1 - m)); }

  // arms swing opposite to the legs; elbows fold as the pace rises
  const swing = m * pick(0.36, 0.7, 1.15), elbow = pick(0.22, 1.35, 1.65);
  for (let i = 0; i < 2; i++) {
    const sd = sides[i], k = i === 0 ? 1 : -1;
    const arm = B[sd + 'Arm'], fore = B[sd + 'ForeArm'];
    // في الجو: الذراعان تُرفعان فوق الرأس عند الدفع، وللتوازن في الصعود، وتنخفضان للأمام قبل الهبوط، وتتخبطان في السقوط الطويل
    const fl = Math.sin(TAU * 1.6 * airT + i * Math.PI);
    const aAir = -(2.45 * launch + (1.3 * up + 0.7 * desc * (1 - reach) + 0.35 * reach) * (1 - launch) * (1 - fall) + (2.0 + 0.4 * fl) * fall) * fly;
    const a = swing * c * k + aAir + crouch * 0.7 - (0.5 + 0.7 * heavy) * land - m * 0.05 * j;
    turnBone(arm, X, a);
    turnBone(arm, Z, k * (fly * (0.22 + 0.3 * up + 0.35 * reach + 0.7 * fall) + m * 0.05 * s + land * (0.2 + 0.3 * heavy)));
    const bend = m * (elbow + (1 - j) * 0.22 * Math.max(0, -c * k) - s * 0.35 * Math.max(0, c * k)) + fly * (0.42 + 0.35 * up - 0.3 * launch + 0.25 * reach + 0.3 * fall * (1 + fl)) + land * (0.5 + 0.4 * heavy) + 0.08;
    turnBone(fore, X, -bend);
  }

  // legs
  for (let i = 0; i < 2; i++) {
    const sd = sides[i], k = i === 0 ? 1 : -1, id = _idle[i];
    // standing: feet a hip's width apart, one only slightly ahead of the other
    const idX = k * THREE.MathUtils.clamp(Math.abs(id.dot(X)), 0.085, 0.14), idY = ankle, idZ = id.dot(Z) * 0.3;
    foot((ph + i * 0.5) % 1, G, _f);
    let x = mix(idX, k * pick(0.095, 0.085, 0.07), m), y = idY + _f.y * m, z = mix(idZ, _f.z, m), pitch = _f.pitch * m;
    if (fly > 0) {
      // صعود: الركبتان تُسحبان للأعلى (والساق الأمامية في القفزة الجارية تمتد للأمام)؛ نزول: الساقان تتدليان ثم تمتدان لاستقبال الأرض
      const lead = i === 0, cyc = TAU * 1.6 * airT + i * Math.PI;
      const ayUp = idY + mix(0.16 + 0.2 * up, lead ? 0.26 + 0.24 * up : 0.18 + 0.16 * up, run);
      const azUp = mix(idZ + (lead ? 0.1 : -0.04) * up, lead ? 0.4 : -0.3 * up, run);
      const ayDn = idY + mix(0.22, lead ? 0.2 : 0.16, run), azDn = mix(idZ + (lead ? 0.12 : 0.02), lead ? 0.34 : -0.12, run);
      let ay = mix(ayDn, ayUp, up), az = mix(azDn, azUp, up), pt = mix(-0.05, 0.35, up);
      ay = mix(ay, idY + 0.03 + (lead ? 0.02 : 0), reach); az = mix(az, idZ + (lead ? 0.3 : 0.16), reach); pt = mix(pt, -0.18, reach); // الساقان تمتدان لاستقبال الأرض
      ay = mix(ay, idY + 0.2 + 0.14 * Math.sin(cyc), fall); az = mix(az, idZ + 0.16 * Math.cos(cyc), fall); pt = mix(pt, 0.25, fall);  // سقوط طويل: تدوير الساقين
      ay = mix(ay, idY + 0.02, launch); az = mix(az, idZ - 0.1, launch); pt = mix(pt, 0.95, launch);                                      // تمدد الدفع: أصابع القدمين للأسفل
      x = mix(x, idX, fly); y = mix(y, ay, fly); z = mix(z, az, fly); pitch = mix(pitch, pt, fly);
    }
    if (crouch + land > 0) z += (i === 0 ? 0.05 : -0.05) * (crouch + land);
    world(g, x, y, z, _t);
    if (o.ground && fly < 0.5) _t.y += THREE.MathUtils.clamp(o.ground(_t.x, _t.z) - g.position.y, -0.18, 0.22);
    legIK(B, sd, O.copy(_t), k);
    _qa.setFromAxisAngle(X, pitch).multiply(_fq[i]);
    setWorldQuat(B[sd + 'Foot'], _qa);
  }
  return true;
}

// وضعية الطرح أرضًا (دهس أو سقوط شديد): تُطبَّق فوق المقطع العادي بعد إمالة الجسم؛ الأطراف تتخبط لحظة الارتطام،
// ثم تسترخي على الأرض (ذراعان مبسوطتان وركبة مثنية)، ثم تُطوى الركبتان وتدفع اليدان عند النهوض
// o: t = الثواني منذ الارتطام، d0 = المدة الكلية، sgn = -1 على الظهر و+1 على البطن
const _dx = new THREE.Vector3(), _dy = new THREE.Vector3(), _dz = new THREE.Vector3(), _dq = new THREE.Quaternion();
export function downPose(act, o) {
  const r = rig(act);
  if (!r) return;
  const B = r.B, g = act.group, t = o.t, d0 = o.d0, sgn = o.sgn || -1;
  const rise = smooth(d0 - 0.95, d0 - 0.05, t);
  const u = smooth(0, 0.1, t) * (1 - smooth(0.3, 0.8, t));
  const w = smooth(0.3, 0.8, t) * (1 - rise);
  const gu = Math.sin(Math.PI * rise);
  g.updateMatrixWorld(true);
  // محاور الجسم بعد الإمالة (الإمالة حول المحور الجانبي للمجموعة)
  _dq.setFromAxisAngle(_dx.set(1, 0, 0), act.inner.rotation.x).premultiply(g.quaternion);
  _dx.set(1, 0, 0).applyQuaternion(_dq); _dy.set(0, 1, 0).applyQuaternion(_dq); _dz.set(0, 0, 1).applyQuaternion(_dq);
  const ph = t * 13, sides = ['Left', 'Right'];
  for (let i = 0; i < 2; i++) {
    const sd = sides[i], k = i === 0 ? 1 : -1, fl = Math.sin(ph + i * 2.2), fk = Math.sin(ph * 0.9 + i * Math.PI);
    const arm = B[sd + 'Arm'], fore = B[sd + 'ForeArm'], up = B[sd + 'UpLeg'], lo = B[sd + 'Leg'];
    turnBone(arm, _dx, u * (-2.0 + 0.5 * fl) + w * (sgn < 0 ? -0.25 : -1.2) - gu * 0.5);
    turnBone(arm, _dz, k * (u * (0.7 + 0.25 * fl) + w * (sgn < 0 ? 1.05 : 0.9) + gu * 0.5));
    turnBone(fore, _dx, -(u * (0.5 + 0.4 * fl) + w * (0.25 + 0.15 * i) + gu * 0.6));
    turnBone(up, _dx, u * (-0.9 - 0.5 * fk) + w * (i === 0 ? -0.1 : -0.55) - gu * 0.9);
    turnBone(up, _dz, k * (u * 0.25 + w * 0.2));
    turnBone(lo, _dx, u * (1.0 + 0.5 * fk) + w * (i === 0 ? 0.25 : 0.95) + gu * 1.3);
  }
  const head = B.Neck || B.Head;
  if (head) turnBone(head, _dy, w * 0.55 * -sgn);
}
