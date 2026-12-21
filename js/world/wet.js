// Wet surfaces for every lit material at once: rain darkens and glosses what faces the sky, and on materials marked
// SAR_GROUND (roads, paving, terrain) water gathers into puddles with raindrop rings. The alpha channel of the scene
// pass carries how mirror-like a ground pixel is, for the screen-space reflection pass (ssr.js).
import * as THREE from 'three';

// [wetness, puddles, time, reflections on] [rain, -, -, -]; one array shared by every program
export const WET = new Float32Array(8);

// also used by the reflection pass, so the rings it bends line up with the ones on the ground
export const WET_NOISE = `
float sarHash(vec2 p) { // integer hash: puddleAt() below gets the very same puddles
  uint n = (uint(int(floor(p.x))) * 1597334673u) ^ (uint(int(floor(p.y))) * 3812015801u) ^ uint(int(fract(p.x) * 64.0 + fract(p.y) * 4096.0));
  return float((n * 1597334673u) >> 8) / 16777216.0; }
float sarNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sarHash(i), sarHash(i + vec2(1.0, 0.0)), f.x), mix(sarHash(i + vec2(0.0, 1.0)), sarHash(i + 1.0), f.x), f.y); }
vec2 sarRipple(vec2 p, float t) { // slope of the water from expanding drop rings
  vec2 g = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * (2.1 + float(k) * 1.4) + float(k) * 7.3, c = floor(q), f = fract(q) - 0.5;
    float h = sarHash(c);
    vec2 d = f - (vec2(sarHash(c + 3.1), sarHash(c + 5.7)) - 0.5) * 0.4;
    float r = length(d) + 1e-4, ph = fract(t * 1.3 + h), x = r - ph * 0.42;
    g += d / r * sin(x * 70.0) * (1.0 - ph) * (1.0 - ph) * smoothstep(0.09, 0.0, abs(x));
  }
  return g;
}`;

const BEFORE_LIGHTING = `
#ifdef STANDARD
if (uWet[0].x > 0.001) {
  vec3 sarPos = cameraPosition - vViewPosition * mat3(viewMatrix);
  vec3 sarN = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
  float sarDist = length(vViewPosition);
  if (sarPos.y > 0.04) {                                  // not the sea
    float sarUp = smoothstep(0.25, 0.92, sarN.y);
    float w = uWet[0].x * (0.35 + 0.65 * sarUp);
    #ifdef SAR_GROUND
      // the ground does not soak or dry evenly: hollows stay wet longest, and the first drops land on bare patches
      w = clamp(uWet[0].x * 1.35 - 0.22 * (1.0 - sarNoise(sarPos.xz * 0.31)) - 0.08 * sarNoise(sarPos.xz * 2.3), 0.0, 1.0) * (0.35 + 0.65 * sarUp);
    #endif
    float porous = 1.0 - metalnessFactor;
    // a water film does not fill the surface's grain in step with the rain: nothing at first, then quickly, then it is full.
    // The same curve runs backwards as the ground dries, so roughness and gloss come back gradually, not in a snap.
    float wf = smoothstep(0.0, 0.72, w);
    #ifdef SAR_GROUND
      float n = sarNoise(sarPos.xz * 0.17) * 0.66 + sarNoise(sarPos.xz * 0.63) * 0.34;
      float edge = 0.80 - uWet[0].y * 0.34;
      float pw = mix(0.2, 0.05, uWet[0].y);                    // shrinking puddles thin out to a film instead of snapping away
      float pud = smoothstep(edge, edge + pw, n) * smoothstep(0.965, 0.995, sarN.y) * step(0.01, uWet[0].y);
      #ifdef SAR_SOIL
        pud *= (1.0 - sarDrain) * smoothstep(edge + 0.03, edge + 0.09, n); // open ground holds only small pools
      #endif
      diffuseColor.rgb *= 1.0 - 0.42 * wf * porous;
      roughnessFactor = mix(roughnessFactor, 0.16 + 0.12 * sarNoise(sarPos.xz * 3.1), wf * 0.85);
      // standing water: a flat dark mirror, stirred by the rain
      diffuseColor.rgb *= 1.0 - 0.45 * pud;
      roughnessFactor = mix(roughnessFactor, 0.015, pud);
      vec2 rip = sarRipple(sarPos.xz, uWet[0].z) * uWet[1].x * (1.0 - smoothstep(12.0, 45.0, sarDist));
      vec3 water = normalize((viewMatrix * vec4(rip.x * 0.55, 1.0, rip.y * 0.55, 0.0)).xyz);
      normal = normalize(mix(normal, water, max(pud, 0.35 * w * sarUp * uWet[1].x * step(0.965, sarN.y))));
      #ifdef SAR_SOIL
        sarRefl = uWet[0].w * sarUp * max(pud * 0.8, wf * 0.1 * (1.0 - sarDrain));
        roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.82), sarDrain); // damp sand stays matte
        roughnessFactor = max(roughnessFactor, mix(0.55, 0.03, pud));
      #else
        sarRefl = uWet[0].w * sarUp * max(pud * 0.95, wf * wf * 0.5 + wf * 0.08);   // deeper reflections as the street fills with water
      #endif
    #else
      diffuseColor.rgb *= 1.0 - 0.22 * w * porous;
      roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.35, w);
    #endif
  }
}
#endif
`;

const hashI = (ix, iz) => (Math.imul(Math.imul(ix, 1597334673) ^ Math.imul(iz, 3812015801 | 0), 1597334673) >>> 8) / 16777216;
function noiseJS(x, z) {
  const i = Math.floor(x), k = Math.floor(z); let fx = x - i, fz = z - k;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = hashI(i, k), b = hashI(i + 1, k), c = hashI(i, k + 1), d = hashI(i + 1, k + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
// how much standing water is at a spot on flat ground (0..1), as the shader draws it
export function puddleAt(x, z) {
  if (WET[1] < 0.01) return 0;
  const n = noiseJS(x * 0.17, z * 0.17) * 0.66 + noiseJS(x * 0.63, z * 0.63) * 0.34;
  const t = Math.min(1, Math.max(0, (n - (0.80 - WET[1] * 0.34)) / (0.2 - 0.15 * WET[1])));
  return t * t * (3 - 2 * t);
}

let installed = false;
export function installWetShading() {
  if (installed) return;
  installed = true;
  for (const k of ['standard', 'physical']) THREE.ShaderLib[k].uniforms.uWet = { value: WET };
  const C = THREE.ShaderChunk;
  C.common += '\nfloat sarRefl = 0.0;\nfloat sarDrain = 0.0;'; // sarDrain: 1 where the ground is sand and swallows the rain
  C.lights_physical_pars_fragment = `#ifdef STANDARD\nuniform vec4 uWet[2];\n${WET_NOISE}\n#endif\n` + C.lights_physical_pars_fragment;
  C.lights_physical_fragment = BEFORE_LIGHTING + C.lights_physical_fragment;
  C.opaque_fragment += `
#if defined(STANDARD) && defined(OPAQUE) && !defined(ALPHA_TO_COVERAGE)
  gl_FragColor.a = 1.0 - sarRefl;
#endif`;
}
