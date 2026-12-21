// Car effects: tyre skid marks left on the ground and tyre smoke while sliding or braking hard.
// وأثر التضاريس: أخاديد الإطارات وآثار الأقدام في الرمل، ونثار الرمل، ورذاذ الماء وتموجاته.
import * as THREE from 'three';
import { WET, puddleAt } from '../world/wet.js';

const MAX_MARKS = 1400, MAX_SMOKE = 2600, MAX_RUTS = 2600, MAX_PRINTS = 160, RIPPLES = 18;
const SOFT = { sand: 1, beach: 1, wetsand: 1, dirt: 1 };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _n = new THREE.Vector3(), _qy = new THREE.Quaternion();

export class CarFX {
  constructor(scene, ground) {
    this.ground = ground;
    // skid marks: flat dark strips in a ring buffer (the oldest are overwritten)
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const cv = document.createElement('canvas'); cv.width = 32; cv.height = 64; const x = cv.getContext('2d');
    const gr = x.createLinearGradient(0, 0, 32, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.8, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 32, 64);
    for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(0,0,0,${0.15 + Math.random() * 0.3})`; x.fillRect(Math.random() * 32, Math.random() * 64, 2, 1 + Math.random() * 3); } // tread grain
    const tex = new THREE.CanvasTexture(cv); tex.wrapT = THREE.RepeatWrapping;
    this.marks = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0x0b0b0b, alphaMap: tex, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), MAX_MARKS);
    this.marks.count = 0; this.marks.frustumCulled = false; this.marks.renderOrder = 1; this.marks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.marks);
    this.markHead = 0; this.markN = 0;
    // أخاديد الإطارات في الرمل وآثار الأقدام: حلقتان تُستبدل أقدم عناصرهما
    const decal = (alphaMap, color, opacity, max) => {
      const m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color, alphaMap, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), max);
      m.count = 0; m.frustumCulled = false; m.renderOrder = 1; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.userData.head = 0; scene.add(m); return m;
    };
    this.ruts = decal(tex, 0x4a3018, 0.5, MAX_RUTS);
    const fc = document.createElement('canvas'); fc.width = 32; fc.height = 64; const f = fc.getContext('2d');
    f.fillStyle = '#000'; f.fillRect(0, 0, 32, 64); f.fillStyle = '#fff'; f.filter = 'blur(2px)';
    f.beginPath(); f.ellipse(16, 22, 10, 17, 0, 0, 7); f.fill(); f.beginPath(); f.ellipse(16, 50, 8, 9, 0, 0, 7); f.fill();
    this.prints = decal(new THREE.CanvasTexture(fc), 0x4a3018, 0.55, MAX_PRINTS);
    // تموجات الماء حول القدم والعجلة
    const ring = new THREE.RingGeometry(0.82, 1, 28).rotateX(-Math.PI / 2);
    this.ripples = Array.from({ length: RIPPLES }, () => {
      const m = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: 0xdff4f4, transparent: true, opacity: 0, depthWrite: false }));
      m.visible = false; m.renderOrder = 3; scene.add(m); return m;
    });
    this.ripHead = 0;
    // smoke: soft round particles that grow, rise and fade
    const pos = new Float32Array(MAX_SMOKE * 3), age = new Float32Array(MAX_SMOKE).fill(99), seed = new Float32Array(MAX_SMOKE);
    for (let i = 0; i < MAX_SMOKE; i++) seed[i] = Math.random();
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('aAge', new THREE.BufferAttribute(age, 1).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    sg.setAttribute('aDust', new THREE.BufferAttribute(new Float32Array(MAX_SMOKE), 1).setUsage(THREE.DynamicDrawUsage));
    this.smokeMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uScale: { value: 600 }, uLight: { value: 1 } },
      vertexShader: `attribute float aAge; attribute float aSeed; attribute float aDust; varying float vA; varying float vD; uniform float uScale;
        void main() {
          float life = aDust < -2.5 ? 0.35 + 0.3 * aSeed : aDust < -1.5 ? 0.3 + 0.25 * aSeed : aDust < -0.5 ? 0.6 + 0.5 * aSeed : aDust > 2.5 ? 0.7 + 0.5 * aSeed : aDust > 1.5 ? 0.5 + 0.35 * aSeed : 2.2 + aSeed;
          float t = clamp(aAge / life, 0.0, 1.0);
          vA = aAge < life ? (1.0 - t) * smoothstep(0.0, 0.08, t) * 0.55 : 0.0; vD = aDust;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float size = aDust > 2.5 ? 0.045 + 0.075 * aSeed + 0.07 * sqrt(t) : aDust > 1.5 ? 0.14 + 0.5 * sqrt(t) : aDust > 0.5 ? 0.5 + 3.2 * sqrt(t) : 0.8 + 4.5 * sqrt(t);
          if (aDust > 2.5) vA = step(0.0, t) * step(t, 1.0) * (1.0 - t * t) * 2.2;
          else if (aDust > 1.5) vA *= 1.5;
          if (aDust < -1.5) { size = 0.022 + 0.03 * aSeed; vA = aAge < life ? 0.75 * (1.0 - t * t) : 0.0;     // a raindrop bouncing
            if (aDust < -2.5) { size = 0.04 + 0.11 * aSeed * aSeed; vA *= 0.8; } }               // water thrown from a puddle
          else if (aDust < -0.5) { size = 0.5 + 2.2 * sqrt(t); vA *= 0.24; }                              // tyre mist on a wet road
          vA *= smoothstep(1.0, 4.5, -mv.z); // الغبار الملاصق للكاميرا يتلاشى فلا يملأ الشاشة بمربع
          gl_PointSize = vA > 0.0 ? min(size * uScale / -mv.z, 420.0) : 0.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying float vA; varying float vD; uniform float uLight;
        void main() {
          vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0;
          float a = (1.0 - r) * vA; if (a <= 0.003) discard;
          vec3 c = vD < -0.5 ? (vD < -1.5 ? vec3(0.86, 0.91, 0.96) : vec3(0.72, 0.76, 0.81)) : vD > 2.5 ? vec3(0.4, 0.22, 0.1) : vD > 1.5 ? vec3(0.86, 0.94, 0.97) : mix(vec3(0.8, 0.79, 0.77), vec3(0.66, 0.42, 0.23), vD);
          gl_FragColor = vec4(c * (vD < -0.5 ? min(uLight, 0.95) : uLight), a * (vD > 0.5 ? 1.15 : 1.0));
        }`,
    });
    this.smoke = new THREE.Points(sg, this.smokeMat); this.smoke.frustumCulled = false; this.smoke.renderOrder = 6;
    scene.add(this.smoke);
    this.smokeHead = 0; this.vel = new Float32Array(MAX_SMOKE * 3);
  }

  addMark(ax, ay, az, bx, by, bz, w) {
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz); if (len < 0.05) return;
    _p.set((ax + bx) / 2, (ay + by) / 2 + 0.035, (az + bz) / 2);
    _q.setFromAxisAngle(_up, Math.atan2(dx, dz));
    _m.compose(_p, _q, _s.set(w, 1, len + 0.04));
    this.marks.setMatrixAt(this.markHead, _m);
    this.markHead = (this.markHead + 1) % MAX_MARKS; this.markN = Math.min(MAX_MARKS, this.markN + 1);
    this.marks.count = this.markN; this.marks.instanceMatrix.needsUpdate = true;
  }

  decalAt(mesh, max, x, y, z, yaw, w, len) {
    const g = this.ground, e = 0.35;
    _n.set(g(x - e, z) - g(x + e, z), 2 * e, g(x, z - e) - g(x, z + e)).normalize();
    _p.set(x, y, z).addScaledVector(_n, 0.035);
    _q.setFromUnitVectors(_up, _n).multiply(_qy.setFromAxisAngle(_up, yaw)); _m.compose(_p, _q, _s.set(w, 1, len));
    mesh.setMatrixAt(mesh.userData.head, _m);
    mesh.userData.head = (mesh.userData.head + 1) % max; mesh.count = Math.min(max, mesh.count + 1); mesh.instanceMatrix.needsUpdate = true;
  }

  ripple(x, y, z, size = 1, alpha = 0.55) {
    const m = this.ripples[this.ripHead]; this.ripHead = (this.ripHead + 1) % RIPPLES;
    m.position.set(x, y, z); m.userData.t = 0; m.userData.size = size; m.userData.a = alpha; m.visible = true;
  }

  splash(x, y, z, vx, vz, n, up = 2.4) {
    for (let k = 0; k < n; k++) {
      const i = this.smokeHead; this.puff(x, y - 0.2, z, vx, vz, 2);
      this.vel[i * 3] += (Math.random() - 0.5) * 1.6; this.vel[i * 3 + 1] = up * (0.4 + Math.random() * 0.8); this.vel[i * 3 + 2] += (Math.random() - 0.5) * 1.6;
    }
  }

  // خطوة اللاعب: أثر في الرمل، أو رذاذ وتموج في الماء
  footstep(e, waterY) {
    const s = e.surf; if (!s) return;
    if (s.name === 'water') {
      this.ripple(e.x, waterY, e.z, e.land ? 1.7 : 0.9);
      this.splash(e.x, waterY, e.z, 0, 0, e.land ? 22 : e.speed > 4.2 ? 9 : 4, e.land ? 3.4 : 1.5 + e.speed * 0.2);
      return;
    }
    const splashed = this.wetStep(e.x, e.z, e.speed, e.land);
    if (!SOFT[s.name]) return splashed;
    const gy = this.ground(e.x, e.z);
    this.decalAt(this.prints, MAX_PRINTS, e.x, gy, e.z, e.h, e.land ? 0.34 : 0.15, e.land ? 0.4 : 0.31);
    if (s.name !== 'wetsand' && (e.speed > 4.2 || e.land)) for (let k = 0; k < (e.land ? 10 : 3); k++) this.puff(e.x, gy - 0.2, e.z, -Math.sin(e.h) * 2, -Math.cos(e.h) * 2, 1);
    return splashed;
  }

  // رشق حبيبات الرمل: تُقذف بسرعة وتسقط بثقلها
  spray(x, y, z, vx, vy, vz, n, spread = 1.6) {
    for (let k = 0; k < n; k++) {
      const i = this.smokeHead; this.puff(x + (Math.random() - 0.5) * 0.3, y - 0.2, z + (Math.random() - 0.5) * 0.3, 0, 0, 3);
      this.vel[i * 3] = vx + (Math.random() - 0.5) * spread; this.vel[i * 3 + 1] = vy * (0.4 + Math.random() * 0.8); this.vel[i * 3 + 2] = vz + (Math.random() - 0.5) * spread;
    }
  }

  // غبار وحبيبات تتفجر من تحت العجلات عند الهبوط
  landing(v, impact) {
    const k = Math.min(1, impact / 9);
    for (const w of v.wheels) {
      _p.copy(v.pos).addScaledVector(v.right, w.x).addScaledVector(v.fwd, w.z);
      const gy = this.ground(_p.x, _p.z), side = Math.sign(w.x) || 1;
      this.spray(_p.x, gy, _p.z, v.vel.x * 0.4 + v.right.x * side * 4 * k, 2.5 + 4 * k, v.vel.z * 0.4 + v.right.z * side * 4 * k, Math.round(8 + 22 * k), 4);
      for (let i = 0; i < 2 + 5 * k; i++) this.puff(_p.x, gy - 0.1, _p.z, v.right.x * side * 12 * k + v.vel.x, v.right.z * side * 12 * k + v.vel.z, 1);
    }
  }

  // أثر السيارة على التضاريس
  terrainFx(c, v, dt, waterAt) {
    const T = v.terrain, sp = v.vel.length();
    const rut = c.rutPrev || (c.rutPrev = [null, null, null, null]);
    for (let k = 0; k < 4; k++) {
      const w = v.wheels[k];
      if (!w.contact) { rut[k] = null; continue; }
      _p.copy(v.pos).addScaledVector(v.right, w.x).addScaledVector(v.fwd, w.z);
      const x = _p.x, z = _p.z, s = T.at(x, z), gy = this.ground(x, z);
      if (s.name === 'water') {
        rut[k] = null;
        const wy = waterAt(x, z);
        if (sp > 1.2 && Math.random() < Math.min(1, sp / 7) * dt * 30) this.splash(x, wy, z, v.vel.x, v.vel.z, 2, 1.2 + sp * 0.28);
        if (sp > 0.5 && Math.random() < dt * 3) this.ripple(x, wy, z, 1.2 + sp * 0.1);
        continue;
      }
      if (!SOFT[s.name]) { rut[k] = null; continue; }
      const p = rut[k];
      if (!p) rut[k] = [x, gy, z];
      else {
        const dx = x - p[0], dz = z - p[2], len = Math.hypot(dx, dz);
        if (len > 3) rut[k] = [x, gy, z];
        else if (len > 0.35) { this.decalAt(this.ruts, MAX_RUTS, (x + p[0]) / 2, (gy + p[1]) / 2, (z + p[2]) / 2, Math.atan2(dx, dz), 0.3, len + 0.06); rut[k] = [x, gy, z]; }
      }
      // ذيل الرمل خلف العجلة الدافعة، ورشق جانبي عند الانزلاق
      if (s.name !== 'wetsand') {
        const thr = Math.abs(v.input.throttle), lat = v.vel.x * v.right.x + v.vel.z * v.right.z;
        const roost = !w.front && sp > 3 ? Math.min(1, sp / 18) * (0.35 + 0.65 * thr) : 0;
        if (roost > 0 && Math.random() < dt * 60 * roost) {
          const back = -Math.sign(v.speed || 1) * (2 + sp * 0.12);
          this.spray(x - v.fwd.x * 0.45, gy, z - v.fwd.z * 0.45, v.vel.x * 0.35 + v.fwd.x * back, 1.6 + 3.2 * roost, v.vel.z * 0.35 + v.fwd.z * back, 7);
          if (Math.random() < 0.4) this.puff(x - v.fwd.x * 0.7, gy, z - v.fwd.z * 0.7, v.vel.x * 2, v.vel.z * 2, 1);
        }
        if (Math.abs(lat) > 2.2 && Math.random() < dt * 60 * Math.min(1, Math.abs(lat) / 7)) {
          const out = Math.sign(lat) * (1.5 + Math.abs(lat) * 0.5);
          this.spray(x, gy, z, v.vel.x * 0.3 + v.right.x * out, 2 + Math.abs(lat) * 0.35, v.vel.z * 0.3 + v.right.z * out, 8, 2.5);
          if (Math.random() < 0.5) this.puff(x, gy, z, v.right.x * out * 5, v.right.z * out * 5, 1);
        }
      }
      // العجلة الدائرة في مكانها تقذف الرمل إلى الخلف
      if (w.dig) {
        const back = v.input.throttle >= 0 ? -1 : 1;
        this.decalAt(this.prints, MAX_PRINTS, x, gy, z, v.heading(), 0.42, 0.55);
        if (Math.random() < dt * 22) this.puff(x + v.fwd.x * back * 0.4, gy - 0.1, z + v.fwd.z * back * 0.4, v.fwd.x * back * 16, v.fwd.z * back * 16, 1);
      }
    }
  }

  puff(x, y, z, vx, vz, dust = 0) {
    if (dust === 1 && Math.random() < WET[0] * 1.3) return; // wet sand and earth raise no dust
    const i = this.smokeHead; this.smokeHead = (i + 1) % MAX_SMOKE;
    const pa = this.smoke.geometry.attributes.position, aa = this.smoke.geometry.attributes.aAge;
    pa.setXYZ(i, x + (Math.random() - 0.5) * 0.3, y + 0.25, z + (Math.random() - 0.5) * 0.3); aa.setX(i, 0);
    this.smoke.geometry.attributes.aDust.setX(i, dust); this.smoke.geometry.attributes.aDust.needsUpdate = true;
    this.vel[i * 3] = vx * 0.25 + (Math.random() - 0.5) * 0.8; this.vel[i * 3 + 1] = 0.5 + Math.random() * 0.6; this.vel[i * 3 + 2] = vz * 0.25 + (Math.random() - 0.5) * 0.8;
  }

  drop(x, y, z, vx, vy, vz, kind = -2) {
    const i = this.smokeHead; this.puff(x, y - 0.25, z, 0, 0, kind);
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
  }

  // standing water under a spot: only where the ground is level, as the shader draws it
  puddle(x, z) {
    const p = puddleAt(x, z); if (p <= 0) return 0;
    const s = this.surfAt ? this.surfAt(x, z).name : ''; if (s === 'sand' || s === 'beach') return 0; // sand drinks it
    const g = this.ground, gx = g(x + 0.5, z) - g(x - 0.5, z), gz = g(x, z + 0.5) - g(x, z - 0.5);
    return p * THREE.MathUtils.smoothstep(1 / Math.hypot(1, gx, gz), 0.965, 0.995);
  }

  // one foot coming down on wet ground; returns true when it lands in a puddle
  wetStep(x, z, speed, land = false) {
    if (WET[0] < 0.15) return false;
    const y = this.ground(x, z), deep = this.puddle(x, z) > 0.35, hard = land || speed > 4.2;
    const n = deep ? (land ? 70 : hard ? 40 : 18) : Math.round((land ? 16 : hard ? 7 : 3) * WET[0]);
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, s = (0.35 + Math.random()) * (deep ? 0.8 + speed * 0.16 : 0.6);
      this.drop(x + Math.cos(a) * 0.1, y + 0.03, z + Math.sin(a) * 0.1, Math.cos(a) * s, (0.5 + Math.random()) * (deep ? 1.1 + speed * 0.14 : 0.7), Math.sin(a) * s, deep && k % 2 === 0 ? -3 : -2);
    }
    if (deep) { this.ripple(x, y + 0.015, z, land ? 0.7 : 0.24, 0.22); if (hard) this.ripple(x, y + 0.015, z, 0.14, 0.2); }
    return deep;
  }

  // rain on the world's movers: tyre mist, sheets of water out of puddles, drops bouncing off roofs, wet footfalls.
  // Returns how hard the player's car just hit a puddle (0 = it did not).
  wetFx(dt, cars, peds, camera, surfAt, mine) {
    const wet = WET[0], rain = WET[4]; let hit = 0;
    if (wet < 0.12) return 0;
    const many = n => Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
    for (const c of cars) {
      if (c.dead) continue;
      const near = Math.hypot(c.pos.x - camera.position.x, c.pos.z - camera.position.z);
      if (near > 80) continue;
      const S = c.spec, fx = Math.sin(c.heading), fz = Math.cos(c.heading), v = c.v || 0, sp = Math.abs(v), dir = v < 0 ? -1 : 1;
      const inW = c.inPuddle || (c.inPuddle = [0, 0, 0, 0]);
      if (sp > 2.5) for (let k = 0; k < 4; k++) {
        const w = S.wheels[k], side = Math.sign(w.x) || 1;
        const x = c.pos.x + fz * w.x + fx * w.z, z = c.pos.z - fx * w.x + fz * w.z, y = this.ground(x, z);
        if (Math.abs(y - c.pos.y) > 1) continue;
        const s = surfAt(x, z).name; if (s === 'water') continue;
        const ox = fz * side, oz = -fx * side; // outwards from this wheel
        if (!w.front && (s === 'asphalt' || s === 'paved') && sp > 4) {
          for (let n = many((near < 40 ? dt * 13 * wet * Math.min(1, sp / 18) : 0)); n > 0; n--) this.puff(x - fx * (0.55 + Math.random() * 0.6) * dir, y - 0.05, z - fz * (0.55 + Math.random() * 0.6) * dir, fx * v * 1.8, fz * v * 1.8, -1);
          for (let n = many(dt * (near < 40 ? 80 : 25) * wet * Math.min(1, sp / 16)); n > 0; n--) this.drop(x - fx * 0.4 * dir, y + 0.1, z - fz * 0.4 * dir,
            fx * v * 0.3 + (Math.random() - 0.5), 0.8 + Math.random() * (0.8 + sp * 0.07), fz * v * 0.3 + (Math.random() - 0.5));
        }
        const deep = this.puddle(x, z) > 0.35;
        if (deep) {
          const first = !inW[k], k2 = Math.min(1, sp / 16);
          for (let n = first ? Math.round(16 + 34 * k2) : many(dt * 170 * k2); n > 0; n--) {
            const out = (0.5 + Math.random()) * (0.8 + sp * 0.14), along = v * (0.25 + Math.random() * 0.4);
            this.drop(x + ox * 0.15, y + 0.08, z + oz * 0.15, ox * out + fx * along, (0.4 + Math.random()) * (0.9 + sp * 0.11), oz * out + fz * along, n % 3 ? -3 : -2);
          }
          if (first || Math.random() < dt * 6) this.ripple(x, y + 0.015, z, 0.4 + k2 * 0.35, 0.25);
          if (first && c === mine) hit = Math.max(hit, k2);
        }
        inW[k] = deep ? 1 : 0;
      }
      // the rain itself breaking on roof and bonnet
      if (rain > 0.1 && near < 24) for (let n = many(dt * 110 * rain); n > 0; n--) {
        const u = (Math.random() - 0.5) * S.L * 0.94, a = (Math.random() - 0.5) * S.W * 0.8, roof = u > -S.L * 0.3 && u < S.L * 0.14;
        this.drop(c.pos.x + fz * a + fx * u, c.pos.y + S.H * (roof ? 0.98 : 0.6), c.pos.z - fx * a + fz * u,
          (Math.random() - 0.5) * 0.9 + fx * v, 0.4 + Math.random() * 0.8, (Math.random() - 0.5) * 0.9 + fz * v);
      }
    }
    for (const p of peds) {
      if (p.down > 0 || p.wait > 0 || Math.hypot(p.x - camera.position.x, p.z - camera.position.z) > 24) continue;
      if ((p.wetT = (p.wetT || Math.random() * 0.5) - dt) > 0) continue;
      p.wetT = p.flee > 0 ? 0.3 : 0.48; p.foot = -(p.foot || 1);
      this.wetStep(p.x + Math.cos(p.h) * 0.12 * p.foot, p.z - Math.sin(p.h) * 0.12 * p.foot, p.flee > 0 ? 4.3 : p.sp);
    }
    return hit;
  }

  update(dt, cars, camera, day, pr = 1, waterAt = () => 0) {
    // emit from every physics car whose tyres are sliding
    for (const c of cars) {
      const v = c.veh; if (!v || c.sleep) { c.fxPrev = null; continue; }
      const prev = c.fxPrev || (c.fxPrev = [null, null, null, null]);
      const sp = v.vel.length();
      for (let k = 0; k < 4; k++) {
        const w = v.wheels[k];
        const sliding = !(v.sim && v.surf && v.surf.rr > 0.02) && w.contact && sp > 2.5 && (w.slip > 0.42 || (v.braking > 0.6 && sp > 8 && w.slip > 0.15));
        if (!sliding) { prev[k] = null; continue; }
        _p.copy(v.pos).addScaledVector(v.right, w.x).addScaledVector(v.fwd, w.z);
        const gy = this.ground(_p.x, _p.z);
        const p = prev[k];
        if (p) this.addMark(p[0], p[1], p[2], _p.x, gy, _p.z, 0.24);
        prev[k] = [_p.x, gy, _p.z];
        if (Math.random() < Math.min(1, (w.slip - 0.3) * 2.2) * dt * 38) this.puff(_p.x, gy, _p.z, v.vel.x, v.vel.z);
      }
      if (v.sim && v.terrain) this.terrainFx(c, v, dt, waterAt);
      // dust kicked up by the rear tyres on sand, dirt and grass
      if (sp > 6 && !(v.wade > 0.02)) for (let k = 2; k < 4; k++) {
        const w = v.wheels[k]; if (!w.contact) continue;
        _p.copy(v.pos).addScaledVector(v.right, w.x).addScaledVector(v.fwd, w.z);
        const surf = v.surface(_p.x, _p.z); if (surf > 0.9) continue;
        const rate = (0.95 - surf) * 3.2 * Math.min(1, (sp - 6) / 18);
        if (Math.random() < rate * dt * 30) this.puff(_p.x, this.ground(_p.x, _p.z), _p.z, -v.vel.x * 0.6, -v.vel.z * 0.6, 1);
      }
    }
    // smoke particles
    const pa = this.smoke.geometry.attributes.position, aa = this.smoke.geometry.attributes.aAge;
    for (let i = 0; i < MAX_SMOKE; i++) {
      const a = aa.getX(i); if (a > 4) continue;
      aa.setX(i, a + dt);
      const k = Math.exp(-dt * 1.2), kind = this.smoke.geometry.attributes.aDust.getX(i);
      if (kind > 1.5 || kind < -1.5) /* water and grit fall */ this.vel[i * 3 + 1] -= 9 * dt; // قطرات الماء وحبيبات الرمل تسقط
      this.vel[i * 3] *= k; this.vel[i * 3 + 2] *= k;
      pa.setXYZ(i, pa.getX(i) + this.vel[i * 3] * dt, pa.getY(i) + this.vel[i * 3 + 1] * dt, pa.getZ(i) + this.vel[i * 3 + 2] * dt);
    }
    pa.needsUpdate = true; aa.needsUpdate = true;
    for (const m of this.ripples) {
      if (!m.visible) continue;
      const t = (m.userData.t += dt / 1.1);
      if (t >= 1) { m.visible = false; continue; }
      const r = m.userData.size * (0.25 + t * 1.5); m.scale.set(r, 1, r); m.material.opacity = m.userData.a * (1 - t) * Math.min(1, 0.25 + day);
    }
    this.ruts.material.color.setHex(0x4a3018).multiplyScalar(0.25 + 0.75 * day); this.prints.material.color.copy(this.ruts.material.color);
    this.smokeMat.uniforms.uScale.value = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) * 0.5 * pr;
    this.smokeMat.uniforms.uLight.value = 0.18 + 1.9 * day;
  }
}
