// Street lighting at night without hundreds of real lights: every lamp (and the shop fronts) is splatted once into a
// top-down map of the world, and all lit materials read it. Costs one texture fetch per pixel.
import * as THREE from 'three';

const RECT = new Float32Array(4);   // map origin x, z and 1 / size x, z (shared by reference with every material)
const NIGHT = new Float32Array(1);  // 0 by day, 1 at night
const placeholder = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
placeholder.needsUpdate = true;

let installed = false;
const holders = [];

// must run before the first shader is compiled
export function installNightLight() {
  if (installed) return; installed = true;
  for (const name of ['standard', 'physical']) {
    const u = THREE.ShaderLib[name].uniforms;
    u.uLampMap = { value: placeholder }; u.uLampRect = { value: RECT }; u.uLampNight = { value: NIGHT };
    holders.push(u);
  }
  THREE.ShaderChunk.lights_pars_begin += `
#ifdef STANDARD
uniform sampler2D uLampMap; uniform vec4 uLampRect; uniform float uLampNight[1];
#endif
`;
  THREE.ShaderChunk.lights_fragment_end += `
#ifdef STANDARD
if (uLampNight[0] > 0.001) {
  vec3 lampWP = cameraPosition + (-vViewPosition) * mat3(viewMatrix);
  vec4 lm = texture2D(uLampMap, (lampWP.xz - uLampRect.xy) * uLampRect.zw);
  if (lm.r > 0.002) {
    float base = lm.g / max(lm.b, 1e-4);
    float h = lampWP.y - base;
    float fall = (1.0 - smoothstep(4.0, 11.0, h)) * smoothstep(-3.0, -0.5, h);
    float up = clamp(dot(normal * mat3(viewMatrix), vec3(0.0, 1.0, 0.0)), 0.0, 1.0);
    vec3 lampE = vec3(1.0, 0.77, 0.53) * (min(lm.r, 1.5) * fall * (0.6 + 0.4 * up) * uLampNight[0]);
    reflectedLight.indirectDiffuse += lampE * material.diffuseColor * 0.62;
    reflectedLight.indirectSpecular += lampE * material.specularColor * (1.0 - material.roughness) * 0.5;
  }
}
#endif
`;
}

// lamps: [{x, y, z, rot}] (the head hangs 2.2 m along the arm); buildings: city buildings (their ground floors glow)
export function buildLampMap(lamps, buildings, extra = []) {
  const spots = [];
  for (const l of lamps) spots.push({ x: l.x + Math.sin(l.rot || 0) * 2.0, z: l.z + Math.cos(l.rot || 0) * 2.0, y: l.y, r: 17, k: 1.0 });
  for (const b of buildings) {
    const t = b.tiers && b.tiers[0]; if (!t || b.style > 2 || b.replaced) continue;
    const y = b.baseY ?? null;
    const edge = (ax, az, bx, bz, nx, nz) => {
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 5));
      for (let i = 0; i < n; i++) { const f = (i + 0.5) / n; spots.push({ x: ax + (bx - ax) * f + nx * 1.5, z: az + (bz - az) * f + nz * 1.5, y, r: 7, k: 0.22 }); }
    };
    edge(t.x0, t.z0, t.x1, t.z0, 0, -1); edge(t.x0, t.z1, t.x1, t.z1, 0, 1);
    edge(t.x0, t.z0, t.x0, t.z1, -1, 0); edge(t.x1, t.z0, t.x1, t.z1, 1, 0);
  }
  spots.push(...extra);
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const s of spots) { x0 = Math.min(x0, s.x - s.r); z0 = Math.min(z0, s.z - s.r); x1 = Math.max(x1, s.x + s.r); z1 = Math.max(z1, s.z + s.r); }
  const cell = Math.max(2, Math.max(x1 - x0, z1 - z0) / 2048);
  const W = Math.ceil((x1 - x0) / cell) + 1, H = Math.ceil((z1 - z0) / cell) + 1;
  const sum = new Float32Array(W * H), hs = new Float32Array(W * H), hw = new Float32Array(W * H);
  for (const s of spots) {
    const i0 = Math.max(0, Math.floor((s.x - s.r - x0) / cell)), i1 = Math.min(W - 1, Math.ceil((s.x + s.r - x0) / cell));
    const j0 = Math.max(0, Math.floor((s.z - s.r - z0) / cell)), j1 = Math.min(H - 1, Math.ceil((s.z + s.r - z0) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = x0 + (i + 0.5) * cell - s.x, dz = z0 + (j + 0.5) * cell - s.z, q = 1 - (dx * dx + dz * dz) / (s.r * s.r);
      if (q <= 0) continue;
      const k = j * W + i, v = q * q * s.k;
      sum[k] += v;
      if (s.y !== null) { hs[k] += s.y * v; hw[k] += v; }
    }
  }
  // texels lit only by shop fronts take their height from the neighbouring street lamps
  for (let pass = 0; pass < 6; pass++) for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    const k = j * W + i; if (hw[k] > 0 || sum[k] <= 0) continue;
    for (const n of [k - 1, k + 1, k - W, k + W]) if (hw[n] > 0) { hs[k] = hs[n] / hw[n] * 0.01; hw[k] = 0.01; break; }
  }
  const half = THREE.DataUtils.toHalfFloat, data = new Uint16Array(W * H * 4);
  for (let k = 0; k < W * H; k++) {
    const base = hw[k] > 0 ? hs[k] / hw[k] : 0, a = hw[k] > 0 ? 1 : 0;
    data[k * 4] = half(a ? sum[k] : 0); data[k * 4 + 1] = half(base * a); data[k * 4 + 2] = half(a); data[k * 4 + 3] = half(1);
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  RECT[0] = x0; RECT[1] = z0; RECT[2] = 1 / (W * cell); RECT[3] = 1 / (H * cell);
  for (const u of holders) u.uLampMap.value = tex;
  return tex;
}

export function setLampNight(night) { NIGHT[0] = THREE.MathUtils.smoothstep(night, 0.3, 0.75); }
