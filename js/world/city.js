// City meshes: procedural facades (windows lit at night), roofs, landmarks, rooftop props.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY_H, CURB_H } from './worldgen.js';
import { URBAN } from '../assets.js';
import { mulberry32 } from '../util/noise.js';

const BASE = CITY_H + CURB_H;

export function createFacadeMaterial(arrays, noise) {
  const uniforms = { uAlb: { value: arrays.alb }, uNrm: { value: arrays.nrm }, uNoise: { value: noise }, uNight: { value: 0 }, uLit: { value: 0.4 } };
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 aFUv; attribute vec4 aWin; attribute vec4 aWall; attribute vec4 aGlass;
varying vec2 vFUv; varying vec4 vWin; varying vec4 vWall; varying vec4 vGlass; varying vec3 vWN; varying vec3 vWP;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vFUv = aFUv; vWin = aWin; vWall = aWall; vGlass = aGlass; vWN = normalize(mat3(modelMatrix) * objectNormal); vWP = (modelMatrix * vec4(transformed,1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform highp sampler2DArray uAlb; uniform highp sampler2DArray uNrm; uniform sampler2D uNoise; uniform float uNight; uniform float uLit;
varying vec2 vFUv; varying vec4 vWin; varying vec4 vWall; varying vec4 vGlass; varying vec3 vWN; varying vec3 vWP;
vec3 fN; float fR; float fM; vec3 fE;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }`)
      .replace('#include <map_fragment>', `
vec3 Nw = normalize(vWN);
vec3 albC; fE = vec3(0.0);
if (vGlass.a > 0.5) { // roof
  vec2 ruv = vWP.xz / 4.0;
  vec4 a = texture(uAlb, vec3(ruv, ${URBAN.roof}.0));
  albC = mix(a.rgb * 2.6, vec3(0.5, 0.49, 0.47), 0.35) * mix(vec3(1.0), vWall.rgb, 0.3); fR = a.a; fM = 0.0;
  fN = texture(uNrm, vec3(ruv, ${URBAN.roof}.0)).xyz * 2.0 - 1.0;
} else {
  float style = vWin.z;
  vec2 g = vFUv / vWin.xy;
  vec2 cid = floor(g); vec2 f = fract(g);
  vec4 R = style < 0.5 ? vec4(0.2, 0.8, 0.3, 0.82) : style < 1.5 ? vec4(0.035, 0.965, 0.1, 0.97) : style < 2.5 ? vec4(-0.02, 1.02, 0.3, 0.86) : style < 3.5 ? vec4(0.3, 0.7, 0.32, 0.78) : vec4(2.0, 2.0, 2.0, 2.0);
  bool ground = cid.y < 0.5 && style < 2.5;
  if (ground) R = vec4(0.05, 0.95, 0.04, 0.84);
  vec2 fw = fwidth(g) * 1.3 + 1e-4;
  float wx = smoothstep(R.x - fw.x, R.x + fw.x, f.x) * (1.0 - smoothstep(R.y - fw.x, R.y + fw.x, f.x));
  float wy = smoothstep(R.z - fw.y, R.z + fw.y, f.y) * (1.0 - smoothstep(R.w - fw.y, R.w + fw.y, f.y));
  float lodT = smoothstep(0.22, 0.55, max(fw.x, fw.y));
  float cover = clamp((R.y - R.x), 0.0, 1.0) * clamp((R.w - R.z), 0.0, 1.0);
  float win = mix(wx * wy, cover, lodT);
  vec2 wuv = vFUv / (vWall.a > 2.5 ? 4.0 : 3.0);
  vec4 wa = texture(uAlb, vec3(wuv, vWall.a));
  vec3 wn = texture(uNrm, vec3(wuv, vWall.a)).xyz * 2.0 - 1.0;
  vec4 nz = texture(uNoise, vWP.xz / 40.0 + vWP.y / 70.0);
  vec3 wallC = wa.rgb * vWall.rgb * (0.9 + 0.2 * nz.r);
  // floor bands & sills
  float sill = (1.0 - smoothstep(0.0, 0.05, abs(f.y - R.z + 0.035))) * wx * (1.0 - lodT) * step(style, 0.5);
  float band = (1.0 - smoothstep(0.0, 0.03, f.y)) * step(0.5, style) * step(style, 1.5) * (1.0 - lodT);
  wallC *= 1.0 - 0.3 * sill - 0.35 * band;
  // dirt streaks towards the ground
  wallC *= 0.92 + 0.08 * smoothstep(0.0, 6.0, vFUv.y);
  // where the wall meets the ground: grime and splash-back in a ragged band, darker and higher when the pavement is wet
  float baseH = 0.45 + 0.9 * nz.g + 0.5 * uWet[0].x;
  wallC *= 1.0 - (0.26 + 0.2 * uWet[0].x) * (1.0 - smoothstep(0.04, baseH, vFUv.y));
  // the seed must be exactly the same on every pixel, or the hashes below turn into noise
  float seed = floor(vWin.w + 0.5);
  vec2 hc = cid + vec2(mod(seed * 7.0, 251.0), mod(seed * 13.0, 241.0));
  float h = h12(hc), h2 = h12(hc * 1.73 + 3.1), h3 = h12(hc.yx * 2.31 + 1.7);
  // once a window is only a couple of pixels wide, single rooms can only shimmer: blend to the average
  float far = smoothstep(0.3, 0.75, max(fw.x, fw.y));
  float curtain = step(0.7, h2) * step(style, 0.5) * (ground ? 0.0 : 1.0);
  vec3 glassC = vGlass.rgb * (0.28 + 0.3 * mix(h, 0.5, far)) * (style > 0.5 && style < 1.5 ? 1.0 : 0.7);
  float yy = clamp((f.y - R.z) / max(R.w - R.z, 0.01), 0.0, 1.0);
  glassC *= mix(0.7, 1.0, smoothstep(1.0, 0.6, yy));
  curtain *= step(1.0 - (0.3 + 0.7 * fract(h2 * 7.13)), yy); // blinds pulled down part of the way
  curtain = mix(curtain, style < 0.5 && !ground ? 0.18 : 0.0, far);
  vec3 blindC = h3 < 0.6 ? vec3(0.6, 0.54, 0.45) : vec3(0.5, 0.52, 0.54);
  glassC = mix(glassC, blindC * (0.55 + 0.3 * h3), curtain);
  float metal = style > 0.5 && style < 1.5 ? 0.85 : 0.3;
  albC = mix(wallC, glassC, win);
  fR = mix(wa.a, mix(0.05 + 0.08 * mix(h3, 0.5, far), 0.7, curtain), win);
  fR = mix(fR, max(fR, 0.28), far); // distant glass must not sparkle
  fM = mix(0.0, metal * (1.0 - curtain), win);
  { // balconies on about half the apartment windows: a slab at the floor line and a railing of dark bars above it
    float bh = step(0.5, h12(hc * 2.9 + 11.0)) * step(style, 0.5) * (ground ? 0.0 : 1.0) * (1.0 - lodT);
    float inx = smoothstep(R.x - 0.14, R.x - 0.12, f.x) * (1.0 - smoothstep(R.y + 0.12, R.y + 0.14, f.x));
    float slab = inx * (1.0 - smoothstep(0.04, 0.055, f.y));
    float rail = inx * smoothstep(0.055, 0.06, f.y) * (1.0 - smoothstep(0.2, 0.205, f.y));
    float bars = step(0.55, fract(vFUv.x * 4.0));
    albC = mix(albC, vec3(0.62, 0.6, 0.56), slab * bh);
    albC = mix(albC, vec3(0.06, 0.07, 0.08), rail * bh * (0.3 + 0.55 * bars));
    fR = mix(fR, 0.45, (slab + rail) * bh); fM = mix(fM, 0.0, (slab + rail) * bh);
  }
  // fake recessed frame normals
  vec2 ed = vec2(min(f.x - R.x, R.y - f.x), min(f.y - R.z, R.w - f.y));
  vec3 recess = vec3(0.0);
  if (style < 0.5 || style > 2.5) {
    float k = (1.0 - lodT) * win;
    recess.x = (smoothstep(0.06, 0.0, f.x - R.x) - smoothstep(0.06, 0.0, R.y - f.x)) * 0.8 * k;
    recess.y = (smoothstep(0.06, 0.0, f.y - R.z) - smoothstep(0.06, 0.0, R.w - f.y)) * 0.8 * k;
  }
  fN = normalize(mix(wn, vec3(0.0, 0.0, 1.0), win) + recess);
  // lights at night: rooms lit from the ceiling (brighter at the top, a warm spot under the lamp)
  float litP = ground ? 0.75 : uLit * (style > 0.5 && style < 1.5 ? 0.8 : 1.0);
  float lit = mix(step(h, litP), litP * 0.8, far) * win * step(style, 3.5);
  vec3 lc = h3 < 0.55 ? vec3(1.0, 0.72, 0.42) : h3 < 0.85 ? vec3(0.95, 0.9, 0.8) : vec3(0.55, 0.7, 1.0);
  lc = mix(lc, vec3(0.92, 0.77, 0.6), far);
  float det = 1.0 - lodT;
  vec2 mpp = fwidth(vFUv) * 1.5 + 1e-4; // metres per pixel
  float wu = clamp((f.x - R.x) / max(R.y - R.x, 0.01), 0.0, 1.0);
  vec3 room = vec3(mix(0.42, 1.0, smoothstep(0.0, 0.8, yy)) * (0.8 + 0.3 * (1.0 - smoothstep(0.0, 0.55, abs(wu - 0.25 - 0.5 * h3)))));
  if (ground) { // shop fronts: mullions, a transom bar and stocked shelves behind the glass
    vec2 wm = vec2(R.y - R.x, R.w - R.z) * vWin.xy;
    vec2 pm = vec2(wu, yy) * wm;
    float panes = max(1.0, floor(wm.x / 1.5));
    float dm = abs(fract(wu * panes + 0.5) - 0.5) / panes * wm.x;
    float mul = (1.0 - smoothstep(0.035, 0.035 + mpp.x, dm)) * min(1.0, 0.07 / mpp.x);
    float tra = (1.0 - smoothstep(0.04, 0.04 + mpp.y, abs(pm.y - wm.y * 0.8))) * min(1.0, 0.08 / mpp.y);
    float bar = max(mul, tra) * win * det;
    float rowF = pm.y / 0.5, ry = fract(rowF), row = floor(rowF), col = floor(pm.x / 0.3);
    float hp = h12(vec2(col, row) + hc * 3.7);
    float shelves = step(0.4, h12(hc * 1.31 + 7.7)) * step(pm.y, wm.y * 0.62) * step(0.15, pm.y) * det;
    float pd = 1.0 - smoothstep(0.08, 0.2, max(mpp.x, mpp.y)); // goods fade into an even tone with distance
    float prod = step(ry, 0.3 + 0.6 * hp) * step(0.25, h12(vec2(col, row) * 1.7 + cid));
    vec3 tint = 0.62 + 0.26 * cos(6.2831 * (hp + vec3(0.0, 0.33, 0.67)));
    vec3 shelfC = mix(vec3(1.0), tint, prod) * (1.0 - 0.55 * (1.0 - smoothstep(0.0, 0.1, ry)));
    room = vec3(mix(0.5, 1.12, smoothstep(0.05, 0.9, yy)));
    room *= mix(vec3(1.0), mix(vec3(0.8), shelfC, pd), shelves);
    room *= 1.0 - bar;
    albC = mix(albC, vec3(0.045), bar);
  }
  room = mix(vec3(0.78), room, det);
  // each shop and room gets its own brightness and tint (no uniform glare), the glass itself stays darker than the light behind it
  float shopB = 0.28 + 0.4 * h2 * h2 + 0.18 * h3;
  lc = mix(lc, lc * vec3(1.0, 0.86, 0.7), step(0.5, h3) * (ground ? 1.0 : 0.0));
  fE = lc * room * lit * uNight * (ground ? shopB : mix(0.28 + 0.5 * h2 * h2, 0.62, far)) * mix(1.0, 0.7, curtain);
  if (!ground) fE *= mix(1.0, 0.45, step(0.82, h2) * step(h2, 0.9)); // some rooms only have a dim lamp on
  else fE *= mix(0.3, 1.0, step(0.4, h12(hc * 1.31 + 7.7))) * (0.55 + 0.45 * smoothstep(0.0, 0.9, yy)); // shops without stock: only a dim night light, brightest under the ceiling
  fE += albC * vec3(0.045, 0.05, 0.075) * uNight; // the glow of the city on its own walls
}
diffuseColor.rgb *= albC;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(fR, 0.03, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = fM;')
      .replace('#include <normal_fragment_maps>', `{
  vec3 T = abs(Nw.y) > 0.6 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(Nw.z, 0.0, -Nw.x));
  vec3 B = abs(Nw.y) > 0.6 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
  vec3 nW = normalize(T * fN.x + B * fN.y + Nw * fN.z);
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += fE;');
  };
  mat.userData.uniforms = uniforms;
  return mat;
}

class Acc {
  constructor() { this.pos = []; this.nor = []; this.fuv = []; this.win = []; this.wall = []; this.glass = []; this.idx = []; }
  quad(p0, p1, p2, p3, n, uv, win, wall, glass) { // p0..p3 counter-clockwise seen from outside: bl, br, tr, tl
    const b = this.pos.length / 3;
    for (const [p, t] of [[p0, uv[0]], [p1, uv[1]], [p2, uv[2]], [p3, uv[3]]]) {
      this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.fuv.push(t[0], t[1]);
      this.win.push(...win); this.wall.push(...wall); this.glass.push(...glass);
    }
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('aFUv', new THREE.Float32BufferAttribute(this.fuv, 2));
    g.setAttribute('aWin', new THREE.Float32BufferAttribute(this.win, 4));
    g.setAttribute('aWall', new THREE.Float32BufferAttribute(this.wall, 4));
    g.setAttribute('aGlass', new THREE.Float32BufferAttribute(this.glass, 4));
    g.setIndex(this.idx); g.computeBoundingSphere();
    return g;
  }
}

function wallFace(acc, a, b, y0, y1, vBase, b0) {
  // a -> b along the facade (outside on the right when walking a->b seen from above with y up)
  const dx = b[0] - a[0], dz = b[1] - a[1], W = Math.hypot(dx, dz);
  const n = [-dz / W, 0, dx / W];
  const cols = Math.max(1, Math.round(W / b0.cellW));
  const cw = W / cols;
  const win = [cw, b0.floorH, b0.style, Math.floor(b0.seed)]; // whole number: the shader hashes it
  const wall = [...b0.tint, b0.wall];
  const glass = [...b0.glass, 0];
  acc.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], n,
    [[0, y0 - vBase], [W, y0 - vBase], [W, y1 - vBase], [0, y1 - vBase]], win, wall, glass);
}

function roofFace(acc, corners, y, b0) {
  const [c0, c1, c2, c3] = corners;
  acc.quad([c0[0], y, c0[1]], [c1[0], y, c1[1]], [c2[0], y, c2[1]], [c3[0], y, c3[1]], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 0, 0], [...b0.tint, 0], [0, 0, 0, 1]);
}

function boxTier(acc, t, b0, styleOverride) {
  const B = b0.base ?? BASE, y0 = B + t.h0, y1 = B + t.h1; // villages stand on their own ground level
  const bb = styleOverride !== undefined ? { ...b0, style: styleOverride } : b0;
  // corners clockwise seen from above (x right, z down): walking along each edge keeps outside on the left -> use order giving outward normals
  const c = [[t.x0, t.z1], [t.x1, t.z1], [t.x1, t.z0], [t.x0, t.z0]];
  for (let k = 0; k < 4; k++) wallFace(acc, c[k], c[(k + 1) % 4], y0, y1, B, bb);
  roofFace(acc, [c[0], c[1], c[2], c[3]], y1, b0);
}

function twistTower(acc, b) {
  const { x, z, s, turns } = b.twist, S = 60, H = b.height;
  const ring = k => {
    const th = turns * Math.PI * 2 * (k / S), sc = s / 2 * (1 - 0.3 * (k / S)); const cs = Math.cos(th), sn = Math.sin(th);
    return [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([u, v]) => [x + (u * cs - v * sn) * sc, z + (u * sn + v * cs) * sc]);
  };
  for (let k = 0; k < S; k++) {
    const r0 = ring(k), r1 = ring(k + 1), y0 = BASE + H * k / S, y1 = BASE + H * (k + 1) / S;
    for (let i = 0; i < 4; i++) {
      const a0 = r0[i], b0p = r0[(i + 1) % 4], a1 = r1[i], b1 = r1[(i + 1) % 4];
      const e = [b0p[0] - a0[0], 0, b0p[1] - a0[1]], up = [a1[0] - a0[0], y1 - y0, a1[1] - a0[1]];
      let n = [e[1] * up[2] - e[2] * up[1], e[2] * up[0] - e[0] * up[2], e[0] * up[1] - e[1] * up[0]];
      const l = Math.hypot(...n); n = n.map(v => v / l);
      const W0 = Math.hypot(e[0], e[2]), W1 = Math.hypot(b1[0] - a1[0], b1[1] - a1[1]);
      const cols = 12, win = [W0 / cols, b.floorH, b.style, Math.floor(b.seed)];
      acc.quad([a0[0], y0, a0[1]], [b0p[0], y0, b0p[1]], [b1[0], y1, b1[1]], [a1[0], y1, a1[1]], n,
        [[0, y0 - BASE], [cols * win[0], y0 - BASE], [cols * win[0] * W1 / W0, y1 - BASE], [0, y1 - BASE]], win, [...b.tint, b.wall], [...b.glass, 0]);
    }
  }
  roofFace(acc, ring(S), BASE + H, b);
}

// A box with a window face on one side and plain wall on the rest (a projecting bay). frontK: 0 +z, 1 +x, 2 -z, 3 -x
function bayBox(acc, t, y0, y1, B, win, plain, frontK) {
  const c = [[t.x0, t.z1], [t.x1, t.z1], [t.x1, t.z0], [t.x0, t.z0]];
  for (let k = 0; k < 4; k++) wallFace(acc, c[k], c[(k + 1) % 4], y0, y1, B, k === frontK ? win : plain);
  roofFace(acc, c, y1, plain);
  // the underside, so the bay does not look hollow from the street
  const wall = [...plain.tint, plain.wall], glass = [...plain.glass, 0], u = [[0, 0], [t.x1 - t.x0, 0], [t.x1 - t.x0, t.z1 - t.z0], [0, t.z1 - t.z0]];
  acc.quad([c[3][0], y0, c[3][1]], [c[2][0], y0, c[2][1]], [c[1][0], y0, c[1][1]], [c[0][0], y0, c[0][1]], [0, -1, 0], u, [3, 3, 4, Math.floor(plain.seed)], wall, glass);
}

// Architecture added to the street-facing, lot-built buildings: a cornice and a string course, corner quoins, a framed
// entrance with a deep canopy, projecting bays, a real parapet and a stair / lift head on the roof. Everything goes
// into the same merged mesh as the walls (plain style 4 = wall texture, no windows), so it costs no extra draw calls.
function decorate(acc, b) {
  const B = b.base ?? BASE, n = b.tiers.length, rr = mulberry32(Math.floor(b.seed * 977) + 3);
  const glassy = b.style === 1, villa = b.style === 3;
  const plain = { ...b, style: 4 };
  const pale = { ...plain, tint: b.tint.map(v => Math.min(1, v * 1.14 + 0.02)) };      // trim reads a little lighter than the wall
  const dark = { ...plain, tint: b.tint.map(v => v * 0.72) };                           // recessed bands read darker
  const quoins = !glassy && !villa && rr() < 0.65, course = !glassy && rr() < 0.7;
  const T = (t, x0, z0, x1, z1, h0, h1, kind) => boxTier(acc, { x0, z0, x1, z1, h0, h1 }, kind, 4);
  b.tiers.forEach((t, k) => {
    const fh = b.floorH;
    if (!glassy) { // cornice: a projecting crown at the top of every tier, with a darker recessed band under it
      T(t, t.x0 - 0.38, t.z0 - 0.38, t.x1 + 0.38, t.z1 + 0.38, t.h1 - 0.5, t.h1 + 0.06, pale);
      T(t, t.x0 - 0.12, t.z0 - 0.12, t.x1 + 0.12, t.z1 + 0.12, t.h1 - 0.95, t.h1 - 0.5, dark);
    } else { // glass tower: a thin metal fascia at the roof line
      T(t, t.x0 - 0.15, t.z0 - 0.15, t.x1 + 0.15, t.z1 + 0.15, t.h1 - 0.7, t.h1 + 0.1, dark);
    }
    if (course && k === 0 && t.h1 > fh * 2.5) T(t, t.x0 - 0.22, t.z0 - 0.22, t.x1 + 0.22, t.z1 + 0.22, fh - 0.12, fh + 0.2, pale); // string course above the ground floor
    if (quoins) for (const [cx, cz] of [[t.x0, t.z0], [t.x1, t.z0], [t.x0, t.z1], [t.x1, t.z1]]) { // full-height corner pilasters
      const sx = cx === t.x0 ? -1 : 1, sz = cz === t.z0 ? -1 : 1;
      T(t, Math.min(cx, cx + sx * -0.5) - (sx < 0 ? 0.28 : 0), Math.min(cz, cz + sz * -0.5) - (sz < 0 ? 0.28 : 0), Math.max(cx, cx + sx * -0.5) + (sx > 0 ? 0.28 : 0), Math.max(cz, cz + sz * -0.5) + (sz > 0 ? 0.28 : 0), t.h0, t.h1 - 0.5, pale);
    }
    // parapet ring around the exposed roof (a real wall, so the roof is a roof and not a slab)
    const w = 0.28, ph = glassy ? 0.6 : 0.95;
    for (const [x0, z0, x1, z1] of [[t.x0, t.z0, t.x1, t.z0 + w], [t.x0, t.z1 - w, t.x1, t.z1], [t.x0, t.z0 + w, t.x0 + w, t.z1 - w], [t.x1 - w, t.z0 + w, t.x1, t.z1 - w]]) T(t, x0, z0, x1, z1, t.h1, t.h1 + ph, pale);
  });
  // stair / lift head or crown
  if (b.bulk) {
    const t = b.tiers[n - 1], u = b.bulk, top = t.h1 + (glassy ? 0.1 : 0);
    T(t, u.x0, u.z0, u.x1, u.z1, top, top + u.h, b.crown ? dark : plain);
    T(t, u.x0 - 0.2, u.z0 - 0.2, u.x1 + 0.2, u.z1 + 0.2, top + u.h - 0.25, top + u.h + 0.05, pale); // its own little cornice
  }
  // entrance and bays on the street sides
  if (!b.lot) return;
  const t0 = b.tiers[0], L = b.lot, fh = b.floorH, cw = b.cellW;
  const sides = [
    { k: 3, nx: -1, nz: 0, edge: t0.x0, a0: t0.z0, a1: t0.z1, inner: L.inner[0] }, { k: 1, nx: 1, nz: 0, edge: t0.x1, a0: t0.z0, a1: t0.z1, inner: L.inner[1] },
    { k: 2, nx: 0, nz: -1, edge: t0.z0, a0: t0.x0, a1: t0.x1, inner: L.inner[2] }, { k: 0, nx: 0, nz: 1, edge: t0.z1, a0: t0.x0, a1: t0.x1, inner: L.inner[3] }];
  // a box on one side: along [s0, s1], out from the wall by `out` (positive = outside)
  const onSide = (sd, s0, s1, out0, out1) => sd.nx
    ? { x0: sd.nx < 0 ? sd.edge - out1 : sd.edge + out0, x1: sd.nx < 0 ? sd.edge - out0 : sd.edge + out1, z0: s0, z1: s1 }
    : { x0: s0, x1: s1, z0: sd.nz < 0 ? sd.edge - out1 : sd.edge + out0, z1: sd.nz < 0 ? sd.edge - out0 : sd.edge + out1 };
  const street = sides.filter(sd => !sd.inner);
  street.sort((a, c) => (c.a1 - c.a0) - (a.a1 - a.a0));
  street.forEach((sd, si) => {
    const len = sd.a1 - sd.a0;
    if (len < 8) return;
    if (si === 0 && t0.h1 > fh * 1.8 && !villa) { // the main entrance: two fins and a deep canopy, centred on the longest street side
      const wE = Math.min(len * 0.4, Math.max(4.5, 2 * cw)), c = (sd.a0 + sd.a1) / 2 + (rr() - 0.5) * len * 0.2, pr = 1.4;
      const s0 = c - wE / 2, s1 = c + wE / 2;
      const slab = onSide(sd, s0 - 0.3, s1 + 0.3, 0, pr);
      T(t0, slab.x0, slab.z0, slab.x1, slab.z1, fh - 0.38, fh + 0.02, pale);
      for (const s of [s0 - 0.3, s1 + 0.3 - 0.4]) { const f = onSide(sd, s, s + 0.4, pr - 0.45, pr - 0.05); T(t0, f.x0, f.z0, f.x1, f.z1, 0, fh - 0.38, pale); } // columns
    }
    if (b.style === 0 && t0.h1 >= fh * 3.2 && len > 14 && rr() < 0.7) { // projecting bays on the upper floors
      const nfl = Math.floor(t0.h1 / fh), wB = Math.max(2, Math.round(7 / cw)) * cw, pos = len > 24 ? [0.27, 0.73] : [0.5];
      for (const f of pos) {
        const c = sd.a0 + len * f, bx = onSide(sd, c - wB / 2, c + wB / 2, 0, 0.85);
        if (si === 0 && Math.abs(c - (sd.a0 + sd.a1) / 2) < wB) continue;
        bayBox(acc, bx, B + fh * 1, B + fh * (nfl - 1), B, b, plain, sd.k);
      }
    }
  });
}
export function buildCityMeshes(city, facadeMat) {
  const group = new THREE.Group();
  const chunks = new Map();
  const accFor = (x, z) => { const k = Math.floor((x + 1300) / 390) + ',' + Math.floor((z + 720) / 360); if (!chunks.has(k)) chunks.set(k, new Acc()); return chunks.get(k); };
  const extras = { domes: [], minarets: [] };
  for (const b of city.buildings) {
    if (b.replaced) continue;
    const t0 = b.tiers[0];
    const acc = accFor((t0.x0 + t0.x1) / 2, (t0.z0 + t0.z1) / 2);
    if (b.twist) { twistTower(acc, b); continue; }
    b.tiers.forEach(t => boxTier(acc, t, b));
    if (b.lot && !b.twist && !b.dome) decorate(acc, b);
    else if (b.parapet) { // villages: a low parapet ring
      const t = b.tiers[b.tiers.length - 1], w = 0.25;
      const pt = { x0: t.x0, z0: t.z0, x1: t.x1, z1: t.z1, h0: t.h1, h1: t.h1 + 1.0 };
      boxTier(acc, pt, b, 4);
      boxTier(acc, { x0: t.x0 + w, z0: t.z0 + w, x1: t.x1 - w, z1: t.z1 - w, h0: t.h1 + 0.01, h1: t.h1 + 0.02 }, b, 4);
    }    if (b.dome) extras.domes.push(b.dome);
    if (b.minaret) extras.minarets.push(b.minaret);
  }
  for (const acc of chunks.values()) {
    const m = new THREE.Mesh(acc.geometry(), facadeMat);
    m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false;
    group.add(m);
  }
  // mosque domes and minarets
  if (extras.domes.length) {
    const gold = new THREE.MeshStandardMaterial({ color: 0xd8b26a, metalness: 0.85, roughness: 0.28 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf2eee6, roughness: 0.7 });
    const green = new THREE.MeshStandardMaterial({ color: 0xe9dcc0, roughness: 0.4, metalness: 0.1 }); // قباب بيضاء رملية على الطراز العماني بدل الخضراء
    const parts = [];
    for (const d of extras.domes) {
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(d.r * 0.92, d.r * 0.92, 4, 32), white);
      const DB = d.base ?? BASE;
      drum.position.set(d.x, DB + d.y + 2, d.z);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(d.r, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), green);
      dome.scale.y = 1.15; dome.position.set(d.x, DB + d.y + 4, d.z);
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.5, 4, 8), gold); fin.position.set(d.x, DB + d.y + 4 + d.r * 1.15 + 1.8, d.z);
      parts.push(drum, dome, fin);
      // أربع قباب صغيرة في الزوايا كما في المساجد العمانية
      const hw = d.r * 1.35, rr = d.r * 0.28;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const sd = new THREE.Mesh(new THREE.SphereGeometry(rr, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), green); sd.scale.y = 1.2; sd.position.set(d.x + sx * hw, DB + d.y, d.z + sz * hw);
        const sf = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.6, 6), gold); sf.position.set(d.x + sx * hw, DB + d.y + rr * 1.2 + 0.7, d.z + sz * hw);
        parts.push(sd, sf);
      }
    }
    for (const m of extras.minarets) {
      const MB = m.base ?? BASE;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2.0, m.h, 16), white); // مئذنة أنحف shaft.position.set(m.x, MB + m.h / 2, m.z);
      const bal = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 2.2, 1.6, 16), white); bal.position.set(m.x, MB + m.h * 0.78, m.z);
      const top = new THREE.Mesh(new THREE.SphereGeometry(2.0, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), green); top.scale.y = 1.6; top.position.set(m.x, MB + m.h, m.z);
      const tf = new THREE.Mesh(new THREE.ConeGeometry(0.25, 2.4, 6), gold); tf.position.set(m.x, MB + m.h + 4.4, m.z);
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.8, 16), white); ring.position.set(m.x, MB + m.h * 0.45, m.z);
      parts.push(shaft, bal, top, tf, ring);
    }
    // دمج القباب والمآذن: مجسم واحد لكل خامة بدل عشرات المجسمات الصغيرة
    for (const mat of [white, green, gold]) {
      const geos = parts.filter(o => o.material === mat).map(o => { o.updateMatrix(); return o.geometry.applyMatrix4(o.matrix); });
      if (!geos.length) continue;
      const m = new THREE.Mesh(mergeGeometries(geos), mat); m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m);
    }
  }
  return group;
}

// ---- instanced rooftop props
function instanced(geo, mat, list, place, shadows = true) {
  if (!list.length) return null;
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), e = new THREE.Euler();
  list.forEach((it, i) => { place(it, p, e, s); q.setFromEuler(e); m.compose(p, q, s); im.setMatrixAt(i, m); });
  im.castShadow = shadows; im.receiveShadow = true; im.computeBoundingSphere();
  return im;
}

export function buildRoofProps(props) {
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x9aa0a4, metalness: 0.6, roughness: 0.45 });
  const tankM = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.55 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2c2e, metalness: 0.5, roughness: 0.5 });
  const ac = new THREE.BoxGeometry(1.8, 1.1, 1.3); ac.translate(0, 0.55, 0);
  const acBig = new THREE.BoxGeometry(6, 2.6, 4); acBig.translate(0, 1.3, 0);
  const tank = mergeGeometries([new THREE.CylinderGeometry(0.75, 0.75, 1.5, 14).translate(0, 1.55, 0), new THREE.BoxGeometry(1.5, 0.8, 1.5).translate(0, 0.4, 0)]);
  const dish = new THREE.SphereGeometry(0.55, 12, 6, 0, Math.PI * 2, 0, 0.9); dish.rotateX(-1.1); dish.translate(0, 1.0, 0);
  const mast = new THREE.CylinderGeometry(0.15, 0.35, 1, 6); mast.translate(0, 0.5, 0);
  const add = o => o && group.add(o);
  add(instanced(ac, metal, props.acs.filter(a => !a.big), (it, p, e) => { p.set(it.x, it.y, it.z); e.set(0, it.rot, 0); }));
  add(instanced(acBig, metal, props.acs.filter(a => a.big), (it, p, e) => { p.set(it.x, it.y, it.z); e.set(0, it.rot, 0); }));
  add(instanced(tank, tankM, props.tanks, (it, p, e) => { p.set(it.x, it.y, it.z); e.set(0, 0, 0); }));
  add(instanced(dish, metal, props.dishes, (it, p, e) => { p.set(it.x, it.y, it.z); e.set(0, it.rot, 0); }, false));
  add(instanced(mast, dark, props.antennas, (it, p, e, s) => { p.set(it.x, it.y, it.z); e.set(0, 0, 0); s.set(1, it.h, 1); }));
  // blinking aviation lights on antennas
  const red = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2010, emissiveIntensity: 3 });
  const bulbs = instanced(new THREE.SphereGeometry(0.6, 8, 6), red, props.antennas, (it, p, e, s) => { p.set(it.x, it.y + it.h + 0.4, it.z); e.set(0, 0, 0); }, false);
  if (bulbs) { bulbs.userData.blink = red; group.add(bulbs); }
  group.userData.blink = red;
  return group;
}

// ---- service-alley clutter (bins, dumpsters, rubbish bags, boxes, pallets, stains, cans, paper, drain pipes).
// One instanced mesh per kind and 80 m cell, so only what is near reaches the GPU: big pieces show to ~170 m,
// small litter to ~70 m (group.userData.update(camPos, scale) is called every few frames).
export function buildAlleyProps(props) {
  const group = new THREE.Group(), all = props.litter || [], CELL = 80;
  const noUv = g => { g.deleteAttribute('uv'); return g; };
  const steel = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.35, roughness: 0.62 });
  const plastic = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 });
  const bagM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.05 });
  const card = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x9b7b52, roughness: 0.95 });
  const canM = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.8, roughness: 0.35 });
  const paperM = new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.95, flatShading: true });
  const pipeM = new THREE.MeshStandardMaterial({ color: 0x8e9294, metalness: 0.4, roughness: 0.5 });
  const stainTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'); const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(cv); })();
  const stainM = new THREE.MeshStandardMaterial({ color: 0x1a1612, alphaMap: stainTex, transparent: true, opacity: 0.5, roughness: 0.25, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const dump = mergeGeometries([
    new THREE.BoxGeometry(1.9, 1.05, 1.1).translate(0, 0.62, 0), new THREE.BoxGeometry(1.96, 0.07, 1.2).rotateX(0.1).translate(0, 1.2, 0.02),
    new THREE.BoxGeometry(2.0, 0.12, 0.08).translate(0, 0.95, 0.58), new THREE.BoxGeometry(2.0, 0.12, 0.08).translate(0, 0.45, 0.58),
    ...[-0.8, 0.8].flatMap(x => [-0.4, 0.4].map(z => new THREE.CylinderGeometry(0.07, 0.07, 0.08, 10).rotateZ(Math.PI / 2).translate(x, 0.07, z))),
  ].map(noUv));
  const wb = mergeGeometries([
    new THREE.CylinderGeometry(0.36, 0.3, 0.98, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 1.15).translate(0, 0.55, 0), new THREE.BoxGeometry(0.62, 0.05, 0.78).translate(0, 1.06, 0.02),
    new THREE.CylinderGeometry(0.1, 0.1, 0.06, 10).rotateZ(Math.PI / 2).translate(0.24, 0.1, -0.33), new THREE.CylinderGeometry(0.1, 0.1, 0.06, 10).rotateZ(Math.PI / 2).translate(-0.24, 0.1, -0.33),
  ].map(noUv));
  const bagG = (() => { // lumpy plastic sack with a tied neck
    const g = new THREE.IcosahedronGeometry(0.3, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const n = 1 + 0.12 * Math.sin(x * 17 + z * 9) * Math.cos(y * 13 + x * 5); p.setXYZ(i, x * n * 1.05, Math.max(-0.2, y * n * 0.82), z * n); }
    g.computeVertexNormals(); const out = mergeGeometries([g, new THREE.ConeGeometry(0.05, 0.08, 6).translate(0, 0.27, 0).toNonIndexed()].map(noUv)); out.translate(0, 0.2, 0); return out;
  })();
  const boxG = mergeGeometries([new THREE.BoxGeometry(0.5, 0.4, 0.42).translate(0, 0.2, 0), new THREE.BoxGeometry(0.08, 0.402, 0.425).translate(0, 0.2, 0)]);
  const pal = mergeGeometries([...[-0.5, -0.17, 0.17, 0.5].map(x => new THREE.BoxGeometry(0.1, 1.2, 0.02).translate(x, 0, 0.06)), ...[-0.5, 0, 0.5].map(y => new THREE.BoxGeometry(1.2, 0.1, 0.1).translate(0, y, 0))]);
  pal.rotateX(-0.22); pal.translate(0, 0.6, 0.05);
  const P = (it, p, e) => { p.set(it.x, BASE, it.z); e.set(0, it.rot || 0, 0); };
  const KINDS = {
    dumpster: { geo: dump, mat: steel, cols: [0x2f5d3a, 0x2c4a6e, 0x5a5f63], place: P },
    wheelie: { geo: wb, mat: plastic, cols: [0x2e6b34, 0x3d4247, 0x23508c], place: P },
    bag: { geo: bagG, mat: bagM, cols: [0x141516, 0x1f2a1e, 0x2b2d33], small: true, place: (it, p, e, s) => { P(it, p, e); s.setScalar(it.s); } },
    box: { geo: boxG, mat: card, cols: [0xa07a4e, 0x8d6a42, 0xb38d5f], small: true, place: (it, p, e, s) => { p.set(it.x, BASE + (it.tip ? 0.05 : 0), it.z); e.set(it.tip ? Math.PI / 2 : 0, it.rot, 0); s.setScalar(it.s); } },
    pallet: { geo: pal, mat: wood, place: P },
    stain: { geo: new THREE.PlaneGeometry(1, 0.7).rotateX(-Math.PI / 2).translate(0, 0.012, 0), mat: stainM, small: true, noShadow: true, place: (it, p, e, s) => { P(it, p, e); s.set(it.s, 1, it.s); } },
    can: { geo: new THREE.CylinderGeometry(0.033, 0.033, 0.12, 8).rotateZ(Math.PI / 2).translate(0, 0.033, 0), mat: canM, cols: [0xb3271f, 0xc0c4c8, 0x2350a8, 0x2f7d3a], small: true, noShadow: true, place: P },
    paper: { geo: new THREE.IcosahedronGeometry(0.07, 0).scale(1, 0.7, 1.2).translate(0, 0.05, 0), mat: paperM, small: true, noShadow: true, place: P },
    pipe: { geo: mergeGeometries([new THREE.CylinderGeometry(0.06, 0.06, 1, 8).translate(0, 0.5, 0)]), mat: pipeM, place: (it, p, e, s) => { P(it, p, e); s.set(1, it.h, 1); } },
  };
  const cells = new Map();
  for (const it of all) { const key = Math.floor(it.x / CELL) + ',' + Math.floor(it.z / CELL); let a = cells.get(key); if (!a) cells.set(key, a = []); a.push(it); }
  const col = new THREE.Color();
  for (const [key, items] of cells) {
    const [i, j] = key.split(',').map(Number);
    for (const [k, K] of Object.entries(KINDS)) {
      const list = items.filter(it => it.k === k); if (!list.length) continue;
      const im = instanced(K.geo, K.mat, list, K.place, !K.noShadow);
      if (K.cols) { im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3); list.forEach((it, n) => im.setColorAt(n, col.set(K.cols[(it.v || 0) % K.cols.length]))); }
      im.userData = { cx: (i + 0.5) * CELL, cz: (j + 0.5) * CELL, small: !!K.small };
      group.add(im);
    }
  }
  group.userData.update = (cam, scale = 1) => {
    const big = (170 * scale) ** 2, small = (70 * scale) ** 2;
    for (const m of group.children) { const d2 = (m.userData.cx - cam.x) ** 2 + (m.userData.cz - cam.z) ** 2; m.visible = d2 < (m.userData.small ? small : big); }
  };
  return group;
}
