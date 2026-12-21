// Getting in and out of a car: walk to the door, pull it open, slide into the seat, shut it (and the reverse).
// While this runs player.state is 'board' and the character is posed here, relative to the car, on every frame.
// Sides: 1 = the car's left (driver, +x), -1 = its right (used when the driver's side is blocked or nearer).
import * as THREE from 'three';

const ease = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const angLerp = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
const UP = new THREE.Vector3(0, 1, 0);
const _c = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _qs = new THREE.Quaternion();
const OPEN = 0.5, STEP = 0.45, SIT = 0.8, SHUT = 0.45, SLIDE = 0.55, REACH = 0.28;

export class Boarding {
  // done(car, 'in' | 'out') is called when the animation has finished
  constructor(player, cars, statics, ground, audio, done) {
    Object.assign(this, { player, cars, statics, ground, audio, done });
    this.job = null;
  }

  get busy() { return !!this.job; }

  // points in the car's own frame
  spots(car, side) {
    const key = side > 0 ? 'l' : 'r', d = car.spec.doors[key], W = car.spec.W, s = car.spec.seat;
    const hx = Math.abs(d.hinge[0]), out = Math.max(hx + 0.5, W / 2 + 0.42);
    return {
      key, d,
      pull: new THREE.Vector3(side * out, 0, d.zr - 0.06),                           // where you stand to pull the handle
      doorway: new THREE.Vector3(side * (hx + 0.3), 0, Math.min(s.hipZ + 0.08, d.zf - 0.65)), // behind the open door
      handle: new THREE.Vector3(side * (hx + 0.06), car.spec.seat.wheelY - 0.02, d.zr + 0.17),
    };
  }
  world(car, v, out = new THREE.Vector3()) { return out.copy(v).applyQuaternion(car.quat).add(car.pos); }
  floorAt(car, v) { const w = this.world(car, v); w.y = this.ground(w.x, w.z); return w; }

  blocked(car, side) {
    const p = this.floorAt(car, this.spots(car, side).pull), x = p.x, z = p.z;
    const items = this.statics.query(x - 0.5, z - 0.5, x + 0.5, z + 0.5, []);
    if (items.some(it => p.y + 1.6 > it.y0 && p.y + 0.2 < it.y1 && (it.type === 0 ? x > it.x0 - 0.25 && x < it.x1 + 0.25 && z > it.z0 - 0.25 && z < it.z1 + 0.25 : Math.hypot(x - it.x, z - it.z) < it.r + 0.25))) return true;
    return this.cars.cars.some(o => o !== car && Math.hypot(o.pos.x - x, o.pos.z - z) < o.spec.W / 2 + 0.2);
  }

  canAnimate(car) { return !!(car.spec.open && car.spec.doors && car.spec.seat && this.player.hasRig()); }

  // ---------- start ----------
  enter(car) {
    if (!this.canAnimate(car)) return false;
    const p = this.player;
    // which side is the player on, in the car's frame
    _a.copy(p.pos).sub(car.pos).applyQuaternion(_q.copy(car.quat).invert());
    let side = _a.x < -car.spec.W * 0.3 && car.spec.doors.r ? -1 : 1;
    if (!car.spec.doors[side > 0 ? 'l' : 'r'] || this.blocked(car, side)) side = -side;
    if (!car.spec.doors[side > 0 ? 'l' : 'r'] || this.blocked(car, side)) return false;
    const sp = this.spots(car, side), path = [];
    // go round the nose or the tail instead of through the body
    if (_a.x * side < car.spec.W / 2) {
      const end = _a.z > 0 ? car.spec.zmax + 0.55 : car.spec.zmin - 0.55, wide = car.spec.W / 2 + 0.55;
      if (_a.x * side < -car.spec.W * 0.2) path.push(new THREE.Vector3(-side * wide, 0, end));
      path.push(new THREE.Vector3(side * wide, 0, end));
    }
    path.push(sp.pull);
    p.state = 'board'; p.vel.set(0, 0, 0); p.vy = 0; p.speed = 0;
    this.job = { kind: 'in', car, side, sp, path, phase: 'walk', t: 0, from: p.pos.clone(), heading: p.heading, total: 0 };
    return true;
  }

  exit(car) {
    if (!this.canAnimate(car)) return false;
    let side = 1;
    if (!car.spec.doors.l || this.blocked(car, 1)) side = -1;
    if (!car.spec.doors[side > 0 ? 'l' : 'r'] || this.blocked(car, side)) return false;
    const p = this.player;
    p.state = 'board'; p.car = car; p.speed = 0;
    this.job = { kind: 'out', car, side, sp: this.spots(car, side), phase: side > 0 ? 'open' : 'slide', t: 0, total: 0 };
    p.pos.copy(this.floorAt(car, this.job.sp.doorway)); // the camera and the traffic follow this
    if (side > 0) this.startDoor(1);
    return true;
  }

  // stop where we are (teleport, the car sinking or being thrown away)
  cancel() {
    const j = this.job; if (!j) return;
    this.job = null;
    const p = this.player, car = j.car;
    if (car.door) this.cars.openDoor(car, car.door.side, 0, 0.2);
    p.restPose(); p.state = 'foot'; p.car = null;
    if (j.kind === 'out' || j.phase !== 'walk') { const w = this.floorAt(car, j.sp.pull); p.place(w.x, w.z, car.heading); }
    this.done(car, 'cancel');
  }

  startDoor(to) {
    const j = this.job;
    this.cars.openDoor(j.car, j.sp.key, to, to ? OPEN : SHUT);
    if (to) this.audio.play('door', 0.8, 1.05, j.car.pos);
  }

  next(phase) { this.job.phase = phase; this.job.t = 0; }

  // ---------- per frame ----------
  update(dt, input) {
    const j = this.job; if (!j) return;
    const p = this.player, car = j.car;
    j.t += dt; j.total += dt;
    if (car.veh) { const v = car.veh; v.input.throttle = 0; v.input.steer = 0; v.input.handbrake = 1; car.sleep = 0; }
    // knocked away from the car, or the car is on its side: give up
    if (car.veh && car.veh.up.y < 0.6) return this.cancel();
    const face = car.heading - j.side * Math.PI / 2; // turned to the car, from beside it
    const doorway = () => this.floorAt(car, j.sp.doorway);
    const seatX = j.side * Math.abs(car.spec.seat.x);

    switch (j.phase) {
      case 'walk': {
        if (j.total > 0.25 && (input.fwd || input.back || input.left || input.right)) return this.cancel(); // changed your mind
        const target = this.floorAt(car, j.path[0]);
        const dx = target.x - p.pos.x, dz = target.z - p.pos.z, dist = Math.hypot(dx, dz);
        const speed = j.path.length > 1 || dist > 1.2 ? 2.6 : 1.5;
        const step = Math.min(dist, speed * dt);
        if (dist > 1e-3) { p.pos.x += dx / dist * step; p.pos.z += dz / dist * step; }
        p.pos.y = this.ground(p.pos.x, p.pos.z);
        j.heading = angLerp(j.heading, dist > 0.15 ? Math.atan2(dx, dz) : face, Math.min(1, dt * 12));
        p.speed = dist > 0.06 ? speed : 0;
        p.standPose(p.pos, j.heading, dt, p.speed);
        if (dist - step < 0.04) { j.path.shift(); if (!j.path.length) this.next('open'), this.startDoor(1); }
        if (j.total > 8) return this.cancel();
        break;
      }
      case 'open': {
        if (j.kind === 'in') { // hand on the handle while the door comes with it
          j.heading = angLerp(j.heading, face + j.side * 0.35, Math.min(1, dt * 10));
          p.pos.copy(this.floorAt(car, j.sp.pull)); p.speed = 0;
          p.standPose(p.pos, j.heading, dt, 0);
          p.reach(this.handleWorld(j), ease(j.t / REACH) * (1 - ease((j.t - OPEN) / 0.15)));
          if (j.t > OPEN + 0.1) this.next('step');
        } else { // seated: push the door out
          p.seatPose(car, dt, seatX, j.side > 0);
          p.reach(this.handleWorld(j), ease(j.t / REACH) * (1 - ease((j.t - OPEN) / 0.15)), j.side);
          if (j.t > OPEN) this.next('rise');
        }
        break;
      }
      case 'step': { // in: from the handle to the doorway, turning to face forwards. out: the other way, turning to the door
        const k = ease(j.t / STEP), a = this.floorAt(car, j.sp.pull), b = doorway();
        const from = j.kind === 'in' ? a : b, to = j.kind === 'in' ? b : a;
        p.pos.lerpVectors(from, to, k);
        const h0 = j.kind === 'in' ? face + j.side * 0.35 : car.heading, h1 = j.kind === 'in' ? car.heading : face + j.side * 0.35;
        j.heading = angLerp(h0, h1, k);
        p.speed = 1.1 * Math.sin(Math.PI * Math.min(1, j.t / STEP));
        p.standPose(p.pos, j.heading, dt, p.speed);
        if (j.t >= STEP) { if (j.kind === 'in') this.next('sit'); else { this.next('shut'); this.startDoor(0); } }
        break;
      }
      case 'sit': {
        const k = j.t / SIT;
        p.pos.copy(doorway()); p.speed = 0;
        p.blendSeat(car, p.pos, k, dt, seatX, j.side);
        this.brace(j, k);
        if (k >= 1) { this.next('shut'); this.startDoor(0); }
        break;
      }
      case 'rise': {
        const k = j.t / SIT;
        p.pos.copy(doorway());
        p.blendSeat(car, p.pos, 1 - k, dt, seatX, j.side);
        this.brace(j, 1 - k);
        if (k >= 1) this.next('step');
        break;
      }
      case 'shut': {
        if (j.kind === 'in') {
          p.seatPose(car, dt, seatX, j.side > 0);
          p.reach(this.handleWorld(j), Math.sin(Math.PI * Math.min(1, j.t / SHUT)), j.side);
          if (!car.door) { if (j.side < 0) this.next('slide'); else return this.finish(); }
        } else {
          p.pos.copy(this.floorAt(car, j.sp.pull)); p.speed = 0;
          p.standPose(p.pos, j.heading, dt, 0);
          p.reach(this.handleWorld(j), Math.sin(Math.PI * Math.min(1, j.t / SHUT)));
          if (!car.door) return this.finish();
        }
        break;
      }
      case 'slide': { // across the cabin, between the passenger side and the wheel
        const k = ease(j.t / SLIDE), a = Math.abs(car.spec.seat.x);
        const x = j.kind === 'in' ? -a + 2 * a * k : a - 2 * a * k;
        p.seatPose(car, dt, x, false);
        if (j.t >= SLIDE) { if (j.kind === 'in') return this.finish(); this.next('open'); this.startDoor(1); }
        break;
      }
    }
  }

  // a hand on the edge of the roof while the body goes down into the seat (or comes up out of it)
  brace(j, k) {
    const car = j.car, d = j.sp.d;
    const edge = this.world(car, _c.set(j.side * (Math.abs(car.spec.seat.x) + 0.24), d.top + 0.02, d.zr + 0.28));
    this.player.reach(edge, Math.sin(Math.PI * Math.min(1, Math.max(0, k))) * 0.9, -j.side);
  }

  // the handle swings with the door
  handleWorld(j) {
    const [hx, hz] = j.car.spec.doors[j.sp.key].hinge;
    _b.copy(j.sp.handle); _b.x -= hx; _b.z -= hz;
    _b.applyQuaternion(_qs.setFromAxisAngle(UP, this.cars.doorAngle(j.car)));
    _b.x += hx; _b.z += hz;
    return this.world(j.car, _b);
  }

  finish() {
    const j = this.job, p = this.player, car = j.car;
    this.job = null;
    if (car.veh) car.veh.input.handbrake = 0;
    if (j.kind === 'in') { p.state = 'car'; p.car = car; }
    else { p.restPose(); p.state = 'foot'; p.car = null; p.place(p.pos.x, p.pos.z, j.heading); p.prevHeading = undefined; p.prevSpeed = undefined; }
    this.done(car, j.kind);
  }
}
