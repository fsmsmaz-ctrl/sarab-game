// The lands beyond the sea: a ring of distant coast round the island so the horizon is never empty â€”
// mountain ranges to the north, desert dunes and mesas to the east, green hills to the south and a mainland
// city skyline (lit at night) across the gulf to the west, plus a few ships at anchor. Seen through the haze only.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Simplex2, fbm, ridged, mulberry32, smoothstep, lerp, clamp } from '../util/noise.js';

const R_FAR = 8600, SEGS = 900, RINGS = 64;
const lin = (r, g, b) => [Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2)];
const SAND = lin(0.80, 0.70, 0.53), BEACH = lin(0.86, 0.79, 0.64), ROCK = lin(0.50, 0.44, 0.38), DARK = lin(0.36, 0.33, 0.30),
  SCRUB = lin(0.47, 0.47, 0.32), PLAIN = lin(0.62, 0.58, 0.50), SNOWY = lin(0.56, 0.49, 0.42); // high bare rock (no snow in this climate)

function makeLand() {
  const rng = mulberry32(777), nA = new Simplex2(rng), nB = new Simplex2(rng), nC = new Simplex2(rng);
  // shoreline: a rounded square ~1.5 km off the island's coast, wobbling
  const shore = th => {
    const c = Math.cos(th), s = Math.sin(th);
    const sq = Math.pow(Math.pow(Math.abs(c), 4) + Math.pow(Math.abs(s), 4), 0.25);
    return (3400 + 260 * fbm(nC, c * 1.7 + 4, s * 1.7, 3)) / sq;
  };
  const height = (x, z, e) => { // e = metres inland from the far shore
    if (e < 0) return Math.max(-14, e * 0.05) - 0.4;
    const r = Math.hypot(x, z), dx = x / r, dz = z / r;
    let wN = smoothstep(0.1, 0.75, -dz), wE = smoothstep(0.1, 0.75, dx), wS = smoothstep(0.1, 0.75, dz), wW = smoothstep(0.1, 0.75, -dx);
    const sum = wN + wE + wS + wW || 1; wN /= sum; wE /= sum; wS /= sum; wW /= sum;
    const beach = 0.3 + Math.min(1, e / 140) * 2.6;
    const inland = smoothstep(90, 700, e);
    const mount = (40 + (Math.pow(ridged(nA, x * 0.00045, z * 0.00045, 5), 1.25) * 0.8 + 0.2 * (fbm(nC, x * 0.0005, z * 0.0005, 3) * 0.5 + 0.5)) * 640 + fbm(nB, x * 0.003, z * 0.003, 3) * 40) * smoothstep(120, 1500, e);
    const a = 0.55, u = x * Math.cos(a) + z * Math.sin(a), v = -x * Math.sin(a) + z * Math.cos(a);
    const dunes = Math.pow(ridged(nB, u * 0.0022, v * 0.0008, 3), 1.7) * 55 + fbm(nA, x * 0.01, z * 0.01, 2) * 2;
    const mesa = smoothstep(0.28, 0.36, fbm(nC, x * 0.0009, z * 0.0009, 3)) * 140 * smoothstep(500, 1400, e);
    const desert = 6 + dunes + mesa;
    const hills = 12 + (fbm(nA, x * 0.0012 + 3, z * 0.0012, 4) * 0.5 + 0.5) * 230 * smoothstep(150, 1600, e);
    const plain = 4 + fbm(nB, x * 0.004, z * 0.004, 2) * 2.5;
    // a far range behind everything, so every direction ends in a skyline of peaks
    const back = (Math.pow(ridged(nA, x * 0.0004 + 9, z * 0.0004, 4), 1.6) * 0.75 + (fbm(nB, x * 0.0003, z * 0.0003, 3) * 0.5 + 0.5) * 0.35) * 700 * smoothstep(2600, 4400, e);
    const land = wN * mount + wE * desert + wS * hills + wW * plain;
    return lerp(beach, Math.max(beach, land), inland) + back * (1 - 0.55 * wE);
  };
  const pos = [], col = [], idx = [];
  const ringR = [];
  for (let j = 0; j <= RINGS; j++) ringR.push(j === 0 ? -260 : j === 1 ? 0 : Math.pow((j - 1) / (RINGS - 1), 1.9)); // 0 = shore
  for (let i = 0; i <= SEGS; i++) {
    const th = i / SEGS * Math.PI * 2, c = Math.cos(th), s = Math.sin(th), rs = shore(th);
    for (let j = 0; j <= RINGS; j++) {
      const t = ringR[j], r = t < 0 ? rs + t : rs + (R_FAR - rs) * t, e = r - rs;
      const x = c * r, z = s * r, y = height(x, z, e);
      pos.push(x, y, z);
      const dz = s, dx = c;
      const desertW = smoothstep(0.1, 0.75, dx), greenW = smoothstep(0.1, 0.75, dz) * (1 - smoothstep(120, 260, y));
      let C = e < 130 ? BEACH : desertW > 0.5 && y < 160 ? SAND : y > 520 ? SNOWY : y > 90 ? ROCK : PLAIN;
      if (y > 90 && y <= 520 && (i * 7 + j * 3) % 5 === 0) C = DARK;
      if (greenW > 0.4 && e > 130 && y < 240) C = SCRUB;
      const k = 0.9 + 0.2 * ((i * 13 + j * 7) % 11) / 11;
      col.push(C[0] * k, C[1] * k, C[2] * k);
    }
  }
  const W = RINGS + 1;
  for (let i = 0; i < SEGS; i++) for (let j = 0; j < RINGS; j++) { const a = i * W + j, b = a + W; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));
  mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
  return { mesh, shore, height };
}

function windowTextures() {
  const w = 64, h = 128, rng = mulberry32(31);
  const day = document.createElement('canvas'), lit = document.createElement('canvas');
  day.width = lit.width = w; day.height = lit.height = h;
  const d = day.getContext('2d'), l = lit.getContext('2d');
  d.fillStyle = '#c9c2b6'; d.fillRect(0, 0, w, h);
  l.fillStyle = '#000'; l.fillRect(0, 0, w, h);
  for (let y = 4; y < h; y += 8) for (let x = 3; x < w; x += 8) {
    d.fillStyle = rng() < 0.5 ? '#5e6b76' : '#7b8790'; d.fillRect(x, y, 5, 5);
    if (rng() < 0.22) { l.fillStyle = rng() < 0.8 ? '#ffb45e' : '#bcd4ff'; l.fillRect(x, y, 5, 5); }
  }
  d.fillStyle = '#c9c2b6'; d.fillRect(0, 0, 3, 3); l.fillStyle = '#000'; l.fillRect(0, 0, 3, 3); // roof texel
  const mk = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4; return t; };
  return { day: mk(day, true), lit: mk(lit, true) };
}

// one box with its walls mapped by size (one texture tile = 8 m wide x 3 floors), roof mapped to a plain texel
function tower(x, y, z, w, d, h, rot, tint) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const nx = n.getX(i), ny = n.getY(i), px = p.getX(i), py = p.getY(i) + h / 2, pz = p.getZ(i);
    if (Math.abs(ny) > 0.5) uv.setXY(i, 0.01, 0.99);
    else uv.setXY(i, (Math.abs(nx) > 0.5 ? pz : px) / 8, py / 12);
  }
  g.translate(0, h / 2, 0).rotateY(rot).translate(x, y, z);
  const c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) c.set(tint, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

function makeCities(land) {
  const rng = mulberry32(99), parts = [];
  const town = (th0, spread, count, hMax, depth) => {
    for (let k = 0; k < count; k++) {
      const g = (rng() + rng() + rng()) / 3 - 0.5, th = th0 + g * spread;
      const rs = land.shore(th), e = 160 + Math.pow(rng(), 1.4) * depth;
      const r = rs + e, x = Math.cos(th) * r, z = Math.sin(th) * r, y = land.height(x, z, e) - 2;
      const core = 1 - Math.abs(g) * 2; // taller in the middle of town
      const h = 10 + Math.pow(rng(), 2.6) * hMax * (0.25 + 0.75 * core);
      const w = 22 + rng() * 34, d = 22 + rng() * 34;
      const tone = 0.75 + rng() * 0.3, warm = rng() < 0.6;
      parts.push(tower(x, y, z, w, d, h, th + (rng() - 0.5) * 0.3, warm ? [tone, tone * 0.96, tone * 0.88] : [tone * 0.9, tone * 0.95, tone]));
      if (h > 120 && rng() < 0.4) parts.push(tower(x, y + h, z, w * 0.55, d * 0.55, h * 0.18, th, [0.8, 0.82, 0.85]));
    }
  };
  town(Math.PI, 0.55, 420, 260, 1300);          // the mainland city across the gulf, west
  town(Math.PI - 0.62, 0.18, 70, 60, 600);     // its suburbs up the coast
  town(Math.PI + 0.6, 0.2, 80, 70, 700);
  town(0.18, 0.2, 90, 40, 600);                 // a desert port town, east
  town(Math.PI / 2 + 0.25, 0.18, 70, 55, 700);  // a hill town, south
  // a landmark: a needle tower in the west city
  { const th = Math.PI + 0.04, rs = land.shore(th), r = rs + 520, x = Math.cos(th) * r, z = Math.sin(th) * r, y = land.height(x, z, 520);
    parts.push(tower(x, y, z, 46, 46, 250, 0.3, [0.85, 0.87, 0.9]), tower(x, y + 250, z, 30, 30, 170, 0.3, [0.85, 0.87, 0.9]), tower(x, y + 420, z, 14, 14, 140, 0.3, [0.88, 0.9, 0.92])); }
  const tex = windowTextures();
  const mat = new THREE.MeshStandardMaterial({ map: tex.day, emissiveMap: tex.lit, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true, roughness: 0.7, metalness: 0.1 });
  const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
  mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
  return mesh;
}

function makeShips(land) {
  const rng = mulberry32(5), parts = [], cols = [[0.55, 0.12, 0.1], [0.15, 0.2, 0.3], [0.2, 0.35, 0.5], [0.75, 0.55, 0.2], [0.85, 0.85, 0.85]];
  for (let k = 0; k < 9; k++) {
    const th = rng() * Math.PI * 2, rs = land.shore(th), r = lerp(2450, rs - 450, 0.2 + rng() * 0.6);
    const x = Math.cos(th) * r, z = Math.sin(th) * r, rot = rng() * Math.PI, L = 120 + rng() * 140;
    const add = (lx, ly, lz, w, h, d, c) => { const g = new THREE.BoxGeometry(d, h, w).translate(lx, ly + h / 2, lz).rotateY(rot).translate(x, 0, z); const a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) a.set(c, i); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); parts.push(g); };
    add(0, -4, 0, L * 0.15, 12, L, [0.18, 0.18, 0.2]);              // hull
    add(0, -4, 0, L * 0.152, 3, L * 1.002, [0.5, 0.12, 0.1]);       // boot top
    add(-L * 0.4, 8, 0, L * 0.14, 18, L * 0.12, [0.92, 0.92, 0.9]); // bridge
    for (let b = 0; b < 6; b++) add(-L * 0.25 + b * L * 0.11, 8, 0, L * 0.13, 6 + rng() * 8, L * 0.1, cols[(rng() * cols.length) | 0]);
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
  mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
  return mesh;
}

// the corniche of the far coast: a paved promenade, a dual road and a line of street lights that glow at night
function makeCoastRoad(land) {
  const pos = [], col = [], idx = [], lamps = [];
  const bands = [[38, 52, lin(0.72, 0.68, 0.6)], [52, 70, lin(0.16, 0.16, 0.17)], [70, 73, lin(0.55, 0.5, 0.42)], [73, 91, lin(0.16, 0.16, 0.17)]];
  const S = 1400;
  for (const [e0, e1, c] of bands) {
    const base = pos.length / 3;
    for (let i = 0; i <= S; i++) {
      const th = i / S * Math.PI * 2, rs = land.shore(th), cx = Math.cos(th), sz = Math.sin(th);
      for (const e of [e0, e1]) { const r = rs + e, x = cx * r, z = sz * r; pos.push(x, land.height(x, z, e) + 0.6, z); col.push(c[0], c[1], c[2]); }
      if (i < S) { const k = base + i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
  }
  for (let i = 0; i < S; i += 3) { const th = i / S * Math.PI * 2, r = land.shore(th) + 71.5, x = Math.cos(th) * r, z = Math.sin(th) * r; lamps.push([x, land.height(x, z, 71.5) + 9, z]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const road = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  road.matrixAutoUpdate = false; road.frustumCulled = false;
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffc88a, toneMapped: false, transparent: true, opacity: 0 });
  const lm = new THREE.InstancedMesh(new THREE.BoxGeometry(6, 6, 6), lampMat, lamps.length);
  const m = new THREE.Matrix4(); lamps.forEach((p, i) => lm.setMatrixAt(i, m.makeTranslation(p[0], p[1], p[2])));
  lm.frustumCulled = false; lm.visible = false;
  return { road, lamps: lm, lampMat };
}

export function buildBackdrop() {
  const group = new THREE.Group(); group.name = 'backdrop';
  const land = makeLand(), city = makeCities(land), ships = makeShips(land), coast = makeCoastRoad(land);
  group.add(land.mesh, city, ships, coast.road, coast.lamps);
  return { group, cityMat: city.material, coast };
}

export function updateBackdrop(bd, night) {
  const lit = smoothstep(0.2, 0.6, night);
  bd.cityMat.emissiveIntensity = lit * 1.4;
  bd.coast.lamps.visible = lit > 0.01; bd.coast.lampMat.opacity = lit; bd.coast.lampMat.color.setRGB(1.8, 1.3, 0.8);
}
