// Characters: model preparation (retargeted Mixamo clips), the on-foot player controller and city pedestrians.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { retargetClips, facingOf } from './retarget.js';
import { gaitPose, aimBone, turnBone, downPose, rig } from './gait.js';
import { obbVsCircle } from '../vehicles/physics.js';
import { SIDEWALK, CITY_H, CURB_H } from '../world/worldgen.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const angLerp = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

export async function loadCharacters(assets) {
  const loader = new GLTFLoader();
  const parse = buf => new Promise((res, rej) => loader.parse(buf, './', res, rej));
  const [sol, mic, rpm] = await Promise.all([parse(assets.mdl_Soldier), parse(assets.mdl_Michelle), parse(assets['mdl_readyplayer.me'])]);
  const sclips = Object.fromEntries(sol.animations.map(a => [a.name, a]));
  const src = { root: sol.scene, clips: sclips, tpose: sclips.TPose };
  const rm = retargetClips(src, { root: mic.scene, tpose: mic.animations.find(a => a.name === 'TPose') });
  const rr = retargetClips(src, { root: rpm.scene, tpose: null });
  const defs = {
    michelle: { name: 'سلمى', root: mic.scene, clips: rm.clips, yaw: rm.yaw, h: 1.68 },
    rpm: { name: 'يوسف', root: rpm.scene, clips: rr.clips, yaw: rr.yaw, h: 1.78 },
    soldier: { name: 'خالد', root: sol.scene, clips: { Idle: sclips.Idle, Walk: sclips.Walk, Run: sclips.Run }, yaw: facingOf(sol.scene), h: 1.8 },
  };
  for (const d of Object.values(defs)) {
    d.root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
    d.root.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(d.root);
    d.scale = d.h / Math.max(0.5, bb.max.y - bb.min.y); d.baseY = bb.min.y;
  }
  return defs;
}

export function makeActor(def, clone = true, tint = null) {
  const model = clone ? SkeletonUtils.clone(def.root) : def.root;
  if (tint) model.traverse(o => { if (o.isMesh && /Outfit|Top|Bottom|Shirt|Pants/i.test(o.material.name || '')) { o.material = o.material.clone(); o.material.color.multiply(tint); } });
  const holder = new THREE.Group(); holder.add(model); holder.scale.setScalar(def.scale); holder.position.y = -def.baseY * def.scale;
  const inner = new THREE.Group(); inner.add(holder); inner.rotation.y = -def.yaw;
  const group = new THREE.Group(); group.add(inner);
  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const n of ['Idle', 'Walk', 'Run']) { const a = mixer.clipAction(def.clips[n]); a.play(); a.setEffectiveWeight(n === 'Idle' ? 1 : 0); if (n !== 'Idle') a.timeScale = 0; actions[n] = a; }
  return { group, inner, model, mixer, actions, phase: 0, def, lean: 0 };
}

// المشي والركض: مقاطع مصوّرة من ممثل حقيقي (التقاط حركة). الوقوف والقفز والسقوط والهبوط: النموذج المحسوب في gait.js،
// مع انتقال ناعم بين الاثنين. o.clips: المقاطع وحدها (السباحة، الطرح أرضًا، الشخصيات البعيدة).
const WALK_V = 1.52, RUN_V = 4.14; // سرعة كل مقطع الطبيعية (متر/ثانية) — تُضبط عليها سرعة تشغيله فلا تنزلق القدمان
const CYCLE = 0.26;                // إزاحة الطور: صفر = لحظة ملامسة القدم اليسرى، كما في gait.js
const _lean = new THREE.Vector3();
export function animateActor(act, speed, dt, o = {}) {
  const r = rig(act);
  act.cspd = (act.cspd ?? speed) + (speed - (act.cspd ?? speed)) * Math.min(1, dt * 10);
  const v = act.cspd;
  const jumping = (o.air && ((o.vy || 0) > 1 || (o.airT || 0) > 0.12)) || o.crouch > 0.02 || o.land > 0.06;
  const want = r && !o.clips && (jumping || (v < 0.25 && !o.air)) ? 1 : 0;
  act.proc = o.clips ? 0 : (act.proc ?? want) + (want - (act.proc ?? want)) * Math.min(1, dt * (jumping ? 18 : 9));
  if (act.proc < 0.02 && !want) { act.proc = 0; act.airK = 0; }
  // الوضعية المحسوبة أولًا (إن لزمت)، تُحفظ ثم تُمزج فوق المقطع المصوّر
  let mixed = false;
  if (act.proc > 0) {
    mixed = gaitPose(act, speed, dt, o);
    if (mixed) {
      act.pose = act.pose || act.saved.map(() => new THREE.Quaternion());
      act.saved.forEach(([bone], i) => act.pose[i].copy(bone.quaternion));
      act.poseHips = (act.poseHips || new THREE.Vector3()).copy(r.B.Hips.position);
    }
  }
  if (r) { for (const [bone, q] of act.saved) bone.quaternion.copy(q); r.B.Hips.position.copy(act.hipsAt); }
  const wIdle = 1 - smooth(0.05, 0.9, v), wRun = smooth(2.0, 3.3, v) * (1 - wIdle), wWalk = Math.max(0, 1 - wIdle - wRun);
  const W = act.actions.Walk, R = act.actions.Run, dW = W.getClip().duration, dR = R.getClip().duration;
  const k = wRun / Math.max(1e-3, wRun + wWalk), sprint = smooth(4.4, 6.2, v);
  const stride = WALK_V * dW * (1 - k) + RUN_V * dR * (1 + 0.12 * sprint) * k;
  if (!mixed && !o.air) act.phase = (act.phase + dt * v / Math.max(0.3, stride)) % 1; // gaitPose يحرّك الطور بنفسه
  const t = (act.phase + CYCLE) % 1;
  W.time = t * dW; R.time = t * dR;
  act.actions.Idle.setEffectiveWeight(wIdle); W.setEffectiveWeight(wWalk); R.setEffectiveWeight(wRun);
  act.mixer.update(mixed ? 1e-6 : dt);
  if (r) {
    for (const [bone, q] of act.saved) q.copy(bone.quaternion);
    act.hipsAt.copy(r.B.Hips.position);
    if (!o.clips) { // ميل الجذع مع السرعة والتسارع
      const lean = k * (1 - wIdle) * (0.04 + 0.13 * sprint) + THREE.MathUtils.clamp(o.accel || 0, -8, 10) * 0.008 * (1 - wIdle);
      if (Math.abs(lean) > 0.005) {
        act.group.updateMatrixWorld(true);
        turnBone(r.B.Spine, _lean.set(1, 0, 0).applyQuaternion(act.group.quaternion), lean);
        const head = r.B.Neck || r.B.Head; if (head) turnBone(head, _lean, -lean * 0.7);
      }
    }
    if (mixed) {
      act.saved.forEach(([bone], i) => bone.quaternion.slerp(act.pose[i], act.proc));
      r.B.Hips.position.lerp(act.poseHips, act.proc);
    }
  }
  if (o.down) downPose(act, o.down);
}

// ---------------- player ----------------
const _res = {}, _items = [];
export class Player {
  constructor(def, scene, ground, statics) {
    this.act = makeActor(def, false); scene.add(this.act.group);
    this.ground = ground; this.statics = statics;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.heading = 0; this.vy = 0;
    this.state = 'foot'; this.car = null; this.grounded = true; this.swim = false; this.down = 0; this.speed = 0; this.isPlayer = true; this.r = 0.4;
    this.stepSurface = 'concrete';
  }
  get x() { return this.pos.x; } get z() { return this.pos.z; }
  place(x, z, h = 0) { this.pos.set(x, this.ground(x, z), z); this.heading = h; this.vel.set(0, 0, 0); this.vy = 0; }

  update(dt, inp, camYaw, cars) {
    const g = this.act.group;
    if (this.state === 'car') { this.sit(dt); return; }
    if (this.state === 'board') return; // posed by boarding.js
    g.visible = true;
    let mx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0), mz = (inp.fwd ? 1 : 0) - (inp.back ? 1 : 0);
    if (inp.ax !== undefined) { mx = inp.ax; mz = inp.ay; } // touch stick: analogue direction
    if (this.down > 0) { this.down -= dt; mx = mz = 0; }
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw), rx = -Math.cos(camYaw), rz = Math.sin(camYaw);
    let dx = fx * mz + rx * mx, dz = fz * mz + rz * mx; const dl = Math.hypot(dx, dz);
    const gy = this.ground(this.pos.x, this.pos.z);
    this.swim = gy < -1.35 && this.pos.y < -0.9;
    // السطح تحت القدم: الرمل يبطئ، والماء يبطئ بقدر عمقه
    const S = this.terrain ? this.terrain.at(this.pos.x, this.pos.z) : null;
    this.surf = S; this.depth = S && S.name === 'water' ? this.terrain.depth(this.pos.x, this.pos.z) : 0;
    const drag = !S || this.swim ? 1 : this.depth > 0 ? Math.max(0.45, S.walk - this.depth * 0.6) : S.walk;
    const target = dl < 0.01 ? 0 : this.swim ? (inp.sprint ? 2.8 : 1.7) : (inp.walk ? 1.55 : inp.sprint ? 6.2 : 3.5) * drag;
    if (dl > 0.01) { dx /= dl; dz /= dl; this.heading = angLerp(this.heading, Math.atan2(dx, dz), Math.min(1, dt * 10)); }
    const acc = this.grounded || this.swim ? 14 : 3;
    const slow = this.landT !== undefined && this.landHeavy > 0.3 ? 1 - 0.65 * this.landHeavy * (1 - smooth(0.05, this.landDur || 0.9, this.landT)) : 1;
    const tvx = dx * target * slow, tvz = dz * target * slow;
    this.vel.x += THREE.MathUtils.clamp(tvx - this.vel.x, -acc * dt, acc * dt);
    this.vel.z += THREE.MathUtils.clamp(tvz - this.vel.z, -acc * dt, acc * dt);
    if (this.down > 0) { this.vel.x *= 1 - Math.min(1, dt * 3); this.vel.z *= 1 - Math.min(1, dt * 3); }
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    // حافة العالم: البحر يحيط بالخريطة، ولا يُسبح بعده في الفراغ
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -2030, 2030); this.pos.z = THREE.MathUtils.clamp(this.pos.z, -2030, 2030);
    // vertical
    if (this.swim) { this.vy = 0; this.pos.y += (-1.25 + Math.sin(performance.now() / 600) * 0.05 - this.pos.y) * Math.min(1, dt * 4); this.grounded = false; }
    else {
      // from a standstill or a walk the knees load first; at a run you go straight off the stride
      // القفزة ٩٣ سم من الثبات و٩٩ سم من الجري (كانت ٧٦ سم)؛ jumped يفعّل وضعية تمدد الدفع في gait.js
      if (inp.jump && this.grounded && this.down <= 0 && !this.windup) { if (this.speed > 2.5) { this.vy = 6.6; this.grounded = false; this.jumped = true; } else this.windup = 1e-3; }
      if (this.windup) { this.windup += dt; if (this.windup >= 0.14 || !this.grounded) { if (this.grounded) { this.vy = 6.4; this.grounded = false; this.jumped = true; } this.windup = 0; } }
      // الرمل والماء يمتصان دفعة القفز
      if (this.jumped && !this.wasJumped && S) this.vy *= S.jump;
      this.wasJumped = this.jumped;
      this.vy -= 22 * dt; this.pos.y += this.vy * dt;
      const ng = this.ground(this.pos.x, this.pos.z);
      if (this.pos.y <= ng + 0.01) {
        if (!this.grounded && this.vy < -2.5) {
          // هبوط خفيف (ركبتان تلينان) ثم ثقيل (قرفصاء عميقة وذراعان للأمام وبطء في الحركة) ثم سقوط شديد من ارتفاع: يُسقط اللاعب أرضًا
          const imp = -this.vy; this.landHit = imp > 8 ? imp : 0; this.landT = 0; this.landK = THREE.MathUtils.clamp((imp - 2) / 6, 0.25, 1);
          this.landHeavy = smooth(8, 12.5, imp); this.landDur = 0.45 + 0.5 * this.landHeavy;
          if (imp > 14.5 && this.down <= 0) { this.down = this.downT0 = 1.8; this.downSgn = this.speed > 1 ? 1 : -1; this.vel.multiplyScalar(0.3); this.knocked = true; }
        }
        this.pos.y = ng; this.vy = 0; this.grounded = true; this.jumped = false;
      }
      else if (this.grounded && this.pos.y - ng < 0.45 && this.vy <= 0) { this.pos.y = ng; this.vy = 0; } // stick to slopes / curbs
      else this.grounded = false;
      this.airT = this.grounded ? 0 : (this.airT || 0) + dt;
      if (this.grounded) this.jumped = false;
    }
    // collisions with buildings, props and cars
    this.statics.query(this.pos.x - 1.5, this.pos.z - 1.5, this.pos.x + 1.5, this.pos.z + 1.5, _items);
    for (const it of _items) {
      if (this.pos.y > it.y1 || this.pos.y + 1.7 < it.y0) continue;
      if (it.type === 0) {
        const cx = Math.max(it.x0, Math.min(it.x1, this.pos.x)), cz = Math.max(it.z0, Math.min(it.z1, this.pos.z));
        let ex = this.pos.x - cx, ez = this.pos.z - cz, d = Math.hypot(ex, ez);
        if (d < this.r) {
          if (d < 1e-4) { const px = Math.min(this.pos.x - it.x0, it.x1 - this.pos.x), pz = Math.min(this.pos.z - it.z0, it.z1 - this.pos.z); if (px < pz) { ex = this.pos.x - it.x0 < it.x1 - this.pos.x ? -1 : 1; ez = 0; d = -px; } else { ez = this.pos.z - it.z0 < it.z1 - this.pos.z ? -1 : 1; ex = 0; d = -pz; } this.pos.x += ex * (this.r - d); this.pos.z += ez * (this.r - d); }
          else { this.pos.x += ex / d * (this.r - d); this.pos.z += ez / d * (this.r - d); }
        }
      } else {
        const ex = this.pos.x - it.x, ez = this.pos.z - it.z, d = Math.hypot(ex, ez), R = this.r + it.r;
        if (d < R && d > 1e-4) { this.pos.x += ex / d * (R - d); this.pos.z += ez / d * (R - d); }
      }
    }
    for (const c of cars) {
      if (Math.abs(c.pos.x - this.pos.x) > 8 || Math.abs(c.pos.z - this.pos.z) > 8 || this.pos.y > c.pos.y + c.spec.H) continue;
      const r = obbVsCircle(c.obb, this.pos.x, this.pos.z, this.r, _res);
      if (!r) continue;
      this.pos.x -= r.nx * r.d; this.pos.z -= r.nz * r.d;
      const cv = c.veh ? c.veh.vel.length() : c.v;
      if (cv > 4 && this.down <= 0) { this.down = this.downT0 = 2.2; const vx = c.veh ? c.veh.vel.x : Math.sin(c.heading) * c.v, vz = c.veh ? c.veh.vel.z : Math.cos(c.heading) * c.v; this.downSgn = Math.sin(this.heading) * vx + Math.cos(this.heading) * vz > 0 ? 1 : -1; this.vel.set(vx * 0.7, 0, vz * 0.7); this.vy = 3; this.grounded = false; this.knocked = true; }
    }
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    // pose
    g.position.copy(this.pos); g.rotation.set(0, this.heading, 0);
    // body language: bank into turns (the leaning, take-off and landing are posed in gait.js)
    const turn = this.prevHeading === undefined ? 0 : Math.atan2(Math.sin(this.heading - this.prevHeading), Math.cos(this.heading - this.prevHeading)) / Math.max(dt, 1e-3);
    this.prevHeading = this.heading;
    const accel = this.prevSpeed === undefined ? 0 : (this.speed - this.prevSpeed) / Math.max(dt, 1e-3); this.prevSpeed = this.speed;
    const run = this.grounded && !this.swim && this.down <= 0;
    const d0 = this.downT0 || 2.2, tD = d0 - this.down;
    const tilt = this.down > 0 ? (this.downSgn || -1) * Math.PI / 2 * smooth(0, 0.3, tD) * (1 - smooth(d0 - 0.95, d0 - 0.1, tD)) : this.swim ? -1.15 : 0;
    this.act.lean += (tilt - this.act.lean) * Math.min(1, dt * 8);
    const bank = run ? THREE.MathUtils.clamp(-turn * this.speed * 0.022, -0.2, 0.2) : 0;
    this.act.bank = (this.act.bank || 0) + (bank - (this.act.bank || 0)) * Math.min(1, dt * 6);
    this.act.inner.rotation.order = 'ZXY'; this.act.inner.rotation.x = this.act.lean; this.act.inner.rotation.z = this.act.bank;
    this.act.inner.position.y = this.swim ? 0.9 : this.down > 0 ? 0.25 * Math.min(1, Math.abs(this.act.lean) / 1.3) : 0;
    // landing: the knees give fast and recover slowly
    let land = 0;
    if (this.landT !== undefined) { const ld = this.landDur || 0.45; this.landT += dt; land = this.landK * (this.landT < 0.09 ? smooth(0, 0.09, this.landT) : 1 - smooth(0.09, ld, this.landT)); if (this.landT > ld) this.landT = undefined; }
    animateActor(this.act, this.down > 0 ? 0 : this.swim ? Math.max(this.speed, 0.6) * 1.4 : this.speed, dt, {
      clips: this.swim || this.down > 0, air: !this.grounded && !this.swim, vy: this.vy, accel, land,
      down: this.down > 0 ? { t: d0 - this.down, d0, sgn: this.downSgn || -1 } : undefined,
      crouch: this.windup ? smooth(0, 0.14, this.windup) : 0, ground: this.ground,
      airT: this.airT || 0, launch: this.jumped ? smooth(0, 0.05, this.airT || 0) * (1 - smooth(0.1, 0.24, this.airT || 0)) : 0, fall: smooth(8, 13, -this.vy),
      heavy: this.landT !== undefined ? (this.landHeavy || 0) : 0, hAbove: Math.max(0, this.pos.y - this.ground(this.pos.x, this.pos.z)),
    });
    this.stepSurface = this.surf ? this.surf.step : gy < 3.2 || this.ground === null ? 'sand' : 'concrete';
    // خطوة جديدة كل نحو ٧٥ سم مشيًا و١٫٢ م ركضًا: للأثر والرذاذ والصوت
    if (this.grounded && !this.swim && this.down <= 0 && this.speed > 0.4) {
      this.stride = (this.stride || 0) + this.speed * dt;
      const len = this.speed > 4.2 ? 1.25 : 0.72;
      if (this.stride >= len) {
        this.stride -= len; this.foot = -(this.foot || 1);
        const side = this.foot * 0.13;
        this.stepEvent = { x: this.pos.x - Math.cos(this.heading) * side, y: this.pos.y, z: this.pos.z + Math.sin(this.heading) * side, h: this.heading, speed: this.speed, surf: this.surf, depth: this.depth };
      }
    }
    // هبوط من قفزة: أثر ورذاذ أكبر
    if (this.grounded && this.wasAir > 0.25) this.stepEvent = { x: this.pos.x, y: this.pos.y, z: this.pos.z, h: this.heading, speed: 6, surf: this.surf, depth: this.depth, land: true };
    this.wasAir = this.grounded ? 0 : (this.wasAir || 0) + dt;
  }
}

// seated at the wheel: idle animation, then legs, arms and hands aimed in world space (works for every rig)
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
// scratch for the seated pose, which runs every frame while driving: nothing is allocated there
const _sUp = new THREE.Vector3(), _sTh = new THREE.Vector3(), _sSh = new THREE.Vector3(), _sSeat = new THREE.Vector3(), _sHp = new THREE.Vector3(), _sHand = new THREE.Vector3(), _sSh2 = new THREE.Vector3(), _sTo = new THREE.Vector3(), _sUp2 = new THREE.Vector3(), _sOff = new THREE.Vector3(), _sEl = new THREE.Vector3();
const SEAT_SIDES = [['Left', 1], ['Right', -1]];
const UP_Y = new THREE.Vector3(0, 1, 0);
const BONES = ['Hips', 'Spine', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand', 'Head'];
Player.prototype.findBones = function () {
  if (!this.bones) {
    const B = {}; this.act.model.traverse(o => { if (o.isBone) for (const k of BONES) if (o.name.endsWith(k) && !B[k]) B[k] = o; });
    this.bones = B;
  }
  return this.bones;
};
Player.prototype.hasRig = function () { const B = this.findBones(); return !!(B.Hips && B.LeftUpLeg && B.LeftArm && B.LeftForeArm && B.LeftHand && B.RightArm && B.RightForeArm && B.RightHand); };
// the mixer only rewrites a bone when its value changes, so hand it back its own last pose before posing by hand
Player.prototype.restPose = function () { if (this.base) { for (const [b, q] of this.base) b.quaternion.copy(q); if (this.baseHips) this.bones.Hips.position.copy(this.baseHips); } };
Player.prototype.idlePose = function (dt, speed = 0) {
  this.restPose();
  animateActor(this.act, speed, dt);
  if (!this.base) this.base = Object.values(this.findBones()).map(b => [b, new THREE.Quaternion()]);
  for (const [b, q] of this.base) q.copy(b.quaternion);
  if (this.bones.Hips) this.baseHips = (this.baseHips || new THREE.Vector3()).copy(this.bones.Hips.position);
  this.act.inner.rotation.x = 0; this.act.inner.rotation.z = 0; this.act.bank = 0; this.act.inner.position.y = 0; this.act.lean = 0;
};
Player.prototype.standPose = function (pos, heading, dt, speed) {
  const g = this.act.group; g.visible = true;
  this.idlePose(dt, speed);
  g.position.copy(pos); g.rotation.set(0, heading, 0); g.updateMatrixWorld(true);
  this.heading = heading;
};
// sitting at `seatX` across the cabin; hands on the wheel only in the driver's seat
Player.prototype.seatPose = function (c, dt, seatX = c.spec.seat.x, drive = true) {
  const g = this.act.group, s = c.spec.seat, B = this.findBones();
  g.visible = !(this.hideInCar && this.state === 'car');
  if (!B.Hips || !B.LeftUpLeg || !B.LeftArm) { g.visible = false; return; }
  this.idlePose(dt);
  g.position.copy(c.pos); g.quaternion.copy(c.quat); g.updateMatrixWorld(true);
  const fwd = _v3.set(0, 0, 1).applyQuaternion(c.quat), up = _sUp.set(0, 1, 0).applyQuaternion(c.quat);
  const thigh = _sTh.copy(fwd).multiplyScalar(0.97).addScaledVector(up, 0.12).normalize(), shin = _sSh.copy(fwd).multiplyScalar(0.35).addScaledVector(up, -0.94).normalize();
  for (const sd of ['Left', 'Right']) { aimBone(B[sd + 'UpLeg'], B[sd + 'Leg'], thigh); if (B[sd + 'Foot']) aimBone(B[sd + 'Leg'], B[sd + 'Foot'], shin); }
  // hips onto the seat cushion
  const seatW = _sSeat.set(seatX, s.hipY, s.hipZ).applyQuaternion(c.quat).add(c.pos);
  B.Hips.updateWorldMatrix(true, false); const hp = B.Hips.getWorldPosition(_sHp);
  g.position.add(seatW.sub(hp)); g.updateMatrixWorld(true);
  if (c.spec.H < 1.4 && B.Spine) turnBone(B.Spine, _v1.set(1, 0, 0).applyQuaternion(c.quat).clone(), -0.24); // recline under a low roof
  // hands on the wheel at ten-to-two, or resting on the knees
  for (const [sd, sx] of SEAT_SIDES) {
    if (!B[sd + 'ForeArm'] || !B[sd + 'Hand']) continue;
    const hand = (drive ? _sHand.set(seatX + sx * 0.16, s.wheelY + 0.06, s.wheelZ - 0.05) : _sHand.set(seatX + sx * 0.14, s.hipY + 0.12, s.hipZ + 0.3)).applyQuaternion(c.quat).add(c.pos);
    const sh = B[sd + 'Arm'].getWorldPosition(_sSh2), to = _sTo.copy(hand).sub(sh);
    const upper = _sUp2.copy(to).normalize().addScaledVector(up, -0.35).add(_sOff.set(sx * 0.12, 0, 0).applyQuaternion(c.quat)).normalize();
    aimBone(B[sd + 'Arm'], B[sd + 'ForeArm'], upper);
    const el = B[sd + 'ForeArm'].getWorldPosition(_sEl);
    aimBone(B[sd + 'ForeArm'], B[sd + 'Hand'], hand.sub(el).normalize());
  }
};
// k = 0 standing in the doorway (at `from`), 1 seated. The leg nearer the front of the cabin goes in first,
// and the back bends to clear the roof.
Player.prototype.blendSeat = function (c, from, k, dt, seatX, side) {
  k = Math.min(1, Math.max(0, k));
  const g = this.act.group, B = this.findBones();
  this.seatPose(c, dt, seatX, side > 0);
  const seated = g.position.clone(), q1 = new Map(Object.values(B).map(b => [b, b.quaternion.clone()]));
  this.restPose();
  g.position.copy(from); g.rotation.set(0, c.heading, 0);
  const first = side > 0 ? 'Right' : 'Left', second = side > 0 ? 'Left' : 'Right';
  for (const [name, b] of Object.entries(B)) {
    const w = name.startsWith(first) && /Leg|Foot/.test(name) ? smooth(0, 0.6, k) : name.startsWith(second) && /Leg|Foot/.test(name) ? smooth(0.45, 1, k) : smooth(0.1, 0.9, k);
    b.quaternion.slerp(q1.get(b), w);
  }
  const flat = smooth(0.05, 0.85, k);
  g.position.lerp(seated, flat);
  g.position.y = from.y + (seated.y - from.y) * smooth(0, 0.55, k); // hips drop before they move across
  g.updateMatrixWorld(true);
  const duck = Math.sin(Math.PI * Math.min(1, k * 1.1));
  if (B.Spine) turnBone(B.Spine, _v3.set(1, 0, 0).applyQuaternion(c.quat), 0.55 * duck);
  this.heading = c.heading;
};
// move the nearer hand (or the given side's) towards a point, by weight w
Player.prototype.reach = function (target, w, side = 0) {
  if (w <= 0.001) return;
  const B = this.findBones(), g = this.act.group; g.updateMatrixWorld(true);
  const dist = sd => B[sd + 'Arm'].getWorldPosition(new THREE.Vector3()).distanceTo(target);
  const sd = side ? (side > 0 ? 'Left' : 'Right') : dist('Left') < dist('Right') ? 'Left' : 'Right';
  const arm = B[sd + 'Arm'], fore = B[sd + 'ForeArm'], hand = B[sd + 'Hand'];
  const a0 = arm.quaternion.clone(), f0 = fore.quaternion.clone();
  const sh = arm.getWorldPosition(new THREE.Vector3());
  aimBone(arm, fore, target.clone().sub(sh).normalize().addScaledVector(UP_Y, -0.25).normalize());
  const el = fore.getWorldPosition(new THREE.Vector3());
  aimBone(fore, hand, target.clone().sub(el).normalize());
  w = Math.min(1, w);
  arm.quaternion.slerpQuaternions(a0, arm.quaternion.clone(), w); fore.quaternion.slerpQuaternions(f0, fore.quaternion.clone(), w);
};
Player.prototype.sit = function (dt) { this.seatPose(this.car, dt); };

// ---------------- pedestrians ----------------
export class Peds {
  constructor(defs, scene, city, ground, max = 24) {
    this.defs = Object.values(defs); this.scene = scene; this.city = city; this.ground = ground; this.max = max;
    this.list = []; this.R = Math.random;
    this.loops = city.blocks.map(b => { const ins = SIDEWALK / 2 + 0.6, x0 = b.x0 + ins, x1 = b.x1 - ins, z0 = b.z0 + ins, z1 = b.z1 - ins; return { x0, x1, z0, z1, P: 2 * (x1 - x0 + z1 - z0) }; });
    this.pool = []; // re-usable actors per def
  }
  prewarm() {
    for (let i = 0; i < this.max; i++) {
      const def = this.defs[i % this.defs.length];
      const tint = new THREE.Color().setHSL(this.R(), 0.4 + this.R() * 0.4, 0.45 + this.R() * 0.3);
      const act = makeActor(def, true, tint); act.group.visible = false; this.pool.push(act); this.scene.add(act.group);
    }
  }
  loopPos(L, u, out) {
    const w = L.x1 - L.x0, d = L.z1 - L.z0; u = ((u % L.P) + L.P) % L.P;
    if (u < w) { out.x = L.x0 + u; out.z = L.z0; out.h = Math.PI / 2; }
    else if ((u -= w) < d) { out.x = L.x1; out.z = L.z0 + u; out.h = 0; }
    else if ((u -= d) < w) { out.x = L.x1 - u; out.z = L.z1; out.h = -Math.PI / 2; }
    else { u -= w; out.x = L.x0; out.z = L.z1 - u; out.h = Math.PI; }
    return out;
  }
  spawn(focus) {
    for (let t = 0; t < 6; t++) {
      const li = Math.floor(this.R() * this.loops.length), L = this.loops[li];
      const u = this.R() * L.P, p = this.loopPos(L, u, {});
      const d = Math.hypot(p.x - focus.x, p.z - focus.z); if (d < 40 || d > 125) continue;
      const r = this.R(), def = this.defs.find(x => x.name === (r < 0.25 ? 'سلمى' : r < 0.7 ? 'يوسف' : 'خالد')) || this.defs[0];
      let act = this.pool.find(a => a.def === def && !a.used);
      if (!act) {
        const tint = new THREE.Color().setHSL(this.R(), 0.4 + this.R() * 0.4, 0.45 + this.R() * 0.3);
        act = makeActor(def, true, tint); this.pool.push(act); this.scene.add(act.group);
      }
      act.used = true; act.group.visible = true;
      const ped = { act, L, u, dir: this.R() < 0.5 ? 1 : -1, sp: 1.15 + this.R() * 0.35, x: p.x, z: p.z, y: CITY_H + CURB_H, h: 0, flee: 0, down: 0, vx: 0, vz: 0, r: 0.4, lean: 0, wait: 0 };
      this.list.push(ped); return ped;
    }
    return null;
  }
  update(dt, focus, cars, events) {
    if (this.list.length < this.max) this.spawn(focus);
    for (const e of events) if (e.type === 'crash' || e.type === 'horn') for (const p of this.list) if (Math.hypot(p.x - e.x, p.z - e.z) < (e.type === 'horn' ? 14 : 30)) p.flee = 6;
    const tmp = {};
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      const dist = Math.hypot(p.x - focus.x, p.z - focus.z);
      if (dist > 150) { p.act.used = false; p.act.group.visible = false; this.list.splice(i, 1); continue; }
      let speed = 0;
      if (p.down > 0) {
        p.down -= dt; p.x += p.vx * dt; p.z += p.vz * dt; p.vx *= 1 - Math.min(1, dt * 2.5); p.vz *= 1 - Math.min(1, dt * 2.5);
        if (p.down <= 0) { p.flee = 6; const L = p.L; p.u = this.nearestU(L, p.x, p.z); }
      } else {
        if (p.wait > 0) p.wait -= dt;
        else {
          speed = p.flee > 0 ? 4.3 : p.sp; if (p.flee > 0) p.flee -= dt;
          p.u += p.dir * speed * dt;
          const q = this.loopPos(p.L, p.u, tmp);
          p.x += (q.x - p.x) * Math.min(1, dt * 6); p.z += (q.z - p.z) * Math.min(1, dt * 6);
          p.h = angLerp(p.h, q.h + (p.dir < 0 ? Math.PI : 0), Math.min(1, dt * 8));
          if (p.flee <= 0 && Math.random() < dt * 0.02) p.wait = 2 + Math.random() * 4;
        }
        // cars
        for (const c of cars) {
          if (Math.abs(c.pos.x - p.x) > 7 || Math.abs(c.pos.z - p.z) > 7) continue;
          const cv = c.veh ? c.veh.vel.length() : c.v;
          const r = obbVsCircle(c.obb, p.x, p.z, p.r, _res);
          if (r && cv > 3) { p.down = 3.6; const vx = c.veh ? c.veh.vel.x : Math.sin(c.heading) * c.v, vz = c.veh ? c.veh.vel.z : Math.cos(c.heading) * c.v; p.vx = vx * 0.6 + r.nx * -2; p.vz = vz * 0.6 + r.nz * -2; p.sgn = Math.sin(p.h) * vx + Math.cos(p.h) * vz > 0 ? 1 : -1; events.push({ type: 'knock', x: p.x, z: p.z }); }
          else if (r) { p.x -= r.nx * r.d; p.z -= r.nz * r.d; }
          else if (cv > 9 && Math.hypot(c.pos.x - p.x, c.pos.z - p.z) < 9) p.flee = 5;
        }
        if (p.flee > 0 && Math.abs(focus.x - p.x) + Math.abs(focus.z - p.z) < 40) {
          const q = this.loopPos(p.L, p.u + p.dir, tmp); if (Math.hypot(q.x - focus.x, q.z - focus.z) < dist) p.dir = -p.dir;
        }
      }
      p.y = this.ground(p.x, p.z);
      const g = p.act.group; g.position.set(p.x, p.y, p.z); g.rotation.set(0, p.h, 0);
      // المشاة خلف الكاميرا لا يُرسمون ولا تُحرَّك هياكلهم (حركتهم على الأرض مستمرة)
      const v = this.view, vx = v ? p.x - v.cx : 0, vz = v ? p.z - v.cz : 0, vd = Math.hypot(vx, vz);
      g.visible = !v || vd < 14 || vx * v.x + vz * v.z >= v.cos * vd;
      const tilt = p.down > 0 ? (p.sgn || -1) * Math.PI / 2 * smooth(0, 0.3, 3.6 - p.down) * (1 - smooth(2.65, 3.5, 3.6 - p.down)) : 0;
      p.lean += (tilt - p.lean) * Math.min(1, dt * 8); p.act.inner.rotation.x = p.lean; p.act.inner.position.y = p.down > 0 ? 0.2 * Math.min(1, Math.abs(p.lean) / 1.3) : 0;
      const castNow = dist < 45; if (p.cast !== castNow) { p.cast = castNow; p.act.model.traverse(o => { if (o.isMesh) o.castShadow = castNow; }); }
      // animation LOD: far peds update at a lower rate
      p.acc = (p.acc || 0) + dt;
      if (g.visible && (dist < 60 || p.acc > 0.1)) { animateActor(p.act, speed, p.acc, { clips: dist > 28 || p.down > 0, down: p.down > 0 && dist < 50 ? { t: 3.6 - p.down, d0: 3.6, sgn: p.sgn || -1 } : undefined }); p.acc = 0; }
    }
  }
  nearestU(L, x, z) {
    const cx = Math.max(L.x0, Math.min(L.x1, x)), cz = Math.max(L.z0, Math.min(L.z1, z));
    const dl = [Math.abs(cz - L.z0), Math.abs(cx - L.x1), Math.abs(cz - L.z1), Math.abs(cx - L.x0)];
    const k = dl.indexOf(Math.min(...dl)), w = L.x1 - L.x0, d = L.z1 - L.z0;
    return k === 0 ? cx - L.x0 : k === 1 ? w + cz - L.z0 : k === 2 ? w + d + L.x1 - cx : 2 * w + d + L.z1 - cz;
  }
  obstacles(out) { for (const p of this.list) out.push(p); return out; }
}
