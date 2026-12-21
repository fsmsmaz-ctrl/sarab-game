// Volumetric clouds. They are ray-marched into a panorama of the upper sky (azimuth × elevation), a thin slice each
// frame, and the sky shader cross-fades between the last two finished panoramas: full-quality clouds for almost no
// frame time. The panorama stores light amounts, not colours, so sunset and night tint it instantly.
//   r = sunlight scattered towards the viewer   g = sky light   b = thin high cirrus   a = opacity
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const QUALITY = [
  { w: 1024, h: 320, steps: 26, light: 3, slices: 80 },
  { w: 1536, h: 448, steps: 36, light: 4, slices: 96 },
  { w: 2048, h: 640, steps: 52, light: 5, slices: 128 },
  { w: 3072, h: 896, steps: 72, light: 6, slices: 160 },
];

// ---- tileable noise, made once on the CPU ----
const hash = (x, y, z) => { const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return n - Math.floor(n); };
const mix = (a, b, t) => a + (b - a) * t;
function lattice(n, seed) { const v = new Float32Array(n * n * n); for (let i = 0; i < v.length; i++) v[i] = hash(i, seed, n); return v; }
function value3(v, n, x, y, z) { // x, y, z in lattice units; wraps at n
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
  let fx = x - x0, fy = y - y0, fz = z - z0;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const a = x0 % n, b = (x0 + 1) % n, c = y0 % n, d = (y0 + 1) % n, e = (z0 % n) * n * n, f = ((z0 + 1) % n) * n * n;
  return mix(mix(mix(v[e + c * n + a], v[e + c * n + b], fx), mix(v[e + d * n + a], v[e + d * n + b], fx), fy),
    mix(mix(v[f + c * n + a], v[f + c * n + b], fx), mix(v[f + d * n + a], v[f + d * n + b], fx), fy), fz);
}
function cellPoints(n, seed) {
  const p = new Float32Array(n * n * n * 3);
  for (let i = 0; i < n * n * n; i++) { p[i * 3] = hash(i, seed, 1); p[i * 3 + 1] = hash(i, seed, 2); p[i * 3 + 2] = hash(i, seed, 3); }
  return p;
}
function worley(p, n, x, y, z) { // 1 at a cell's point, 0 far from it; wraps at n
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
  let best = 1;
  for (let k = -1; k <= 1; k++) {
    const cz = z0 + k, wz = (cz + n) % n;
    for (let j = -1; j <= 1; j++) {
      const cy = y0 + j, wy = (cy + n) % n;
      for (let i = -1; i <= 1; i++) {
        const cx = x0 + i, wx = (cx + n) % n, q = (wz * n * n + wy * n + wx) * 3;
        const dx = cx + p[q] - x, dy = cy + p[q + 1] - y, dz = cz + p[q + 2] - z, d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
    }
  }
  return 1 - Math.sqrt(best);
}

function shapeTexture(S = 64) { // r = billowy cloud shape, g = fine erosion detail
  const l = [lattice(4, 1), lattice(8, 2), lattice(16, 3)], w = [cellPoints(4, 4), cellPoints(8, 5), cellPoints(16, 6)];
  const base = new Float32Array(S * S * S), det = new Float32Array(S * S * S);
  let i = 0;
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++, i++) {
    const u = x / S, v = y / S, t = z / S;
    const pn = value3(l[0], 4, u * 4, v * 4, t * 4) * 0.55 + value3(l[1], 8, u * 8, v * 8, t * 8) * 0.3 + value3(l[2], 16, u * 16, v * 16, t * 16) * 0.15;
    const wa = worley(w[0], 4, u * 4, v * 4, t * 4), wb = worley(w[1], 8, u * 8, v * 8, t * 8), wc = worley(w[2], 16, u * 16, v * 16, t * 16);
    const wf = wa * 0.6 + wb * 0.28 + wc * 0.12;
    base[i] = pn * 0.55 + wf * 0.75;
    det[i] = wb * 0.62 + wc * 0.38;
  }
  const data = new Uint8Array(S * S * S * 2);
  for (const [src, o] of [[base, 0], [det, 1]]) {
    let lo = 1e9, hi = -1e9;
    for (const v of src) { if (v < lo) lo = v; if (v > hi) hi = v; }
    for (let k = 0; k < src.length; k++) data[k * 2 + o] = (src[k] - lo) / (hi - lo) * 255;
  }
  const t = new THREE.Data3DTexture(data, S, S, S);
  t.format = THREE.RGFormat; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

function weatherTexture(S = 256) { // r = where clouds gather, g = cirrus streaks
  const data = new Uint8Array(S * S * 4);
  const fbm = (x, y, cells, seed, oct) => {
    let s = 0, a = 0.5, n = cells, sum = 0;
    for (let o = 0; o < oct; o++) {
      const fx = x * n, fy = y * n, x0 = Math.floor(fx), y0 = Math.floor(fy);
      let u = fx - x0, v = fy - y0; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      const h = (i, j) => hash(((i % n) + n) % n, ((j % n) + n) % n, seed + o);
      s += a * mix(mix(h(x0, y0), h(x0 + 1, y0), u), mix(h(x0, y0 + 1), h(x0 + 1, y0 + 1), u), v);
      sum += a; a *= 0.55; n *= 2;
    }
    return s / sum;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S, i = (y * S + x) * 4;
    data[i] = fbm(u, v, 5, 11, 4) * 255;
    const wu = u + fbm(u, v, 4, 23, 3) * 0.35, wv = v + fbm(u, v, 4, 37, 3) * 0.12;
    data[i + 1] = fbm(wu, wv * 6, 3, 41, 5) * 255; // stretched: long wind-drawn streaks
    data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true;
  return t;
}

const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const FS = `
uniform highp sampler3D uShape; uniform sampler2D uWeather; uniform vec3 uLight; uniform vec2 uWind; uniform float uCover;
varying vec2 vUv;
const float R = 140000.0, BASE = 1500.0, TOP = 3100.0, SIGMA = 0.014;

float shell(float sy, float h) { return -R * sy + sqrt(R * R * sy * sy + 2.0 * R * h + h * h); }

float density(vec3 p, float alt, bool fine) {
  float h = (alt - BASE) / (TOP - BASE);
  if (h <= 0.0 || h >= 1.0) return 0.0;
  vec2 xz = p.xz + uWind;
  float w = texture(uWeather, xz / 36000.0).r;
  float cover = smoothstep(0.39, 0.72, w) * 0.68;
  cover = uCover < 0.55 ? cover * (uCover / 0.55) : mix(cover, 0.90 + 0.10 * w, (uCover - 0.55) / 0.45);
  if (cover <= 0.001) return 0.0;
  float tall = 0.35 + 0.65 * smoothstep(0.45, 0.75, w);          // thicker weather builds taller towers
  float grad = smoothstep(0.0, 0.10, h) * (1.0 - smoothstep(tall * 0.45, tall, h));
  float n = texture(uShape, vec3(xz.x, alt * 1.3, xz.y) / 4600.0).r;
  float d = clamp((n * grad - (1.0 - cover)) / max(cover, 0.08), 0.0, 1.0);
  if (d <= 0.0) return 0.0;
  if (fine) {
    float e = texture(uShape, vec3(xz.x + uWind.x * 0.25, alt, xz.y) / 1150.0).g;
    float e2 = texture(uShape, vec3(xz.x, alt, xz.y) / 390.0).g;
    float k = (mix(1.0 - e, e, clamp(h * 4.0, 0.0, 1.0)) * 0.42 + (1.0 - e2) * 0.16) * (1.0 - d * 0.6);
    d = clamp((d - k) / (1.0 - k), 0.0, 1.0);
  }
  return d;
}

void main() {
  float az = (vUv.x - 0.5) * 6.2831853;
  float el = vUv.y * vUv.y * 1.5707963;
  vec3 dir = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az));
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float t0 = shell(dir.y, BASE), t1 = min(shell(dir.y, TOP), t0 + 11000.0);
  float ds = (t1 - t0) / float(STEPS);
  float T = 1.0, sun = 0.0, sky = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float t = t0 + ds * (float(i) + jitter);
    vec3 p = dir * t;
    float alt = length(p + vec3(0.0, R, 0.0)) - R;
    float d = density(p, alt, true);
    if (d <= 0.001) continue;
    float od = 0.0, ls = 70.0, lt = 0.0;
    for (int j = 0; j < LSTEPS; j++) {
      lt += ls;
      vec3 q = p + uLight * (lt - ls * 0.5);
      od += density(q, length(q + vec3(0.0, R, 0.0)) - R, false) * ls;
      ls *= 1.7;
    }
    od *= SIGMA * 0.75;
    float lit = max(exp(-od), 0.38 * exp(-od * 0.18));            // a cheap stand-in for multiple scattering
    lit *= 1.0 - 0.45 * exp(-d * 5.0) * (1.0 - exp(-od * 2.0));   // dark creases between the billows
    float a = 1.0 - exp(-d * SIGMA * ds);
    float h = clamp((alt - BASE) / (TOP - BASE), 0.0, 1.0);
    sun += T * a * lit;
    sky += T * a * (0.42 + 0.58 * smoothstep(0.0, 0.55, h));
    T *= 1.0 - a;
    if (T < 0.02) { T = 0.0; break; }
  }
  vec2 cp = (dir.xz * (7000.0 / (dir.y + 0.10)) + uWind * 1.8) / 52000.0;
  float streak = texture(uWeather, cp).g, patchy = texture(uWeather, cp * 0.37 + 0.31).r;
  float cirrus = smoothstep(0.50, 0.82, streak) * smoothstep(0.38, 0.66, patchy);
  gl_FragColor = vec4(sun, sky, cirrus, 1.0 - T);
}`;

export class CloudPanorama {
  constructor(renderer, quality) {
    this.renderer = renderer;
    const q = this.q = QUALITY[Math.max(0, Math.min(3, quality))];
    const make = () => {
      const t = new THREE.WebGLRenderTarget(q.w, q.h, { depthBuffer: false });
      t.texture.wrapS = THREE.RepeatWrapping; t.texture.generateMipmaps = false;
      return t;
    };
    this.prev = make(); this.next = make(); this.work = make();
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, depthTest: false, depthWrite: false,
      defines: { STEPS: q.steps, LSTEPS: q.light },
      uniforms: { uShape: { value: shapeTexture() }, uWeather: { value: weatherTexture() }, uLight: { value: new THREE.Vector3(0, 1, 0) }, uWind: { value: new THREE.Vector2() }, uCover: { value: 0.55 } },
    });
    this.quad = new FullScreenQuad(this.mat);
    this.wind = new THREE.Vector2(3100, -5200);
    this.slice = 0; this.mix = 0; this.ready = false; this.cover = 0.55;
  }

  drawSlice(target, i) {
    const { w, h, slices } = this.q, y0 = Math.floor(h * i / slices), y1 = Math.floor(h * (i + 1) / slices);
    const r = this.renderer, old = r.getRenderTarget();
    target.scissorTest = true; target.scissor.set(0, y0, w, y1 - y0);
    r.setRenderTarget(target); this.quad.render(r); r.setRenderTarget(old);
  }

  // light = direction towards whatever lights the clouds now (sun or moon)
  update(dt, light) {
    this.wind.x += dt * 14; this.wind.y += dt * 6;
    const u = this.mat.uniforms;
    if (!this.ready) {
      u.uLight.value.copy(light); u.uWind.value.copy(this.wind); u.uCover.value = this.cover;
      for (let i = 0; i < this.q.slices; i++) { this.drawSlice(this.prev, i); this.drawSlice(this.next, i); }
      this.ready = true;
      return;
    }
    if (this.slice === 0) { u.uLight.value.copy(light); u.uWind.value.copy(this.wind); u.uCover.value = this.cover; }
    this.drawSlice(this.work, this.slice++);
    if (this.slice >= this.q.slices) {
      const old = this.prev; this.prev = this.next; this.next = this.work; this.work = old;
      this.slice = 0;
    }
    this.mix = this.slice / this.q.slices;
  }
}
