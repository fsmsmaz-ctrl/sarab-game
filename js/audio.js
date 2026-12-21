// Web Audio: engine (idle/high crossfade by RPM), tyres, crashes, horn, doors, footsteps and ambiences.
import * as THREE from 'three';
const LOOPS = ['engine_idle', 'engine_high', 'tire_squeal', 'wind', 'waves', 'seagulls', 'city', 'crickets', 'birds', 'steps_concrete', 'steps_sand', 'horn'];

export class AudioSys {
  constructor(assets) { this.assets = assets; this.ctx = null; this.buf = {}; this.loops = {}; this.volume = 0.8; this.ready = false; }

  // must be called from a click handler (browsers only allow audio after a user gesture)
  async start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    try { this.ctx = new AC(); } catch (e) { return; }
    const ctx = this.ctx;
    this.master = ctx.createGain(); this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    await Promise.all(Object.keys(this.assets).filter(k => k.startsWith('snd_')).map(async k => {
      try { this.buf[k.slice(4)] = await ctx.decodeAudioData(this.assets[k].slice(0)); } catch (e) { /* skip broken file */ }
    }));
    for (const n of LOOPS) {
      const b = this.buf[n]; if (!b) continue;
      const src = ctx.createBufferSource(); src.buffer = b; src.loop = true;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(g); g.connect(this.sfx);
      src.start(0, Math.random() * b.duration);
      this.loops[n] = { src, g, cur: 0 };
    }
    // صوت الماء يُولَّد من ضجيج مرشَّح (لا ملف له)
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0);
    for (let i = 0, p = 0; i < d.length; i++) { p = p * 0.55 + (Math.random() * 2 - 1) * 0.45; d[i] = p * (0.7 + 0.3 * Math.sin(i / 1900)); }
    this.noise = nb;
    const src = ctx.createBufferSource(); src.buffer = nb; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'bandpass'; lp.frequency.value = 900; lp.Q.value = 0.5;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(lp); lp.connect(g); g.connect(this.sfx); src.start();
    this.loops.wading = { src, g, cur: 0 };
    // rain is made of noise too: hiss above, muffled inside a car
    const rb = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), r = rb.getChannelData(0);
    for (let i = 0; i < r.length; i++) r[i] = (Math.random() * 2 - 1) * 0.5 + (Math.random() < 0.002 ? (Math.random() * 2 - 1) * 1.5 : 0);
    const rs = ctx.createBufferSource(); rs.buffer = rb; rs.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
    this.rainLp = ctx.createBiquadFilter(); this.rainLp.type = 'lowpass'; this.rainLp.frequency.value = 6500;
    const rg = ctx.createGain(); rg.gain.value = 0;
    rs.connect(hp); hp.connect(this.rainLp); this.rainLp.connect(rg); rg.connect(this.sfx); rs.start();
    this.loops.rain = { src: rs, g: rg, cur: 0 };
    // the hiss of tyres rolling through water
    const hs = ctx.createBufferSource(); hs.buffer = rb; hs.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 0.5;
    const hg = ctx.createGain(); hg.gain.value = 0;
    hs.connect(bp); bp.connect(hg); hg.connect(this.sfx); hs.start(0, 1.3);
    this.loops.hiss = { src: hs, g: hg, cur: 0 };
    this.ready = true;
  }

  // رشّة ماء قصيرة (خطوة أو قفزة في الماء)
  splash(vol = 0.3, rate = 1) {
    if (!this.ready || !this.noise) return;
    const ctx = this.ctx, t = ctx.currentTime, src = ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = rate * (0.9 + Math.random() * 0.25);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.8; f.frequency.setValueAtTime(2200, t); f.frequency.exponentialRampToValueAtTime(500, t + 0.3);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.002, vol * 1.6), t + 0.025); g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    src.connect(f); f.connect(g); g.connect(this.sfx); src.start(t, Math.random() * 1.2); src.stop(t + 0.36);
  }
  weather(rain, inCar, hiss = 0) {
    if (!this.ready) return;
    this.loop('hiss', hiss * 0.7, 0.8 + hiss * 0.5, 0.1);
    this.loop('rain', rain * (inCar ? 0.32 : 0.45), 1, 0.4);
    const f = inCar ? 1500 : 6500;
    if (this.rainCut !== f) { this.rainCut = f; this.rainLp.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.2); }
  }

  thunder(vol = 1) {
    if (!this.ready || !this.noise) return;
    const ctx = this.ctx, t = ctx.currentTime, src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true; src.playbackRate.value = 0.22 + Math.random() * 0.12;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(90, t + 2.5);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(vol * 3.2, t + 0.08);
    g.gain.exponentialRampToValueAtTime(vol * 0.7, t + 0.7); g.gain.exponentialRampToValueAtTime(vol * 1.4, t + 1.2); g.gain.exponentialRampToValueAtTime(0.001, t + 4.2);
    src.connect(lp); lp.connect(g); g.connect(this.sfx); src.start(t); src.stop(t + 4.3);
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  suspend(on) { if (!this.ctx) return; if (on) this.ctx.suspend().catch(() => {}); else this.ctx.resume().catch(() => {}); }

  loop(name, gain, rate = 1, tc = 0.08) {
    const l = this.loops[name]; if (!l) return;
    const t = this.ctx.currentTime;
    if (Math.abs(gain - l.cur) > 0.002) { l.g.gain.setTargetAtTime(gain, t, tc); l.cur = gain; }
    if (rate !== l.rate) { l.src.playbackRate.setTargetAtTime(rate, t, 0.04); l.rate = rate; }
  }

  play(name, vol = 1, rate = 1, pos = null) {
    if (!this.ready || !this.buf[name]) return;
    const ctx = this.ctx, src = ctx.createBufferSource(); src.buffer = this.buf[name]; src.playbackRate.value = rate;
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(g);
    if (pos) {
      const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 8; p.maxDistance = 400; p.rolloffFactor = 1.2;
      if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; } else p.setPosition(pos.x, pos.y, pos.z);
      g.connect(p); p.connect(this.sfx);
    } else g.connect(this.sfx);
    src.start();
  }

  listener(cam) {
    if (!this.ready) return;
    const L = this.ctx.listener, p = cam.position, f = cam.getWorldDirection(_dir);
    if (L.positionX) {
      const t = this.ctx.currentTime;
      L.positionX.setValueAtTime(p.x, t); L.positionY.setValueAtTime(p.y, t); L.positionZ.setValueAtTime(p.z, t);
      L.forwardX.setValueAtTime(f.x, t); L.forwardY.setValueAtTime(f.y, t); L.forwardZ.setValueAtTime(f.z, t);
      L.upX.setValueAtTime(0, t); L.upY.setValueAtTime(1, t); L.upZ.setValueAtTime(0, t);
    } else { L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y, f.z, 0, 1, 0); }
  }

  // called every frame with the game state
  update(s) {
    if (!this.ready) return;
    const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    // engine
    if (s.car) {
      // each kind of vehicle has its own voice: deep diesel bus, low van and SUV, high-revving sports car
      const pk = { bus: 0.62, van: 0.78, pickup: 0.86, suv: 0.9, hatch: 1.06, sports: 1.14, police: 1.08 }[s.car.kind] || 1;
      const rpm = s.car.rpm, thr = Math.abs(s.car.throttle) * (s.car.shift ? 0.35 : 1), t = sm(1700, 4300, rpm);
      const on = s.car.on === false ? 0 : 1; // engine off: only the tyres and the wind are heard
      this.loop('engine_idle', on * (1 - t) * (0.3 + 0.25 * thr), Math.min(2.2, (0.85 + (rpm - 850) / 2600) * pk));
      this.loop('engine_high', on * t * (0.22 + 0.45 * thr), Math.min(1.9, (0.55 + rpm / 7200) * pk));
      this.loop('tire_squeal', Math.min(1, s.car.slip * 1.6) * sm(4, 12, Math.abs(s.car.speed)) * 0.55, 0.9 + Math.min(0.3, s.car.slip * 0.3));
      this.loop('horn', s.horn ? 0.55 : 0, 1, 0.02);
    } else { this.loop('engine_idle', 0); this.loop('engine_high', 0); this.loop('tire_squeal', 0); this.loop('horn', 0, 1, 0.02); }
    // الإطارات على الرمل والحصى (خشخشة)، وفي الماء (خرير)
    const drive = s.car && s.car.surf, av = s.car ? Math.abs(s.car.speed) : 0;
    const loose = drive && s.car.surf.rr > 0.02 && s.car.surf.name !== 'water' ? Math.min(0.42, 0.05 * av) + (s.car.dig ? 0.4 : 0) : 0;
    this.loop('wading', s.car && s.car.wade > 0.03 ? Math.min(0.7, 0.12 + av * 0.06) * Math.min(1, s.car.wade * 2) : 0, 1, 0.12);
    // footsteps
    const walking = !s.car && s.foot.grounded && s.foot.speed > 0.4;
    const stepG = walking ? 0.12 + 0.3 * sm(0.4, 6, s.foot.speed) : 0, stepR = 0.7 + s.foot.speed * 0.11;
    this.loop('steps_concrete', s.foot.surface === 'concrete' ? stepG : 0, stepR, 0.05);
    const soft = s.foot.surface === 'sand' ? stepG : s.foot.surface === 'grass' ? stepG * 0.55 : 0;
    this.loop('steps_sand', s.car ? loose : soft, s.car ? (s.car.dig ? 2.1 : 1.35 + Math.min(0.6, av / 30)) : s.foot.surface === 'grass' ? stepR * 1.35 : stepR, 0.05);
    // ambiences
    const day = s.day, night = 1 - day;
    this.loop('city', 0.32 * s.city * (0.55 + 0.45 * day), 1, 0.5);
    this.loop('waves', 0.55 * (1 - sm(25, 280, s.coast)), 1, 0.5);
    this.loop('seagulls', 0.28 * (1 - sm(30, 320, s.coast)) * day, 1, 0.5);
    this.loop('birds', 0.22 * day * (1 - s.city) * (1 - s.desert) * (1 - sm(80, 200, s.alt)), 1, 0.5);
    this.loop('crickets', 0.25 * night * (1 - 0.6 * s.city), 1, 0.5);
    this.loop('wind', 0.08 + 0.35 * sm(60, 320, s.alt) + 0.2 * s.desert + (s.car ? Math.min(0.3, Math.abs(s.car.speed) / 120) : 0), 1, 0.5);
  }
}
const _dir = new THREE.Vector3();
