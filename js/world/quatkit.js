// Buildings assembled from the modular pieces of Quaternius' "Downtown City MegaKit" (CC0, see assets/models/quaternius/License.txt).
// assets/models/quaternius/kit.glb holds just the geometry of 25 chosen pieces (2 m wide bays, 3 m storeys, front face +z,
// origin at the bottom centre); the textures are 512 px copies of the pack's own brick / plaster / metal / concrete PBR sets,
// the brick and plaster greyed so that the tint of each instance gives the wall colour. Each archetype (width x depth x
// storeys x facade style) is assembled once from pieces and merged into one geometry with a group per material; the game
// then instances it. A box proxy of every archetype stands in for it at a distance.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MODEL_URLS } from '../modelurls.js';
import { addNightGlow } from './nightwin.js';
import { LOW_DETAIL } from '../controls.js';

const DIR = 'assets/models/quaternius/';
const MAT_NAMES = ['MI_RedBrick', 'MI_RedBrick_Pale', 'MI_InteriorWall', 'MI_Trim', 'MI_Trim_Dark', 'MI_Trim_Green', 'MI_Trim_MetalConcrete', 'MI_Glass', 'MI_FakeInterior', 'MI_Concrete', 'MI_Ornaments', 'MI_Asphalt'];

function makeMaterials() {
  const tl = new THREE.TextureLoader(), cache = {};
  const tex = (f, srgb) => cache[f + srgb] || (cache[f + srgb] = (() => {
    const t = tl.load(DIR + 'tex/' + f); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
  })());
  // الآيفون: خامة واحدة بدل أربع (لون فقط)، بلا خريطة سطح ولا خشونة ولا معدنية: واجهات المدينة تملأ الشاشة وكل بكسل كان يقرأ أربع خامات
  const pbr = (set, color, rough = 1) => LOW_DETAIL ? new THREE.MeshStandardMaterial({ map: tex(set + '_c.jpg', true), color, roughness: 0.9, metalness: 0 }) : new THREE.MeshStandardMaterial({ map: tex(set + '_c.jpg', true), normalMap: tex(set + '_n.jpg', false), roughnessMap: tex(set + '_o.jpg', false), metalnessMap: tex(set + '_o.jpg', false), color, roughness: rough, metalness: 1 });
  const m = {
    // طوب بلون رملي/كريمي بدل الرمادي والأحمر (طراز عماني/خليجي)
    MI_RedBrick: pbr('brick', 0xf2cfa6), MI_RedBrick_Pale: pbr('brick', 0xf6e3c4), MI_InteriorWall: pbr('brick', 0x8a8478),
    MI_Trim: pbr('trim', 0xf8ecd4), MI_Trim_Dark: pbr('trim', 0x6e5a48), MI_Trim_Green: pbr('trim', 0x8a7a5a),
    MI_Trim_MetalConcrete: pbr('metal', 0xcfcac2), MI_Concrete: pbr('concrete', 0xf5ecda),
    MI_Asphalt: new THREE.MeshStandardMaterial({ map: tex('concrete_c.jpg', true), color: 0xd9c7a3, roughness: 0.95, metalness: 0 }), // أسطح رملية فاتحة بدل الأسود
    MI_Glass: new THREE.MeshStandardMaterial({ color: 0x0c141b, roughness: 0.07, metalness: 0.35 }),
    MI_FakeInterior: new THREE.MeshStandardMaterial({ color: 0x3a3229, roughness: 0.9, metalness: 0 }),
    MI_Ornaments: new THREE.MeshStandardMaterial({ color: 0x7d7d7a, roughness: 0.6, metalness: 0.5 }),
    X_Slab: new THREE.MeshStandardMaterial({ color: 0xd9d4ca, roughness: 0.85 }), X_Rail: new THREE.MeshStandardMaterial({ color: 0x33363b, roughness: 0.5, metalness: 0.4 }),
  };
  [0x9a2b25, 0x1e5a7a, 0x2c6b45, 0xc08427].forEach((c, i) => m['X_Awn' + i] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));
  for (const k of ['MI_RedBrick', 'MI_RedBrick_Pale', 'MI_InteriorWall', 'MI_Trim', 'MI_Trim_Dark', 'MI_Trim_Green', 'MI_Trim_MetalConcrete', 'MI_Concrete']) m[k].metalness = 0; // metalnessMap would otherwise read the AO channel
  for (const k in m) { m[k].side = THREE.DoubleSide; m[k].name = k; }
  m.MI_Glass.onBeforeCompile = sh => addNightGlow(sh, '1.0'); m.MI_Glass.customProgramCacheKey = () => 'nightGlass';
  return m;
}

// the distant stand-in: one bay (2 x 3 m) of plain wall with a dark window, tiled over a box
// أربعة أشكال نوافذ للعمارات البعيدة
function bayTexture(kind = 0) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 96; const g = c.getContext('2d');
  g.fillStyle = '#e6e2da'; g.fillRect(0, 0, 64, 96); g.fillStyle = '#b9b4aa'; g.fillRect(0, 0, 64, 4); g.fillRect(0, 90, 64, 6);
  const [x, y, w, h] = [[13, 21, 38, 56], [3, 30, 58, 36], [20, 10, 24, 78], [9, 34, 46, 30]][kind];
  g.fillStyle = '#8f8a80'; g.fillRect(x, y, w, h); g.fillStyle = '#10171d'; g.fillRect(x + 3, y + 3, w - 6, h - 6); g.fillStyle = '#26323b'; g.fillRect(x + 3, y + 3, w - 6, h / 4);
  if (kind === 3) { g.fillStyle = '#8f8a80'; g.fillRect(30, y, 4, h); g.fillStyle = '#b9b4aa'; g.fillRect(x - 3, y + h, w + 6, 6); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export async function loadQuatKit(R) {
  const gltf = await new GLTFLoader().loadAsync(MODEL_URLS['quat:kit'] || (DIR + 'kit.glb'));
  const mats = makeMaterials(), piece = {}, proxyMats = [0, 1, 2, 3].map(k => new THREE.MeshStandardMaterial({ map: bayTexture(k), roughness: 0.85, metalness: 0 }));
  for (const p of proxyMats) { p.onBeforeCompile = sh => addNightGlow(sh, '1.0 - smoothstep(0.02, 0.05, dot(diffuseColor.rgb, vec3(0.333)))'); p.customProgramCacheKey = () => 'nightProxy'; }
  let made = 0;
  const grab = (o, name) => {
    if (o.isMesh) { const g = o.geometry.clone(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); (piece[name] ||= []).push({ geo: g.index ? g.toNonIndexed() : g, mat: o.material.name }); }
    o.children.forEach(c => grab(c, name));
  };
  gltf.scene.children.forEach(n => grab(n, n.name));

  const build = spec => {
    const { bx, bz, floors, style } = spec, W = bx * 2, D = bz * 2, H = 3 * floors, byMat = {}, byGround = {}; let bucket = byMat; const M = new THREE.Matrix4(), Qn = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3();
    const add = (name, x, y, z, yaw) => {
      const p = piece[name]; if (!p) return;
      M.compose(P.set(x, y, z), Qn.setFromAxisAngle(Y, yaw), one);
      for (const { geo, mat } of p) (bucket[mat] ||= []).push(geo.clone().applyMatrix4(M));
    };
    const sides = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
    sides.forEach((yaw, si) => {
      const len = si % 2 ? bz : bx, dist = si % 2 ? W / 2 : D / 2, nx = Math.sin(yaw), nz = Math.cos(yaw), tx = Math.cos(yaw), tz = -Math.sin(yaw);
      const plain = [], layout = []; // the same column pattern on every upper floor: single bays and 4 m double bays
      for (let k = 0; k < len; k++) plain[k] = R() < (style === 'metal' ? 0.06 : 0.12);
      for (let k = 0; k < len;) { const two = style !== 'trim' && k + 1 < len && R() < 0.2 && !LOW_DETAIL; /* الآيفون: بلا نوافذ مزدوجة (٥٠٠–٨٠٠ مثلث للنافذة) */ layout.push({ k, span: two ? 2 : 1 }); k += two ? 2 : 1; }
      const door = si === 0 ? Math.floor(len / 2) : -1;
      for (let f = 0; f < floors; f++) {
        bucket = f === 0 ? byGround : byMat;
        if (f === 0) {
          for (let k = 0; k < len; k++) {
            const name = k === door ? 'DoorFrame_Metal_Single' : style === 'metal' ? (plain[k] ? 'Metal_FirstFloor_Wall' : 'Metal_FirstFloor_Window')
              : plain[k] ? 'Trim_FirstFloor_Wall' : ((k + si) % 3 === 0 ? 'Metal_FirstFloor_Window' : 'Trim_FirstFloor_Window_001');
            const u = -len + 1 + 2 * k; add(name, nx * dist + tx * u, 0, nz * dist + tz * u, yaw);
          }
          continue;
        }
        for (const { k, span } of layout) {
          const u = -len + 1 + 2 * k + (span === 2 ? 1 : 0);
          const name = span === 2 ? (style === 'metal' ? 'Metal_Window' : k % 4 === 0 ? 'Brick_Inset_Window' : 'Brick_RedWhite_DoubleWindow')
            : style === 'metal' ? (plain[k] ? 'Trim_Plain_3' : 'Metal_FullWindow')
            : style === 'trim' ? (plain[k] ? 'Trim_Plain_3' : (LOW_DETAIL || k % 5 === 4 ? 'Brick_Window_Square_Single' : 'Trim_Window'))
            : (plain[k] ? 'Brick_Plain_3' : 'Brick_Window_Square_Single');
          add(name, nx * dist + tx * u, f * 3, nz * dist + tz * u, yaw);
        }
      }
      bucket = byMat;
      for (let k = 0; k < len; k++) add(style === 'metal' ? 'Cornice_Metal_Center' : style === 'brick' ? 'Cornice_Brick_Center' : 'Cornice_Trim_Center', nx * dist + tx * (-len + 1 + 2 * k), H, nz * dist + tz * (-len + 1 + 2 * k), yaw);
    });
    if (style === 'brick') for (let f = 0; f < floors; f++) [[1, 1, 0], [1, -1, Math.PI / 2], [-1, -1, Math.PI], [-1, 1, -Math.PI / 2]].forEach(([sx, sz, yaw]) => add('Brick_CornerColumn_Center', sx * W / 2, f * 3, sz * D / 2, yaw));
    // إضافات تميّز كل عمارة عن غيرها: شرفات وأحزمة وأعمدة ومظلات ومكيفات ثم شكل السطح
    const cube = (mat, x, y, z, w, h, d) => (byMat[mat] ||= []).push(new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed());
    const balcony = Math.floor(R() * 4), bands = R() < 0.4, fins = R() < 0.3, awn = R() < 0.35 ? 'X_Awn' + Math.floor(R() * 4) : null, crown = Math.floor(R() * 5);
    bucket = byMat;
    const slabAt = (x, y, w) => {
      cube('X_Slab', x, y + 0.06, D / 2 + 0.5, w, 0.14, 1.0);
      cube('X_Rail', x, y + 1.02, D / 2 + 0.96, w, 0.07, 0.07);
      if (LOW_DETAIL) cube('X_Rail', x, y + 0.55, D / 2 + 0.96, w, 0.9, 0.04); /* لوح صلب بدل القضبان */ else for (let u = x - w / 2 + 0.05; u < x + w / 2; u += 0.3) cube('X_Rail', u, y + 0.58, D / 2 + 0.96, 0.04, 0.9, 0.04);
      for (const e of [-w / 2 + 0.04, w / 2 - 0.04]) cube('X_Rail', x + e, y + 1.02, D / 2 + 0.5, 0.07, 0.07, 0.95);
    };
    for (let f = 1; f < floors; f++) {
      const y = f * 3;
      if (balcony === 1) slabAt(0, y, W - 0.8);
      else if (balcony === 2) for (let k = f % 2; k < bx; k += 2) slabAt(-W / 2 + 2 + 2 * k, y, 1.9);
      else if (balcony === 3) slabAt(0, y, 4);
      if (bands) { for (const z of [-D / 2 - 0.1, D / 2 + 0.1]) cube('X_Slab', 0, y, z, W + 0.4, 0.22, 0.2); for (const x of [-W / 2 - 0.1, W / 2 + 0.1]) cube('X_Slab', x, y, 0, 0.2, 0.22, D); }
      for (let k = 0; k < bx; k++) {
        const u = -W / 2 + 1 + 2 * k;
        if (awn && !balcony) cube(awn, u, y + 2.45, D / 2 + 0.35, 1.5, 0.1, 0.7);
        if (R() < 0.12) { cube('X_Slab', u + 0.55, y + 0.55, D / 2 + 0.22, 0.7, 0.45, 0.4); cube('X_Rail', u + 0.55, y + 0.55, D / 2 + 0.43, 0.4, 0.32, 0.04); }
      }
    }
    if (fins && H > 3) for (let x = -W / 2 + 0.15; x <= W / 2; x += (W - 0.3) / Math.max(2, Math.round(W / 4))) cube('X_Slab', x, (3 + H) / 2, D / 2 + 0.17, 0.28, H - 3, 0.34);
    if (crown === 1) { // ملحق علوي متراجع
      const w = W * 0.55, d = D * 0.55, z = -D * 0.12;
      cube('X_Slab', 0, H + 1.65, z, w, 2.8, d); cube('X_Rail', 0, H + 3.12, z, w + 0.5, 0.16, d + 0.5);
      for (let u = -w / 2 + 0.9; u < w / 2 - 0.5; u += 1.6) cube('MI_Glass', u, H + 1.6, z + d / 2 + 0.01, 1.0, 1.5, 0.04);
    } else if (crown === 2) { // مظلة سطح
      const w = W * 0.6, d = D * 0.6;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) cube('X_Rail', sx * w / 2, H + 1.5, sz * d / 2, 0.14, 2.5, 0.14);
      for (let u = -w / 2; u <= w / 2; u += 0.55) cube('X_Slab', u, H + 2.8, 0, 0.16, 0.12, d + 0.4);
    } else if (crown === 3) { // بيت الدرج والهوائي
      cube('X_Slab', -W * 0.22, H + 1.5, -D * 0.2, 2.6, 2.6, 2.6); cube('X_Rail', -W * 0.22, H + 4.6, -D * 0.2, 0.08, 3.6, 0.08);
      for (const y of [5.2, 5.8]) cube('X_Rail', -W * 0.22, H + y, -D * 0.2, 1.0, 0.05, 0.05);
    } else if (crown === 4) { // شرفات مدرّجة على حافة السطح
      for (let u = -W / 2 + 0.5; u < W / 2 - 0.3; u += 1.2) for (const z of [-D / 2 + 0.15, D / 2 - 0.15]) { cube('X_Slab', u, H + 1.0, z, 0.6, 0.5, 0.3); cube('X_Slab', u, H + 1.4, z, 0.28, 0.3, 0.3); }
    }
    // the roof: one asphalt slab inside the parapet
    const roof = new THREE.PlaneGeometry(W - 0.3, D - 0.3).rotateX(-Math.PI / 2).translate(0, H + 0.25, 0), uv = roof.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * W / 3, uv.getY(i) * D / 3);
    (byMat.MI_Asphalt ||= []).push(roof.index ? roof.toNonIndexed() : roof);
    const upNames = Object.keys(byMat), geoUp = mergeGeometries(upNames.map(n => mergeGeometries(byMat[n], false)), true);
    geoUp.computeBoundingSphere(); geoUp.computeBoundingBox(); // بلا دور أرضي: تحته غرف مجوّفة يدخلها اللاعب
    for (const n in byGround) (byMat[n] ||= []).push(...byGround[n]);
    const names = Object.keys(byMat), merged = names.map(n => mergeGeometries(byMat[n], false)), geo = mergeGeometries(merged, true);
    geo.computeBoundingSphere(); geo.computeBoundingBox();
    // the box that stands in at a distance
    const bw = W - 0.1, bd = D - 0.1, proxy = new THREE.BoxGeometry(bw, H + 0.8, bd).translate(0, (H + 0.8) / 2, 0), pu = proxy.attributes.uv, face = [[bd, H], [bd, H], [0, 0], [0, 0], [bw, H], [bw, H]];
    for (let i = 0; i < pu.count; i++) { const fi = Math.floor(i / 4), [fw, fh] = face[fi]; if (fi === 2 || fi === 3) pu.setXY(i, 0.5, 0.5); else pu.setXY(i, pu.getX(i) * fw / 2, pu.getY(i) * fh / 3); }
    proxy.computeBoundingSphere();
    return { geo, mats: names.map(n => mats[n]), geoUp, matsUp: upNames.map(n => mats[n]), proxy, proxyMat: proxyMats[made++ % 4], w: W + 0.6, d: D + 0.6, h: H + 1, roofY: H + 0.25, floors, style, busyRoof: crown >= 1 && crown <= 3 };
  };

  // the archetypes: low and mid-rise for the rows along the streets, tall ones for the centre
  const out = [], styles = ['brick', 'metal', 'trim', 'metal', 'trim', 'brick'];
  const NLOW = LOW_DETAIL ? 10 : 30, NTALL = LOW_DETAIL ? 4 : 12; // الآيفون: أنماط أقل لتخفيف الذاكرة (كل نمط مئات آلاف الرؤوس)
  for (let i = 0; i < NLOW; i++) out.push({ low: true, ...build({ bx: 4 + Math.floor(R() * 6), bz: 4 + Math.floor(R() * 3), floors: 3 + Math.floor(R() * 4), style: styles[i % styles.length] }) });
  for (let i = 0; i < NTALL; i++) out.push({ tall: true, ...build({ bx: [6, 7, 8, 10][i % 4], bz: 5 + Math.floor(R() * 3), floors: 8 + Math.floor(R() * 7), style: i % 2 ? 'metal' : styles[i % styles.length] }) });
  out.forEach((a, i) => { a.name = 'q' + i; a.pack = 'quat'; });
  return out;
}
