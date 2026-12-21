// Asset loading with real byte progress, plus texture-array builders.
import * as THREE from 'three';
import { MODEL_URLS } from './modelurls.js';
import { CAR_MODELS } from './vehicles/realcars.js';

export const TEX = {
  grass: 'aerial_grass_rock', dry: 'dry_ground_01', rock: 'cliff_side', beach: 'coast_sand_01', desert: 'aerial_sand',
  plaster: 'beige_wall_001', stone: 'white_sandstone_bricks', concrete: 'concrete_wall_004', tiles: 'rectangular_facade_tiles_02',
  roof: 'tarred_gravel', paving: 'hexagonal_concrete_paving', wood: 'weathered_planks', asphalt: 'asphalt_02',
  pavers: 'concrete_pavers_02', brick: 'brick_pavement_03', cobble: 'cobblestone_pavement', checker: 'checkered_pavement_tiles', // رصف جديد: أرصفة وأرضيات الأزقة
};
export const TERRAIN_LAYERS = ['grass', 'dry', 'rock', 'beach', 'desert'];
export const URBAN_LAYERS = ['plaster', 'stone', 'concrete', 'tiles', 'roof', 'paving', 'wood', 'asphalt', 'pavers', 'brick', 'cobble', 'checker'];
export const URBAN = Object.fromEntries(URBAN_LAYERS.map((k, i) => [k, i]));

export const SOUNDS = ['engine_idle', 'engine_high', 'tire_squeal', 'crash_heavy', 'crash_glass', 'impact_light', 'horn', 'door', 'engine_start',
  'wind', 'waves', 'seagulls', 'city', 'crickets', 'steps_concrete', 'steps_sand', 'birds'];
export const MODELS = ['Soldier', 'Michelle', 'readyplayer.me', 'Stork', 'Flamingo', 'vegetation'];

// small = الهاتف: نسخ الخامات المصغّرة 512px (٢٫٤ ميغابايت بدل ٢٤)، فيقلّ زمن التحميل واستهلاك الذاكرة
export function buildManifest(small = false) {
  const list = [];
  const dir = small ? 'assets/textures/m/' : 'assets/textures/';
  for (const k of Object.keys(TEX)) for (const m of ['diff', 'nor', 'arm']) list.push({ key: `${k}_${m}`, url: `${dir}${TEX[k]}_${m}.jpg`, type: 'image' });
  list.push({ key: 'waternormals', url: 'assets/textures/waternormals.jpg', type: 'image' });
  for (const s of SOUNDS) list.push({ key: 'snd_' + s, url: `assets/sounds/${s}.mp3`, type: 'buffer' });
  for (const m of MODELS) list.push({ key: 'mdl_' + m, url: MODEL_URLS[m] || `assets/models/${m}.glb`, sizeKey: `assets/models/${m}.glb`, type: 'buffer' });
  for (const c of Object.keys(CAR_MODELS)) list.push({ key: 'car_' + c, url: MODEL_URLS['car:' + c] || `assets/cars/${c}.glb`, sizeKey: `assets/cars/${c}.glb`, type: 'buffer' });
  return list;
}

async function fetchWithProgress(url, onBytes) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
  if (!res.body || !res.body.getReader) { const b = await res.arrayBuffer(); onBytes(b.byteLength); return b; }
  const reader = res.body.getReader(); const chunks = []; let n = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); n += value.length; onBytes(value.length); }
  const out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out.buffer;
}

export async function loadAssets(list, sizes, onProgress) {
  let total = list.reduce((a, f) => a + (sizes[f.sizeKey || f.url] || 1000000), 0);
  let got = 0;
  const out = {};
  const queue = list.slice();
  const worker = async () => {
    while (queue.length) {
      const f = queue.shift();
      const buf = await fetchWithProgress(f.url, b => { got += b; if (got > total * 0.98) total = Math.ceil(got / 0.98); /* حجم ملف مجهول: لا يتجاوز العداد الإجمالي */ onProgress(Math.min(0.99, got / total), got, total); });
      if (f.type === 'image') out[f.key] = await createImageBitmap(new Blob([buf], { type: 'image/jpeg' }), { imageOrientation: 'flipY' });
      else out[f.key] = buf;
    }
  };
  await Promise.all([worker(), worker(), worker(), worker(), worker()]);
  return out;
}

const _canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(8, 8) : document.createElement('canvas');
function pixels(img, size) {
  _canvas.width = size; _canvas.height = size;
  const ctx = _canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size).data;
}

// Packs albedo (rgb) + roughness (from ARM green) into one RGBA array, and normals into another.
export function buildArrays(assets, keys, size, renderer) {
  const L = keys.length, px = size * size * 4;
  const alb = new Uint8Array(px * L), nrm = new Uint8Array(px * L);
  keys.forEach((k, li) => {
    const d = pixels(assets[k + '_diff'], size); const a = pixels(assets[k + '_arm'], size);
    const o = li * px;
    for (let p = 0; p < px; p += 4) { alb[o + p] = d[p]; alb[o + p + 1] = d[p + 1]; alb[o + p + 2] = d[p + 2]; alb[o + p + 3] = a[p + 1]; }
    nrm.set(pixels(assets[k + '_nor'], size), o);
  });
  const mk = (data, srgb) => {
    const t = new THREE.DataArrayTexture(data, size, size, L);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true; t.anisotropy = Math.min(size <= 512 ? 4 : matchMedia('(pointer: coarse)').matches ? 8 : 16, renderer.capabilities.getMaxAnisotropy()); // ترشيح حاد للأسطح البعيدة (الهاتف ٨)
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true; return t;
  };
  return { alb: mk(alb, true), nrm: mk(nrm, false) };
}

// بعد بناء مصفوفات الخامات تُحرَّر الصور الأصلية من الذاكرة (٣٩ صورة فُكّ ضغطها بالكامل ولم تعد لازمة)
export function releaseImages(assets, keys) {
  for (const k of keys) for (const m of ['diff', 'nor', 'arm']) { const b = assets[k + '_' + m]; if (b && b.close) b.close(); delete assets[k + '_' + m]; }
}

export function imageTexture(img, srgb = true, repeat = true) {
  const t = new THREE.Texture(img);
  t.flipY = false; // ImageBitmap already flipped
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8; t.needsUpdate = true; return t;
}

// small tileable value-noise texture (rgba = 4 independent octaves)
export function noiseTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  const rnd = (x, y, s) => { let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  for (let c = 0; c < 4; c++) {
    const cells = [4, 8, 16, 32][c];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = x / size * cells, fy = y / size * cells; const ix = Math.floor(fx), iy = Math.floor(fy);
      const tx = fx - ix, ty = fy - iy; const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const g = (a, b) => rnd(((a % cells) + cells) % cells, ((b % cells) + cells) % cells, c);
      const v = (g(ix, iy) * (1 - sx) + g(ix + 1, iy) * sx) * (1 - sy) + (g(ix, iy + 1) * (1 - sx) + g(ix + 1, iy + 1) * sx) * sy;
      data[(y * size + x) * 4 + c] = v * 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
