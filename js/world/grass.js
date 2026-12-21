// Grass: instanced clumps of curved blades around the camera, swaying in the wind (vertex shader), placed where the
// terrain is grass (or, sparser and straw-coloured, dry ground), never on roads, beaches, steep rock or water.
// The world is cut into 16 m tiles; each tile's clumps are generated once and cached, and the instance buffer is
// refilled only when the camera crosses into another tile. Density falls with distance; far clumps are bigger.
import * as THREE from 'three';
import { biomeWeights } from './worldgen.js';

const TILE = 16;

function hash(x, z) { let h = (x * 374761393 + z * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// a clump: 13 thin, tapered, bent blades (2 segments each); uv.y = height along the blade (drives sway + shading)
function clumpGeometry() {
  const pos = [], uv = [], nor = [], idx = []; const R = rng(7);
  for (let b = 0; b < 13; b++) {
    const a = R() * Math.PI * 2, r = Math.sqrt(R()) * 0.24, h = 0.2 + R() * 0.3, w = 0.012 + R() * 0.01, lean = 0.15 + R() * 0.35, la = a + (R() - 0.5) * 1.2;
    const ox = Math.cos(a) * r, oz = Math.sin(a) * r, dx = Math.cos(la), dz = Math.sin(la), px = -dz, pz = dx;
    const base = pos.length / 3;
    for (let s = 0; s <= 2; s++) {
      const t = s / 2, ww = w * (1 - t * 0.9), y = h * t, off = lean * t * t * h;
      for (const side of [-1, 1]) {
        pos.push(ox + dx * off + px * ww * side, y, oz + dz * off + pz * ww * side); uv.push(side * 0.5 + 0.5, t);
        nor.push(dx * 0.3, 1, dz * 0.3); // mostly up: blades lit like the ground they stand on
      }
    }
    for (let s = 0; s < 2; s++) { const i = base + s * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}

export class Grass {
  // opts: { heightAt, onRoad(x, z) -> bool, quality, touch }
  constructor(scene, opts) {
    this.o = opts;
    const q = opts.touch ? 0 : opts.quality; // touch: لا يصل إلا أقل من «عالية»
    this.radius = [34, 48, 64, 84][q]; this.cap = [9000, 18000, 30000, 42000][q]; this.dens = [2.2, 2.9, 3.6, 4.2][q];
    this.tiles = new Map(); this.cur = null;
    this.uniforms = { uTime: { value: 0 }, uWind: { value: new THREE.Vector2(0.8, 0.45) }, uCam: { value: new THREE.Vector3() }, uFar: { value: this.radius } };
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide });
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        uniform float uTime; uniform vec2 uWind; uniform vec3 uCam; uniform float uFar; varying float vH;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vH = uv.y;
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float gust = sin(dot(ip.xz, vec2(0.09, 0.05)) + uTime * 1.7) * 0.5 + sin(dot(ip.xz, vec2(-0.03, 0.11)) * 2.3 + uTime * 2.9) * 0.25 + 0.55;
          float bend = uv.y * uv.y * gust;
          transformed.xz += uWind * bend * 0.32 + vec2(sin(uTime * 4.1 + ip.x * 3.1), cos(uTime * 3.7 + ip.z * 2.7)) * 0.025 * uv.y;
          transformed.y -= bend * 0.06;
          float fd = distance(ip.xz, uCam.xz);
          transformed *= 1.0 - smoothstep(uFar * 0.78, uFar, fd); // shrink into the ground at the edge instead of popping`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb *= mix(0.5, 1.15, vH); // darker at the roots (self-shadowing), bright tips`);
    };
    mat.customProgramCacheKey = () => 'grass';
    // تسعة مجسمات: ما حول القدمين، ثم ثمانية قطاعات حول الكاميرا، فلا يرسم المحرك العشب الذي خلفها
    const geo = clumpGeometry();
    this.parts = [];
    for (let k = 0; k < 9; k++) {
      const cap = Math.ceil(this.cap * (k ? 0.24 : 0.5));
      const m = new THREE.InstancedMesh(geo, mat, cap);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      m.count = 0; m.full = 0; m.receiveShadow = true; m.castShadow = false; m.boundingSphere = new THREE.Sphere();
      this.parts.push(m); scene.add(m);
    }
    this.thin = 1;
  }

  // clumps of one tile: [x, y, z, rot, scale, r, g, b] each
  tile(i, j) {
    const key = i + ',' + j; let t = this.tiles.get(key); if (t) return t;
    const out = [], R = rng(Math.floor(hash(i, j) * 4e9)), H = this.o.heightAt, x0 = i * TILE, z0 = j * TILE;
    const n = Math.round(TILE * TILE * this.dens);
    for (let k = 0; k < n; k++) {
      const x = x0 + R() * TILE, z = z0 + R() * TILE, h = H(x, z);
      if (h < 3.6) continue;
      const w = biomeWeights(x, z, h), slope = Math.hypot(H(x + 1, z) - H(x - 1, z), H(x, z + 1) - H(x, z - 1)) / 2;
      const lush = w[0] * (1 - THREE.MathUtils.smoothstep(slope, 0.45, 0.8)), dry = w[1] * 0.35 * (1 - THREE.MathUtils.smoothstep(slope, 0.4, 0.7));
      const pick = R(); if (pick > lush + dry) continue;
      if (this.o.onRoad(x, z)) continue;
      const isDry = pick > lush, v = R();
      const col = isDry ? [0.6 + v * 0.12, 0.52 + v * 0.08, 0.3] : [0.3 + v * 0.12 + w[1] * 0.22, 0.4 + v * 0.12, 0.14 + v * 0.05];
      out.push(x, h - 0.02, z, R() * Math.PI * 2, (isDry ? 0.6 : 0.8) + R() * 0.55, ...col);
    }
    t = new Float32Array(out); this.tiles.set(key, t);
    if (this.tiles.size > 900) { const it = this.tiles.keys(); for (let k = 0; k < 200; k++) this.tiles.delete(it.next().value); }
    return t;
  }

  // نسبة الكتل المرسومة (يضبطها حاكم الأداء): يُحذف الأبعد أولًا
  setThin(v) { this.thin = v; for (const m of this.parts) m.count = Math.floor(m.full * v); }

  update(dt, cam, t) {
    this.uniforms.uTime.value = t; this.uniforms.uCam.value.copy(cam);
    const ci = Math.floor(cam.x / TILE), cj = Math.floor(cam.z / TILE), key = ci + ',' + cj;
    if (key === this.cur) return;
    // refill nearest tiles first; far tiles keep only every 2nd / 3rd clump (scaled up) to stay within the cap
    const rT = Math.ceil(this.radius / TILE), list = [];
    for (let di = -rT; di <= rT; di++) for (let dj = -rT; dj <= rT; dj++) { const d = Math.hypot(di, dj) * TILE; if (d < this.radius + TILE) list.push([d, ci + di, cj + dj]); }
    list.sort((a, b) => a[0] - b[0]);
    // توليد البلاطات الجديدة على دفعات صغيرة (كان يعلّق الإطار عشرات الأجزاء من الألف دفعة واحدة)
    if (this.cur !== null) { const t0 = performance.now(); for (const [, i, j] of list) if (!this.tiles.has(i + ',' + j)) { this.tile(i, j); if (performance.now() - t0 > 3) return; } }
    this.cur = key;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    const box = this.parts.map(m => { m.full = 0; return [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; }); let total = 0;
    for (const [d, i, j] of list) {
      const T = this.tile(i, j), step = d < 22 ? 1 : d < 44 ? 2 : 3;
      const part = d < 24 ? 0 : 1 + (Math.floor((Math.atan2(j - cj, i - ci) + Math.PI) / (Math.PI / 4)) & 7);
      const mesh = this.parts[part], arr = mesh.instanceMatrix.array, col = mesh.instanceColor.array, b = box[part], cap = mesh.instanceMatrix.count;
      let n = mesh.full;
      for (let k = 0; k < T.length && n < cap && total < this.cap; k += 8 * step, total++) {
        for (let a = 0; a < 3; a++) { b[a] = Math.min(b[a], T[k + a]); b[a + 3] = Math.max(b[a + 3], T[k + a]); }
        p.set(T[k], T[k + 1], T[k + 2]); q.setFromAxisAngle(up, T[k + 3]); s.setScalar(T[k + 4] * (step === 1 ? 1 : step === 2 ? 1.25 : 1.5));
        m.compose(p, q, s); m.toArray(arr, n * 16); col[n * 3] = T[k + 5]; col[n * 3 + 1] = T[k + 6]; col[n * 3 + 2] = T[k + 7]; n++;
      }
      mesh.full = n;
      if (total >= this.cap) break;
    }
    this.parts.forEach((m, k) => {
      const b = box[k];
      if (m.full) { m.boundingSphere.center.set((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2); m.boundingSphere.radius = Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2 + 1.5; }
      m.visible = m.full > 0; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true;
    });
    this.setThin(this.thin);
  }
}
