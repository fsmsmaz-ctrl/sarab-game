// Chunked LOD terrain with texture-array splatting (grass / dry / rock / beach / desert).
import * as THREE from 'three';
import { HALF, RES, N, biomeWeights } from './worldgen.js';
import { WIND, CREST } from './dunes.js';

const CHUNK = 64; // cells per chunk (256 m)
const LOD_STEPS = [1, 2, 4, 8];
const LOD_DIST = [0, 330, 760, 1500];
const SCALE = { grass: 7, dry: 6, rock: 15, beach: 4.5, desert: 7.5 };
// إحداثيات الصحراء تدور مع الريح كي تأتي التموجات موازية لخطوط العراقيب
const WC = Math.cos(WIND).toFixed(5), WS = Math.sin(WIND).toFixed(5);
const windGLSL = s => s.replace('%WC%', WC).replace('%WS%', WS);

export function buildSplatTexture(height) {
  const S = 513, data = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const x = -HALF + i * 8, z = -HALF + j * 8;
    const h = height[Math.min(N - 1, j * 2) * N + Math.min(N - 1, i * 2)];
    const w = biomeWeights(x, z, h);
    const o = (j * S + i) * 4;
    data[o] = w[0] * 255; data[o + 1] = w[1] * 255; data[o + 2] = w[2] * 255; data[o + 3] = w[3] * 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

function computeNormals(height) {
  const nrm = new Float32Array(N * N * 3);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const hl = height[j * N + Math.max(0, i - 1)], hr = height[j * N + Math.min(N - 1, i + 1)];
    const hd = height[Math.max(0, j - 1) * N + i], hu = height[Math.min(N - 1, j + 1) * N + i];
    let nx = hl - hr, ny = 2 * RES, nz = hd - hu; const l = Math.hypot(nx, ny, nz);
    const o = (j * N + i) * 3; nrm[o] = nx / l; nrm[o + 1] = ny / l; nrm[o + 2] = nz / l;
  }
  return nrm;
}

const indexCache = new Map();
function gridIndex(n) { // n = vertices per side; plus skirt ring of 4*(n-1) verts appended
  if (indexCache.has(n)) return indexCache.get(n);
  const idx = [];
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  // skirts
  const ring = [];
  for (let i = 0; i < n - 1; i++) ring.push(i);                    // top edge (j=0)
  for (let j = 0; j < n - 1; j++) ring.push(j * n + n - 1);        // right edge
  for (let i = n - 1; i > 0; i--) ring.push((n - 1) * n + i);      // bottom edge
  for (let j = n - 1; j > 0; j--) ring.push(j * n);                // left edge
  const base = n * n;
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], b = ring[(k + 1) % ring.length], sa = base + k, sb = base + (k + 1) % ring.length;
    idx.push(a, b, sa, b, sb, sa);
  }
  const attr = new THREE.Uint32BufferAttribute(idx, 1);
  indexCache.set(n, { attr, ring });
  return indexCache.get(n);
}

export function createTerrainMaterial(arrays, splat, noise, light = false) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  mat.defines.SAR_GROUND = '';
  mat.defines.SAR_SOIL = ''; // sand and earth drink the rain: far less mirror than asphalt
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uAlb: { value: arrays.alb }, uNrm: { value: arrays.nrm }, uSplat: { value: splat }, uNoise: { value: noise }, uHalf: { value: HALF }, uCrest: CREST.map });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz; vWNrm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', windGLSL(`#include <common>
uniform highp sampler2DArray uAlb; uniform highp sampler2DArray uNrm; uniform sampler2D uSplat; uniform sampler2D uNoise; uniform float uHalf; uniform sampler2D uCrest;
vec3 sarCrestN; float sarBand = 0.0, sarLee = 0.0, sarEdge = 0.0;
// near a dune's crest the surface is two flat faces meeting in a line: a gentle windward side, a steep slip face
vec3 crestNormal(vec3 P, vec3 N){
  vec2 uv = ((P.xz + uHalf) / 4.0 + 0.5) / 1025.0;
  vec3 c = textureLod(uCrest, uv, 0.0).rgb;
  if (c.b < 0.01) return N;
  float d = atan(c.g, c.r) * 42.1761;       // metres downwind of the crest
  if (abs(d) > 16.0) return N;
  float h = 4.0 / 1025.0;
  vec2 g = vec2(textureLod(uCrest, uv + vec2(h / 4.0, 0.0), 0.0).g - textureLod(uCrest, uv - vec2(h / 4.0, 0.0), 0.0).g,
                textureLod(uCrest, uv + vec2(0.0, h / 4.0), 0.0).g - textureLod(uCrest, uv - vec2(0.0, h / 4.0), 0.0).g);
  g = normalize(g + 1e-6);
  float aa = max(fwidth(d), 0.12);
  sarLee = smoothstep(-aa, aa, d);
  sarBand = smoothstep(0.35, 0.8, c.b) * (1.0 - smoothstep(5.0, 15.0, abs(d)));
  sarEdge = sarBand * exp(-d * d / (0.35 + aa * aa));
  vec3 face = normalize(vec3(mix(-g * 0.30, g * 0.66, sarLee), 1.0).xzy);
  return normalize(mix(N, face, sarBand));
}
varying vec3 vWPos; varying vec3 vWNrm;
vec3 tN; float tR;
// ضجيج متدرج ناعم (بلا حواف شبكة) لتلوين الرمل على امتداد العالم دون تكرار
vec2 sandG(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy) * 2.0 - 1.0; }
float sandN(vec2 p){ vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(dot(sandG(i), f), dot(sandG(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0)), u.x), mix(dot(sandG(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)), dot(sandG(i + vec2(1.0)), f - vec2(1.0)), u.x), u.y); }
// لون الرمل البعيد: يتدرج بالمساحة والارتفاع وميل الوجه، لا بتكرار الخامة
vec3 sandMacro(vec3 P, vec3 N){
  vec2 p = mat2(0.8, -0.6, 0.6, 0.8) * P.xz;
  float a = sandN(p / 190.0), b = sandN(mat2(0.6, -0.8, 0.8, 0.6) * p / 47.0);
  vec3 m = mix(vec3(0.93, 0.85, 0.76), vec3(1.08, 1.1, 1.13), smoothstep(-0.35, 0.4, a + b * 0.35));
  m *= 1.0 + 0.07 * b;
  m *= mix(vec3(0.93, 0.9, 0.87), vec3(1.07, 1.08, 1.09), smoothstep(10.0, 62.0, P.y)); // القمم أفتح من البطون
  float slip = smoothstep(0.09, 0.17, 1.0 - N.y), lee = smoothstep(-0.05, 0.35, N.x * %WC% + N.z * %WS%);
  m *= mix(vec3(1.0), vec3(0.9, 0.8, 0.72), slip * (0.4 + 0.6 * lee)); // الوجه المنهال أغنى وأغمق
  return m;
}
const vec3 SAND_AVG = vec3(0.617, 0.254, 0.1);
vec4 layerS(float L, vec2 uvN, vec2 uvF, float f, inout vec3 n){
  vec4 a = mix(texture(uAlb, vec3(uvN, L)), texture(uAlb, vec3(uvF, L)), f);
  vec3 nn = mix(texture(uNrm, vec3(uvN, L)).xyz, texture(uNrm, vec3(uvF, L)).xyz, f) * 2.0 - 1.0;
  n = nn; return a;
}`))
      .replace('#include <map_fragment>', light ? lightGround() : `
vec3 Nw = crestNormal(vWPos, normalize(vWNrm));
sarCrestN = Nw;
float camD = length(vWPos - cameraPosition);
float farT = smoothstep(25.0, 260.0, camD);
vec2 wp = vWPos.xz;
vec4 sp = texture(uSplat, (wp + uHalf) / (2.0 * uHalf) * (512.0/513.0) + 0.5/513.0);
vec4 nz = texture(uNoise, wp / 157.0);
vec4 nz2 = texture(uNoise, wp / 31.0);
float slope = 1.0 - Nw.y;
// high on the mountain even moderate slopes (road cuts, screes) are bare rock
float altR = smoothstep(110.0, 210.0, vWPos.y + (nz.b - 0.5) * 40.0);
float rockW = smoothstep(mix(0.2, 0.03, altR), mix(0.4, 0.22, altR), slope + (nz.g - 0.5) * 0.22);
mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
vec3 n0, n1, n2, n3, n4;
vec4 c0 = layerS(0.0, wp / ${SCALE.grass.toFixed(1)}, rot * wp / ${(SCALE.grass * 6.3).toFixed(1)}, farT, n0);
vec4 c1 = layerS(1.0, wp / ${SCALE.dry.toFixed(1)}, rot * wp / ${(SCALE.dry * 6.7).toFixed(1)}, farT, n1);
vec4 c3 = layerS(3.0, wp / ${SCALE.beach.toFixed(1)}, rot * wp / ${(SCALE.beach * 7.1).toFixed(1)}, farT, n3);
vec2 wd = vec2(wp.x * ${WC} + wp.y * ${WS}, -wp.x * ${WS} + wp.y * ${WC});
// التموجات تُلوى بانزياح ناعم كي لا تتطابق نسختان، ثم تتلاشى مع البعد إلى لون الرمل الصافي
vec2 wdw = wd + vec2(sandN(wp / 21.0), sandN(wp / 17.0 + 7.3)) * 2.6;
float rF = smoothstep(28.0, 150.0, camD);
vec4 c4 = vec4(SAND_AVG, 0.93); n4 = vec3(0.0, 0.0, 1.0);
vec3 nNear = texture(uNrm, vec3(wdw / ${SCALE.desert.toFixed(1)}, 4.0)).xyz * 2.0 - 1.0;
c4 = mix(texture(uAlb, vec3(wdw / ${SCALE.desert.toFixed(1)}, 4.0)), c4, rF);
// الوجه المنهال أملس بلا تموجات
float slip = smoothstep(0.09, 0.17, slope);
n4 = normalize(vec3(nNear.xy * 0.72 * (1.0 - 0.85 * slip) * (1.0 - rF), nNear.z));
c4.rgb *= sandMacro(vWPos, Nw);
n4.xy = vec2(n4.x * ${WC} - n4.y * ${WS}, n4.x * ${WS} + n4.y * ${WC});
// rock: triplanar, large scale + detail modulation to hide tiling
vec3 tw = pow(abs(Nw), vec3(4.0)); tw /= (tw.x + tw.y + tw.z);
float rs = ${(SCALE.rock * 2.4).toFixed(1)};
vec3 rp = vWPos + vec3(nz.r, nz.g, nz.b) * 9.0;
rp.y += (nz2.r - 0.5) * 5.0 + (nz.g - 0.5) * 12.0 + sin(vWPos.x * 0.011 + vWPos.z * 0.007) * 6.0;
vec4 rx = texture(uAlb, vec3(rp.zy / rs, 2.0)), ry = texture(uAlb, vec3(rot * wp / rs, 2.0)), rz = texture(uAlb, vec3(rp.xy / rs, 2.0));
vec4 c2 = rx * tw.x + ry * tw.y + rz * tw.z;
// a second, larger and offset rock scale breaks up the repeating strata on big cliff faces
float rs2 = rs * 2.7;
vec4 c2b = texture(uAlb, vec3(rp.zy / rs2 + vec2(0.37, 0.11), 2.0)) * tw.x + texture(uAlb, vec3(rot * rot * wp / rs2, 2.0)) * tw.y + texture(uAlb, vec3(rp.xy / rs2 + vec2(0.61, 0.29), 2.0)) * tw.z;
c2 = mix(c2, c2b, 0.35 + 0.4 * nz2.g);
float rDet = dot(texture(uAlb, vec3(rot * vWPos.xz / 6.0 + vWPos.y / 9.0, 2.0)).rgb, vec3(0.33));
float rLum = dot(c2.rgb, vec3(0.3, 0.55, 0.15));
c2.rgb = mix(vec3(rLum), c2.rgb, 0.38) * vec3(1.0, 0.92, 0.84);
c2.rgb *= (0.75 + 0.5 * rDet) * (0.72 + 0.5 * nz2.b) * mix(0.8, 1.1, nz.r);
n2 = (texture(uNrm, vec3(rp.zy / rs, 2.0)).xyz * tw.x + texture(uNrm, vec3(rot * wp / rs, 2.0)).xyz * tw.y + texture(uNrm, vec3(rp.xy / rs, 2.0)).xyz * tw.z) * 2.0 - 1.0;
float w0 = sp.r, w1 = sp.g, w3 = sp.b, w4 = sp.a;
sarDrain = smoothstep(0.05, 0.45, sp.a);
rockW *= 1.0 - 0.92 * smoothstep(0.2, 0.6, w4) - 0.8 * w3;
w0 *= smoothstep(0.15, 0.6, nz2.r + nz.b * 0.6);
w1 += sp.r * (1.0 - smoothstep(0.15, 0.6, nz2.r + nz.b * 0.6));
float nonRock = 1.0 - rockW;
w0 *= nonRock; w1 *= nonRock; w3 *= nonRock; w4 *= nonRock;
float w2 = rockW;
// height-based blending
float h0 = dot(c0.rgb, vec3(0.33)) + w0, h1 = dot(c1.rgb, vec3(0.33)) + w1, h2 = dot(c2.rgb, vec3(0.33)) + w2, h3 = dot(c3.rgb, vec3(0.33)) + w3, h4 = dot(c4.rgb, vec3(0.33)) + w4;
float hm = max(max(max(h0, h1), max(h2, h3)), h4) - 0.18;
float b0 = max(h0 - hm, 0.0) * step(0.001, w0), b1 = max(h1 - hm, 0.0) * step(0.001, w1), b2 = max(h2 - hm, 0.0) * step(0.001, w2), b3 = max(h3 - hm, 0.0) * step(0.001, w3), b4 = max(h4 - hm, 0.0) * step(0.001, w4);
float bs = b0 + b1 + b2 + b3 + b4 + 1e-5;
vec4 alb = (c0 * b0 + c1 * b1 + c2 * b2 + c3 * b3 + c4 * b4) / bs;
tN = normalize((n0 * b0 + n1 * b1 + n2 * b2 + n3 * b3 + n4 * b4) / bs);
// tints: warm desert, lighter beach sand, macro variation
vec3 tint = vec3(1.0);
tint = mix(tint, vec3(1.0, 0.84, 0.66), b1 / bs);
tint = mix(tint, vec3(1.0), b4 / bs); // لون الرمل مرسوم في خامته
tint = mix(tint, vec3(1.5, 1.34, 1.06), b3 / bs);
tint = mix(tint, vec3(0.9, 1.0, 0.74), b0 / bs);
alb.rgb *= tint * mix(0.86 + 0.28 * nz.r, 1.0, b4 / bs);
alb.rgb *= mix(vec3(1.0), vec3(0.72, 0.64, 0.56), smoothstep(45.0, 140.0, vWPos.y) * (b1 / bs));
// high ground between the rocks reads as grey-brown scree rather than olive soil
alb.rgb = mix(alb.rgb, vec3(dot(alb.rgb, vec3(0.33))) * vec3(1.06, 0.97, 0.88), altR * 0.65 * (b0 + b1) / bs);
alb.rgb *= 1.0 - 0.13 * sarBand * sarLee;            // the slip face a shade richer, the edge itself catches the light
alb.rgb *= 1.0 + 0.16 * sarEdge;
tR = alb.a;
// wet sand near the waterline
float wet = (1.0 - smoothstep(0.35, 1.3, vWPos.y)) * (b3 + b4) / bs;
alb.rgb *= 1.0 - 0.45 * wet; tR = mix(tR, 0.22, wet);
diffuseColor.rgb *= alb.rgb;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(tR, 0.04, 1.0);')
      .replace('#include <normal_fragment_maps>', light ? 'normal = normalize((viewMatrix * vec4(sarCrestN, 0.0)).xyz);' : `{
  vec3 T = normalize(vec3(1.0, 0.0, 0.0) - Nw * Nw.x);
  vec3 B = cross(T, Nw);
  vec3 nWorld = normalize(T * tN.x * 1.25 + B * tN.y * 1.25 + Nw * tN.z);
  normal = normalize((viewMatrix * vec4(nWorld, 0.0)).xyz);
}`);
  };
  mat.customProgramCacheKey = () => light ? 'terrain-light' : 'terrain';
  return mat;
}

// الأرض في الوضع الخفيف: عينة واحدة لكل طبقة (٧ بدل نحو ٣٠) وبلا خرائط نتوء
function lightGround() {
  return `
vec3 Nw = crestNormal(vWPos, normalize(vWNrm));
sarCrestN = Nw;
vec2 wp = vWPos.xz;
vec4 sp = texture(uSplat, (wp + uHalf) / (2.0 * uHalf) * (512.0/513.0) + 0.5/513.0);
vec4 nz = texture(uNoise, wp / 157.0);
sarDrain = smoothstep(0.05, 0.45, sp.a);
float altR = smoothstep(110.0, 210.0, vWPos.y + (nz.b - 0.5) * 40.0);
float rockW = smoothstep(mix(0.2, 0.03, altR), mix(0.4, 0.22, altR), 1.0 - Nw.y + (nz.g - 0.5) * 0.22);
rockW *= clamp(1.0 - smoothstep(0.2, 0.6, sp.a) - 0.8 * sp.b, 0.0, 1.0);
// الرمل: تموجات قريبة ملتوية تتلاشى إلى لون صافٍ، ثم تدرّج واسع بلا تكرار
vec3 sandC = SAND_AVG;
if (sp.a > 0.002) {
  vec2 wd = vec2(wp.x * ${WC} + wp.y * ${WS}, -wp.x * ${WS} + wp.y * ${WC}) + vec2(sandN(wp / 21.0), sandN(wp / 17.0 + 7.3)) * 2.6;
  float rF = smoothstep(20.0, 110.0, length(vWPos - cameraPosition));
  sandC = mix(texture(uAlb, vec3(wd / ${(SCALE.desert * 1.15).toFixed(1)}, 4.0)).rgb, SAND_AVG, rF) * sandMacro(vWPos, Nw);
}
vec3 g = (texture(uAlb, vec3(wp / ${(SCALE.grass * 1.6).toFixed(1)}, 0.0)).rgb * vec3(0.9, 1.0, 0.74) * sp.r
  + texture(uAlb, vec3(wp / ${(SCALE.dry * 1.6).toFixed(1)}, 1.0)).rgb * vec3(1.0, 0.84, 0.66) * sp.g
  + texture(uAlb, vec3(wp / ${(SCALE.beach * 1.6).toFixed(1)}, 3.0)).rgb * vec3(1.5, 1.34, 1.06) * sp.b
  + sandC * sp.a) / (sp.r + sp.g + sp.b + sp.a + 1e-4);
vec2 ruv = abs(Nw.x) > abs(Nw.z) ? vWPos.zy : vWPos.xy;
vec3 rc = texture(uAlb, vec3(ruv / ${(SCALE.rock * 2.4).toFixed(1)}, 2.0)).rgb;
rc = mix(vec3(dot(rc, vec3(0.3, 0.55, 0.15))), rc, 0.38) * vec3(1.0, 0.92, 0.84) * mix(0.75, 1.1, nz.r);
vec3 alb = mix(g, rc, rockW) * mix(0.82 + 0.36 * nz.r, 1.0, sp.a);
alb *= 1.0 - 0.45 * (1.0 - smoothstep(0.35, 1.3, vWPos.y)) * clamp(sp.b + sp.a, 0.0, 1.0);
tR = 0.95; tN = vec3(0.0, 0.0, 1.0);
alb *= (1.0 - 0.13 * sarBand * sarLee) * (1.0 + 0.16 * sarEdge);
diffuseColor.rgb *= alb;`;
}

export function buildTerrain(height, material, roadNodes = null) {
  const group = new THREE.Group();
  const normals = computeNormals(height);
  const chunks = (N - 1) / CHUNK;
  // coarse LODs skip most height nodes, so near a road a coarse vertex could stand metres above the asphalt and bury
  // it at a distance: there each coarse vertex drops to the lowest road node within reach of its triangles
  let IS = null;
  if (roadNodes) {
    IS = new Int32Array((N + 1) * (N + 1));
    for (let j = 0; j < N; j++) { let row = 0; for (let i = 0; i < N; i++) { row += roadNodes[j * N + i]; IS[(j + 1) * (N + 1) + i + 1] = IS[j * (N + 1) + i + 1] + row; } }
  }
  const coarseH = (gi, gj, step) => {
    // أبعد مستوى تفصيل (بعد ١٫٥ كم) ينخفض قليلًا كي لا يغطي ترابُه شوارعَ المدينة؛ لا يُرى الفرق من تلك المسافة
    const h = height[gj * N + gi] - (step === 8 ? 0.3 : 0);
    if (!IS || step === 1) return h;
    const r = step + 1, i0 = Math.max(0, gi - r), i1 = Math.min(N - 1, gi + r), j0 = Math.max(0, gj - r), j1 = Math.min(N - 1, gj + r);
    if (IS[(j1 + 1) * (N + 1) + i1 + 1] - IS[j0 * (N + 1) + i1 + 1] - IS[(j1 + 1) * (N + 1) + i0] + IS[j0 * (N + 1) + i0] === 0) return h;
    let m = h;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const c = j * N + i; if (roadNodes[c] && height[c] < m) m = height[c]; }
    return m;
  };
  for (let cj = 0; cj < chunks; cj++) for (let ci = 0; ci < chunks; ci++) {
    const lod = new THREE.LOD();
    const cx = -HALF + (ci + 0.5) * CHUNK * RES, cz = -HALF + (cj + 0.5) * CHUNK * RES;
    let minH = 1e9, maxH = -1e9;
    for (let j = 0; j <= CHUNK; j += 4) for (let i = 0; i <= CHUNK; i += 4) { const h = height[(cj * CHUNK + j) * N + ci * CHUNK + i]; minH = Math.min(minH, h); maxH = Math.max(maxH, h); }
    if (maxH < -6) continue; // deep sea: water covers it
    lod.position.set(cx, 0, cz);
    LOD_STEPS.forEach((step, li) => {
      const n = CHUNK / step + 1;
      const { attr, ring } = gridIndex(n);
      const vcount = n * n + ring.length;
      const pos = new Float32Array(vcount * 3), nor = new Float32Array(vcount * 3);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const gi = ci * CHUNK + i * step, gj = cj * CHUNK + j * step, g = gj * N + gi, v = (j * n + i) * 3;
        pos[v] = -HALF + gi * RES - cx; pos[v + 1] = coarseH(gi, gj, step); pos[v + 2] = -HALF + gj * RES - cz;
        nor[v] = normals[g * 3]; nor[v + 1] = normals[g * 3 + 1]; nor[v + 2] = normals[g * 3 + 2];
      }
      const skirt = li === 0 ? 1.5 : 6 * step;
      ring.forEach((src, k) => {
        const v = (n * n + k) * 3, s = src * 3;
        pos[v] = pos[s]; pos[v + 1] = pos[s + 1] - skirt; pos[v + 2] = pos[s + 2];
        nor[v] = nor[s]; nor[v + 1] = nor[s + 1]; nor[v + 2] = nor[s + 2];
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setIndex(attr);
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (minH + maxH) / 2, 0), Math.hypot(CHUNK * RES * 0.71, (maxH - minH) / 2 + 10));
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true; mesh.castShadow = li === 0 && maxH - minH > 25;
      mesh.matrixAutoUpdate = false;
      lod.addLevel(mesh, LOD_DIST[li]);
    });
    lod.matrixAutoUpdate = false; lod.updateMatrix();
    group.add(lod);
  }
  return group;
}
