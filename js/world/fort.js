// قلعة عمانية الطراز: سور مربّع بأبراج دائرية في الزوايا وبرج مركزي كبير وشرفات مسنّنة، من الطين الرملي.
// تُبنى في وسط بلوك فارغ من المدينة. ترجع المجموعة المرسومة مع مصادم الصناديق والدوائر.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createUrbanMaterial } from './roads.js';
import { CITY_H, CURB_H } from './worldgen.js';
import { LOW_DETAIL } from '../controls.js';

export function buildFort(cx, cz, urban, URBAN) {
  const y0 = CITY_H + CURB_H, group = new THREE.Group(), boxes = [], circles = [];
  const clay = createUrbanMaterial(urban, URBAN.plaster, URBAN.plaster, 3.0, [1.12, 0.92, 0.72]); // طين رملي
  const roof = createUrbanMaterial(urban, URBAN.plaster, URBAN.plaster, 3.0, [0.95, 0.78, 0.6]);
  const geos = [], roofGeos = [];
  const S = 74, H = 9.5, T = 2.6, GATE = 7;          // مقاس السور وارتفاعه وسمكه وعرض البوابة
  const hs = S / 2;
  const noUv = g => { g.deleteAttribute('uv'); return g; };
  const box = (x0, z0, x1, z1, h, base = 0) => {
    geos.push(noUv(new THREE.BoxGeometry(x1 - x0, h, z1 - z0).translate((x0 + x1) / 2, y0 + base + h / 2, (z0 + z1) / 2)));
    boxes.push({ x0, z0, x1, z1, y1: y0 + base + h });
  };
  // ---- السور: أربعة أضلاع، والبوابة في الضلع الجنوبي (z موجب)
  box(cx - hs, cz - hs, cx + hs, cz - hs + T, H);                  // شمال
  box(cx - hs, cz - hs, cx - hs + T, cz + hs, H);                  // غرب
  box(cx + hs - T, cz - hs, cx + hs, cz + hs, H);                  // شرق
  box(cx - hs, cz + hs - T, cx - GATE / 2, cz + hs, H);            // جنوب يسار البوابة
  box(cx + GATE / 2, cz + hs - T, cx + hs, cz + hs, H);            // جنوب يمين البوابة
  geos.push(noUv(new THREE.BoxGeometry(GATE + 1.6, 2.4, T).translate(cx, y0 + H - 1.2 + 0.0, cz + hs - T / 2))); // عتب البوابة
  // ---- الشرفات المسنّنة على السور
  const step = LOW_DETAIL ? 3.6 : 2.5, mer = [];
  const merlon = (x, z, rot) => { const g = new THREE.BoxGeometry(1.2, 1.5, 0.9).rotateY(rot).translate(x, y0 + H + 0.75, z); mer.push(noUv(g)); };
  for (let a = -hs + 1.4; a <= hs - 1.4; a += step) {
    merlon(cx + a, cz - hs + T / 2, 0);
    if (Math.abs(a) > GATE / 2 + 1.2) merlon(cx + a, cz + hs - T / 2, 0);
    merlon(cx - hs + T / 2, cz + a, Math.PI / 2); merlon(cx + hs - T / 2, cz + a, Math.PI / 2);
  }
  // ---- برج دائري بإكليل مسنّن: جسم أسطواني مدرّج قليلًا + حلقة شرفات + سقف
  const tower = (x, z, r, h, rTop, merlons) => {
    geos.push(noUv(new THREE.CylinderGeometry(rTop, r, h, 28, 1).translate(x, y0 + h / 2, z)));
    geos.push(noUv(new THREE.CylinderGeometry(rTop + 0.7, rTop + 0.7, 0.9, 28).translate(x, y0 + h + 0.45, z))); // الإفريز العلوي
    roofGeos.push(noUv(new THREE.CylinderGeometry(rTop - 0.4, rTop - 0.4, 0.3, 28).translate(x, y0 + h + 0.9, z)));
    for (let k = 0; k < merlons; k++) { const a = k / merlons * Math.PI * 2; const g = new THREE.BoxGeometry(1.25, 1.6, 1.0).rotateY(-a).translate(x + Math.cos(a) * (rTop + 0.15), y0 + h + 0.9 + 0.8, z + Math.sin(a) * (rTop + 0.15)); mer.push(noUv(g)); }
    circles.push({ x, z, r: r + 0.2, y1: y0 + h + 1 });
  };
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) tower(cx + sx * hs, cz + sz * hs, 6.2, 17, 5.4, 18);
  tower(cx - 6, cz - 8, 12, 25, 10.2, LOW_DETAIL ? 20 : 30);        // البرج المركزي الكبير
  // ---- علم سلطنة عُمان على البرج المركزي: أبيض فأحمر فأخضر وشريط أحمر عند الصاري
  {
    const cv = document.createElement('canvas'); cv.width = 192; cv.height = 96; const c2 = cv.getContext('2d');
    c2.fillStyle = '#fff'; c2.fillRect(0, 0, 192, 32); c2.fillStyle = '#db161b'; c2.fillRect(0, 32, 192, 32); c2.fillStyle = '#008000'; c2.fillRect(0, 64, 192, 32);
    c2.fillStyle = '#db161b'; c2.fillRect(0, 0, 64, 96); c2.fillStyle = '#fff'; c2.beginPath(); c2.arc(32, 22, 9, 0, 7); c2.fill(); // شعار مبسّط
    const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
    const topY = y0 + 25 + 1.2, px = cx - 6, pz = cz - 8;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 12, 8).translate(px, topY + 6, pz), new THREE.MeshStandardMaterial({ color: 0xd8d2c0 }));
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(6, 3).translate(3.1, 0, 0), new THREE.MeshBasicMaterial({ map: tx, side: THREE.DoubleSide }));
    flag.position.set(px, topY + 10, pz); flag.userData.flag = true; group.add(pole, flag);
    group.userData.flag = flag;
  }
  // ---- مدخل البوابة: قنطرة مدببة خشبية داكنة على واجهة البرج المركزي ليست مطلوبة؛ نضع بابًا خشبيًا مزدوجًا عند البوابة
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x4a2f1b, roughness: 0.8 });
  const door = new THREE.Mesh(noUv(new THREE.BoxGeometry(GATE - 0.4, 6.2, 0.35).translate(cx, y0 + 3.1, cz + hs - T - 0.1)), doorMat);
  door.castShadow = door.receiveShadow = true; group.add(door);
  // ---- مقصورة صغيرة وسلّم أمام البرج المركزي، وبئر في الساحة
  box(cx + 8, cz - hs + T + 2, cx + 20, cz - hs + T + 9, 4.2);
  geos.push(noUv(new THREE.CylinderGeometry(1.6, 1.8, 1.0, 16).translate(cx + 14, y0 + 0.5, cz + 14)));
  circles.push({ x: cx + 14, z: cz + 14, r: 1.8, y1: y0 + 1 });
  const m1 = new THREE.Mesh(mergeGeometries(geos), clay), m2 = new THREE.Mesh(mergeGeometries(mer), clay), m3 = new THREE.Mesh(mergeGeometries(roofGeos), roof);
  for (const m of [m1, m2, m3]) { m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m); }
  group.userData.center = { x: cx, z: cz, r: S * 0.75 };
  return { group, boxes, circles };
}
