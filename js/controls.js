// Keyboard / mouse input with pointer lock, and the third-person / chase camera rig.
import * as THREE from 'three';

// phones / tablets: on-screen stick + buttons, drag anywhere else to look around
export const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || new URLSearchParams(location.search).has('ios'); // الآيفون لا يُبلغ عن حجم الذاكرة: نفترضها قليلة
export const isTouch = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches) || new URLSearchParams(location.search).has('touch');
export const LOW_DETAIL = isIOS || isTouch || new URLSearchParams(location.search).has('lite'); // بلا الأثاث المصوّر الثقيل (ملايين الرؤوس) ولا النخيل المفصّل

export class Input {
  constructor(canvas) {
    this.canvas = canvas; this.keys = {}; this.pressed = new Set(); this.dx = 0; this.dy = 0; this.wheel = 0; this.locked = false; this.lastMouse = 0;
    addEventListener('keydown', e => {
      if (e.repeat) { if (['Space', 'Tab'].includes(e.code)) e.preventDefault(); return; }
      this.pressed.add(e.code); this.keys[e.code] = true;
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'AltLeft', 'AltRight'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', e => { this.keys[e.code] = false; });
    addEventListener('blur', () => { this.keys = {}; });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; if (this.onLockChange) this.onLockChange(this.locked); });
    // with pointer lock the mouse looks freely; without it (refused or unsupported) hold the left button and drag
    addEventListener('mousemove', e => { if (this.locked || this.dragging) { this.dx += e.movementX; this.dy += e.movementY; this.lastMouse = performance.now(); } });
    canvas.addEventListener('wheel', e => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    canvas.addEventListener('mousedown', e => { if (this.locked) this.pressed.add('Mouse' + e.button); else if (e.button === 0) this.dragging = true; });
    addEventListener('mouseup', () => { this.dragging = false; });
    addEventListener('blur', () => { this.dragging = false; });
    this.t = { ax: 0, ay: 0, gas: 0, brake: 0, hb: 0, horn: 0, jump: 0, sprint: 0 };
    if (isTouch) this.setupTouch();
  }
  setupTouch() {
    const T = this.t, stick = document.getElementById('stick'), knob = document.getElementById('stickKnob');
    let sid = null, cx = 0, cy = 0;
    // مقياس موحّد لأحجام الأزرار حسب الشاشة: يصغّر على الهواتف الصغيرة ويكبر قليلًا على الكبيرة
    // يُقاس على المساحة الآمنة (بعد النتوء وشريط المنزل)، وبقيدين: لا تعلو دواسة البنزين الخريطة المصغرة، ولا تصل فرملة اليد إلى عداد السرعة
    const safe = document.createElement('div'); safe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;top:var(--sat);right:var(--sar);bottom:var(--sab);left:var(--sal)'; document.body.appendChild(safe);
    const fit = () => {
      const r = safe.getBoundingClientRect(), w = r.width || innerWidth, h = r.height || innerHeight;
      document.documentElement.style.setProperty('--u', Math.max(0.72, Math.min(1.25, h / 360, w / 740, (h - 6) / 352)).toFixed(3) + 'px');
    };
    fit(); addEventListener('resize', fit); addEventListener('orientationchange', () => setTimeout(fit, 250));
    const tick = () => { try { if (navigator.vibrate) navigator.vibrate(6); } catch (_) { /* غير مدعوم */ } }; // نقرة اهتزاز خفيفة عند الضغط
    const R = () => stick.clientWidth * 0.42;
    const moveStick = e => {
      let x = e.clientX - cx, y = e.clientY - cy; const r = R(), l = Math.hypot(x, y); if (l > r) { x *= r / l; y *= r / l; }
      knob.style.transform = `translate(${x}px, ${y}px)`; T.ax = x / r; T.ay = -y / r;
      stick.classList.toggle('run', l > r * 0.93); // حلقة الركض تتوهّج عند تجاوز عتبة الركض
    };
    const endStick = () => { sid = null; T.ax = T.ay = 0; knob.style.transform = ''; stick.classList.remove('held', 'run'); };
    stick.addEventListener('pointerdown', e => { e.preventDefault(); sid = e.pointerId; stick.classList.add('held'); try { stick.setPointerCapture(sid); } catch (_) { /* synthetic pointer */ } const b = stick.getBoundingClientRect(); cx = b.left + b.width / 2; cy = b.top + b.height / 2; moveStick(e); });
    stick.addEventListener('pointermove', e => { if (e.pointerId === sid) moveStick(e); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) stick.addEventListener(ev, e => { if (e.pointerId === sid) endStick(); });
    // hold buttons (pedals, jump, sprint, horn) and tap buttons (send a key code once)
    document.querySelectorAll('[data-hold]').forEach(b => {
      const k = b.dataset.hold, on = e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (_) { /* synthetic pointer */ } T[k] = 1; b.classList.add('on'); tick(); }, off = () => { T[k] = 0; b.classList.remove('on'); };
      b.addEventListener('pointerdown', on); for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, off);
    });
    document.querySelectorAll('[data-tap]').forEach(b => b.addEventListener('pointerdown', e => { e.preventDefault(); this.pressed.add(b.dataset.tap); tick(); }));
    // look: drag on the open screen
    let lid = null, lx = 0, ly = 0;
    this.canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' || lid !== null) return; lid = e.pointerId; lx = e.clientX; ly = e.clientY; try { this.canvas.setPointerCapture(lid); } catch (_) { /* مؤشر اصطناعي */ } });
    addEventListener('pointermove', e => { if (e.pointerId !== lid) return; this.dx += (e.clientX - lx) * 1.5; this.dy += (e.clientY - ly) * 1.5; lx = e.clientX; ly = e.clientY; this.lastMouse = performance.now(); });
    for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, e => { if (e.pointerId === lid) lid = null; });
    // عند مغادرة التطبيق (مكالمة، إشعار، تبديل نافذة) قد لا يصل رفع الإصبع: نُفلت كل شيء كي لا تبقى دواسة أو العصا معلّقة
    const release = () => { endStick(); lid = null; document.querySelectorAll('[data-hold]').forEach(b => { T[b.dataset.hold] = 0; b.classList.remove('on'); }); };
    addEventListener('blur', release); document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
    // الضغط المطوّل على اللمس يفتح قائمة المتصفح (نسخ/مشاركة) فيقطع الإصبع عن الأزرار: نمنعها داخل اللعبة
    addEventListener('contextmenu', e => e.preventDefault());
  }
  lock() { if (isTouch) return; try { const p = this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* refused */ } }
  unlock() { try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* ignore */ } }
  hit(code) { return this.pressed.has(code); }
  get state() {
    const k = this.keys;
    const s = {
      fwd: k.KeyW || k.ArrowUp, back: k.KeyS || k.ArrowDown, left: k.KeyA || k.ArrowLeft, right: k.KeyD || k.ArrowRight,
      sprint: k.ShiftLeft || k.ShiftRight, walk: k.ControlLeft || k.KeyX, jump: k.Space, handbrake: k.Space, horn: k.KeyH,
    };
    const T = this.t;
    if (isTouch) {
      const m = Math.hypot(T.ax, T.ay);
      if (m > 0.12) { s.ax = T.ax; s.ay = T.ay; s.walk = s.walk || m < 0.45; s.sprint = s.sprint || m > 0.93; }
      s.steerA = Math.abs(T.ax) > 0.06 ? Math.sign(T.ax) * Math.min(1, (Math.abs(T.ax) - 0.06) / 0.8) : 0;
      if (T.gas) s.fwd = true; if (T.brake) s.back = true; if (T.hb) s.handbrake = true; if (T.horn) s.horn = true;
      if (T.jump) s.jump = true; if (T.sprint) s.sprint = true;
    }
    return s;
  }
  endFrame() { this.pressed.clear(); this.dx = 0; this.dy = 0; this.wheel = 0; }
}

const _v = new THREE.Vector3(), _items = [], _want = new THREE.Vector3(), _fwd = new THREE.Vector3(); // reused every frame: the camera allocates nothing
const _close = [];
export class CameraRig {
  constructor(camera, ground, statics) {
    this.cam = camera; this.ground = ground; this.statics = statics;
    this.yaw = 0; this.pitch = 0.18; this.dist = 4.3; this.carDist = 1; this.shake = 0; this.view = 0;
    this.pos = new THREE.Vector3(); this.look = new THREE.Vector3(); this.init = false; this.baseFov = 65;
  }
  update(dt, input, sens, target, invertY) {
    const m = 0.0022 * sens;
    this.yaw -= input.dx * m; this.pitch += input.dy * m * (invertY ? -1 : 1);
    this.pitch = THREE.MathUtils.clamp(this.pitch, -0.55, 1.25);
    if (input.wheel) this.carDist = THREE.MathUtils.clamp(this.carDist + input.wheel * 0.12, 0.6, 1.8);
    let pivot, dist, k, room = null;
    if (target.car) {
      const c = target.car, v = c.veh;
      const sp = v ? v.vel.length() : 0;
      if (this.car !== c) { this.car = c; this.yaw = c.heading; this.pitch = 0.2; } // getting in: start behind the car
      if (performance.now() - input.lastMouse > 1400 && sp > 1.5) {
        const back = Math.atan2(v.vel.x, v.vel.z), along = v.speed < -0.5 ? back + Math.PI : back;
        const want = v.speed < -0.5 ? c.heading : along;
        this.yaw += Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * Math.min(1, dt * 2.2);
        this.pitch += (0.2 - this.pitch) * Math.min(1, dt * 1.5);
      }
      pivot = _v.set(c.pos.x, c.pos.y + c.spec.H * 0.9 + 0.5, c.pos.z);
      dist = (c.spec.L * 0.85 + 3.4) * this.carDist + sp * 0.03;
      if (this.view === 1) { dist = 0.01; pivot.set(c.pos.x, c.pos.y + c.spec.H * 0.78, c.pos.z).addScaledVector(_fwd.set(Math.sin(c.heading), 0, Math.cos(c.heading)), c.spec.L * 0.05); }
      k = 10;
      this.cam.fov += (this.baseFov + Math.min(14, sp * 0.3) - this.cam.fov) * Math.min(1, dt * 3);
    } else {
      const p = target.player; this.car = null;
      pivot = _v.set(p.pos.x, p.pos.y + (p.swim ? 0.6 : 1.55), p.pos.z);
      dist = this.dist; k = 14;
      // داخل البيت: الكاميرا قريبة من اللاعب وتحت السقف
      room = this.rooms?.find(q => p.pos.x > q.x0 && p.pos.x < q.x1 && p.pos.z > q.z0 && p.pos.z < q.z1 && p.pos.y < q.ceil);
      if (room) dist = Math.min(dist, 2.1);
      this.cam.fov += (this.baseFov - this.cam.fov) * Math.min(1, dt * 3);
    }
    this.cam.updateProjectionMatrix();
    const cp = Math.cos(this.pitch), fx = Math.sin(this.yaw) * cp, fy = -Math.sin(this.pitch), fz = Math.cos(this.yaw) * cp;
    const side = target.car ? 0 : room ? 0.15 : 0.45, rx = -Math.cos(this.yaw), rz = Math.sin(this.yaw);
    const want = _want.set(pivot.x - fx * dist + rx * side, pivot.y - fy * dist, pivot.z - fz * dist + rz * side);
    if (room) want.y = Math.min(want.y, room.ceil - 0.25);
    // pull in against buildings
    const minX = Math.min(pivot.x, want.x) - 1, maxX = Math.max(pivot.x, want.x) + 1, minZ = Math.min(pivot.z, want.z) - 1, maxZ = Math.max(pivot.z, want.z) + 1;
    this.statics.query(minX, minZ, maxX, maxZ, _items);
    let tHit = 1;
    if (_items.length) for (let t = 0.05; t <= 1; t += 0.04) {
      const x = pivot.x + (want.x - pivot.x) * t, y = pivot.y + (want.y - pivot.y) * t, z = pivot.z + (want.z - pivot.z) * t;
      let hit = false;
      for (const it of _items) if (it.type === 0 && y < it.y1 && y > it.y0 && x > it.x0 - 0.3 && x < it.x1 + 0.3 && z > it.z0 - 0.3 && z < it.z1 + 0.3) { hit = true; break; }
      if (hit) { tHit = Math.max(0.05, t - 0.06); break; }
    }
    if (tHit < 1) want.lerpVectors(pivot, want, tHit);
    // ظهر اللاعب إلى جدار: الكاميرا تلتصق برأسه فيملأ الشاشة، فيُخفى جسمه حتى تبتعد
    if (target.player?.act && !target.car && want.distanceTo(pivot) < 0.75) target.player.act.group.visible = false;
    const gy = this.ground(want.x, want.z) + 0.45; if (want.y < gy) want.y = gy;
    if (want.y < 0.35 && !(target.player && target.player.swim)) want.y = Math.max(want.y, 0.35);
    if (!this.init) { this.pos.copy(want); this.init = true; }
    const a = 1 - Math.exp(-dt * k);
    this.pos.lerp(want, tHit < 1 ? Math.max(a, 0.6) : a);
    this.cam.position.copy(this.pos);
    // لا تختفي السيارة أو اللاعب خلف حافة عرقوب: تُرفع الكاميرا حتى يمر خط النظر إلى الهيكل فوق الرمل.
    // يُحسب على موضع الكاميرا الفعلي (بعد التنعيم) كي لا تتأخر عن القفزة
    if (!(target.car && this.view === 1)) {
      const c = this.cam.position, aim = pivot.y - (target.car ? 0.9 : 0.6);
      let lift = 0;
      for (let t = 0.14; t < 0.96; t += 0.06) {
        const over = (this.terrain || this.ground)(pivot.x + (c.x - pivot.x) * t, pivot.z + (c.z - pivot.z) * t) + 0.15 - (aim + (c.y - aim) * t);
        if (over > 0) lift = Math.max(lift, over / t);
      }
      this.lift = Math.max(Math.min(lift, 9), (this.lift || 0) - dt * 5); // ترتفع فورًا وتنزل بهدوء
      c.y += this.lift;
    }
    // كاميرا ملاصقة لجدار أو إطار باب: يُقرَّب مستوى القص وإلا ظهر ما خلف الجدار ومضات أثناء الحركة
    const cq = this.cam.position;
    this.statics.query(cq.x - 0.6, cq.z - 0.6, cq.x + 0.6, cq.z + 0.6, _close);
    const tight = _close.some(it => it.type === 0 && cq.y > it.y0 - 0.5 && cq.y < it.y1 + 0.5 && cq.x > it.x0 - 0.55 && cq.x < it.x1 + 0.55 && cq.z > it.z0 - 0.55 && cq.z < it.z1 + 0.55);
    const near = tight ? 0.12 : 0.35;
    if (this.cam.near !== near) { this.cam.near = near; this.cam.updateProjectionMatrix(); }
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt * 2); const s = this.shake * 0.25; this.cam.position.x += (Math.random() - 0.5) * s; this.cam.position.y += (Math.random() - 0.5) * s; }
    this.look.set(pivot.x + rx * side + fx * 10, pivot.y + fy * 10, pivot.z + rz * side + fz * 10);
    this.cam.lookAt(this.look);
  }
}
