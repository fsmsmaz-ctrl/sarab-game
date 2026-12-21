// حصى وأحجار صغيرة على الأرض الترابية والرملية حول الكاميرا: تفاصيل قريبة تكسر استواء الأرض.
import * as THREE from 'three';

const TILE = 12;

function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export class Pebbles {
  // opts: { heightAt, skip(x, z) -> bool, quality, touch }
  constructor(scene, opts) {
    this.o = opts;
    const q = opts.touch ? 0 : opts.quality;
    this.radius = [18, 26, 36, 48][q]; this.cap = [700, 1600, 3200, 5200][q]; this.per = [14, 22, 30, 38][q];
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.cap);
    this.mesh.setColorAt(0, new THREE.Color()); this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.receiveShadow = true;
    scene.add(this.mesh);
    this.tiles = new Map(); this.cur = null;
  }
  tile(i, j) {
    const key = i + ',' + j; let t = this.tiles.get(key);
    if (t) return t;
    const R = rng(Math.imul(i, 73856093) ^ Math.imul(j, 19349663)), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
    t = [];
    for (let k = 0; k < this.per; k++) {
      const x = (i + R()) * TILE, z = (j + R()) * TILE, r = R(), size = 0.045 + r * r * r * 0.22, shade = R(), a = R() * 6.28, b = R();
      if (this.o.skip(x, z)) continue;
      const y = this.o.heightAt(x, z);
      M.compose(P.set(x, y + size * 0.18, z), Q.setFromEuler(E.set(b * 0.5, a, (R() - 0.5) * 0.5)), S.set(size, size * (0.4 + R() * 0.3), size * (0.7 + R() * 0.6)));
      t.push({ m: M.clone(), c: new THREE.Color().setRGB(0.4 + shade * 0.34, 0.33 + shade * 0.31, 0.25 + shade * 0.28, THREE.SRGBColorSpace) });
    }
    this.tiles.set(key, t);
    if (this.tiles.size > 600) this.tiles.delete(this.tiles.keys().next().value);
    return t;
  }
  update(cam) {
    const ci = Math.floor(cam.x / TILE), cj = Math.floor(cam.z / TILE), key = ci + ',' + cj;
    if (key === this.cur) return;
    this.cur = key;
    const n = Math.ceil(this.radius / TILE), near = [];
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) near.push([i * i + j * j, ci + i, cj + j]);
    near.sort((a, b) => a[0] - b[0]);
    let c = 0;
    for (const [, i, j] of near) for (const p of this.tile(i, j)) { if (c >= this.cap) break; this.mesh.setMatrixAt(c, p.m); this.mesh.setColorAt(c, p.c); c++; }
    this.mesh.count = c; this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor.needsUpdate = true;
  }
}
