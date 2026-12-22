// City layout: blocks, lots, buildings, street furniture positions. Pure data.
import { mulberry32, clamp, lerp } from '../util/noise.js';
import { planParking } from './parking.js';
import { X_LINES, Z_LINES, STREET_HW, SIDEWALK, CURB_H, CITY_H, DOWNTOWN, coastDist, BEACH_W } from './worldgen.js';

export const BLOCK_PAD = STREET_HW; // block starts at street edge
const NI = X_LINES.length, NJ = Z_LINES.length;

export function isBlockValid(i, j) {
  if (i < 0 || j < 0 || i >= NI - 1 || j >= NJ - 1) return false;
  const x0 = X_LINES[i] + BLOCK_PAD, x1 = X_LINES[i + 1] - BLOCK_PAD, z0 = Z_LINES[j] + BLOCK_PAD, z1 = Z_LINES[j + 1] - BLOCK_PAD;
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [x0, (z0 + z1) / 2]]) if (coastDist(x, z) < BEACH_W + 34) return false;
  return true;
}

// curb / sidewalk slab height offset at a point
export function slabOffset(x, z) {
  const fi = (x - X_LINES[0]) / 130, fj = (z - Z_LINES[0]) / 130;
  const i = Math.floor(fi), j = Math.floor(fj);
  if (i < 0 || j < 0 || i >= NI - 1 || j >= NJ - 1) return 0;
  const lx = x - X_LINES[i], lz = z - Z_LINES[j];
  if (lx < BLOCK_PAD || lx > 130 - BLOCK_PAD || lz < BLOCK_PAD || lz > 130 - BLOCK_PAD) return 0;
  return BLOCKS_VALID[i * (NJ - 1) + j] ? CURB_H : 0;
}
const BLOCKS_VALID = new Uint8Array((NI - 1) * (NJ - 1));

const WALL = { plaster: 0, stone: 1, concrete: 2, tiles: 3 };
const TINTS = {
  // ألوان عمانية/خليجية: أبيض مجصّص وكريمي ورملي ومغرة (بلا رمادي بارد)
  plaster: [[0.99, 0.96, 0.9], [0.95, 0.88, 0.76], [1, 0.98, 0.94], [0.9, 0.8, 0.64], [0.97, 0.92, 0.82], [0.93, 0.87, 0.78], [0.93, 0.83, 0.68]],
  stone: [[1, 0.97, 0.9], [0.95, 0.9, 0.82], [0.92, 0.84, 0.72]],
  concrete: [[0.97, 0.93, 0.85], [0.98, 0.95, 0.9], [0.9, 0.82, 0.7]],
  tiles: [[1, 0.98, 0.94], [0.97, 0.93, 0.86], [0.92, 0.84, 0.74]],
};
const GLASS = [[0.30, 0.45, 0.55], [0.25, 0.38, 0.35], [0.45, 0.42, 0.38], [0.35, 0.40, 0.48], [0.22, 0.30, 0.42], [0.55, 0.58, 0.6]];

export function generateCity() {
  const rng = mulberry32(777);
  const R = () => rng();
  const pick = a => a[Math.floor(R() * a.length)];
  const blocks = [], buildings = [], colliders = [];
  const props = { lamps: [], palms: [], trees: [], benches: [], bins: [], tanks: [], acs: [], antennas: [], parked: [], lightsNodes: [], dishes: [], litter: [] };
  let curLot = null; // the lot the building being added stands on (its side gaps become service alleys)
  for (let i = 0; i < NI - 1; i++) for (let j = 0; j < NJ - 1; j++) BLOCKS_VALID[i * (NJ - 1) + j] = isBlockValid(i, j) ? 1 : 0;

  // landmark block = nearest to downtown center
  let landmark = null, lbest = 1e9;
  for (let i = 0; i < NI - 1; i++) for (let j = 0; j < NJ - 1; j++) {
    if (!BLOCKS_VALID[i * (NJ - 1) + j]) continue;
    const cx = (X_LINES[i] + X_LINES[i + 1]) / 2, cz = (Z_LINES[j] + Z_LINES[j + 1]) / 2;
    const d = Math.hypot(cx - DOWNTOWN.x, cz - DOWNTOWN.z);
    if (d < lbest) { lbest = d; landmark = i + ',' + j; }
  }
  const westmost = new Map();
  for (let j = 0; j < NJ - 1; j++) for (let i = 0; i < NI - 1; i++) if (BLOCKS_VALID[i * (NJ - 1) + j]) { westmost.set(j, i); break; }

  // (block j counts from the northern row at z = -780; the new outer districts get their own parks, mosques and car parks)
  const specials = new Map([['8,8', 'park'], ['3,3', 'park'], ['6,9', 'mosque'], ['9,4', 'mosque'], ['10,7', 'parking'], ['4,8', 'park'], ['7,2', 'fort'], ['10,10', 'park'],
    ['12,8', 'park'], ['12,3', 'mosque'], ['11,12', 'mosque'], ['5,12', 'park'], ['2,13', 'parking'], ['8,13', 'park'], ['5,0', 'park'], ['11,0', 'parking']]);

  // حديقتان في الحلقة الوسطى من المدينة، بينهما مربّعان على الأقل (كانتا مربّعي محلات)
  {
    const cand = [];
    for (let i = 0; i < NI - 1; i++) for (let j = 0; j < NJ - 1; j++) {
      const key = i + ',' + j;
      if (!BLOCKS_VALID[i * (NJ - 1) + j] || specials.has(key) || key === landmark || westmost.get(j) === i) continue;
      const cx = (X_LINES[i] + X_LINES[i + 1]) / 2, cz = (Z_LINES[j] + Z_LINES[j + 1]) / 2, r = Math.hypot(cx - DOWNTOWN.x, cz - DOWNTOWN.z);
      if (r > 200 && r < 640) cand.push({ key, i, j, r });
    }
    cand.sort((a, b) => a.r - b.r);
    const chosen = [];
    for (const c of cand) if (chosen.length < 2 && chosen.every(o => Math.abs(o.i - c.i) + Math.abs(o.j - c.j) >= 3)) chosen.push(c);
    for (const c of chosen) specials.set(c.key, 'garden');
  }

  const addBuilding = b => {
    b.seed = R() * 1000; b.lot = curLot;
    buildings.push(b);
    const t0 = b.tiers[0];
    colliders.push({ x0: t0.x0, z0: t0.z0, x1: t0.x1, z1: t0.z1, y1: CITY_H + CURB_H + b.height });
  };

  const makeBox = (x0, z0, x1, z1, height, opts) => {
    const tiers = [{ x0, z0, x1, z1, h0: 0, h1: height }];
    if (opts.setbacks) {
      let cx0 = x0, cz0 = z0, cx1 = x1, cz1 = z1, h = height * (0.55 + R() * 0.15);
      tiers[0].h1 = h;
      for (let s = 0; s < opts.setbacks; s++) {
        const ix = (cx1 - cx0) * (0.1 + R() * 0.08), iz = (cz1 - cz0) * (0.1 + R() * 0.08);
        cx0 += ix; cx1 -= ix; cz0 += iz; cz1 -= iz;
        const h2 = s === opts.setbacks - 1 ? height : h + (height - h) * (0.5 + R() * 0.2);
        tiers.push({ x0: cx0, z0: cz0, x1: cx1, z1: cz1, h0: h, h1: h2 }); h = h2;
      }
    }
    return { tiers, height, ...opts };
  };

  for (let i = 0; i < NI - 1; i++) for (let j = 0; j < NJ - 1; j++) {
    if (!BLOCKS_VALID[i * (NJ - 1) + j]) continue;
    const bx0 = X_LINES[i] + BLOCK_PAD, bx1 = X_LINES[i + 1] - BLOCK_PAD, bz0 = Z_LINES[j] + BLOCK_PAD, bz1 = Z_LINES[j + 1] - BLOCK_PAD;
    const cx = (bx0 + bx1) / 2, cz = (bz0 + bz1) / 2;
    const r = Math.hypot(cx - DOWNTOWN.x, cz - DOWNTOWN.z);
    const coastal = westmost.get(j) === i;
    const key = i + ',' + j;
    let kind = specials.get(key) || (key === landmark ? 'landmark' : coastal ? 'hotel' : r < 340 ? 'downtown' : r < 640 ? 'midtown' : 'residential');
    const block = { i, j, x0: bx0, z0: bz0, x1: bx1, z1: bz1, kind };
    blocks.push(block);
    // inner lot area (inside sidewalks)
    const ix0 = bx0 + SIDEWALK, ix1 = bx1 - SIDEWALK, iz0 = bz0 + SIDEWALK, iz1 = bz1 - SIDEWALK;

    // sidewalk furniture: lamps every ~32m, palms on coastal/downtown blocks
    const edgesL = [[bx0, bz0, bx1, bz0, 0, -1], [bx1, bz0, bx1, bz1, 1, 0], [bx1, bz1, bx0, bz1, 0, 1], [bx0, bz1, bx0, bz0, -1, 0]];
    for (const [ax, az, ex, ez, nx, nz] of edgesL) {
      const L = Math.hypot(ex - ax, ez - az), cnt = Math.floor(L / 32);
      for (let k = 0; k < cnt; k++) {
        const t = (k + 0.5) / cnt; const x = lerp(ax, ex, t) - nx * 0.7, z = lerp(az, ez, t) - nz * 0.7;
        if (kind === 'fort' && Math.abs(x - cx) < 6) continue; // لا عمود أمام بوابة القلعة
        props.lamps.push({ x, z, rot: Math.atan2(nx, nz) });
        if (kind === 'hotel' || kind === 'downtown' || kind === 'landmark' || kind === 'park' || (kind === 'midtown' && k % 2 === 0)) {
          const t2 = (k + 1) / cnt; if (k < cnt - 1) props.palms.push({ x: lerp(ax, ex, t2) - nx * 1.4, z: lerp(az, ez, t2) - nz * 1.4, s: 0.85 + R() * 0.35 });
        }
      }
    }

    if (kind === 'park') {
      for (let k = 0; k < 26; k++) props.trees.push({ x: lerp(ix0 + 6, ix1 - 6, R()), z: lerp(iz0 + 6, iz1 - 6, R()), s: 0.8 + R() * 0.6 });
      for (let k = 0; k < 10; k++) props.palms.push({ x: lerp(ix0 + 4, ix1 - 4, R()), z: lerp(iz0 + 4, iz1 - 4, R()), s: 0.8 + R() * 0.4 });
      for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; props.benches.push({ x: cx + Math.cos(a) * 18, z: cz + Math.sin(a) * 18, rot: -a + Math.PI / 2 }); }
      block.park = { x0: ix0, z0: iz0, x1: ix1, z1: iz1 };
      continue;
    }
    if (kind === 'fort') { block.fort = { x: cx, z: cz }; continue; } // قلعة عمانية تُبنى في fort.js
    if (kind === 'parking') {
      block.lot = { x0: ix0, z0: iz0, x1: ix1, z1: iz1 };
      for (let row = 0; row < 4; row++) for (let k = 0; k < 14; k++) {
        if (R() < 0.35) continue;
        const z = lerp(iz0 + 12, iz1 - 12, row / 3), x = lerp(ix0 + 6, ix1 - 6, (k + 0.5) / 14);
        props.parked.push({ x, z, rot: row % 2 ? 0 : Math.PI });
      }
      continue;
    }
    if (kind === 'garden') {
      // حديقة مكان مربّع المحلات. أرقامها العشوائية مستقلة حتى لا يتغير تخطيط بقية المدينة
      const G = mulberry32(i * 977 + j * 131 + 5);
      block.park = block.garden = { x0: ix0, z0: iz0, x1: ix1, z1: iz1 };
      const free = (x, z) => Math.abs(x - cx) > 7 && Math.abs(z - cz) > 7 && Math.hypot(x - cx, z - cz) > 21
        && !(Math.abs(Math.abs(x - cx) - 28) < 7 && Math.abs(Math.abs(z - cz) - 26) < 6 && (x - cx) * (z - cz) > 0);
      for (let k = 0, tries = 0; k < 46 && tries < 900; tries++) { const x = lerp(ix0 + 9, ix1 - 9, G()), z = lerp(iz0 + 9, iz1 - 9, G()); if (free(x, z)) { props.trees.push({ x, z, s: 0.8 + G() * 0.6 }); k++; } }
      for (let d = 22; d < Math.min(ix1 - cx, iz1 - cz) - 6; d += 11) for (const s of [-1, 1]) for (const o of [-6, 6]) {
        props.palms.push({ x: cx + s * d, z: cz + o, s: 0.9 + G() * 0.25 }); props.palms.push({ x: cx + o, z: cz + s * d, s: 0.9 + G() * 0.25 });
      }
      for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2 + Math.PI / 8; props.benches.push({ x: cx + Math.cos(a) * 11.5, z: cz + Math.sin(a) * 11.5, rot: -a + Math.PI / 2 }); }
      continue;
    }
    if (kind === 'mosque') {
      block.mosque = { x: cx, z: cz };
      const s = 46;
      addBuilding({ ...makeBox(cx - s / 2, cz - s / 2, cx + s / 2, cz + s / 2, 13, { style: 3, cellW: 4, floorH: 6.5, wall: WALL.plaster, tint: [0.98, 0.96, 0.92], glass: [0.3, 0.4, 0.4] }), dome: { x: cx, z: cz, r: 15, y: 13 }, minaret: { x: cx + s / 2 + 4, z: cz - s / 2 - 4, h: 58 } });
      colliders.push({ x0: cx + s / 2 + 1.5, z0: cz - s / 2 - 6.5, x1: cx + s / 2 + 6.5, z1: cz - s / 2 - 1.5, y1: 60 });
      for (let k = 0; k < 8; k++) props.palms.push({ x: lerp(ix0 + 3, ix1 - 3, k / 7), z: iz1 - 3, s: 1 });
      continue;
    }

    // lot subdivision
    let nx, nz;
    if (kind === 'landmark') { nx = 1; nz = 1; }
    else if (kind === 'downtown') { nx = R() < 0.5 ? 2 : 1; nz = 2; }
    else if (kind === 'hotel') { nx = 1; nz = R() < 0.5 ? 2 : 1; }
    else if (kind === 'midtown') { nx = 2 + (R() < 0.4 ? 1 : 0); nz = 2 + (R() < 0.3 ? 1 : 0); }
    else { nx = 3; nz = 3 + (R() < 0.4 ? 1 : 0); }
    const lw = (ix1 - ix0) / nx, ld = (iz1 - iz0) / nz;
    for (let a = 0; a < nx; a++) for (let c = 0; c < nz; c++) {
      const lx0 = ix0 + a * lw, lx1 = lx0 + lw, lz0 = iz0 + c * ld, lz1 = lz0 + ld;
      curLot = { x0: lx0, z0: lz0, x1: lx1, z1: lz1, inner: [lx0 > ix0 + 0.5, lx1 < ix1 - 0.5, lz0 > iz0 + 0.5, lz1 < iz1 - 0.5] };
      const lcx = (lx0 + lx1) / 2, lcz = (lz0 + lz1) / 2;
      if (kind === 'landmark') {
        const s = 34;
        addBuilding({ tiers: [{ x0: lcx - s / 2, z0: lcz - s / 2, x1: lcx + s / 2, z1: lcz + s / 2, h0: 0, h1: 330 }], height: 330, twist: { x: lcx, z: lcz, s, turns: 0.5 }, style: 1, cellW: 3, floorH: 4, wall: WALL.concrete, tint: [0.9, 0.9, 0.92], glass: [0.32, 0.46, 0.58], antenna: 40 });
        for (let k = 0; k < 12; k++) { const ang = k / 12 * Math.PI * 2; props.palms.push({ x: lcx + Math.cos(ang) * 38, z: lcz + Math.sin(ang) * 38, s: 1.1 }); }
        block.plaza = true;
        continue;
      }
      if (kind === 'downtown') {
        const fp = Math.min(lw, ld) * (0.6 + R() * 0.25);
        const hgt = clamp(300 - r * 0.6 + (R() - 0.5) * 110, 70, 250);
        const glassy = R() < 0.75;
        // podium
        addBuilding(makeBox(lx0 + 2, lz0 + 2, lx1 - 2, lz1 - 2, 9 + Math.floor(R() * 2) * 4.5, { style: 2, cellW: 5, floorH: 4.5, wall: WALL.tiles, tint: pick(TINTS.tiles), glass: pick(GLASS), podium: true }));
        addBuilding(makeBox(lcx - fp / 2, lcz - fp / 2, lcx + fp / 2, lcz + fp / 2, hgt, { setbacks: R() < 0.6 ? 1 + Math.floor(R() * 2) : 0, style: glassy ? 1 : 0, cellW: glassy ? 2.6 : 3.2, floorH: glassy ? 3.9 : 3.6, wall: glassy ? WALL.concrete : pick([WALL.stone, WALL.concrete]), tint: pick(TINTS.concrete), glass: pick(GLASS), antenna: R() < 0.4 ? 8 + R() * 20 : 0 }));
        continue;
      }
      if (kind === 'hotel') {
        const fw = lw * (0.45 + R() * 0.2), fd = ld * (0.6 + R() * 0.25);
        const hgt = 40 + R() * 100;
        addBuilding(makeBox(lcx - fw / 2, lcz - fd / 2, lcx + fw / 2, lcz + fd / 2, hgt, { setbacks: R() < 0.5 ? 1 : 0, style: R() < 0.5 ? 2 : 1, cellW: 3.4, floorH: 3.5, wall: pick([WALL.plaster, WALL.tiles]), tint: pick(TINTS.plaster), glass: pick(GLASS) }));
        for (let k = 0, tries = 0; k < 4 && tries < 40; tries++) { // garden palms, never inside the tower
          const x = lx0 + 4 + R() * (lw - 8), z = lz0 + 4 + R() * (ld - 8);
          if (Math.abs(x - lcx) < fw / 2 + 2.5 && Math.abs(z - lcz) < fd / 2 + 2.5) continue;
          props.palms.push({ x, z, s: 1 }); k++;
        }
        continue;
      }
      if (kind === 'midtown') {
        const m = 2 + R() * 3;
        // most blocks are mid-rise, a few are slender towers, a few are squat: the skyline of one district should not be one height
        const roll = R();
        const hgt = (18 + Math.floor(R() * 14) * 3.6 * (r < 480 ? 1.3 : 1)) * (roll < 0.14 ? 1.7 : roll < 0.3 ? 0.62 : 1);
        const wall = pick([WALL.plaster, WALL.concrete, WALL.stone, WALL.tiles]);
        const tint = wall === WALL.plaster ? pick(TINTS.plaster) : wall === WALL.stone ? pick(TINTS.stone) : wall === WALL.tiles ? pick(TINTS.tiles) : pick(TINTS.concrete);
        addBuilding(makeBox(lx0 + m, lz0 + m, lx1 - m, lz1 - m, Math.min(hgt, 110), { setbacks: hgt > 50 && R() < 0.6 ? 1 : 0, style: R() < 0.25 ? 2 : 0, cellW: 3.2 + R() * 0.8, floorH: 3.6, wall, tint, glass: pick(GLASS), acs: 2 + Math.floor(R() * 4) }));
        continue;
      }
      // residential low-rise / villas
      const villa = r > 760 && R() < 0.55;
      const m = villa ? 6 + R() * 3 : 2 + R() * 2.5;
      const floors = villa ? 2 + (R() < 0.3 ? 1 : 0) : 2 + Math.floor(R() * 5) + (R() < 0.16 ? 3 : 0);
      const tint = pick(TINTS.plaster);
      const b = makeBox(lx0 + m, lz0 + m, lx1 - m, lz1 - m, floors * 3.4 + 0.6, { style: villa ? 3 : 0, cellW: 3.6 + R(), floorH: 3.4, wall: R() < 0.8 ? WALL.plaster : WALL.stone, tint, glass: pick(GLASS), tanks: villa ? 1 : 1 + Math.floor(R() * 3), acs: 1 + Math.floor(R() * 3), dish: R() < 0.6, parapet: true });
      addBuilding(b);
      if (villa) { props.palms.push({ x: lx0 + 2.5, z: lz0 + 2.5, s: 0.9 }); props.palms.push({ x: lx1 - 2.5, z: lz1 - 2.5, s: 0.8 }); }
    }
    curLot = null;
  }

  // roof props + antennas. Every flat roof gets a stair / lift head (a crown on glass towers); the plant stands clear of it
  for (const b of buildings) {
    const t = b.tiers[b.tiers.length - 1];
    const top = CITY_H + CURB_H + t.h1;
    const rr = mulberry32(Math.floor(b.seed * 1000));
    const inset = 2, w = t.x1 - t.x0, d = t.z1 - t.z0;
    if (b.lot && !b.twist && !b.dome && w > 7 && d > 7 && t.h1 >= 9) {
      if (b.style === 1 && w > 14 && d > 14) b.bulk = { x0: (t.x0 + t.x1) / 2 - w * 0.2, x1: (t.x0 + t.x1) / 2 + w * 0.2, z0: (t.z0 + t.z1) / 2 - d * 0.2, z1: (t.z0 + t.z1) / 2 + d * 0.2, h: 4 + rr() * 5, crown: true };
      else {
        const bw = Math.min(4.4, w * 0.3), bd = Math.min(3.6, d * 0.3), ex = rr() < 0.5, ez = rr() < 0.5;
        const x0 = ex ? t.x1 - 1.4 - bw : t.x0 + 1.4, z0 = ez ? t.z1 - 1.4 - bd : t.z0 + 1.4;
        b.bulk = { x0, x1: x0 + bw, z0, z1: z0 + bd, h: 2.7 + rr() * 0.5 };
      }
    }
    const clear = (x, z) => !b.bulk || x < b.bulk.x0 - 1.2 || x > b.bulk.x1 + 1.2 || z < b.bulk.z0 - 1.2 || z > b.bulk.z1 + 1.2;
    const spot = () => { let x, z; for (let k = 0; k < 8; k++) { x = lerp(t.x0 + inset, t.x1 - inset, rr()); z = lerp(t.z0 + inset, t.z1 - inset, rr()); if (clear(x, z)) break; } return { x, z }; };
    for (let k = 0; k < (b.tanks || 0); k++) props.tanks.push({ ...spot(), y: top });
    for (let k = 0; k < (b.acs || 0); k++) props.acs.push({ ...spot(), y: top, rot: rr() * Math.PI });
    if (b.dish) props.dishes.push({ ...spot(), y: top, rot: rr() * 6.28 });
    if (b.antenna) props.antennas.push({ x: (t.x0 + t.x1) / 2, z: (t.z0 + t.z1) / 2, y: top + (b.bulk && b.bulk.crown ? b.bulk.h : 0), h: b.antenna });
    if (b.lot && !b.twist && t.h1 > 28 && w > 12 && d > 12) for (let k = 0, n = 1 + (rr() < 0.5 ? 1 : 0); k < n; k++) props.acs.push({ ...spot(), y: top, rot: rr() < 0.5 ? 0 : Math.PI / 2, big: true }); // central chillers
    else if (b.style === 1 && !b.twist && rr() < 0.5) props.acs.push({ ...spot(), y: top, rot: 0, big: true });
  }  // مواقف السيارات أمام المباني (قبل الأزقة: لا مخلفات في ساحة موقف)
  const parking = planParking({ blocks, buildings, props });
  // ---- service alleys: the gaps between neighbouring buildings get bins, dumpsters, rubbish bags, boxes, pallets,
  // drain pipes and stains; rarer on the street-facing sides. Dumpsters are solid.
  for (const b of buildings) {
    if (!b.lot || b.twist) continue;
    // البرج المغروس داخل قاعدته لا زقاق حوله: كانت حاوياته وأكياسه تُدفن داخل جدران القاعدة
    const t0 = b.tiers[0];
    if (buildings.some(o => { if (o === b || o.lot !== b.lot && !(o.lot && o.lot.x0 === b.lot.x0 && o.lot.z0 === b.lot.z0)) return false; const u = o.tiers[0]; return u.h0 <= t0.h0 + 0.1 && u.x0 < t0.x0 && u.x1 > t0.x1 && u.z0 < t0.z0 && u.z1 > t0.z1; })) continue;
    const t = b.tiers[0], L = b.lot, rr = mulberry32(Math.floor(b.seed * 7919) + 11);
    // per side: wall line, outward normal, along-axis span, gap to the lot edge, interior?
    const sides = [
      { n: [-1, 0], w: t.x0, a0: t.z0, a1: t.z1, gap: t.x0 - L.x0, inner: L.inner[0] }, { n: [1, 0], w: t.x1, a0: t.z0, a1: t.z1, gap: L.x1 - t.x1, inner: L.inner[1] },
      { n: [0, -1], w: t.z0, a0: t.x0, a1: t.x1, gap: t.z0 - L.z0, inner: L.inner[2] }, { n: [0, 1], w: t.z1, a0: t.x0, a1: t.x1, gap: L.z1 - t.z1, inner: L.inner[3] }];
    for (const [si, sd] of sides.entries()) {
      if (sd.gap < 1.4 || parking.sides.has(b.seed + ':' + si)) continue;
      const len = sd.a1 - sd.a0, nClusters = sd.inner ? 1 + Math.floor(len / 14 * rr()) + (rr() < 0.6 ? 1 : 0) : rr() < 0.25 ? 1 : 0;
      const at = (along, off) => sd.n[0] ? { x: sd.w + sd.n[0] * off, z: along } : { x: along, z: sd.w + sd.n[1] * off };
      const wallRot = Math.atan2(sd.n[0], sd.n[1]); // +z of an item faces away from the wall
      const used = [];
      for (let k = 0; k < nClusters; k++) {
        const c0 = sd.a0 + 2 + rr() * Math.max(0.1, len - 4);
        if (used.some(u => Math.abs(u - c0) < 3.2)) continue; // لا كومتين فوق بعضهما
        used.push(c0);
        let half = 0; // نصف عرض الحاوية: الأكياس والصناديق توضع بجانبها لا داخلها
        const beside = (u, spread) => { const d = (u - 0.5) * spread; return c0 + (half ? Math.sign(d || 1) * (half + 0.42 + Math.abs(d) * 0.7) : d); };
        if (sd.inner && sd.gap > 2.2 && rr() < 0.55) { // dumpster against the wall, lid colour varies
          half = 0.95; const p = at(c0, 0.62); props.litter.push({ k: 'dumpster', ...p, rot: wallRot, v: Math.floor(rr() * 3) });
          const hx = sd.n[0] ? 0.6 : 0.95, hz = sd.n[0] ? 0.95 : 0.6;
          colliders.push({ x0: p.x - hx, z0: p.z - hz, x1: p.x + hx, z1: p.z + hz, y1: CITY_H + CURB_H + 1.3 });
        } else if (rr() < 0.6) { half = 0.36; const p = at(c0, 0.45); props.litter.push({ k: 'wheelie', ...p, rot: wallRot + (rr() - 0.5) * 0.5, v: Math.floor(rr() * 3) }); }
        const nb = 1 + Math.floor(rr() * (sd.inner ? 3 : 1));
        for (let j = 0; j < nb; j++) { const p = at(beside(rr(), 3.2), 0.3 + rr() * Math.min(1.1, sd.gap - 0.5)); props.litter.push({ k: 'bag', ...p, rot: rr() * 6.28, s: 0.75 + rr() * 0.5, v: Math.floor(rr() * 3) }); }
        const nx = Math.floor(rr() * (sd.inner ? 3 : 1));
        for (let j = 0; j < nx; j++) { const p = at(beside(rr(), 4), 0.35 + rr() * Math.min(1, sd.gap - 0.6)); props.litter.push({ k: 'box', ...p, rot: rr() * 6.28, s: 0.6 + rr() * 0.7, v: Math.floor(rr() * 3), tip: rr() < 0.3 }); }
        if (sd.inner && rr() < 0.35) { const p = at(c0 + 2.2, 0.12); props.litter.push({ k: 'pallet', ...p, rot: wallRot }); }
        if (rr() < 0.7) { const p = at(c0 + (rr() - 0.5) * 2, 0.4 + rr() * 0.6); props.litter.push({ k: 'stain', ...p, rot: rr() * 6.28, s: 0.8 + rr() * 1.6 }); }
        // scattered small litter: cans, paper
        for (let j = 0; j < (sd.inner ? 3 : 1); j++) { const p = at(c0 + (rr() - 0.5) * 6, 0.2 + rr() * Math.max(0.2, sd.gap - 0.4)); props.litter.push({ k: rr() < 0.5 ? 'can' : 'paper', ...p, rot: rr() * 6.28, v: Math.floor(rr() * 4) }); }
      }
      // drain pipe down the wall on alley sides
      if (sd.inner && rr() < 0.7) { const p = at(sd.a0 + 0.6 + rr() * (len - 1.2), 0.12); props.litter.push({ k: 'pipe', ...p, h: Math.min(b.tiers[0].h1, 24) }); }
    }
  }
  for (const s of parking.signs) colliders.push({ x0: s.x - 0.06, z0: s.z - 0.06, x1: s.x + 0.06, z1: s.z + 0.06, y1: CITY_H + CURB_H + 2.6 });
  return { blocks, buildings, colliders, props, parking };
}
