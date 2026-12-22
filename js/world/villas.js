// فيلات عمانية الطراز فوق البيوت السكنية القابلة للدخول: طابق علوي بنوافذ مقوّسة، شرفات مسننة على السطح،
// مدخل بأعمدة وعتبة، وبرج زاوية في نصف الفيلات. كل شيء نسخ متكررة من مجسّمات صغيرة (بلا نماذج ولا خامات خارجية).
import * as THREE from 'three';
import { LOW_DETAIL } from '../controls.js';

const UH = 3.3;                                      // ارتفاع الطابق العلوي
const WALLS = [[0.97, 0.94, 0.86], [0.93, 0.86, 0.72], [0.96, 0.96, 0.93], [0.89, 0.79, 0.63], [0.94, 0.89, 0.78]]; // ألوان الجدران: أبيض وكريمي ورملي
export const OMANI_WALLS = WALLS;

function wallTexture() {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; const g = cv.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#e6dcc6'; g.fillRect(0, 0, 128, 7); g.fillRect(0, 121, 128, 7);       // أحزمة علوية وسفلية
  g.fillStyle = '#cdbf9e'; g.fillRect(0, 7, 128, 2);
  // نافذة مقوّسة بإطار خشبي وعتبة
  g.beginPath(); g.moveTo(40, 100); g.lineTo(40, 52); g.arc(64, 52, 24, Math.PI, 0); g.lineTo(88, 100); g.closePath();
  g.fillStyle = '#1b2630'; g.fill(); g.lineWidth = 5; g.strokeStyle = '#6b4a2b'; g.stroke();
  g.fillStyle = '#6b4a2b'; g.fillRect(63, 30, 2, 70);                                    // قائم النافذة
  g.fillStyle = '#cfc3a8'; g.fillRect(34, 100, 60, 6);                                   // عتبة
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

function crownTexture() {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64; const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 34, 128, 30);
  for (let k = 0; k < 2; k++) { const x0 = k * 64 + 12; g.beginPath(); g.moveTo(x0, 34); g.lineTo(x0 + 20, 2); g.lineTo(x0 + 40, 34); g.closePath(); g.fill(); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 2; return t;
}

export function buildVillas(list) {
  const group = new THREE.Group(); group.name = 'villas';
  const out = { group, lod: () => {} };
  if (!list.length) return out;
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.9 });
  wallMat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_INSTANCING
 float vsx = length(instanceMatrix[0].xyz), vsy = length(instanceMatrix[1].xyz), vsz = length(instanceMatrix[2].xyz);
 if (abs(normal.y) > 0.5) vMapUv = vec2(0.03, 0.97);
 else vMapUv = vec2(vMapUv.x * (abs(normal.x) > 0.5 ? vsz : vsx) / 4.0, vMapUv.y * vsy / ${UH.toFixed(1)});
#endif`);
  };
  wallMat.customProgramCacheKey = () => 'villaWall';
  const crownMat = new THREE.MeshStandardMaterial({ map: crownTexture(), color: 0xf3e8d0, roughness: 0.95, alphaTest: 0.5, side: THREE.DoubleSide });
  crownMat.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_INSTANCING\n vMapUv.x *= length(instanceMatrix[0].xyz) / 3.4;\n#endif'); };
  crownMat.customProgramCacheKey = () => 'villaCrown';
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf1e6cc, roughness: 0.9 });
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), plane = new THREE.PlaneGeometry(1, 1.4).translate(0, 0.7, 0);

  const Y = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  const cells = new Map();
  const cell = h => { const k = Math.floor((h.x0 + h.x1) / 160) + ',' + Math.floor((h.z0 + h.z1) / 160); if (!cells.has(k)) cells.set(k, { blocks: [], crowns: [], trims: [] }); return cells.get(k); };
  for (const h of list) {
    const alongX = h.nx !== 0, W = alongX ? h.z1 - h.z0 : h.x1 - h.x0, D = alongX ? h.x1 - h.x0 : h.z1 - h.z0;
    if (W < 6 || D < 6) continue;
    const CH = h.ch ?? 3.2, cx = (h.x0 + h.x1) / 2, cz = (h.z0 + h.z1) / 2, yaw = Math.atan2(-h.nx, -h.nz), qy = new THREE.Quaternion().setFromAxisAngle(Y, yaw);
    const rnd = Math.abs(Math.sin((h.x0 * 12.9898 + h.z0 * 78.233) * 0.37) * 43758.5453) % 1;
    const wall = WALLS[Math.floor(rnd * WALLS.length)], c = cell(h), y0 = h.base + CH + 0.2;
    const world = (lx, lz) => P.set(lx, 0, lz).applyQuaternion(qy).clone().add(new THREE.Vector3(cx, 0, cz));
    const put = (arr, lx, y, lz, sx, sy, sz, rotY, col) => { const p = world(lx, lz); arr.push({ m: M.clone().compose(P.set(p.x, y, p.z), Q.setFromAxisAngle(Y, yaw + rotY), S.set(sx, sy, sz)), col }); };
    // الطابق العلوي بنوافذه المقوّسة
    put(c.blocks, 0, y0, 0, W + 0.12, UH, D + 0.12, 0, wall);
    // شرفات السطح: أربعة ألواح
    const top = y0 + UH - 0.02, hw = W / 2 - 0.1, hd = D / 2 - 0.1;
    put(c.crowns, 0, top, -hd, 2 * hw, 1, 1, 0); put(c.crowns, 0, top, hd, 2 * hw, 1, 1, 0); put(c.crowns, -hw, top, 0, 2 * hd, 1, 1, Math.PI / 2); put(c.crowns, hw, top, 0, 2 * hd, 1, 1, Math.PI / 2);
    // مدخل: عمودان وعتبة وتاج صغير
    const front = D / 2 + 0.4;
    put(c.trims, -1.6, h.base, front, 0.55, 3.3, 0.8, 0, null); put(c.trims, 1.6, h.base, front, 0.55, 3.3, 0.8, 0, null);
    put(c.trims, 0, h.base + 3.3, front, 3.75, 0.5, 0.8, 0, null); put(c.trims, 0, h.base + 3.8, front, 2.4, 0.28, 0.7, 0, null);
    // برج زاوية في بعض الفيلات: طابقان فوق السقف وتاج
    if (rnd > 0.5 && W > 8) {
      const tx = (rnd > 0.75 ? -1 : 1) * (W / 2 - 1.9), tz = -(D / 2 - 1.9);
      put(c.blocks, tx, y0, tz, 3.6, UH * 2, 3.6, 0, wall);
      put(c.trims, tx, y0 + UH * 2, tz, 4.0, 0.35, 4.0, 0, null); put(c.trims, tx, y0 + UH * 2 + 0.35, tz, 2.6, 0.5, 2.6, 0, null);
    }
  }
  const mk = (geo, mat, arr, useCol) => {
    const im = new THREE.InstancedMesh(geo, mat, arr.length);
    arr.forEach((e, i) => { im.setMatrixAt(i, e.m); if (useCol) im.setColorAt(i, C.setRGB(e.col[0], e.col[1], e.col[2], THREE.SRGBColorSpace)); });
    im.receiveShadow = true; im.castShadow = false; im.computeBoundingSphere(); group.add(im); return im;
  };
  for (const c of cells.values()) {
    if (c.blocks.length) mk(box, wallMat, c.blocks, true).castShadow = !LOW_DETAIL;
    if (c.crowns.length) mk(plane, crownMat, c.crowns, false);
    if (c.trims.length) mk(box, trimMat, c.trims, false);
  }
  const ms = group.children.filter(m => m.isInstancedMesh);
  out.lod = camera => { const FAR = LOW_DETAIL ? 330 : 560, f2 = FAR * FAR, x = camera.position.x, z = camera.position.z; for (const m of ms) { const s = m.boundingSphere, dx = s.center.x - x, dz = s.center.z - z, r = FAR + s.radius; m.visible = dx * dx + dz * dz < r * r; } };
  return out;
}
