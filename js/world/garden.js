// حديقة وسط المدينة (مكان مربّعي المحلات): مروج وممرات ونافورة وأحواض زهور وسياج قصير وعرائش وأعمدة إنارة.
// مواضع الأشجار والنخيل والمقاعد في citygen.js، وترسمها منظومة النبات مع بقية المدينة.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY_H, CURB_H } from './worldgen.js';
import { NIGHT } from './nightwin.js';

const BASE = CITY_H + CURB_H;
export const WALK = 4, PATH = 3.5, PLAZA = 15;   // ممشى المحيط، نصف عرض الممرين، نصف قطر الساحة

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// خصلة عشب من أطلس Poly Haven (grass_bermuda_01): لوحان متقاطعان يُضاءان كالأرض من الوجهين
const TUFTS = [[50, 428, 192, 556], [285, 412, 472, 552], [550, 368, 736, 562], [698, 112, 972, 240]];
function tuftGeometry([x0, y0, x1, y1]) {
  const w = 0.44, h = Math.min(0.33, w * (y1 - y0) / (x1 - x0)), planes = [0, Math.PI / 2].map(yaw => {
    const q = new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0).rotateY(yaw), uv = q.attributes.uv, n = q.attributes.normal;
    for (let i = 0; i < uv.count; i++) { uv.setXY(i, (x0 + uv.getX(i) * (x1 - x0)) / 1024, 1 - (y1 - uv.getY(i) * (y1 - y0)) / 1024); n.setXYZ(i, 0, 1, 0); }
    return q;
  });
  return mergeGeometries(planes);
}

export function buildGardens(city, small = false) {
  const group = new THREE.Group(); group.name = 'gardens';
  const out = { group, colliders: [] };
  const list = city.blocks.filter(b => b.garden).map(b => b.garden);
  if (!list.length) return out;

  const loader = new THREE.TextureLoader(), dir = small ? 'assets/textures/m/' : 'assets/textures/';
  const tex = (name, srgb = true) => { const t = loader.load(dir + name + '.jpg'); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const std = o => new THREE.MeshStandardMaterial(o);
  const lawnMat = std({ map: tex('lawn'), roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  // رقع أفتح وأغمق على امتداد المرج حتى لا يبدو لونًا واحدًا
  lawnMat.onBeforeCompile = sh => {
    sh.vertexShader = 'varying vec2 lwP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nlwP = position.xz;');
    sh.fragmentShader = 'varying vec2 lwP;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
{
  float a = sin(lwP.x * 0.17 + 2.0 * sin(lwP.y * 0.09)) * sin(lwP.y * 0.14 + 2.0 * sin(lwP.x * 0.07));
  float b = sin(lwP.x * 0.61 + sin(lwP.y * 0.43)) * sin(lwP.y * 0.53 + sin(lwP.x * 0.37));
  diffuseColor.rgb *= 1.0 + 0.16 * a + 0.08 * b;
  diffuseColor.r *= 1.0 + 0.12 * max(-a, 0.0);
}`);
  };
  lawnMat.customProgramCacheKey = () => 'lawn';
  const pathMat = std({ map: tex('white_sandstone_bricks_diff'), normalMap: tex('white_sandstone_bricks_nor', false), roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const stoneMat = std({ map: tex('white_sandstone_bricks_diff'), color: 0xe4dccb, roughness: 0.8 });
  const woodMat = std({ map: tex('weathered_planks_diff'), color: 0xc9a074, roughness: 0.75 });
  const hedgeMat = std({ map: lawnMat.map, color: 0x9cc58a, roughness: 1 });
  const tuftMap = loader.load('assets/textures/grass_tufts.png'); tuftMap.colorSpace = THREE.SRGBColorSpace; tuftMap.anisotropy = 4;
  const tuftMat = std({ map: tuftMap, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1 });
  // تتقلص الخصل حتى تختفي بعيدًا: لا ظهور مفاجئ ولا رفرفة أنصال دقيقة
  tuftMat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
transformed *= 1.0 - smoothstep(28.0, 48.0, distance(cameraPosition.xz, (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz));`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;');
  };
  tuftMat.customProgramCacheKey = () => 'tuft';
  const soilMat = std({ color: 0x4a3524, roughness: 1 });
  const waterNor = loader.load('assets/textures/waternormals.jpg'); waterNor.wrapS = waterNor.wrapT = THREE.RepeatWrapping; waterNor.anisotropy = 8; waterNor.repeat.set(3, 3); // لا نسخة مصغّرة لها
  const waterMat = std({ color: 0x2f7f98, roughness: 0.08, metalness: 0.35, normalMap: waterNor, transparent: true, opacity: 0.9 });
  const iron = std({ color: 0x23282c, roughness: 0.55, metalness: 0.6 });
  const bulb = std({ color: 0xfff1cf, roughness: 0.4, emissive: 0xffc879, emissiveIntensity: 0 });
  bulb.onBeforeRender = () => { bulb.emissiveIntensity = 0.05 + NIGHT.value * 2.2; };
  const flowerMat = std({ roughness: 0.7 });

  // تكرار الخامة بحسب القياس الحقيقي لا بحسب حجم القطعة
  const worldUV = (g, s) => {
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
      uv.setXY(i, (ax > 0.5 ? p.getZ(i) : p.getX(i)) / s, (ay > 0.5 ? p.getZ(i) : p.getY(i)) / s);
    }
    return g;
  };
  const flat = (x0, z0, x1, z1, y, s) => worldUV(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2), s);
  const box = (x0, y0, z0, x1, y1, z1, s = 2) => worldUV(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), s);
  const solid = (x0, z0, x1, z1, h) => out.colliders.push({ x0, z0, x1, z1, y1: BASE + h });

  for (const g of list) {
    const parts = new Map(), add = (mat, geo) => { if (!parts.has(mat)) parts.set(mat, []); parts.get(mat).push(geo); };
    const R = rng(Math.abs(Math.round(g.x0 * 31 + g.z0 * 17)) + 1);
    const cx = (g.x0 + g.x1) / 2, cz = (g.z0 + g.z1) / 2;
    const X0 = g.x0 + WALK, X1 = g.x1 - WALK, Z0 = g.z0 + WALK, Z1 = g.z1 - WALK;

    // المروج الأربعة: كل ربع مستطيل تُقصّ منه زاوية الساحة المستديرة
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const ex = sx < 0 ? cx - X0 : X1 - cx, ez = sz < 0 ? cz - Z0 : Z1 - cz;
      const shape = new THREE.Shape(), a0 = Math.asin(PATH / PLAZA);
      shape.moveTo(PATH, ez); shape.lineTo(ex, ez); shape.lineTo(ex, PATH); shape.lineTo(PLAZA * Math.cos(a0), PATH);
      shape.absarc(0, 0, PLAZA, a0, Math.PI / 2 - a0, false); shape.closePath();
      const q = new THREE.ShapeGeometry(shape, 24), p = q.attributes.position;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, cx + sx * p.getX(i), BASE + 0.035, cz + sz * p.getY(i));
      // عكس محور واحد يقلب اتجاه المثلثات
      const idx = q.index.array, up = sx * sz < 0;
      if (!up) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
      q.computeVertexNormals(); worldUV(q, 3); add(lawnMat, q);

      {
        const count = small ? 900 : 2600, grass = new THREE.InstancedMesh(tuftGeometry(TUFTS[(sx + 1) + (sz + 1) / 2]), tuftMat, count);
        const m = new THREE.Matrix4(), rot = new THREE.Quaternion(), at = new THREE.Vector3(), size = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
        const shelter = sx === sz; // العريشتان في الربعين المتقابلين
        let i = 0;
        for (let tries = 0; tries < count * 3 && i < count; tries++) {
          const dx = PATH + 0.5 + R() * (ex - PATH - 1.3), dz = PATH + 0.5 + R() * (ez - PATH - 1.3);
          if (Math.hypot(dx, dz) < PLAZA + 2.4 || (shelter && Math.abs(dx - PLAZA - 13) < 4.8 && Math.abs(dz - PLAZA - 11) < 3.8)) continue;
          const k = 0.75 + R() * 0.6;
          m.compose(at.set(cx + sx * dx, BASE + 0.03, cz + sz * dz), rot.setFromAxisAngle(Y, R() * 6.28), size.set(k, k * (0.8 + R() * 0.45), k));
          grass.setMatrixAt(i, m); grass.setColorAt(i, col.setRGB(1.15 + R() * 0.45, 1.25 + R() * 0.45, 1.05 + R() * 0.3)); i++;
        }
        grass.count = i; grass.receiveShadow = true; grass.computeBoundingSphere(); group.add(grass);
      }

      // سياج قصير على الحافتين الخارجيتين مع فتحة دخول في وسط كل ضلع
      const hx0 = cx + sx * (PATH + 0.3), hx1 = cx + sx * (ex - 0.1), hz = cz + sz * (ez - 0.1);
      const vz0 = cz + sz * (PATH + 0.3), vz1 = cz + sz * (ez - 1.1), vx = cx + sx * (ex - 0.1);
      const hedge = (ax, az, bx, bz) => { const x0 = Math.min(ax, bx) - 0.35, x1 = Math.max(ax, bx) + 0.35, z0 = Math.min(az, bz) - 0.35, z1 = Math.max(az, bz) + 0.35; add(hedgeMat, box(x0, BASE, z0, x1, BASE + 0.7, z1, 1.2)); solid(x0, z0, x1, z1, 0.7); };
      const midx = (hx0 + hx1) / 2, midz = (vz0 + vz1) / 2;
      hedge(hx0, hz, midx - sx * 2.2, hz); hedge(midx + sx * 2.2, hz, hx1, hz);
      hedge(vx, vz0, vx, midz - sz * 2.2); hedge(vx, midz + sz * 2.2, vx, vz1);

      // حوض زهور مقوّس يحيط بالساحة
      const hue = [0.98, 0.13, 0.78, 0.04][(sx + 1) + (sz + 1) / 2];
      const n = small ? 90 : 220;
      const petals = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.11, 0), flowerMat, n), m = new THREE.Matrix4(), col = new THREE.Color();
      for (let k = 0; k < n; k++) {
        const a = a0 + 0.05 + R() * (Math.PI / 2 - 2 * a0 - 0.1), r = PLAZA + 0.35 + R() * 1.5;
        m.makeTranslation(cx + sx * Math.cos(a) * r, BASE + 0.13 + R() * 0.14, cz + sz * Math.sin(a) * r);
        petals.setMatrixAt(k, m); petals.setColorAt(k, col.setHSL(R() < 0.18 ? 0.3 : hue, 0.75, 0.42 + R() * 0.2));
      }
      petals.computeBoundingSphere(); group.add(petals);
      const bed = new THREE.RingGeometry(PLAZA + 0.1, PLAZA + 2.1, 20, 1, a0 + 0.02, Math.PI / 2 - 2 * a0 - 0.04).rotateX(-Math.PI / 2);
      const bp = bed.attributes.position;
      for (let i = 0; i < bp.count; i++) bp.setXYZ(i, cx + sx * bp.getX(i), BASE + 0.05, cz + sz * -bp.getZ(i));
      if (sx * sz < 0) { const bi = bed.index.array; for (let i = 0; i < bi.length; i += 3) { const t = bi[i + 1]; bi[i + 1] = bi[i + 2]; bi[i + 2] = t; } }
      bed.computeVertexNormals(); add(soilMat, bed);
    }

    // الممشى المحيط والممران المتقاطعان والساحة
    add(pathMat, flat(g.x0, g.z0, g.x1, Z0, BASE + 0.025, 2.4)); add(pathMat, flat(g.x0, Z1, g.x1, g.z1, BASE + 0.025, 2.4));
    add(pathMat, flat(g.x0, Z0, X0, Z1, BASE + 0.025, 2.4)); add(pathMat, flat(X1, Z0, g.x1, Z1, BASE + 0.025, 2.4));
    add(pathMat, flat(cx - PATH, Z0, cx + PATH, cz - PLAZA, BASE + 0.025, 2.4)); add(pathMat, flat(cx - PATH, cz + PLAZA, cx + PATH, Z1, BASE + 0.025, 2.4));
    add(pathMat, flat(X0, cz - PATH, cx - PLAZA, cz + PATH, BASE + 0.025, 2.4)); add(pathMat, flat(cx + PLAZA, cz - PATH, X1, cz + PATH, BASE + 0.025, 2.4));
    add(pathMat, worldUV(new THREE.CircleGeometry(PLAZA + 0.1, 64).rotateX(-Math.PI / 2).translate(cx, BASE + 0.03, cz), 2.4));

    // النافورة
    const ring = (r0, r1, y0, y1) => new THREE.LatheGeometry([new THREE.Vector2(r0, y0), new THREE.Vector2(r1, y0), new THREE.Vector2(r1, y1), new THREE.Vector2(r0, y1), new THREE.Vector2(r0, y0)], 48).translate(cx, BASE, cz);
    add(stoneMat, ring(5, 5.6, 0, 0.65));
    add(waterMat, new THREE.CircleGeometry(5.05, 48).rotateX(-Math.PI / 2).translate(cx, BASE + 0.48, cz));
    add(stoneMat, new THREE.CylinderGeometry(0.55, 0.8, 1.9, 20).translate(cx, BASE + 0.95, cz));
    add(stoneMat, new THREE.CylinderGeometry(1.9, 0.6, 0.45, 28).translate(cx, BASE + 2.05, cz));
    add(waterMat, new THREE.CircleGeometry(1.75, 32).rotateX(-Math.PI / 2).translate(cx, BASE + 2.29, cz));
    add(stoneMat, new THREE.CylinderGeometry(0.18, 0.3, 0.9, 12).translate(cx, BASE + 2.7, cz));
    add(stoneMat, new THREE.SphereGeometry(0.32, 16, 12).translate(cx, BASE + 3.35, cz));
    solid(cx - 4.6, cz - 4.6, cx + 4.6, cz + 4.6, 0.65);

    // عريشتان خشبيتان في ربعين متقابلين
    for (const s of [-1, 1]) {
      const px = cx + s * (PLAZA + 13), pz = cz + s * (PLAZA + 11);
      if (px + 5 > X1 || px - 5 < X0 || pz + 4 > Z1 || pz - 4 < Z0) continue;
      add(pathMat, flat(px - 4.5, pz - 3.5, px + 4.5, pz + 3.5, BASE + 0.05, 2.4));
      for (const dx of [-4, 0, 4]) for (const dz of [-3, 3]) { add(woodMat, box(px + dx - 0.14, BASE, pz + dz - 0.14, px + dx + 0.14, BASE + 3, pz + dz + 0.14, 1)); solid(px + dx - 0.14, pz + dz - 0.14, px + dx + 0.14, pz + dz + 0.14, 3); }
      for (const dz of [-3, 3]) add(woodMat, box(px - 4.6, BASE + 3, pz + dz - 0.12, px + 4.6, BASE + 3.22, pz + dz + 0.12, 1));
      for (let dx = -4.2; dx <= 4.21; dx += 0.7) add(woodMat, box(px + dx - 0.07, BASE + 3.22, pz - 3.6, px + dx + 0.07, BASE + 3.36, pz + 3.6, 1));
    }

    // أعمدة إنارة الممرات
    const posts = [];
    for (let d = PLAZA + 5; d < Math.max(X1 - cx, Z1 - cz) - 3; d += 14) for (const s of [-1, 1]) {
      if (d < X1 - cx - 3) posts.push([cx + s * d, cz + PATH + 0.6]);
      if (d < Z1 - cz - 3) posts.push([cx - PATH - 0.6, cz + s * d]);
    }
    for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * Math.PI * 2; posts.push([cx + Math.cos(a) * (PLAZA - 1), cz + Math.sin(a) * (PLAZA - 1)]); }
    for (const [x, z] of posts) {
      add(iron, new THREE.CylinderGeometry(0.06, 0.1, 3, 8).translate(x, BASE + 1.5, z));
      add(iron, new THREE.ConeGeometry(0.28, 0.18, 10).translate(x, BASE + 3.38, z));
      add(bulb, new THREE.SphereGeometry(0.16, 10, 8).translate(x, BASE + 3.14, z));
      solid(x - 0.1, z - 0.1, x + 0.1, z + 0.1, 3);
    }

    for (const [mat, geos] of parts) {
      const mixed = geos.some(q => !q.index) && geos.some(q => q.index);
      const mesh = new THREE.Mesh(mergeGeometries(mixed ? geos.map(q => (q.index ? q.toNonIndexed() : q)) : geos), mat);
      mesh.receiveShadow = true; mesh.castShadow = mat !== lawnMat && mat !== pathMat && mat !== waterMat && mat !== soilMat;
      group.add(mesh);
    }
  }
  group.updateMatrixWorld(true);
  return out;
}
