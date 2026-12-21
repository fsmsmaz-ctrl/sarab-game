// The weather: a slow cycle of clear, cloudy, overcast, rain, storm, fog and dust, with falling rain, lightning and
// ground that gets wet, gathers puddles and dries again. The sky reads `sky.weather`, the materials read WET.
import * as THREE from 'three';
import { WET } from './wet.js';

// cover = how much cloud, over = grey lid over the sun, rain = downpour, fog = haze thickness, dust = sand in the air
export const STATES = {
  clear: { name: 'صافٍ', cover: 0.22, over: 0, rain: 0, fog: 0.85, dust: 0, storm: 0, time: [70, 120] },
  fair: { name: 'غائم جزئيًا', cover: 0.55, over: 0, rain: 0, fog: 1, dust: 0, storm: 0, time: [60, 110] },
  cloudy: { name: 'ملبّد بالغيوم', cover: 1, over: 0.8, rain: 0, fog: 1.6, dust: 0, storm: 0, time: [35, 55] },
  rain: { name: 'ممطر', cover: 1, over: 0.85, rain: 0.6, fog: 2.2, dust: 0, storm: 0, time: [35, 60] },
  storm: { name: 'عاصفة رعدية', cover: 1, over: 1, rain: 1, fog: 2.8, dust: 0, storm: 1, time: [25, 40] },
  fog: { name: 'ضباب', cover: 0.5, over: 0.55, rain: 0, fog: 7, dust: 0, storm: 0, time: [70, 120] },
  dust: { name: 'غبار', cover: 0.15, over: 0.3, rain: 0, fog: 4.5, dust: 1, storm: 0, time: [70, 120] },
};
// what may follow what, with weights. A wet spell is short and always ends in a clearing sky: rain may build into one
// storm, but neither leads back to the other
const NEXT = {
  clear: [['fair', 6], ['fog', 1], ['dust', 1]],
  fair: [['cloudy', 6], ['clear', 3], ['dust', 1]],
  cloudy: [['rain', 6], ['storm', 1], ['fair', 3]],
  rain: [['storm', 1], ['fair', 4]],
  storm: [['fair', 1]],
  fog: [['clear', 1], ['fair', 1]],
  dust: [['clear', 1], ['fair', 1]],
};
const ORDER = ['clear', 'fair', 'cloudy', 'rain', 'storm', 'fog', 'dust'];
const KEYS = ['cover', 'over', 'rain', 'fog', 'dust', 'storm'];
const BOX = new THREE.Vector3(36, 22, 36);

function rainMesh(count) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  g.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color() }, uBox: { value: BOX } },
    vertexShader: `
attribute vec4 aSeed; uniform float uTime; uniform vec3 uBox; varying float vA; varying vec2 vP;
void main() {
  vec3 fall = vec3(1.6, -(13.0 + aSeed.w * 6.0), 0.7);
  vec3 p = aSeed.xyz * uBox + fall * uTime;
  p = mod(p - cameraPosition, uBox) - uBox * 0.5 + cameraPosition;
  vec3 dir = normalize(fall), side = normalize(cross(dir, cameraPosition - p));
  float len = 0.45 + aSeed.w * 0.5, dist = length(p - cameraPosition);
  vec3 q = p + side * position.x * (0.004 + dist * 0.00045) - dir * position.y * len;
  vP = position.xy;
  vA = smoothstep(2.0, 4.5, dist) * (1.0 - smoothstep(13.0, 18.0, dist));   // none in your face, none inside the cab
  gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0);
}`,
    fragmentShader: `
uniform vec3 uColor; varying float vA; varying vec2 vP;
void main() {
  float a = vA * (1.0 - abs(vP.x)) * sin(vP.y * 3.14159) * 0.55;
  gl_FragColor = vec4(uColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false; m.renderOrder = 20; m.visible = false;
  return m;
}

export class Weather {
  constructor(scene, sky, { drops = 9000, onChange = () => {}, onThunder = () => {} } = {}) {
    this.sky = sky; this.onChange = onChange; this.onThunder = onThunder;
    this.rainMesh = rainMesh(drops); this.drops = drops; scene.add(this.rainMesh);
    this.now = { ...STATES.fair }; this.id = 'fair';
    this.timer = 60; // the first change comes soon, so a new player sees the sky move
    this.first = ['cloudy', 'rain'];
    this.wetness = 0; this.puddles = 0; this.hold = 0; this.time = 0; this.flash = 0; this.bolt = 4; this.thunderIn = [];
    sky.weather = this.now;
    this.now.flash = 0;
  }

  get name() { return STATES[this.id].name; }

  set(id, instant = false) {
    const s = STATES[id];
    this.id = id; this.timer = s.time[0] + Math.random() * (s.time[1] - s.time[0]);
    if (instant) {
      for (const k of KEYS) this.now[k] = s[k];
      this.wetness = s.rain > 0 ? 1 : 0; this.puddles = s.rain > 0 ? 1 : 0;
    }
    this.onChange(s.name);
  }

  cycle() { this.set(ORDER[(ORDER.indexOf(this.id) + 1) % ORDER.length]); }

  pick() {
    if (this.first.length) return this.first.shift();
    const list = NEXT[this.id];
    let r = Math.random() * list.reduce((a, [, w]) => a + w, 0);
    for (const [id, w] of list) if ((r -= w) <= 0) return id;
    return list[0][0];
  }

  update(dt, camera) {
    this.time = (this.time + dt) % 1000;
    if ((this.timer -= dt) <= 0) this.set(this.pick());
    // ease towards the state's values; the rain waits until a thick dark deck has gathered
    const goal = STATES[this.id], k = 1 - Math.exp(-dt / 8), stop = 1 - Math.exp(-dt / 3.5); // the rain stops briskly
    for (const key of KEYS) {
      const g = key === 'rain' && (this.now.cover < 0.95 || this.now.over < 0.7) ? 0 : goal[key];
      this.now[key] += (g - this.now[key]) * (key === 'rain' && g < this.now[key] ? stop : k);
    }
    const rain = this.now.rain < 0.01 ? 0 : this.now.rain;
    // soaking is quick; after the rain the puddles stay a little while, then shrink away, and the ground dries last
    if (rain > 0.05) { this.wetness = Math.min(1, this.wetness + dt * rain / 14); this.puddles = Math.min(1, this.puddles + dt * rain / 24); this.hold = 30; }
    else if ((this.hold -= dt) <= 0) {
      // the sun and a clear sky dry the ground faster; at night or under cloud it lingers
      const dry = 0.7 + 0.8 * (1 - this.sky.night) * (1 - this.now.over);
      this.puddles = Math.max(0, this.puddles - dt * dry / 45); this.wetness = Math.max(0, this.wetness - dt * dry / 70);
    }
    WET[0] = this.wetness; WET[1] = this.puddles; WET[2] = this.time; WET[4] = rain;

    // lightning: a double flash, the thunder follows by its distance
    this.flash = Math.max(0, this.flash - dt * 3.5);
    if (this.now.storm > 0.6 && (this.bolt -= dt) <= 0) {
      this.bolt = 5 + Math.random() * 13; this.flash = 1;
      const far = Math.random();
      this.thunderIn.push({ t: 0.3 + far * 2.6, vol: 1 - far * 0.6 });
      if (Math.random() < 0.6) this.second = 0.14;
    }
    if (this.second > 0 && (this.second -= dt) <= 0) this.flash = 0.75;
    for (let i = this.thunderIn.length - 1; i >= 0; i--) {
      const th = this.thunderIn[i];
      if ((th.t -= dt) <= 0) { this.onThunder(th.vol); this.thunderIn.splice(i, 1); }
    }
    this.now.flash = this.flash;

    const m = this.rainMesh, u = m.material.uniforms;
    m.visible = rain > 0;
    m.geometry.instanceCount = Math.floor(this.drops * rain);
    u.uTime.value = this.time;
    const h = this.sky.uniforms.uHorizon.value, night = this.sky.night;
    u.uColor.value.setRGB(h.r * 1.5 + 0.05 + this.flash * 2, h.g * 1.5 + 0.06 + this.flash * 2, h.b * 1.5 + 0.08 + this.flash * 2.4);
    u.uColor.value.addScalar(0.12 * night); // drops catch the street light
  }
}
