// أثاث مصوّر من الواقع (موقع Poly Haven، رخصة CC0) للبيوت والمحلات. يُحمَّل في الخلفية،
// ويُرسم كل صنف دفعة واحدة مهما تكرر، وإلى أن يكتمل التحميل يبقى الأثاث المبسّط مكانه.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MODEL_URLS } from '../modelurls.js';

// الارتفاع المطلوب بالمتر، ودوران إضافي ليصير وجه القطعة نحو +z
const SPEC = {
  Sofa_01: [0.85], sofa_02: [0.75], ArmChair_01: [1.0], CoffeeTable_01: [0.46], round_wooden_table_01: [0.76],
  dining_table: [0.78], painted_wooden_chair_01: [0.95], wooden_stool_01: [0.5], GothicBed_01: [1.3],
  painted_wooden_cabinet: [1.15], wooden_bookshelf_worn: [2.05], wooden_display_shelves_01: [1.55, Math.PI / 2],
  steel_frame_shelves_01: [2.0], BarberShopChair_01: [1.35], SchoolDesk_01: [0.8],
};
const CAPACITY = 220;

export async function loadFurniture(group) {
  const loader = new GLTFLoader(), out = new Map();
  await Promise.all(Object.entries(SPEC).map(async ([id, [height, turn = 0]]) => {
    try {
      const g = await loader.loadAsync(MODEL_URLS['furn:' + id] || `assets/models/furniture/${id}.glb`);
      g.scene.updateMatrixWorld(true);
      const parts = [], all = new THREE.Box3();
      g.scene.traverse(o => {
        if (!o.isMesh) return;
        const geo = o.geometry.clone().applyMatrix4(o.matrixWorld); geo.computeBoundingBox(); all.union(geo.boundingBox);
        parts.push({ geo, mat: o.material });
      });
      const size = all.getSize(new THREE.Vector3()), mid = all.getCenter(new THREE.Vector3()), k = height / size.y;
      const meshes = parts.map(({ geo, mat }) => {
        geo.translate(-mid.x, -all.min.y, -mid.z).scale(k, k, k).rotateY(turn);
        if (mat.map) { mat.map.anisotropy = 8; mat.emissiveMap = mat.map; mat.emissive.setScalar(0.24); } // إنارة داخلية كبقية الغرفة
        const m = new THREE.InstancedMesh(geo, mat, CAPACITY);
        m.count = 0; m.frustumCulled = false; m.receiveShadow = true; group.add(m); m.updateMatrixWorld(true);
        return m;
      });
      const side = Math.abs(Math.sin(turn)) > 0.5;
      out.set(id, { meshes, w: (side ? size.z : size.x) * k, h: height, d: (side ? size.x : size.z) * k });
    } catch (e) { console.warn('furniture', id, e); }
  }));
  return out;
}

// items: [{ id, m }] لكل القطع القريبة
export function placeFurniture(furn, items) {
  const n = new Map();
  for (const { id, m } of items) {
    const i = n.get(id) || 0; if (i >= CAPACITY) continue;
    for (const mesh of furn.get(id).meshes) mesh.setMatrixAt(i, m);
    n.set(id, i + 1);
  }
  for (const [id, f] of furn) for (const mesh of f.meshes) { mesh.count = n.get(id) || 0; mesh.instanceMatrix.needsUpdate = true; }
}
