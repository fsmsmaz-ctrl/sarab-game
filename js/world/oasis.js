// بحيرة «واحة النخيل»: ماء ضحل يمكن الخوض فيه، حوله قصب وحجارة ملساء
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OASIS, oasisRadius } from './worldgen.js';

const rng = s => () => (s = (s * 16807) % 2147483647) / 2147483647;

export function buildOasis(heightAt, level, normalTex) {
  const group = new THREE.Group(); group.name = 'oasis';
  const R = rng(7411);

  // سطح الماء: حافته تحت الرمل فيظهر الشاطئ حيث تقطع الأرض مستوى الماء
  const SEG = 72, pos = [0, 0, 0], uv = [0, 0], idx = [];
  for (let i = 0; i < SEG; i++) {
    const a = i / SEG * Math.PI * 2, r = oasisRadius(a) + 3.5, x = Math.cos(a) * r, z = Math.sin(a) * r;
    pos.push(x, 0, z); uv.push(x / 7, z / 7);
    idx.push(0, 1 + (i + 1) % SEG, 1 + i);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  const normal = normalTex.clone(); normal.wrapS = normal.wrapT = THREE.RepeatWrapping; normal.needsUpdate = true;
  const water = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x1f6f66, roughness: 0.07, metalness: 0, transparent: true, opacity: 0.78, normalMap: normal, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.3, depthWrite: false }));
  water.material.defines.KEEP_SPEC = ''; // لمعان الماء يبقى في الوضع الخفيف
  water.position.set(OASIS.x, level, OASIS.z); water.renderOrder = 2;
  group.add(water);

  // قصب: حزم أنصال رفيعة على الحافة
  const blades = [];
  for (let k = 0; k < 9; k++) {
    const g = new THREE.ConeGeometry(0.028, 0.8 + R() * 0.7, 3, 1, true);
    g.translate(0, g.parameters.height / 2, 0);
    g.rotateZ((R() - 0.5) * 0.45); g.rotateX((R() - 0.5) * 0.45);
    g.translate((R() - 0.5) * 0.45, 0, (R() - 0.5) * 0.45);
    blades.push(g);
  }
  const reeds = new THREE.InstancedMesh(mergeGeometries(blades), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide }), 150);
  const stones = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshStandardMaterial({ color: 0x8d7f6c, roughness: 0.95, flatShading: true }), 26);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), e = new THREE.Euler(), col = new THREE.Color();
  // يبقى مدخل مكشوف من الغرب حيث يصل اللاعب
  const angle = () => { let a; do a = R() * Math.PI * 2; while (Math.abs(a - Math.PI) < 0.45); return a; };
  let n = 0;
  while (n < reeds.count) {
    const a = angle();
    for (let k = 0; k < 6 && n < reeds.count; k++, n++) {
      const aa = a + (R() - 0.5) * 0.17, r = oasisRadius(aa) - 1.6 + R() * 2.6, x = OASIS.x + Math.cos(aa) * r, z = OASIS.z + Math.sin(aa) * r, k2 = 0.7 + R() * 0.6;
      m.compose(p.set(x, heightAt(x, z) - 0.05, z), q.setFromEuler(e.set(0, R() * 6.28, 0)), s.set(k2, k2, k2));
      reeds.setMatrixAt(n, m); reeds.setColorAt(n, col.setHSL(0.22 + R() * 0.06, 0.45, 0.2 + R() * 0.12));
    }
  }
  for (let i = 0; i < stones.count; i++) {
    const a = angle(), r = oasisRadius(a) + 0.2 + R() * 2, x = OASIS.x + Math.cos(a) * r, z = OASIS.z + Math.sin(a) * r, k = 0.35 + R() * 0.55;
    m.compose(p.set(x, heightAt(x, z) + 0.02, z), q.setFromEuler(e.set(R() * 0.5, R() * 6.28, R() * 0.5)), s.set(k * (0.9 + R() * 0.6), k * 0.45, k));
    stones.setMatrixAt(i, m);
  }
  reeds.computeBoundingSphere(); stones.computeBoundingSphere();
  stones.castShadow = stones.receiveShadow = true;
  group.add(reeds, stones);
  const wm = water.material, day = wm.color.clone();
  group.userData.update = (dt, night = 0) => {
    normal.offset.x += dt * 0.018; normal.offset.y += dt * 0.011;
    // ليلًا يعتم الماء ويخف انعكاس السماء فلا يبدو مضيئًا
    wm.color.copy(day).multiplyScalar(1 - 0.85 * night); wm.envMapIntensity = 1.3 * (1 - 0.9 * night); wm.roughness = 0.07 + 0.25 * night;
  };
  return group;
}
