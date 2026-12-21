// The cars: original designs modelled in Blender (blender/v2/cars.py). Every file holds `body`, `glass`, `cabin`, the
// two front doors (`door_l/r`, `glass_l/r`, `inner_l/r`), `jamb`, `wheel`, `wheel_lod`, `body_lod`, and its measurements,
// door hinges, lamp and seat positions in the scene extras. Colour, metalness and roughness are on the vertices.
// This module turns them into the specs the traffic and physics systems use.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { wheelMaterial } from './wheels.js';

// model -> game category
export const CAR_MODELS = {
  'nissan-patrol': 'patrol', // نيسان باترول 2025 (مود GTA SA)، بقوام للمصابيح والإطارات واللوحة
  'white-shas': 'shas', // الشاص (لاند كروزر بيك أب) من مود GTA SA كما هو
  'nissan-patrol-vtc': 'vtc', // نيسان باترول VTC 2016 وانيت (مود GTA V)
};

// driving characteristics per category
const PHYS = {
  // offroad قدرة الطرق الوعرة (١ = دفع رباعي حقيقي)، wadeMax أعمق ماء يخوضه المحرك (م)
  sedan: { mass: 1500, power: 120000, maxF: 8200, vmax: 62, drive: 'rwd', offroad: 0.15, wadeMax: 0.45 },
  hatch: { mass: 1200, power: 85000, maxF: 6600, vmax: 54, drive: 'fwd', offroad: 0.22, wadeMax: 0.45 },
  suv: { mass: 2100, power: 160000, maxF: 11000, vmax: 58, drive: 'awd', offroad: 1, wadeMax: 0.95 },
  sports: { mass: 1420, power: 300000, maxF: 13500, vmax: 88, drive: 'rwd', offroad: 0, wadeMax: 0.35 },
  pickup: { modes: true, mode0: 'light', mass: 2200, power: 165000, maxF: 11500, vmax: 54, drive: 'awd', offroad: 1, wadeMax: 0.95 },
  taxi: { mass: 1550, power: 115000, maxF: 8000, vmax: 58, drive: 'rwd', offroad: 0.15, wadeMax: 0.45 },
  police: { mass: 1750, power: 220000, maxF: 12000, vmax: 72, drive: 'awd', offroad: 0.55, wadeMax: 0.55 },
  van: { mass: 2700, power: 130000, maxF: 10000, vmax: 46, drive: 'rwd', offroad: 0.12, wadeMax: 0.6 },
  shas: { modes: true, mass: 2300, power: 300000, maxF: 11000, vmax: 54, drive: 'awd', offroad: 1, wadeMax: 0.8, brakeK: 0.76 }, // شاص ثقيل: تسارع قوي وسرعة قصوى 210 كم/س في السبورت، وفرامل أقل حدّة من الخفيفة
  patrol: { modes: true, mode0: 'light', mass: 2700, power: 310000, maxF: 13500, vmax: 58, drive: 'awd', offroad: 1, wadeMax: 0.95, brakeK: 0.9 },
  vtc: { modes: true, mode0: 'light', mass: 2500, power: 260000, maxF: 12500, vmax: 52, drive: 'awd', offroad: 1, wadeMax: 0.9, brakeK: 0.82 },
  bus: { mass: 11000, power: 240000, maxF: 27000, vmax: 30, drive: 'rwd', offroad: 0.1, wadeMax: 0.9 },
};

// ---------------- glass ----------------
// the window panes carry `gInfo`: distance to the pane's edge (metres) and window id / 8 (0 windscreen, 1 rear screen,
// 2 left front, 3 right front, 4 left rear, 5 right rear; +x is the car's left). Per car: film and damage per window.
const GLASS_VS_HEAD = 'attribute vec2 gInfo; varying vec2 vGI; attribute vec3 aTintA; attribute vec3 aTintB; attribute vec3 aDmgA; attribute vec3 aDmgB; varying vec3 vLP; varying vec3 vLN; varying vec3 vTA; varying vec3 vTB; varying vec3 vDA; varying vec3 vDB;';
const GLASS_VS_MAIN = 'vGI = gInfo; vLP = position; vTA = aTintA; vTB = aTintB; vDA = aDmgA; vDB = aDmgB;';
const GLASS_FS_HEAD = `uniform float uBelt; uniform float uPillar; uniform float uCF; uniform float uH; uniform float uTintK; varying vec2 vGI; varying vec3 vLP; varying vec3 vTA; varying vec3 vTB; varying vec3 vDA; varying vec3 vDB;
float pick(float id, vec3 a, vec3 b) { return id < 0.5 ? a.x : id < 1.5 ? a.y : id < 2.5 ? a.z : id < 3.5 ? b.x : id < 4.5 ? b.y : b.z; }
float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }`;

function glassMaterial(U) {
  // premultiplied blending: the tint fades with alpha but the reflections stay at full strength, as on real glass
  const m = new THREE.MeshPhysicalMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.02, metalness: 0, envMapIntensity: 1.7, clearcoat: 1, clearcoatRoughness: 0,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  m.defines.KEEP_SPEC = ''; // السيارات تبقى لامعة في الوضع الخفيف
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + GLASS_VS_HEAD).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + GLASS_VS_MAIN);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + GLASS_FS_HEAD + '\nfloat gCr = 0.0; float gSeal = 0.0;')
      .replace('#include <opaque_fragment>', 'gl_FragColor = vec4(outgoingLight - totalDiffuse * (1.0 - diffuseColor.a), diffuseColor.a);')
      .replace('#include <fog_fragment>', THREE.ShaderChunk.fog_fragment.replace('fogColor, fogFactor', 'fogColor * gl_FragColor.a, fogFactor'))
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float id = floor(vGI.y * 8.0 + 0.5), t = pick(id, vTA, vTB), dm = pick(id, vDA, vDB);
          t *= uTintK;                                              // factory glass: light enough to see the cabin
          if (id > 5.5) { t = 0.0; dm = 0.0; }                      // headlamp lens: clear, never tinted
          if (id > 0.5 && dm > 0.62) discard;                       // tempered side / rear glass: shattered and gone
          float wy = uBelt + 0.45 * (uH - uBelt);
          vec2 q = id < 1.5 ? vLP.xy : vLP.zy;
          vec2 ctr = id < 0.5 ? vec2(-0.25, wy) : id < 1.5 ? vec2(0.15, wy) : vec2(id == 2.0 || id == 3.0 ? uCF : uPillar - 0.34, wy);
          if (dm > 0.01) {
            vec2 d = q - ctr; float r = length(d), a = atan(d.y, d.x);
            float reach = 1.0 - smoothstep(dm * 1.1, dm * 1.5 + 0.05, r);
            float N = 15.0, sct = a / 6.2831853 * N, k = floor(sct);
            float sd = abs(fract(sct + 0.22 * sin(r * 11.0 + k * 2.3 + id)) - 0.5) * 6.2831853 / N * r; // metres to the nearest spoke
            float spoke = 1.0 - smoothstep(0.0012, 0.0035, sd);
            float rr = r * 16.0 + h1(k + id * 5.0) * 0.8, rd = abs(fract(rr) - 0.5) / 16.0;
            float ring = (1.0 - smoothstep(0.0008, 0.0026, rd)) * step(0.5, h1(k * 1.7 + floor(rr) * 3.1 + id));
            float core = 1.0 - smoothstep(0.015, 0.05 + 0.06 * dm, r);
            gCr = max(max(spoke, ring * 0.8), core) * reach;
            if (id < 0.5) gCr = max(gCr, smoothstep(0.65, 1.0, dm) * 0.35 * (1.0 - smoothstep(0.0, 0.9, r))); // laminated screen: crazed, milky
          }
          diffuseColor.rgb = mix(vec3(0.012, 0.03, 0.028), vec3(0.003), t);
          diffuseColor.a = mix(0.2, 0.965, t);
          float deep = vGI.x * 100.0; // centimetres in from the pane's edge
          // windscreen: the shaded band along the top
          if (id < 0.5) { float band = smoothstep(uH - 0.3, uH - 0.17, vLP.y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.004, 0.018, 0.03), band); diffuseColor.a = mix(diffuseColor.a, 0.72, band); }
          // rear screen: heater lines
          if (id > 0.5 && id < 1.5) { float ln = (1.0 - smoothstep(0.035, 0.07, abs(fract(vLP.y / 0.042) - 0.5))) * step(9.0, deep); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.035, 0.012), ln); diffuseColor.a = max(diffuseColor.a, ln * 0.6); }
          // black ceramic band round the bonded screens (dotted fade), rubber seal round every pane
          float seal = 1.0 - smoothstep(0.7, 1.3, deep);
          if (id < 1.5) { vec2 dots = fract(vec2(vLP.x, vLP.y) / 0.014) - 0.5; float fade = 1.0 - smoothstep(3.5, 6.0, deep); seal = max(seal, max(1.0 - smoothstep(2.6, 3.1, deep), fade * step(length(dots), fade * 0.62))); }
          if (id > 5.5) { seal = 0.0; diffuseColor.rgb = vec3(0.02); diffuseColor.a = 0.07; }
          gSeal = seal;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.004), seal); diffuseColor.a = mix(diffuseColor.a, 1.0, seal);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.83, 0.84), gCr); diffuseColor.a = max(diffuseColor.a, gCr * 0.9);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = max(mix(0.02, 0.55, gCr), gSeal * 0.45);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        diffuseColor.a = mix(diffuseColor.a, 1.0, pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 4.0) * 0.75); // Fresnel: grazing glass mirrors
        if (uWet[0].x > 0.02 && vGI.y * 8.0 < 5.5) { // rain on the panes: beads that sit, and a few that run down
          vec2 q = vec2(vLP.x + vLP.z, vLP.y);
          float drop = 0.0; vec2 tilt = vec2(0.0);
          for (int k = 0; k < 2; k++) {
            vec2 s = k == 0 ? vec2(0.022) : vec2(0.045, 0.11);
            vec2 g = q / s; if (k == 1) g.y += uWet[0].z * 0.9 * (0.5 + h1(floor(g.x)));
            vec2 c = floor(g), f = fract(g) - 0.5;
            float r = h1(c.x * 7.31 + c.y * 3.17 + float(k) * 11.0);
            if (r > (k == 0 ? 0.55 : 0.93) - 0.25 * (1.0 - uWet[1].x)) continue;
            vec2 o = vec2(h1(r * 91.0), h1(r * 53.0)) * 0.3 - 0.15;
            vec2 dv = (f - o) * s / s.x; float len = length(dv * vec2(1.0, k == 0 ? 1.0 : 0.55));
            float m = 1.0 - smoothstep(0.14, 0.24, len);
            drop = max(drop, m); tilt += dv * m * 2.6;
          }
          float wetK = uWet[0].x;
          normal = normalize(normal + vec3(tilt, 0.0) * wetK);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.62, 0.68), drop * 0.45 * wetK);
          diffuseColor.a = max(diffuseColor.a, drop * 0.45 * wetK);
        }`);
  };
  m.customProgramCacheKey = () => 'carglass';
  return m;
}

// ---------------- driver ----------------
// a seated driver for AI cars (shirt mesh coloured per car; skin mesh = head, neck, forearms, hands + dark hair)
function driver(seat) {
  const { x: dx, hipZ, headY, wheelY, wheelZ, seatTop } = seat;
  const f = Math.min(1, (headY - seatTop) / 0.78), up = new THREE.Vector3(0, 1, 0), qq = new THREE.Quaternion();
  const strut = (a, b, r) => { const d = new THREE.Vector3().subVectors(b, a), l = d.length(); const g = new THREE.CylinderGeometry(r, r * 0.9, l, 8); qq.setFromUnitVectors(up, d.normalize()); g.applyQuaternion(qq); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); return g; };
  const shirt = [], skin = [], V = (x, y, z) => new THREE.Vector3(x, y, z);
  shirt.push(new THREE.CapsuleGeometry(0.16 * f, 0.3 * f, 4, 10).scale(1.15, 1, 0.72).rotateX(-0.2).translate(dx, seatTop + 0.32 * f, hipZ - 0.06));
  const hc = V(dx, headY, hipZ - 0.14);
  skin.push([new THREE.SphereGeometry(0.1 * Math.max(0.85, f), 14, 10).scale(0.9, 1.08, 1).translate(hc.x, hc.y, hc.z), [1, 1, 1]]);
  skin.push([strut(V(dx, seatTop + 0.6 * f, hipZ - 0.13), V(dx, hc.y - 0.06, hc.z), 0.045), [1, 1, 1]]);
  skin.push([new THREE.SphereGeometry(0.106 * Math.max(0.85, f), 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(hc.x, hc.y + 0.012, hc.z - 0.012), [0.09, 0.07, 0.06]]);
  for (const sx of [1, -1]) {
    const sh = V(dx + sx * 0.19 * f, seatTop + 0.55 * f, hipZ - 0.1), hand = V(dx + sx * 0.15, wheelY + 0.04, wheelZ - 0.04);
    const el = sh.clone().lerp(hand, 0.5); el.y -= 0.13; el.x += sx * 0.05;
    shirt.push(strut(sh, el, 0.055));
    skin.push([strut(el, hand, 0.042), [1, 1, 1]], [new THREE.SphereGeometry(0.045, 8, 6).translate(hand.x, hand.y, hand.z), [1, 1, 1]]);
  }
  shirt.forEach(g => g.deleteAttribute('uv'));
  const skinG = mergeGeometries(skin.map(([g, c]) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; }));
  return { shirt: mergeGeometries(shirt), skin: skinG };
}

// glTF (quantised) attributes -> plain floats. Colour, metalness and roughness come from the vertices.
// side 1 = turned half a turn, for the wheels on the car's right
function painted(mesh, side = 0) {
  const src = mesh.geometry, g = new THREE.BufferGeometry();
  for (const [from, to, size] of [['position', 'position', 3], ['normal', 'normal', 3], ['color', 'color', 3], ['_mr', 'mr', 2]]) {
    const a = src.attributes[from], arr = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) arr[i * size + k] = a.getComponent(i, k);
    g.setAttribute(to, new THREE.BufferAttribute(arr, size));
  }
  if (mesh.userData.atlas) { // textured models keep their uvs
    const a = src.attributes.uv, arr = new Float32Array(a.count * 2);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < 2; k++) arr[i * 2 + k] = a.getComponent(i, k);
    g.setAttribute('uv', new THREE.BufferAttribute(arr, 2));
  }
  g.setIndex(Array.from(src.index.array));
  mesh.updateWorldMatrix(true, false);
  g.applyMatrix4(mesh.matrixWorld);
  if (side) g.rotateY(Math.PI);
  g.computeBoundingSphere();
  return g;
}
function pane(mesh) {
  const src = mesh.geometry, g = new THREE.BufferGeometry();
  for (const [from, to, size] of [['position', 'position', 3], ['normal', 'normal', 3], ['uv', 'gInfo', 2]]) {
    const a = src.attributes[from], arr = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) arr[i * size + k] = a.getComponent(i, k);
    g.setAttribute(to, new THREE.BufferAttribute(arr, size));
  }
  g.setIndex(Array.from(src.index.array));
  mesh.updateWorldMatrix(true, false);
  g.applyMatrix4(mesh.matrixWorld);
  g.computeBoundingSphere();
  return g;
}

// The distant wheel, turned on a lathe (outer face +x): thinned mod wheels break into black shards.
function farWheel(r, w, atlas, side) {
  const RUBBER = [[0.016, 0.016, 0.018], 0, 0.85], SILVER = [[0.55, 0.57, 0.6], 0.9, 0.3], DARK = [[0.04, 0.04, 0.045], 0.6, 0.45], h = w / 2;
  const prof = [[-h, 0, DARK], [-h, r * 0.62, RUBBER], [-h, r * 0.93, RUBBER], [-h * 0.72, r, RUBBER], [h * 0.72, r, RUBBER], [h, r * 0.93, RUBBER],
    [h, r * 0.63, SILVER], [h * 0.66, r * 0.57, null], [h * 0.55, r * 0.24, SILVER], [h * 0.8, r * 0.17, SILVER], [h * 0.8, 0]];
  const pos = [], nrm = [], col = [], mr = [], uv = [], seg = 20;
  for (let i = 0; i + 1 < prof.length; i++) {
    const [x0, r0, k] = prof[i], [x1, r1] = prof[i + 1], len = Math.hypot(x1 - x0, r1 - r0) || 1, nx = (r0 - r1) / len, nr = (x1 - x0) / len;
    for (let s = 0; s < seg; s++) {
      const m = k || (s % 4 < 2 ? DARK : SILVER); // reads as a five-spoke rim
      const q = [[x0, r0, s], [x1, r1, s], [x1, r1, s + 1], [x0, r0, s + 1]];
      for (const j of [0, 1, 2, 0, 2, 3]) {
        const [x, rad, at] = q[j], a = (at / seg) * Math.PI * 2;
        pos.push(x, rad * Math.cos(a), rad * Math.sin(a));
        nrm.push(nx, nr * Math.cos(a), nr * Math.sin(a));
        col.push(...m[0]); mr.push(m[1], m[2]); uv.push(0.002, 0.002);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [n, arr, size] of [['position', pos, 3], ['normal', nrm, 3], ['color', col, 3], ['mr', mr, 2], ...(atlas ? [['uv', uv, 2]] : [])]) {
    g.setAttribute(n, new THREE.Float32BufferAttribute(arr, size));
  }
  g.setIndex([...Array(pos.length / 3).keys()]);
  if (side) g.rotateY(Math.PI);
  g.computeBoundingSphere();
  return g;
}

// lacquered paint: a clear coat on the smooth vertices, none on rough plastic and rubber
function paintMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, side: THREE.DoubleSide, clearcoat: 0.9, clearcoatRoughness: 0.04, envMapIntensity: 1.2 });
  m.defines.KEEP_SPEC = ''; // السيارات تبقى لامعة في الوضع الخفيف
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 mr; varying vec2 vMR;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMR = mr;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vMR;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vMR.x;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef LAMP_GLOW\nif (vMR.y < 0.002) totalEmissiveRadiance += diffuseColor.rgb * 1.7; // daytime running lights\n#endif')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vMR.y;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat *= 1.0 - smoothstep(0.32, 0.5, vMR.y);
#endif
{ // metallic flake: tiny glints in smooth painted metal that shimmer as the view moves
  vec3 fp = floor(vViewPosition * 140.0);
  float fh = fract(sin(dot(fp, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float lacquer = (1.0 - smoothstep(0.3, 0.5, vMR.y)) * (0.35 + 0.65 * vMR.x);
  material.diffuseColor *= 1.0 + (fh - 0.5) * 0.22 * lacquer + step(0.985, fh) * 0.35 * lacquer;
}`);
  };
  m.customProgramCacheKey = () => 'carpaint';
  return m;
}

export const carMaterials = new Set(); // paint, wheels and glass of every car: they take the live reflection probe

export async function loadCarModels(assets) {
  const loader = new GLTFLoader();
  const types = {};
  const paint = paintMaterial(), trim = wheelMaterial();
  await Promise.all(Object.entries(CAR_MODELS).map(async ([model, cat]) => {
    const gltf = await loader.parseAsync(assets['car_' + model], '');
    const meta = gltf.scene.userData;
    const m = {};
    gltf.scene.traverse(o => { if (o.isMesh) m[o.name] = o; });
    // a model that carries a picture atlas gets its own paint material; decoded from the bytes, no extra request
    let skin = paint, wheelSkin = trim;
    if (meta.atlasView !== undefined) {
      const bytes = await gltf.parser.getDependency('bufferView', meta.atlasView);
      const map = new THREE.Texture(await createImageBitmap(new Blob([bytes], { type: 'image/png' })));
      map.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; map.needsUpdate = true;
      skin = wheelSkin = paintMaterial(); skin.map = map; skin.defines.LAMP_GLOW = '';
      for (const o of Object.values(m)) o.userData.atlas = true;
    }
    const doors = meta.doors || {}, keys = Object.keys(doors);
    // the parts of a car whose door is moving ...
    const rest = painted(m.body), glass = pane(m.glass), cabin = painted(m.cabin), door = {};
    for (const k of keys) door[k] = { panel: painted(m['door_' + k]), glass: pane(m['glass_' + k]), inner: painted(m['inner_' + k]) };
    // ... and the closed car, as one mesh each
    const whole = (base, part) => keys.length ? mergeGeometries([base, ...keys.map(k => door[k][part])]) : base.clone();
    const track = 2 * Math.abs(meta.hubs[0].x);
    const spec = {
      name: cat, model, ...PHYS[cat], geo: whole(rest, 'panel'), glassGeo: whole(glass, 'glass'), interior: whole(cabin, 'inner'),
      lod: painted(m.body_lod), bodyMat: skin, trimMat: wheelSkin,
      wheelGeo: [0, 1].map(k => painted(m.wheel, k)), wheelLod: [0, 1].map(k => painted(m.wheel_lod, k)), wheelMat: wheelSkin,
      doors, L: meta.L, W: meta.W, H: meta.H, track, axF: meta.axF, axR: meta.axR, r: meta.r, wheelW: meta.tw,
      zmin: -meta.L / 2, zmax: meta.L / 2,
      wheels: meta.hubs.map((h, k) => ({ x: h.x, z: h.z, front: k < 2 })),
      cgH: THREE.MathUtils.clamp(meta.H * 0.34, 0.42, 1.15),
      lamps: meta.lamps, lampK: meta.lampK ?? 1, halo: meta.halo ?? 1, seat: meta.seat, belt: meta.belt, pillar: meta.pillar, cf: meta.cf,
    };
    const U = { uBelt: { value: meta.belt }, uPillar: { value: meta.pillar }, uCF: { value: meta.cf }, uH: { value: meta.H }, uTintK: { value: meta.tint ?? 1 } };
    // the mod cars' thinned wheels broke into black shards at a distance: turn clean ones here instead
    if (cat !== 'shas') spec.wheelLod = [0, 1].map(k => farWheel(meta.r, meta.tw, meta.atlasView !== undefined, k));
    spec.glassMat = glassMaterial(U);
    for (const x of [skin, wheelSkin, spec.glassMat]) carMaterials.add(x);
    spec.driverGeo = driver(meta.seat);
    if (keys.length) spec.open = { rest, glass, cabin, jamb: painted(m.jamb), doors: door };
    types[model] = spec;
  }));
  return types;
}
