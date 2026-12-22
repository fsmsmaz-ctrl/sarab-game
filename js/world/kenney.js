// Ready-made buildings in place of the generated ones (Kenney "City Kit Commercial" 2.1 and "City Kit Suburban" 2.0,
// both CC0, see assets/models/kenney/*/License.txt). A first test on one district: the generated buildings of the
// blocks near `center` are marked `replaced` (the facade builder skips them), their colliders, roof props, parked cars
// and rubbish are removed, and rings of the models fill every lot instead: a front row on the street sides, then rows
// of taller buildings behind it, and a tower in the middle of the big lots.
// The models are recoloured in the shader (the kit's palette is cartoon blue and white): walls take a sand / plaster
// tint chosen per building (carried in the instance colour), windows go dark glass, trim a darker shade of the wall.
// One InstancedMesh per model part, so the whole district costs a few dozen draw calls.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadQuatKit } from './quatkit.js';
import { mulberry32 } from '../util/noise.js';
import { CITY_H, CURB_H } from './worldgen.js';
import { MODEL_URLS } from '../modelurls.js';
import { addNightGlow } from './nightwin.js';
import { addWallDetail } from './walldetail.js';
import { LOW_DETAIL } from '../controls.js';
import { FOG } from './fogfar.js';

const BASE = CITY_H + CURB_H;
const DIR = 'assets/models/kenney/';
const COMMERCIAL = ['building-a', 'building-b', 'building-c', 'building-d', 'building-e', 'building-f', 'building-g', 'building-h', 'building-i', 'building-j', 'building-k', 'building-l', 'building-n'];
const TALL = ['building-f', 'building-g', 'building-l', 'building-n', 'building-i', 'building-j', 'building-k'];
const TOWERS = ['building-skyscraper-a', 'building-skyscraper-b', 'building-skyscraper-c', 'building-skyscraper-d', 'building-skyscraper-e', 'building-m'];
const HOUSES = 'abcdefghijklmnopqrstu'.split('').map(c => 'building-type-' + c);
// wall tints: sand, cream, ochre, pale plaster, clay (sRGB)
const TINTS = [0xdccfae, 0xe9dfc6, 0xcdb48a, 0xefe7d6, 0xd2bd9a, 0xc4a77c, 0xe4d6b8, 0xd9c2a0, 0xe8e2d6, 0xcaa98a,
  // لوحة عمانية/خليجية: أبيض مجصّص وكريمي ورملي ومغرة وطين محروق (بلا أزرق وأخضر ووردي)
  0xf6f2ea, 0xf1e8d4, 0xe6d6b4, 0xdcc69a, 0xcfae7e, 0xbf9567, 0xe8c78f, 0xefe3cc, 0xf3ebdc, 0xd5b78e].map(h => new THREE.Color(h));

async function loadModels(names) {
  const out = new Map(), loaders = {};
  for (const pack of ['commercial', 'suburban']) { // the models point at Textures/colormap.png: send that to the pack's own file
    const mgr = new THREE.LoadingManager(); mgr.setURLModifier(u => /colormap\.png$/.test(u) ? DIR + pack + '/Textures/colormap.png' : u);
    loaders[pack] = new GLTFLoader(mgr);
  }
  await Promise.all(names.map(async n => {
    const pack = n.startsWith('building-type') ? 'suburban' : 'commercial';
    try {
      const g = await loaders[pack].loadAsync(MODEL_URLS['kenney:' + n] || (DIR + pack + '/' + n + '.glb')), box = new THREE.Box3().setFromObject(g.scene), sz = box.getSize(new THREE.Vector3());
      g.scene.updateMatrixWorld(true);
      const parts = [];
      g.scene.traverse(o => { if (o.isMesh) parts.push({ geo: o.geometry, mat: o.material, m: o.matrixWorld.clone() }); });
      out.set(n, { pack, parts, w: sz.x, h: sz.y, d: sz.z });
    } catch (e) { console.warn('kenney model', n, e); }
  }));
  return out;
}

// one recolouring material per pack, made from the pack's own palette texture
function tintMaterial(src) {
  const m = src.clone();
  m.roughness = 0.82; m.metalness = 0;
  m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -4; // أرضية المبنى كانت تطابق أرض الشارع فتومض
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float kY;').replace('#include <begin_vertex>', '#include <begin_vertex>\nkY = position.y;\ntransformed += objectNormal * fract(dot(uv, vec2(41.3, 289.1))) * 0.0009;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float kY;\nfloat kGlass = 0.0;')
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 c0 = diffuseColor.rgb; float mx = max(max(c0.r, c0.g), c0.b), mn = min(min(c0.r, c0.g), c0.b), l = dot(c0, vec3(0.2126, 0.7152, 0.0722)), sat = mx - mn;
  float glass = smoothstep(0.26, 0.34, c0.b - c0.r);                          // the blue of the windows (and the purple accents)
  float trim = (1.0 - smoothstep(0.08, 0.22, l)) * (1.0 - glass);              // the dark slate of roof edges and frames
  float accent = smoothstep(0.25, 0.45, sat) * (1.0 - glass);                  // green / orange / red awnings and doors
  #ifdef USE_INSTANCING_COLOR
    vec3 tint = vColor.rgb;
  #else
    vec3 tint = vec3(0.8, 0.72, 0.58);
  #endif
  vec3 wall = tint * (0.8 + 0.3 * l);
  vec3 o = mix(wall, tint * 0.45, trim);
  o = mix(o, mix(wall * 0.85, c0 * 0.75, 0.5), accent * (1.0 - trim));
  o = mix(o, vec3(0.04, 0.07, 0.1) * (0.7 + l), glass);
  o *= 1.0 - 0.38 * (1.0 - smoothstep(0.0, 0.16, kY)) * (1.0 - glass);   // dust and damp at the foot of the walls
  diffuseColor.rgb = o; kGlass = glass;
}`)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, kGlass);');
    addNightGlow(sh, 'kGlass');
    if (!LOW_DETAIL) addWallDetail(sh, 'kGlass'); // الآيفون: بلا ضوضاء الجدران (عدة ضوضاءات لكل بكسل)
  };
  m.customProgramCacheKey = () => 'kenneyTint';
  return m;
}

export async function applyKenneyDistrict(city, center, radius) {
  const near = city.blocks.filter(b => !b.park && !b.lot && !b.mosque && !b.fort && !b.shops && Math.hypot((b.x0 + b.x1) / 2 - center.x, (b.z0 + b.z1) / 2 - center.z) < radius);
  const lots = new Set(), gone = [], village = [];
  for (const b of city.buildings) {
    const t = b.tiers[0];
    if (b.twist || b.dome) continue;
    if (b.base !== undefined && !b.lot) continue; // القرى: تبقى مبانيها الأصلية (بيوت كيني محذوفة بطلب المستخدم)
    if (!b.lot || b.base !== undefined) continue;
    const blk = near.find(k => t.x0 >= k.x0 - 0.5 && t.x1 <= k.x1 + 0.5 && t.z0 >= k.z0 - 0.5 && t.z1 <= k.z1 + 0.5);
    if (!blk) continue;
    b.replaced = true; b.kenneyKind = blk.kind; gone.push(b); lots.add(b.lot);
  }
  if (!gone.length && !village.length) return null;
  // buildings assembled from the Quaternius modular pieces join the pool (if their files fail to load the Kenney ones are used alone)
  let quat = []; try { quat = await loadQuatKit(mulberry32(777)); } catch (e) { console.warn('quatkit', e); }
  // نماذج كيني (التجارية والناطحات والبيوت) محذوفة بطلب المستخدم؛ تُحمَّل فقط إن فشلت حزمة المباني الأساسية
  const models = quat.length ? new Map() : await loadModels([...new Set([...COMMERCIAL, ...HOUSES])]);
  if (!quat.length && models.size < 20) return null; // الملفات لم تُحمَّل: تبقى المباني المولّدة
  for (const a of quat) models.set(a.name, a);
  const QLOW = quat.filter(a => a.low).map(a => a.name), QTALL = quat.filter(a => a.tall).map(a => a.name), isQ = n => models.get(n)?.pack === 'quat';
  const inLot = (x, z) => { for (const L of lots) if (x > L.x0 - 1 && x < L.x1 + 1 && z > L.z0 - 1 && z < L.z1 + 1) return true; return false; };
  // the generated buildings' colliders, roof props, parked cars and litter go
  const same = (c, t) => Math.abs(c.x0 - t.x0) < 0.01 && Math.abs(c.z0 - t.z0) < 0.01 && Math.abs(c.x1 - t.x1) < 0.01 && Math.abs(c.z1 - t.z1) < 0.01;
  city.colliders = city.colliders.filter(c => !gone.some(b => same(c, b.tiers[0])) && !village.some(b => same(c, b.tiers[0])));
  const litterAll = (city.props.litter || []).slice(); // أغراض الأزقة: تُحذف من داخل المباني الجديدة فقط (كانت تُحذف كلها فتخلو الأزقة)
  for (const k of ['tanks', 'acs', 'dishes', 'antennas', 'parked']) if (city.props[k]) city.props[k] = city.props[k].filter(p => !inLot(p.x, p.z));

  const R = mulberry32(4242), pick = a => a[Math.floor(R() * a.length)];
  const placements = [], colliders = [];
  // غرفة مجوّفة بمقاس المبنى، واجهتها نحو n (خارج المبنى)
  const hollow = (x, z, n, w, d, tint, extra) => {
    const hw = (n[0] ? d : w) / 2, hd = (n[0] ? w : d) / 2, c = tint.clone().convertLinearToSRGB();
    const h = { x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd, nx: -n[0], nz: -n[1], base: BASE, tint: [c.r, c.g, c.b], seed: R(), ...extra };
    // لا تتداخل غرفتان (جدار كان يقطع داخل الأخرى): تُقصَّر الجديدة من الجهة الأقل خسارة، وواجهة بابها تبقى مكانها
    for (const o of city.houses ||= []) {
      const ix = Math.min(h.x1, o.x1) - Math.max(h.x0, o.x0), iz = Math.min(h.z1, o.z1) - Math.max(h.z0, o.z0);
      if (ix <= 0.05 || iz <= 0.05) continue;
      const alongX = n[0] ? ix <= iz * 2 : ix < iz; // تفضيل تقصير العمق على تضييق الواجهة
      const [lo, hi] = alongX ? ['x0', 'x1'] : ['z0', 'z1'];
      if (h[lo] + h[hi] < o[lo] + o[hi]) h[hi] = o[lo] - 0.02; else h[lo] = o[hi] + 0.02;
    }
    if (h.x1 - h.x0 < 4.5 || h.z1 - h.z0 < 4.5) return false;
    city.houses.push(h); return true;
  };
  const put = (name, x, z, yaw, s, tint, y = BASE, open = false) => {
    const m = models.get(name); if (!m) return;
    placements.push({ name, x, z, yaw, s, tint, y, open });
    const quarter = Math.abs(Math.round(yaw / (Math.PI / 2))) % 2 === 1, hw = (quarter ? m.d : m.w) * s / 2, hd = (quarter ? m.w : m.d) * s / 2;
    colliders.push({ x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd, y1: y + m.h * s, y0: open ? y + 3 * s : undefined, yaw });
  };
  const village_ = () => { // outlying village houses: one model per old footprint, at the old building's ground height
    for (const b of village) {
      const t = b.tiers[0], fw = t.x1 - t.x0, fd = t.z1 - t.z0, lowrise = (b.height || t.h1) < 10;
      const name = pick(HOUSES), m = models.get(name); if (!m) continue; // بلا مباني كيني التجارية (إطارات مستديرة) بطلب المستخدم
      const alongX = fw >= fd, yaw = (alongX ? 0 : Math.PI / 2) + (R() < 0.5 ? Math.PI : 0), sc = Math.max(7.5, Math.min(11.5, (alongX ? fw : fd) / m.w));
      put(name, (t.x0 + t.x1) / 2, (t.z0 + t.z1) / 2, yaw, sc, TINTS[Math.floor(R() * TINTS.length)], b.base);
    }
  };
  // لا يُوضع مبنى يخترق مبنى آخر (كانت الجدران والنوافذ تتقاطع)
  const free = (name, x, z, yaw, s) => {
    const m = models.get(name), quarter = Math.abs(Math.round(yaw / (Math.PI / 2))) % 2 === 1, hw = (quarter ? m.d : m.w) * s / 2, hd = (quarter ? m.w : m.d) * s / 2;
    return !colliders.some(c => Math.min(x + hw, c.x1) - Math.max(x - hw, c.x0) > 0.15 && Math.min(z + hd, c.z1) - Math.max(z - hd, c.z0) > 0.15);
  };
  const maxD = (pool, s) => Math.max(...pool.map(n => models.get(n)?.d ?? 0)) * s;
  for (const L of lots) {
    const kind = gone.find(b => b.lot === L).kenneyKind, tower = kind === 'downtown' || kind === 'hotel', house = kind === 'residential';
    const streetOf = [!L.inner[0], !L.inner[1], !L.inner[2], !L.inner[3]]; // -x +x -z +z
    let X0 = L.x0, X1 = L.x1, Z0 = L.z0, Z1 = L.z1;
    for (let ring = 0; ring < (house ? 1 : 3); ring++) {
      const pool = house ? HOUSES : ring === 0 ? COMMERCIAL : TALL;
      const sc = house ? 8.5 + R() * 2 : 8 + R() * 2.5 + ring * 0.6;
      const D = house ? 11.5 : Math.max(maxD(pool, sc) * 0.8, QLOW.length ? maxD(ring > 0 || tower ? [...QLOW, ...QTALL] : QLOW, 1.07) * 0.9 : 0);
      const off = ring === 0 ? streetOf.map(st => st ? 2.6 : 1.4) : [0.8, 0.8, 0.8, 0.8];
      const tintPick = () => TINTS[Math.floor(R() * TINTS.length)];
      const sides = [ // -z, +z first (full width), then -x, +x between them
        { n: [0, -1], edge: Z0, a0: X0 + 1, a1: X1 - 1, o: off[2] }, { n: [0, 1], edge: Z1, a0: X0 + 1, a1: X1 - 1, o: off[3] },
        { n: [-1, 0], edge: X0, a0: Z0 + off[2] + D + 0.5, a1: Z1 - off[3] - D - 0.5, o: off[0] }, { n: [1, 0], edge: X1, a0: Z0 + off[2] + D + 0.5, a1: Z1 - off[3] - D - 0.5, o: off[1] }];
      for (const s of sides) {
        const yaw = Math.atan2(s.n[0], s.n[1]);
        let cur = s.a0;
        for (let guard = 0; guard < 30 && cur < s.a1 - 4; guard++) {
          const tallPick = false; // الناطحات من كيني محذوفة
          const front = ring === 0 && !house && !tallPick && QLOW.length > 0; // واجهة الشارع: دورها الأرضي يُدخل
          const useQ = front || (!tallPick && QLOW.length && !house); // كل مباني المدينة من حزمة المباني الرملية؛ التجارية ذات الإطارات المستديرة محذوفة
          const name = tallPick ? pick(TOWERS.slice(0, 5)) : useQ ? pick(ring > 0 || (tower && R() < 0.35) ? QTALL : QLOW) : pick(pool), m = models.get(name) || (house ? { w: 1.15, d: 1.2 } : null); if (!m) continue; // البيوت: غرف مجوّفة بلا نموذج كيني
          const sc2 = tallPick ? 6.5 + R() * 1.5 : isQ(name) ? 0.96 + R() * 0.1 : sc, w = house ? Math.max(8.5, m.w * sc2) : m.w * sc2;
          if (cur + w > s.a1) { if (s.a1 - cur < 5.5) break; continue; }
          const along = cur + w / 2, d = house ? Math.max(9, Math.min(13, m.d * sc2)) : m.d * sc2, o = s.o + d / 2;
          const px = s.n[0] ? s.edge - s.n[0] * o : along, pz = s.n[0] ? along : s.edge - s.n[1] * o;
          if (!house && !free(name, px, pz, yaw, sc2)) { cur += 1.5; continue; }
          if (house) hollow(px, pz, s.n, w, d, tintPick(), { res: true });
          else {
            const tint = tintPick();
            // لا يُفتح دور أرضي لم تتّسع له غرفة
            const open = front && hollow(px, pz, s.n, (m.w - 0.6) * sc2, (m.d - 0.6) * sc2, tint, { ch: 3 * sc2 - 0.25, upper: true });
            put(name, px, pz, yaw, sc2, tint, BASE, open);
          }
          cur += w + 0.5 + R() * 1.2;
        }
      }
      X0 += off[0] + D; X1 -= off[1] + D; Z0 += off[2] + D; Z1 -= off[3] + D;
      if (X1 - X0 < 10 || Z1 - Z0 < 10) break;
    }
    if (false && tower && X1 - X0 > 12 && Z1 - Z0 > 12) { // برج وسط القطعة: ناطحات كيني محذوفة
      const name = pick(TOWERS), m = models.get(name);
      if (m) {
        const yaw = Math.floor(R() * 4) * Math.PI / 2, sc = Math.min(13 + R() * 3, (Math.min(X1 - X0, Z1 - Z0) - 1) / Math.max(m.w, m.d)), tint = pick(TINTS);
        if (free(name, (X0 + X1) / 2, (Z0 + Z1) / 2, yaw, sc)) put(name, (X0 + X1) / 2, (Z0 + Z1) / 2, yaw, sc, tint);
      }
    }
  }

  const P = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  village_();
  const group = new THREE.Group();
  // roof equipment on the flat roofs: water tanks, AC units, a few dishes (3 instanced meshes)
  const roofs = placements.filter(p => ['commercial', 'quat'].includes(models.get(p.name).pack) && !TOWERS.includes(p.name) && !models.get(p.name).busyRoof && R() < 0.8); // flat roofs only
  const tanks = [], boxes = [], dishes = [];
  for (const p of roofs) {
    const m = models.get(p.name), top = p.y + (m.roofY ?? m.h) * p.s, hw = Math.min(m.w, m.d) * p.s / 2 - 1.4;
    if (hw < 1) continue;
    const at = () => [p.x + (R() - 0.5) * hw * 1.4, p.z + (R() - 0.5) * hw * 1.4];
    if (R() < 0.6) { const [x, z] = at(); tanks.push([x, top, z, 0.75 + R() * 0.25]); }
    for (let i = R() * 3 | 0; i > 0; i--) { const [x, z] = at(); boxes.push([x, top, z, R() * Math.PI]); }
    if (R() < 0.25) { const [x, z] = at(); dishes.push([x, top, z, R() * 6.28]); }
  }
  // Instances are chunked into 240 m cells so that culling works (one bounding sphere for the whole city would
  // draw everything all the time); each model's parts are merged into one geometry, so a cell costs one draw per model.
  const cellOf = (x, z, c) => Math.floor(x / c) + ',' + Math.floor(z / c);
  const byCell = (list, xi, zi, c = 240) => { const m = new Map(); for (const e of list) { const k = cellOf(xi(e), zi(e), c); if (!m.has(k)) m.set(k, []); m.get(k).push(e); } return m; };
  const M4 = new THREE.Matrix4();
  const propMats = {};
  const prop = (geo, col, list, fn) => {
    const mat = propMats[col] || (propMats[col] = new THREE.MeshStandardMaterial({ color: col, roughness: 0.7, metalness: 0.1 }));
    for (const l of byCell(list, e => e[0], e => e[2]).values()) {
      const im = new THREE.InstancedMesh(geo, mat, l.length);
      l.forEach((e, i) => im.setMatrixAt(i, fn(e)));
      im.castShadow = true; im.computeBoundingSphere(); group.add(im);
    }
  };
  const tankGeo = new THREE.CylinderGeometry(0.85, 0.85, 1.5, 14).translate(0, 0.75 + 0.35, 0), legGeo = new THREE.BoxGeometry(1.3, 0.35, 1.3).translate(0, 0.175, 0);
  const boxGeo = new THREE.BoxGeometry(1.5, 0.9, 1.0).translate(0, 0.45, 0), dishGeo = new THREE.SphereGeometry(0.6, 10, 6, 0, Math.PI * 2, 0, 1.2).rotateX(-0.9).translate(0, 0.9, 0);
  prop(tankGeo, 0xe8e8e4, tanks, e => M4.compose(V.set(e[0], e[1], e[2]), Q.identity(), S.set(e[3], 1, e[3])));
  prop(legGeo, 0x555555, tanks, e => M4.compose(V.set(e[0], e[1], e[2]), Q.identity(), S.set(1, 1, 1)));
  prop(boxGeo, 0xbfc3c4, boxes, e => M4.compose(V.set(e[0], e[1], e[2]), Q.setFromAxisAngle(Y, e[3]), S.set(1, 1, 1)));
  prop(dishGeo, 0xf0f0f0, dishes, e => M4.compose(V.set(e[0], e[1], e[2]), Q.setFromAxisAngle(Y, e[3]), S.set(1, 1, 1)));

  // شرفات الأسطح المسنّنة (سمة العمارة العمانية): لوح رفيع بخامة شفافة يتكرر على كل ضلع، أربعة ألواح لكل مبنى فقط (بلا تكلفة تُذكر)
  {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64; const cx2 = cv.getContext('2d');
    cx2.fillStyle = '#fff'; cx2.fillRect(0, 34, 128, 30); // قاعدة الحاجز
    for (let k = 0; k < 2; k++) { const x0 = k * 64 + 12; cx2.beginPath(); cx2.moveTo(x0, 34); cx2.lineTo(x0 + 20, 2); cx2.lineTo(x0 + 40, 34); cx2.closePath(); cx2.fill(); } // شرفتان مثلثتان في كل تكرار
    const tx = new THREE.CanvasTexture(cv); tx.wrapS = THREE.RepeatWrapping; tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 2;
    const mat = new THREE.MeshStandardMaterial({ map: tx, color: 0xf3e8d0, roughness: 0.95, alphaTest: 0.5, side: THREE.DoubleSide });
    mat.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_INSTANCING\n vMapUv.x *= length(instanceMatrix[0].xyz) / 3.4;\n#endif'); };
    mat.customProgramCacheKey = () => 'shurfat';
    const geo = new THREE.PlaneGeometry(1, 1.5).translate(0, 0.75, 0), list = [];
    for (const p of placements) {
      const m = models.get(p.name); if (m.pack !== 'quat' || m.busyRoof) continue;
      const quarter = Math.abs(Math.round(p.yaw / (Math.PI / 2))) % 2 === 1, hw = (quarter ? m.d : m.w) * p.s / 2 - 0.4, hd = (quarter ? m.w : m.d) * p.s / 2 - 0.4, top = p.y + (m.roofY ?? m.h) * p.s - 0.05;
      if (hw < 2 || hd < 2) continue;
      list.push([p.x, top, p.z - hd, 0, 2 * hw], [p.x, top, p.z + hd, 0, 2 * hw], [p.x - hw, top, p.z, Math.PI / 2, 2 * hd], [p.x + hw, top, p.z, Math.PI / 2, 2 * hd]);
    }
    for (const l of byCell(list, e => e[0], e => e[2], 80).values()) {
      const im = new THREE.InstancedMesh(geo, mat, l.length);
      l.forEach((e, i) => im.setMatrixAt(i, M4.compose(V.set(e[0], e[1], e[2]), Q.setFromAxisAngle(Y, e[3]), S.set(e[4], 1, 1))));
      im.computeBoundingSphere(); group.add(im);
    }
  }

  const mats = new Map();
  const merged = new Map();
  for (const [name, model] of models) {
    if (model.pack === 'quat') continue;
    const gs = model.parts.map(pt => { const g = pt.geo.clone().applyMatrix4(pt.m); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); return g.index ? g.toNonIndexed() : g; });
    const g = gs.length === 1 ? gs[0] : mergeGeometries(gs, false);
    if (g) { merged.set(name, g); if (!mats.has(model.pack)) mats.set(model.pack, tintMaterial(model.parts[0].mat)); }
  }
  const byModel = new Map();
  for (const p of placements) { const key = p.name + (p.open ? '|open' : ''); if (!byModel.has(key)) byModel.set(key, []); byModel.get(key).push(p); }
  for (const [key, list] of byModel) {
    const [name, open] = key.split('|'), qm = models.get(name);
    if (qm.pack === 'quat') { // detailed mesh near the camera, the box proxy further out; both share the instance buffers (100 m cells)
      for (const l of byCell(list, e => e.x, e => e.z, 80).values()) {
        const det = new THREE.InstancedMesh(open ? qm.geoUp : qm.geo, open ? qm.matsUp : qm.mats, l.length), prox = new THREE.InstancedMesh(qm.proxy, qm.proxyMat, l.length);
        l.forEach((p, i) => { P.compose(V.set(p.x, p.y, p.z), Q.setFromAxisAngle(Y, p.yaw), S.setScalar(p.s)); det.setMatrixAt(i, P); det.setColorAt(i, p.tint); });
        prox.instanceMatrix = det.instanceMatrix; prox.instanceColor = det.instanceColor;
        det.userData.q = 'det'; prox.userData.q = 'prox'; prox.userData.pair = det; det.castShadow = true; det.receiveShadow = true; prox.receiveShadow = true;
        det.computeBoundingSphere(); prox.computeBoundingSphere(); group.add(det, prox);
      }
      continue;
    }
    const g = merged.get(name); if (!g) continue;
    for (const l of byCell(list, e => e.x, e => e.z).values()) {
      const im = new THREE.InstancedMesh(g, mats.get(models.get(name).pack), l.length);
      l.forEach((p, i) => { P.compose(V.set(p.x, p.y, p.z), Q.setFromAxisAngle(Y, p.yaw), S.setScalar(p.s)); im.setMatrixAt(i, P); im.setColorAt(i, p.tint); });
      im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); group.add(im);
    }
  }  // distance LOD, twice a second: far cells are hidden (the fog has taken them anyway), shadows only close to the camera
  const cells = group.children.filter(m => m.isInstancedMesh);
  // للخلية الواحدة (المفصّل والمبسّط) مركز واحد، وإلا اختفى المبنى أو تراكب الشكلان عند حدّ التبديل
  for (const m of cells) m.userData.sc = m.userData.pair ? m.userData.pair.userData.sc : m.boundingSphere.center.clone();
  const lod = camera => { const cx = camera.position.x, cz = camera.position.z; const NEAR = window.__LN ?? (LOW_DETAIL ? 75 : 180), FAR = window.__LF ?? (LOW_DETAIL ? 520 : 800), SH = LOW_DETAIL ? 100 : 230; /* الوضع الخفيف: التفصيل الثقيل (مئات آلاف الرؤوس للمبنى) قريبًا جدًا فقط */ for (const m of cells) { const c = m.userData.sc, dx = c.x - cx, dz = c.z - cz, d2 = dx * dx + dz * dz, r = m.boundingSphere.radius; const q = m.userData.q; if (q === 'det') { const nr = NEAR + Math.min(r, 30); m.userData.near = d2 < (m.userData.near ? (nr + 15) ** 2 : nr * nr); } m.visible = m.userData.want = d2 < (Math.min(FAR, FOG.far) + r) ** 2 && (q === 'det' ? m.userData.near : q === 'prox' ? !m.userData.pair.userData.near : true); if (q !== 'prox') m.castShadow = d2 < (SH + r) * (SH + r); } };
  // الأزقة: أغراضها وُلّدت عند جدران المباني القديمة، فتبقى عائمة في الساحات بعد الاستبدال (٩٧٪ منها بعيدة عن أي جدار).
  // نعيد تثبيت كل غرض على أقرب جدار فعلي لمبنى جديد داخل نفس القطعة، ونحذف ما لا جدار قربه.
  { const CS = 24, grid = new Map(), big = colliders.filter(c => c.x1 - c.x0 > 3 && c.z1 - c.z0 > 3 && c.y1 - BASE > 3);
    for (const c of big) for (let i = Math.floor((c.x0 - 9) / CS); i <= Math.floor((c.x1 + 9) / CS); i++) for (let j = Math.floor((c.z0 - 9) / CS); j <= Math.floor((c.z1 + 9) / CS); j++) { const k = i + ',' + j; (grid.get(k) || grid.set(k, []).get(k)).push(c); }
    const cell = (x, z) => grid.get(Math.floor(x / CS) + ',' + Math.floor(z / CS)) || [];
    // نخيل وأشجار داخل المباني الجديدة تُحذف، وأطباق وأجهزة السطح تُرفع أو تُخفض إلى سطح المبنى الجديد
    const insideBig = (x, z, m) => cell(x, z).find(c => x > c.x0 - m && x < c.x1 + m && z > c.z0 - m && z < c.z1 + m);
    for (const k of ['palms', 'trees']) if (city.props[k]) city.props[k] = city.props[k].filter(p => !insideBig(p.x, p.z, 0.3));
    for (const k of ['acs', 'tanks', 'dishes', 'antennas']) for (const p of city.props[k] || []) { const c = insideBig(p.x, p.z, 0); if (c && Math.abs(p.y - c.y1) > 1.5) p.y = c.y1; }
    const lotsA = [...lots], lotOf = (x, z) => lotsA.some(L => x > L.x0 + 0.4 && x < L.x1 - 0.4 && z > L.z0 + 0.4 && z < L.z1 - 0.4);
    const hsGrid = new Map(); for (const h of city.houses || []) for (let i = Math.floor(h.x0 / CS); i <= Math.floor(h.x1 / CS); i++) for (let j = Math.floor(h.z0 / CS); j <= Math.floor(h.z1 / CS); j++) { const k = i + ',' + j; (hsGrid.get(k) || hsGrid.set(k, []).get(k)).push(h); }
    const inHouse = (x, z) => (hsGrid.get(Math.floor(x / CS) + ',' + Math.floor(z / CS)) || []).some(h => x > h.x0 - 0.3 && x < h.x1 + 0.3 && z > h.z0 - 0.3 && z < h.z1 + 0.3);
    const OFF = { dumpster: [0.62, 0], wheelie: [0.45, 0.1], pallet: [0.12, 0], pipe: [0.12, 0], stain: [0.3, 1.1], can: [0.25, 1.4], paper: [0.25, 1.4], bag: [0.3, 1.0], box: [0.35, 1.0] };
    const out = [], placed = [], dumpCols = [], DUMP_Y = CITY_H + CURB_H + 1.3;
    for (const it of litterAll) {
      if (LOW_DETAIL && (it.k === 'can' || it.k === 'paper' || it.k === 'stain')) continue;
      let best = null, bd = 9;
      for (const c of cell(it.x, it.z)) {
        const qx = Math.min(Math.max(it.x, c.x0), c.x1), qz = Math.min(Math.max(it.z, c.z0), c.z1);
        if (qx === it.x && qz === it.z) continue; // داخل المبنى
        const dx = it.x - qx, dz = it.z - qz, d = Math.hypot(dx, dz);
        if (d < bd) { bd = d; best = { c, qx, qz, dx, dz }; }
      }
      if (!best) continue;
      const { c, dx, dz } = best, nx = Math.abs(dx) > Math.abs(dz) ? Math.sign(dx) : 0, nz = nx ? 0 : Math.sign(dz || 1);
      if (c.yaw !== undefined && it.k !== 'pipe' && it.k !== 'stain' && Math.sin(c.yaw) * nx + Math.cos(c.yaw) * nz > 0.7) continue; // واجهة المبنى فيها بابه: لا حاويات أمام الأبواب
      const r = Math.abs(Math.sin(it.x * 12.9898 + it.z * 78.233) * 43758.5453) % 1, [o0, o1] = OFF[it.k] || [0.4, 0.6], off = o0 + r * o1;
      const along = nx ? Math.min(Math.max(it.z, c.z0 + 0.4), c.z1 - 0.4) : Math.min(Math.max(it.x, c.x0 + 0.4), c.x1 - 0.4);
      const x = nx ? (nx > 0 ? c.x1 : c.x0) + nx * off : along, z = nx ? along : (nz > 0 ? c.z1 : c.z0) + nz * off;
      if (!lotOf(x, z) || inHouse(x, z)) continue;
      // لا حاوية تسد ممرًا ضيقًا: يجب أن يبقى أمامها فراغ يمرّ منه اللاعب
      if (it.k === 'dumpster' || it.k === 'wheelie' || it.k === 'pallet') {
        const w = it.k === 'dumpster' ? 0.9 : 0.45, need = it.k === 'dumpster' ? 1.8 : 1.4; let f = 99;
        for (const o of cell(x, z)) {
          if (nx) { if (z + w < o.z0 || z - w > o.z1) continue; const d = nx > 0 ? o.x0 - x : x - o.x1; if (d >= -0.01 && d < f) f = d; }
          else { if (x + w < o.x0 || x - w > o.x1) continue; const d = nz > 0 ? o.z0 - z : z - o.z1; if (d >= -0.01 && d < f) f = d; }
        }
        if (f < need) continue;
      }
      if (cell(x, z).some(o => o !== c && x > o.x0 - 0.3 && x < o.x1 + 0.3 && z > o.z0 - 0.3 && z < o.z1 + 0.3)) continue;
      const q = { ...it, x, z };
      if (it.k === 'dumpster') {
        if (placed.some(u => (u.x - x) ** 2 + (u.z - z) ** 2 < 10)) continue; // لا حاويتان متقاربتان
        placed.push(q); q.rot = Math.atan2(nx, nz);
        const hx = nx ? 0.6 : 0.95, hz = nx ? 0.95 : 0.6;
        dumpCols.push({ x0: x - hx, z0: z - hz, x1: x + hx, z1: z + hz, y1: DUMP_Y });
      } else if (it.k === 'wheelie' || it.k === 'pallet') q.rot = Math.atan2(nx, nz) + (it.k === 'wheelie' ? (r - 0.5) * 0.5 : 0);
      else if (it.k === 'pipe') q.h = Math.max(2, Math.min(c.y1 - BASE - 0.3, 24));
      out.push(q);
    }
    // ما بقي حول الحاويات الجديدة من أغراض صغيرة داخل جسمها يُحذف
    city.props.litter = out.filter(p => p.k === 'dumpster' || !dumpCols.some(d => p.x > d.x0 - 0.1 && p.x < d.x1 + 0.1 && p.z > d.z0 - 0.1 && p.z < d.z1 + 0.1));
    city.colliders = city.colliders.filter(c => c.y1 !== DUMP_Y).concat(dumpCols);
  }
  return { group, lod, colliders, count: placements.length, replaced: gone.length };
}
