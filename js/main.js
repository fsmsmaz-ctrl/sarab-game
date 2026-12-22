// سراب — open-world browser game. Boot: menu + asset download → world build → game loop.
import * as THREE from 'three';
import { memFree, sweep } from './memfree.js';
import { createDiag } from './diag.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildManifest, loadAssets, buildArrays, releaseImages, noiseTexture, imageTexture, TERRAIN_LAYERS, URBAN_LAYERS, URBAN } from './assets.js';
import { SIZES } from './sizes.js';
import { generateWorld, makeHeightSampler, flattenPad, carveOasis, OASIS, oasisRadius, regionMasks, coastDist, HALF, N, RES, DOWNTOWN } from './world/worldgen.js';
import { generateCity, isBlockValid, slabOffset } from './world/citygen.js';
import { buildParking, ParkingLife } from './world/parking.js';
import { buildTerrain, createTerrainMaterial, buildSplatTexture } from './world/terrain.js';
import { SkySystem } from './world/sky.js';
import { installWetShading, WET } from './world/wet.js';
import { installAirFog } from './world/airfog.js';
import { applyKenneyDistrict } from './world/kenney.js';
import { PV } from './world/pbrvariety.js';
import { NIGHT } from './world/nightwin.js';
import { Pebbles } from './world/pebbles.js';
import { SEE } from './world/seethrough.js';
import { Weather } from './world/weather.js';
import { SSRPass } from './world/ssr.js';
import { CarProbe } from './world/probe.js';
import { carMaterials } from './vehicles/realcars.js';
import { createOcean, buildDepthTexture } from './world/water.js';
import { buildOasis } from './world/oasis.js';
import { createSurfaces } from './world/surfaces.js';
import { raiseDunes } from './world/dunes.js';
import { paintSand } from './world/sandtex.js';
import { buildStopSigns, buildRoads, createRoadMaterial, createUrbanMaterial, buildSlabs, buildLots } from './world/roads.js';
import { buildGuardrails } from './world/guardrails.js';
import { createBreakables } from './world/breakables.js';
import { buildFort } from './world/fort.js';
import { buildCorniche, cornicheSurface, cornicheAt, offsetPoint } from './world/corniche.js';
import { Grass } from './world/grass.js';
import { createGovernor } from './perf.js';
import { wantsLight, enableLightShading } from './lightmode.js';
import { createFacadeMaterial, buildCityMeshes, buildRoofProps, buildAlleyProps } from './world/city.js';
import { buildNature, updateNature, siteGas } from './world/nature.js';
import { createViewCuller } from './world/viewculler.js';
import { buildShops, updateShops } from './world/shops.js';
import { buildGardens } from './world/garden.js';
import { buildHouses, updateHouses } from './world/houses.js';
import { buildVillas } from './world/villas.js';
import { buildBackdrop, updateBackdrop } from './world/backdrop.js';
import { planVillages, buildVillageMeshes } from './world/villages.js';
import { planWadi, buildWadiMeshes } from './world/wadi.js';
import { StaticWorld } from './vehicles/physics.js';
import { CarSystem } from './vehicles/traffic.js';
import { loadCarModels } from './vehicles/realcars.js';
import { CarFX } from './vehicles/effects.js';
import { loadCharacters, Player, Peds } from './characters/people.js';
import { Boarding } from './characters/boarding.js';
import { installNightLight, buildLampMap, setLampNight } from './world/nightlight.js';
import { AOPass } from './world/aopass.js';
import { TAAPass } from './world/taa.js';
installNightLight();
import { Input, CameraRig, isTouch, isIOS, LOW_DETAIL } from './controls.js';
import { AudioSys } from './audio.js';
import { UI, loadSettings, saveSettings, zoneName } from './ui.js';

const settings = loadSettings();
// الهاتف: إن قتل المتصفح الصفحة أثناء التحميل (ضغط الذاكرة) ثم أُعيد فتحها بعد قليل، نخفض الجودة درجة واحدة
// بدل أن تنهار اللعبة في كل مرة (العلامة تُكتب عند الضغط على «ابدأ» وتُمسح حين يجهز العالم)
let lastCrashStep = '';
if (isTouch) { try { lastCrashStep = (+localStorage.getItem('sarab.boot') && localStorage.getItem('sarab.step')) || ''; localStorage.removeItem('sarab.step'); } catch (_) { /* ignore */ } }
if (isTouch) { try { const t = +localStorage.getItem('sarab.boot'); if (t && Date.now() - t < 180000 && settings.quality > 0) { settings.quality--; saveSettings(settings); } localStorage.removeItem('sarab.boot'); } catch (_) { /* ignore */ } }
const ui = new UI(settings);
const canvas = document.getElementById('game');
document.body.classList.toggle('touch', isTouch);
// الهاتف يحمّل الخامات الكاملة (١٠٢٤) مثل الحاسوب؛ المصغّرة (٥١٢) فقط لجهاز قليل الذاكرة أو بعد خفض الجودة تلقائيًا
const lowMem = isIOS || isTouch || (!!navigator.deviceMemory && navigator.deviceMemory <= 3); // كل جهاز لمسي يُعامل كقليل الذاكرة
const SMALL = isTouch && (settings.quality < 2 || lowMem);
const TEX = SMALL ? 512 : 1024;
const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

let assets = null;
loadAssets(buildManifest(SMALL), SIZES, (p, got, total) => ui.progress(p, got, total))
  .then(a => { assets = a; ui.ready(); if (lastCrashStep) ui.toast('أُغلقت الصفحة في مرحلة «' + lastCrashStep + '» (ضغط الذاكرة)، خُفّضت الجودة تلقائيًا', 9000); if (new URLSearchParams(location.search).has('autostart')) ui.onStart(); })
  .catch(e => ui.error('تعذّر تحميل بعض ملفات اللعبة، حدّث الصفحة وحاول مجددًا. (' + e.message + ')'));

let audio = null, started = false;
ui.onStart = () => {
  if (started || !assets) return; started = true; window.__sarabBusy = true;
  if (isTouch) { try { localStorage.setItem('sarab.boot', String(Date.now())); } catch (_) { /* ignore */ } }
  audio = new AudioSys(assets); audio.volume = settings.vol; audio.start(); // inside the click: allowed to create audio
  boot().catch(err => { console.error(err); ui.showBuild('حدث خطأ أثناء بناء العالم: ' + err.message); });
};

async function boot() {
  const Q = Math.min(settings.quality, isTouch && lowMem ? 2 : 3); // الهاتف قليل الذاكرة وحده لا يصل إلى «فائقة»
  ui.showBuild('تجهيز محرك الرسوميات'); await frame();
  const light = wantsLight(settings.light);
  PV.lite = light; // the light mode skips the cracks, patches and manholes (before any material is built)
  if (light) enableLightShading(); // قبل ترجمة أي خامة
  installWetShading();
  installAirFog(); // aerial perspective: ground haze and sun-side scattering, added to the fog (before any material is built)
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: Q === 0 || isIOS, powerPreference: 'high-performance' }); // الآيفون بلا معالج لاحق: تنعيم الحواف من العتاد نفسه في كل الجودات
  // الهاتف قد يسحب سياق العرض عند ضغط الذاكرة: نعيد التحميل بجودة أدنى بدل شاشة سوداء مجمّدة
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    if (settings.quality > 0) { settings.quality--; saveSettings(settings); }
    ui.showBuild('انقطع العرض بسبب ضغط الذاكرة — جارٍ إعادة التحميل بجودة أقل…'); setTimeout(() => location.reload(), 1500);
  });
  // render-resolution ceiling per quality; «فائقة» goes to the screen's native density and, on a smaller screen,
  // supersamples up to a 4K-wide image (3840 px), then the dynamic resolution below keeps the frame rate
  const prCap = () => Q === 3 ? Math.min(2.5, Math.max(devicePixelRatio, 3840 / Math.max(innerWidth, innerHeight))) : Math.min(devicePixelRatio, isIOS ? Math.max(1, 1 * [720, 900, 1080][Math.min(Q, 2)] / Math.max(1, Math.min(innerWidth, innerHeight))) : [1, 1.25, isTouch ? 2 : 1.6][Q]);
  renderer.setPixelRatio(prCap());
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.info.autoReset = false;
  if (isIOS) renderer.shadowMap.type = THREE.PCFSoftShadowMap; // حواف ظلال أنعم بدل التكعّب (خريطة ١٠٢٤ على ١٥٠ م)
  renderer.shadowMap.enabled = !(isIOS && Q < 1); // الآيفون: بلا ظلال في «منخفضة» فقط، و«متوسطة» وما فوقها بظلال — (مرحلة ظلال تعيد رسم مباني الشارع مرة ثانية) — الآيفون في أخف جودة: بلا مرحلة ظلال renderer.shadowMap.type = Q === 0 ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.35, 9000); // near plane: less depth flicker far away

  ui.showBuild('توليد التضاريس والجزيرة'); await frame();
  const city = generateCity();
  const world = generateWorld(isBlockValid);
  const gasSite = siteGas(world.net);
  flattenPad(world.height, gasSite.pad.x, gasSite.pad.z, gasSite.pad.hx, gasSite.pad.hz, gasSite.y - 0.05, 22, world.roadNodes);
  const oasisLevel = carveOasis(world.height, world.roadNodes);
  const heightAt = makeHeightSampler(world.height);
  const villages = planVillages(world, heightAt, city); // levels its sites before the terrain mesh is made
  const wadi = planWadi(world, heightAt, city); // قرية وادي فدى خلف القمة
  // ready-made (CC0) buildings in place of every generated one (city, villages, wadi); mosques, domes and the twisted tower stay
  let kenney = null; try { kenney = await applyKenneyDistrict(city, { x: 0, z: 0 }, Infinity); } catch (e) { console.warn('kenney district', e); }
  clearRooms(city, [...(kenney?.colliders || []), ...city.colliders.filter(o => o.x1 - o.x0 > 4 && o.z1 - o.z0 > 4)]); // لا مواقف ولا سيارات ولا عوائق مخفية داخل الغرف أو المباني
  if (kenney) city.colliders.push(...kenney.colliders);
  const duneAt = raiseDunes(world.height, world.roadNodes, villages.sites); // عراقيب التطعيس، بعيدًا عن الطرق والقرى
  // مخيّم التطعيس: أسهل بقعة مستوية داخل حقل العراقيب الجنوبي
  const camp = (() => {
    let best = null;
    for (let x = 1050; x <= 1450; x += 8) for (let z = 880; z <= 1200; z += 8) {
      if (duneAt(x, z) < 0.95) continue;
      let lo = 1e9, hi = -1e9;
      for (let a = -12; a <= 12; a += 6) for (let b = -12; b <= 12; b += 6) { const h = heightAt(x + a, z + b); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      if (!best || hi - lo < best.r) best = { x, z, r: hi - lo };
    }
    return best || { x: 1200, z: 1050 };
  })();

  ui.showBuild('تجهيز الخامات عالية الدقة'); await frame();
  const terrainArrays = buildArrays(assets, TERRAIN_LAYERS, TEX, renderer); releaseImages(assets, TERRAIN_LAYERS);
  paintSand(terrainArrays, 4); // خامة رمال الجزيرة بدل خامة الصحراء القديمة
  const noise = noiseTexture();
  scene.add(buildTerrain(world.height, createTerrainMaterial(terrainArrays, buildSplatTexture(world.height), noise, light), world.roadNodes));
  const ocean = createOcean(imageTexture(assets.waternormals, false), buildDepthTexture(world.height));
  scene.add(ocean);
  const oasis = buildOasis(heightAt, oasisLevel, ocean.userData.uniforms.uWN.value); scene.add(oasis);
  const sky = new SkySystem(renderer, scene, { level: isIOS ? 0 : isTouch ? Math.min(Q, 1) : Q, shadows: (isIOS ? [0, 1024, 2048, 2048] : isTouch ? [1024, 2048, 3072, 4096] : [1024, 2048, 4096, 4096])[Q] } /* الهاتف: ٣٠٧٢ في «عالية» توفيرًا لذاكرة المعالج الرسومي */);

  ui.showBuild('بناء المدينة والطرق السريعة'); await frame();
  const urban = buildArrays(assets, URBAN_LAYERS, TEX, renderer); releaseImages(assets, URBAN_LAYERS);
  const roadMesh = buildRoads(world.net, createRoadMaterial(urban, noise), heightAt);
  const stopSigns = buildStopSigns(roadMesh.userData.signs);
  scene.add(roadMesh, stopSigns);
  // ساحة دوران في نهاية طريق القمة (كان الإسفلت ينقطع بحافة حادة)
  const peak = world.net.nodes.find(n => n.kind === 'summit'), PEAK_R = 12;
  if (peak) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(PEAK_R, 64).rotateX(-Math.PI / 2).translate(peak.x, peak.y + 0.038, peak.z), createUrbanMaterial(urban, URBAN.asphalt, URBAN.asphalt, 3.0));
    const ring = new THREE.Mesh(new THREE.RingGeometry(PEAK_R - 0.45, PEAK_R - 0.28, 96).rotateX(-Math.PI / 2).translate(peak.x, peak.y + 0.043, peak.z), new THREE.MeshStandardMaterial({ color: 0xe8e6df, roughness: 0.7 }));
    disc.receiveShadow = ring.receiveShadow = true; scene.add(disc, ring);
  }
  const pavingMat = createUrbanMaterial(urban, URBAN.paving, URBAN.concrete, 2.2), asphaltMat = createUrbanMaterial(urban, URBAN.asphalt, URBAN.asphalt, 3.0);
  scene.add(buildSlabs(city.blocks, createUrbanMaterial(urban, URBAN.paving, URBAN.concrete, 2.2, [1, 1, 1], true)));
  scene.add(buildLots(city.blocks, asphaltMat));
  const parkingGroup = buildParking(city.parking, asphaltMat); scene.add(parkingGroup);
  const corniche = buildCorniche(world.net.corniche, urban, URBAN); scene.add(corniche.group);
  scene.add(buildVillageMeshes(villages, createUrbanMaterial(urban, URBAN.cobble, URBAN.cobble, 2.5, [1.5, 1.38, 1.2]), asphaltMat)); // ساحات القرى بحجر مرصوف
  scene.add(buildWadiMeshes(wadi));
  const facade = createFacadeMaterial(urban, noise);
  scene.add(buildCityMeshes(city, facade));
  if (kenney) { scene.add(kenney.group); kenney.lod(camera); setInterval(() => kenney.lod(camera), 500); }
  const roofProps = buildRoofProps(city.props); scene.add(roofProps);
  const alleys = buildAlleyProps(city.props); scene.add(alleys); let alleyT = 0;

  ui.showBuild('زراعة النخيل وتركيب الإنارة والإشارات'); await frame();
  let veg = null; // detailed palms and trees modelled in Blender (near LOD)
  try { veg = await new GLTFLoader().parseAsync(assets.mdl_vegetation, ''); } catch (e) { console.warn('vegetation model', e); }
  const nature = buildNature({ lowDetail: LOW_DETAIL, city, net: world.net, heightAt, terrainArrays, veg, villages, woodMat: createUrbanMaterial(urban, URBAN.wood, URBAN.wood, 2.0, [1.3, 1.08, 0.84]), duneAt, camp });
  // الهاتف: تُرسم الأشجار والصخور والمصابيح حتى ٦٥٪ من مسافتها المعتادة؛ نقصت بالقياس نداءات الرسم والمثلثات
  // ولا يكاد يُرى الفرق لأن النخلة على ٨٤٠ م لا تتجاوز بضعة بكسلات طولًا
  if (LOW_DETAIL) for (const k of nature.cull) k.o.userData.maxDist *= 0.5; // الآيفون: أعمدة الإنارة والأشجار والنخيل لا تُرسم بعيدًا (الضباب يخفيها) فتقل أوامر الرسم
  if (isTouch && Q < 2) { for (const k of nature.cull) k.o.userData.maxDist *= 0.65; nature.nearLod = 110; } // والنماذج المفصّلة للنخيل والأشجار حتى ١١٠ م بدل ٢٣٠ م (كانت ٦٢٪ من مثلثات المشهد)
  scene.add(nature.group);
  const backdrop = buildBackdrop(); scene.add(backdrop.group); // distant lands round the horizon

  const staticRoots = scene.children.filter(o => o.isGroup); // terrain, roads, buildings, props, nature
  // what the cars mirror: the big shapes only (sky, ground, roads, buildings, far lands); trees and clutter cost too much
  const mirrored = scene.children.filter(o => o !== nature.group && o !== alleys && o !== roofProps && o !== sky.stars);

  // collision world + ground function
  const statics = new StaticWorld(16);
  for (const c of city.colliders) statics.addBox(c.x0, c.z0, c.x1, c.z1, c.y1, c.y0);
  for (const c of corniche.colliders) statics.addCircle(c.x, c.z, c.r, c.y1);
  { const fb = city.blocks.find(b => b.fort); if (fb) { const fort = buildFort(fb.fort.x, fb.fort.z, urban, URBAN); scene.add(fort.group); for (const c of fort.boxes) statics.addBox(c.x0, c.z0, c.x1, c.z1, c.y1); for (const c of fort.circles) statics.addCircle(c.x, c.z, c.r, c.y1); window.__fort = fb.fort; } }
  for (const w of villages.walls) statics.addBox(w.x0, w.z0, w.x1, w.z1, w.y1);
  for (const r of wadi.rocks) if (r.sc > 0.95) statics.addCircle(r.x, r.z, r.sc * 0.8, r.y + r.sc * 0.6);
  const shops = buildShops(city); if (isTouch && Q < 2) shops.leafR2 = 75 * 75; scene.add(shops.group); // walk-in shops with automatic doors
  for (const c of shops.colliders) statics.addBox(c.x0, c.z0, c.x1, c.z1, c.y1);
  const gardens = buildGardens(city, isTouch && Q < 3); scene.add(gardens.group); // حديقتا وسط المدينة
  for (const c of gardens.colliders) statics.addBox(c.x0, c.z0, c.x1, c.z1, c.y1);
  const houses = buildHouses(city.houses || [], statics); scene.add(houses.group);
  { const villas = buildVillas(houses.list.filter(h => h.res)); scene.add(villas.group); villas.lod(camera); setInterval(() => villas.lod(camera), 500); } // فيلات عمانية فوق البيوت السكنية // البيوت المجوّفة: تُبنى قرب اللاعب
  const brkItems = new Map(); // وصف الشيء القابل للكسر ← دوائر مصادمته
  for (const c of nature.colliders) {
    if (c.box) { statics.addBox(c.box.x0, c.box.z0, c.box.x1, c.box.z1, c.box.y1); continue; }
    statics.addCircle(c.x, c.z, c.r);
    if (c.brk) { let l = brkItems.get(c.brk); if (!l) brkItems.set(c.brk, l = []); l.push(statics.items[statics.items.length - 1]); }
  }
  const pier = nature.pier, gas = nature.gas;
  // the drivable surface of every road (the asphalt is drawn a few centimetres above the height field): wheels, feet
  // and skid marks rest on the asphalt itself instead of sinking into it
  const RSG = 32, rsGrid = new Map();
  for (const e of world.net.edges) {
    const yOff = e.type === 'highway' ? 0.07 : 0.05;
    for (let k = 1; k < e.pts.length; k++) {
      const a = e.pts[k - 1], b = e.pts[k], s = { ax: a.x, az: a.z, ay: a.y + yOff, bx: b.x, bz: b.z, by: b.y + yOff, hw2: e.hw * e.hw };
      for (let gi = Math.floor((Math.min(a.x, b.x) - e.hw) / RSG); gi <= Math.floor((Math.max(a.x, b.x) + e.hw) / RSG); gi++)
        for (let gj = Math.floor((Math.min(a.z, b.z) - e.hw) / RSG); gj <= Math.floor((Math.max(a.z, b.z) + e.hw) / RSG); gj++) {
          const key = gi * 65536 + gj; let l = rsGrid.get(key); if (!l) rsGrid.set(key, l = []); l.push(s);
        }
    }
  }
  if (peak) { // الساحة إسفلت للعجلات والأقدام أيضًا: قطعة بطول صفر = قرص
    const s = { ax: peak.x, az: peak.z, ay: peak.y + 0.05, bx: peak.x, bz: peak.z, by: peak.y + 0.05, hw2: PEAK_R * PEAK_R };
    for (let gi = Math.floor((peak.x - PEAK_R) / RSG); gi <= Math.floor((peak.x + PEAK_R) / RSG); gi++)
      for (let gj = Math.floor((peak.z - PEAK_R) / RSG); gj <= Math.floor((peak.z + PEAK_R) / RSG); gj++) { const key = gi * 65536 + gj; let l = rsGrid.get(key); if (!l) rsGrid.set(key, l = []); l.push(s); }
  }
  const roadSurface = (x, z) => {
    const l = rsGrid.get(Math.floor(x / RSG) * 65536 + Math.floor(z / RSG)); if (!l) return null;
    let y = null, best = 1e18; // height of the nearest centre line (its neighbours on a slope are higher or lower)
    for (const s of l) {
      const dx = s.bx - s.ax, dz = s.bz - s.az, t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
      const ex = x - s.ax - dx * t, ez = z - s.az - dz * t, d2 = ex * ex + ez * ez;
      if (d2 < s.hw2 && d2 < best) { best = d2; y = s.ay + (s.by - s.ay) * t; }
    }
    return y;
  };
  const ground = (x, z) => {
    const so = slabOffset(x, z);
    const deck = cornicheSurface(world.net.corniche, x, z);
    let h = so > 0 ? heightAt(x, z) + so : roadSurface(x, z) ?? (deck != null ? Math.max(deck, heightAt(x, z)) : null) ?? villages.paved(x, z) ?? heightAt(x, z);
    if (x > pier.x0 && x < pier.x1 + pier.ramp && z > pier.z0 + 0.4 && z < pier.z1 - 0.4) /* داخل الدرابزين فقط: كان من يلامسه من الخارج يُقذف إلى أعلى */ h = Math.max(h, x < pier.x1 ? pier.y : pier.y - (pier.y - pier.foot) * (x - pier.x1) / pier.ramp);
    if (gas.onPad(x, z)) h = Math.max(h, gas.y + 0.05);
    const lane = gas.lane(x, z); if (lane != null) h = Math.max(h, lane);
    return h;
  };
  // درابزين الرصيف البحري صلب (كان يُخترق ويُقفز إلى السطح من تحته)
  for (const z of [196.3, 203.7]) statics.addBox(pier.x0, z - 0.15, pier.x1 + 6, z + 0.15, pier.y + 1.1);
  statics.addBox(pier.x0 - 0.3, 196.15, pier.x0, 203.85, pier.y + 1.1);
  // حدود العالم: جدار غير مرئي في عرض البحر قبل نهاية التضاريس
  for (const [x0, z0, x1, z1] of [[-2100, -2100, -2035, 2100], [2035, -2100, 2100, 2100], [-2035, -2100, 2035, -2035], [-2035, 2035, 2035, 2100]]) statics.addBox(x0, z0, x1, z1);
  // حواجز الحماية على المنحدرات وخارج المنعطفات
  const rails = buildGuardrails({ net: world.net, heightAt, villages, statics });
  for (const r of rails.meshes) { nature.group.add(r); nature.cull.push({ o: r, c: r.boundingSphere.center, r: r.boundingSphere.radius }); }
  // الأعمدة والإشارات والأثاث والأشجار الصغيرة تنكسر عند الصدم
  const breakables = createBreakables({ scene, statics, ground, roots: [nature.group, alleys, stopSigns] });
  for (const s of roadMesh.userData.signs) breakables.addSoft('sign', s.x, s.z, 0.12);
  for (const [spec, items] of brkItems) {
    if (spec.kind === 'signal') spec.extra = [0, 1, 2].map(k => ({ mesh: nature.lensMesh, i: spec.sig * 3 + k }));
    breakables.add(spec, items);
  }
  for (const w of rails.woodBreaks) breakables.add({ kind: 'fence', x: w.x, z: w.z }, w.items);
  for (const s of nature.softs) breakables.addSoft(s.kind, s.x, s.z, s.r);
  for (const it of city.props.litter) if (it.k === 'wheelie' || it.k === 'bag' || it.k === 'box' || it.k === 'pallet') breakables.addSoft(it.k, it.x, it.z, 0.32);
  statics.onBreak = (obj, veh) => breakables.smash(obj, veh);
  // grass never grows on roads (plus a shoulder), city slabs, the gas station pad or the pier
  const onRoad = (x, z) => slabOffset(x, z) > 0 || cornicheSurface(world.net.corniche, x, z) != null || villages.paved(x, z) != null || ground(x, z) - heightAt(x, z) > 0.04 || [[1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6]].some(([a, b]) => roadSurface(x + a, z + b) != null);
  const grass = new Grass(scene, { heightAt, onRoad, quality: Q, touch: isTouch && Q < 2 });
  const pebbles = new Pebbles(scene, { heightAt, quality: Q, touch: isTouch && Q < 2, skip: (x, z) => onRoad(x, z) || heightAt(x, z) < 3.4 || duneAt(x, z) > 0.3 || regionMasks(x, z).city > 0.4 });
  const roadMask = new Uint8Array(N * N);
  for (const e of world.net.edges) for (let k = 1; k < e.pts.length; k++) {
    const a = e.pts[k - 1], b = e.pts[k], L = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.ceil(L / 2), r = Math.ceil((e.hw + 1) / RES);
    for (let s = 0; s <= steps; s++) {
      const x = a.x + (b.x - a.x) * s / steps, z = a.z + (b.z - a.z) * s / steps;
      const ci = Math.round((x + HALF) / RES), cj = Math.round((z + HALF) / RES);
      for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) if (i >= 0 && j >= 0 && i < N && j < N) roadMask[j * N + i] = 1;
    }
  }
  const surface = (x, z) => {
    const i = Math.round((x + HALF) / RES), j = Math.round((z + HALF) / RES);
    if (roadMask[j * N + i] || slabOffset(x, z) > 0) return 1;
    const h = heightAt(x, z); if (h < 3.4) return 0.62;
    const m = regionMasks(x, z); return m.city > 0.6 ? 0.95 : m.desert > 0.5 ? 0.6 : 0.78;
  };

  // نوع السطح تحت أي نقطة (للعجلات والأقدام والأصوات والمؤثرات)
  const onPier = (x, z) => x > pier.x0 && x < pier.x1 + pier.ramp && z > pier.z0 && z < pier.z1;
  const surfaces = createSurfaces({
    heightAt, oasisLevel,
    isAsphalt: (x, z) => roadSurface(x, z) != null,
    isPaved: (x, z) => slabOffset(x, z) > 0 || villages.paved(x, z) != null || cornicheSurface(world.net.corniche, x, z) != null || onPier(x, z) || gas.onPad(x, z) || gas.lane(x, z) != null,
  });

  ui.showBuild('تجهيز السيارات والمرور'); await frame();
  const carTypes = await loadCarModels(assets);
  const cars = new CarSystem({ net: world.net, ground, surface, statics, scene, quality: Q, types: carTypes });
  cars.terrain = surfaces;
  for (const p of city.props.parked.slice(0, 200)) cars.addParked(p.x, p.z, p.rot);
  // عند الواحة سيارة دفع رباعي وسيارة صالون لتجربة الرمال
  cars.addParked(OASIS.x - 31, OASIS.z - 8, -Math.PI / 2, 'white-shas'); cars.addParked(OASIS.x - 31, OASIS.z + 8, -Math.PI / 2, 'nissan-patrol');
  // وفي مخيم التطعيس سيارتا دفع رباعي
  cars.addParked(camp.x + 6, camp.z - 4, 0, 'white-shas'); cars.addParked(camp.x + 11, camp.z - 4, 0, 'white-shas'); cars.addParked(camp.x + 17, camp.z - 4, 0, 'white-shas'); // متجاورتان لا واحدة أمام الأخرى
  cars.addParked(camp.x + 23, camp.z - 4, 0, 'nissan-patrol'); cars.addParked(camp.x + 29, camp.z - 4, 0, 'nissan-patrol-vtc');
  // لا سيارة واقفة داخل جدار أيًّا كان مصدره (بعض العوائق تُضاف بعد تخطيط المواقف)
  city.parking.bays = city.parking.bays.filter(b => {
    const s = Math.abs(Math.sin(b.rot)), co = Math.abs(Math.cos(b.rot)), hx = s * 2.3 + co * 0.9, hz = co * 2.3 + s * 0.9, y = ground(b.x, b.z);
    return !statics.query(b.x - hx, b.z - hz, b.x + hx, b.z + hz, []).some(it => it.type === 0 && b.x - hx < it.x1 && b.x + hx > it.x0 && b.z - hz < it.z1 && b.z + hz > it.z0 && it.y1 > y + 0.4 && it.y0 < y + 1.5);
  });
  const parkingLife = new ParkingLife(city.parking, cars, { mobile: isTouch, quality: Q });
  const carFx = new CarFX(scene, ground);
  carFx.surfAt = surfaces.at;
  // منسوب سطح الماء عند نقطة (البحر أو بحيرة الواحة)
  const waterAt = (x, z) => Math.abs(x - OASIS.x) < 24 && Math.abs(z - OASIS.z) < 24 ? oasisLevel + 0.02 : 0.02;
  [[-9.5, 'shas'], [-3.5, 'patrol'], [2.5, 'shas']].forEach(([zm, t]) => { const [px, pz] = gas.w(20, zm); cars.addParked(px, pz, Math.PI / 2, t); });

  ui.showBuild('تحميل الشخصيات والحركات'); await frame();
  const defs = await loadCharacters(assets);
  const player = new Player(defs[settings.char] || defs.michelle, scene, ground, statics);
  player.terrain = surfaces;
  const peds = new Peds(defs, scene, city, ground, isIOS ? 5 : [8, 16, 24, 32][Q]);
  peds.prewarm();
  buildLampMap(nature.lampsAll, city.buildings.map(b => ({ ...b, baseY: null })), [{ x: gas.pad.x, z: gas.pad.z, y: gas.y, r: 34, k: 1.2 }]);

  // start spot: a city street next to the corniche, with a sports car waiting at the curb
  let best = null, bd = 1e18;
  for (const e of world.net.edges) if (e.type === 'street') for (let k = 1; k < e.pts.length; k++) { const p = e.pts[k], q = e.pts[k - 1], A = world.net.nodes[e.a], B = world.net.nodes[e.b];
    const mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2; if (Math.min(Math.hypot(mx - A.x, mz - A.z), Math.hypot(mx - B.x, mz - B.z)) < 30) continue; // keep clear of junctions
    const d = (mx + 1150) ** 2 + (mz - 230) ** 2; if (d < bd) { bd = d; best = { e, k }; } }
  {
    const { e, k } = best, a = e.pts[k - 1], b = e.pts[k];
    let dx = b.x - a.x, dz = b.z - a.z; const l = Math.hypot(dx, dz); dx /= l; dz /= l;
    const rx = -dz, rz = dx, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    const h = Math.atan2(dx, dz);
    cars.addParked(mx + rx * (e.hw + 0.9) + dx * 6, mz + rz * (e.hw + 0.9) + dz * 6, h, 'nissan-patrol');
    cars.addParked(mx + rx * (e.hw + 0.9) + dx * 13, mz + rz * (e.hw + 0.9) + dz * 13, h, 'nissan-patrol-vtc'); // خارج المسار: كان يصطف خلفها الزحام
    player.place(mx + rx * (e.hw + 2.6) + dx * 1.5, mz + rz * (e.hw + 2.6) + dz * 1.5, h);
  }

  // post-processing
  let composer = null, bloom = null, aoPass = null, smaaPass = null, ssrPass = null;
  if (Q > 0 && !isIOS) { // الآيفون: بلا معالجة لاحقة (هدف نصف دقة عشرية ×٢ + توهج + إخراج بدقة Full HD ≈ ضعف الكلفة)
    // the scene pass keeps its depth for ambient occlusion (and does the multisampling itself); phones get it from «عالية» up,
    // below that a plain scene pass into a 2x multisampled target
    const heavy = !isTouch || Q >= 2;
    const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: heavy ? 0 : 2 });
    composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
    if (heavy) aoPass = new AOPass(scene, camera, isTouch || Q < 3 ? 2 : 4);
    composer.addPass(aoPass || new RenderPass(scene, camera));
    if (aoPass) { composer.addPass(ssrPass = new SSRPass(camera, aoPass.target.depthTexture)); WET[3] = 1; }
    bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.25, 0.35, 1.6);
    const bloomSize = bloom.setSize.bind(bloom); bloom.setSize = (w, h) => bloomSize(w * 0.6, h * 0.6); // a glow needs no full resolution
    composer.addPass(bloom); composer.addPass(new OutputPass());
    if (aoPass) composer.addPass(new TAAPass(camera, aoPass)); // يسكّن رجفة التفاصيل أثناء الحركة
    // final grade (display space): gentle S-curve, a little more colour, soft vignette
    composer.addPass(new ShaderPass({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          // a light sharpening: brings out panel lines and paving without halos
          vec2 px = vec2(dFdx(vUv.x), dFdy(vUv.y));
          vec3 n4 = (texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb + texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb
                   + texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb) * 0.25;
          c = max(c + clamp((c - n4) * 0.18, -0.035, 0.035), 0.0);
          c = mix(c, c * c * (3.0 - 2.0 * c), 0.3);                         // filmic contrast
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          float sat = max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b);
          c = max(mix(vec3(l), c, 1.16 + 0.14 * (1.0 - smoothstep(0.0, 0.35, sat))), 0.0); // vibrance: dull colours gain most
          c += vec3(0.022, 0.010, -0.018) * smoothstep(0.35, 1.0, l)               // warm sunlit highlights
             + vec3(-0.010, 0.002, 0.016) * (1.0 - smoothstep(0.0, 0.3, l));      // cool shade
          vec2 q = vUv - 0.5; c *= 1.0 - 0.32 * dot(q, q) * 1.6;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    // «فائقة» وحدها: تمريرة تنعيم إضافية فوق التنعيم المتعدد (كانت تأكل ربع زمن الإطار على الأجهزة المتوسطة)
    if (Q >= 3) composer.addPass(smaaPass = new SMAAPass(innerWidth, innerHeight));
  }
  // also re-checked every frame: a resize that happens while the world is still loading fires no event we can hear
  let viewW = 0, viewH = 0;
  const fitView = () => {
    if (innerWidth === viewW && innerHeight === viewH) return;
    viewW = innerWidth; viewH = innerHeight;
    renderer.setSize(viewW, viewH); camera.aspect = viewW / viewH; camera.updateProjectionMatrix();
    if (composer) composer.setSize(viewW, viewH);
  };
  addEventListener('resize', fitView); fitView();

  // player car headlights (always in the scene so shaders never recompile)
  const heads = [0, 1].map(() => { const s = new THREE.SpotLight(0xfff1d6, 0, 90, 0.34, 0.75, 1.4); scene.add(s, s.target); return s; });

  const summit = world.net.nodes.find(n => n.kind === 'summit');
  const places = [
    { name: 'وسط المدينة', x: DOWNTOWN.x + 65, z: DOWNTOWN.z + 65 },
    { name: 'كورنيش سراب', ...(world.net.corniche ? offsetPoint(cornicheAt(world.net.corniche, 145), 13) : { x: player.pos.x, z: player.pos.z }), below: true }, // وسط الممشى
    { name: 'الرصيف البحري', x: pier.x1 + 6, z: 200 },
    { name: 'محطة الوقود', x: gas.x, z: gas.z - 14 },
    { name: 'ورشة التظليل', x: gas.tint.x, z: gas.tint.z - 14, below: true },
    { name: 'واحة النخيل', x: OASIS.x - oasisRadius(Math.PI) - 6, z: OASIS.z }, // على الشاطئ لا وسط الماء
    { name: 'عراقيب التطعيس', x: camp.x, z: camp.z },
    { name: 'قمة جبل سراب', x: summit.x, z: summit.z },
    ...(window.__fort ? [{ name: 'قلعة سراب', x: window.__fort.x, z: window.__fort.z + 52 }] : []),
    { name: 'وادي فدى', x: wadi.x, z: wadi.z },
  ];
  ui.initMap(world, city, world.net, places, villages.pads);

  const input = new Input(canvas);
  const rig = new CameraRig(camera, ground, statics); rig.rooms = houses.rooms;
  rig.terrain = heightAt; // رفع الكاميرا فوق حافة العرقوب يتبع الأرض الطبيعية لا الأرصفة والأسطح
  rig.baseFov = settings.fov; rig.yaw = player.heading;
  ui.onSettings = s => { audio.setVolume(s.vol); rig.baseFov = s.fov; };

  // ---------- game state ----------
  let paused = true, mapOpen = false, gameT = 0, zoneT = 0, waypoint = null, route = null, routeT = 0, fpsAcc = 0, fpsN = 0, fpsShow = '';
  let firstTraffic = true, firstPark = true, sinkT = 0, miniT = 0, playing = false;
  // display refresh rate, from the shortest frame intervals seen (60 / 90 / 120 / 144 Hz)
  const frameDts = []; let hzEst = 60;
  const refreshHz = () => hzEst;
  const sampleHz = dt => { if (dt <= 0 || frameDts.length > 400) return; frameDts.push(dt); if (frameDts.length % 60 === 0) { const s = frameDts.slice().sort((a, b) => a - b); const fast = s[Math.floor(s.length * 0.1)]; hzEst = Math.min(165, Math.max(60, Math.round(1 / fast / 10) * 10)); /* a slow GPU is not a slow screen: never below 60 */ } };
  const clock = new THREE.Clock();
  const focus = () => player.state === 'car' ? player.car.pos : player.pos;
  const focusHeading = () => player.state === 'car' ? player.car.heading : player.heading;
  const setPaused = p => { paused = p; ui.showPause(p && !mapOpen); audio.suspend(p); if (!p) input.lock(); };
  const openMap = on => {
    mapOpen = on; ui.showBigMap(on);
    if (on) { paused = true; input.unlock(); ui.drawBigMap(focus().x, focus().z, focusHeading(), route, waypoint); }
    else { paused = false; audio.suspend(false); input.lock(); }
  };
  ui.onWaypoint = (x, z) => {
    if (x === null) { waypoint = null; route = null; ui.toast('أُلغيت الوجهة'); }
    else { waypoint = { x, z }; route = ui.route(focus().x, focus().z, x, z); routeT = 2; ui.toast('تم تحديد الوجهة — اتبع الخط البنفسجي'); }
    ui.drawBigMap(focus().x, focus().z, focusHeading(), route, waypoint);
  };
  input.onLockChange = locked => { if (!locked && playing && !paused && !mapOpen) setPaused(true); };
  document.getElementById('resumeBtn').addEventListener('click', () => setPaused(false));
  document.getElementById('mapBtn').addEventListener('click', () => { ui.showPause(false); openMap(true); });
  document.getElementById('restartBtn').addEventListener('click', () => location.reload());
  document.getElementById('mapClose').addEventListener('click', () => openMap(false));
  document.getElementById('mapClear').addEventListener('click', () => ui.onWaypoint(null));
  let promptKey = null; // tapping the prompt on a phone does what it says
  let airJob = null;
  const airLabel = document.querySelector('#tAir span');
  // أقرب أرض جافة صلبة (حين لا يُعرف آخر موضع)
  const dryNear = (x, z, h) => {
    for (let r = 0; r <= 80; r += 4) for (let a = 0; a < 6.28; a += 0.4) {
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, s = surfaces.at(px, pz);
      if (s.name !== 'water' && s.soft < 0.3 && !statics.query(px - 2.5, pz - 2.5, px + 2.5, pz + 2.5, []).some(it => it.y1 > heightAt(px, pz) + 0.3)) return { x: px, z: pz, h };
    }
    // وسط الصحراء: المكان نفسه، أو أقرب نقطة جافة في أي اتجاه إن كان في الماء
    for (let r = 0; r <= 200; r += 4) for (let a = 0; a < 6.28; a += r ? 0.3 : 7) {
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (surfaces.depth(px, pz) < 0.04) return { x: px, z: pz, h };
    }
    return { x, z, h };
  };
  let boardingNow = null;
  document.getElementById('prompt').addEventListener('pointerdown', () => { if (promptKey) input.pressed.add(promptKey); });
  // ---------- window-tint workshop ----------
  let tintOpen = false, orbit = 0;
  const openTint = () => {
    const c = player.car; tintOpen = true; paused = true; document.body.classList.add('tinting'); input.unlock(); ui.prompt(null);
    const v = c.veh; v.input.throttle = 0; v.input.steer = 0; v.input.handbrake = 1; orbit = rig.yaw;
    ui.openTint(c.tint || [0, 0, 0, 0, 0, 0], t => { c.tint = t; }, (t, ok) => {
      c.tint = t; tintOpen = false; paused = false; document.body.classList.remove('tinting'); audio.suspend(false); input.lock(); v.input.handbrake = 0;
      const fixed = ok && c.glass && c.glass.some(x => x > 0); if (fixed) c.glass = null; // the workshop also replaces cracked / broken glass
      if (ok) ui.toast((fixed ? 'تم تبديل الزجاج المكسور • ' : '') + (t.some(x => x > 0) ? 'تم تظليل الزجاج' : 'الزجاج بلا تظليل'));
    });
  };
  // الهاتف: عند مغادرة الصفحة (تبديل تطبيق، قفل الشاشة، مكالمة) تتوقف اللعبة والصوت ولا يستمر المحرك بالعزف في الخلفية
  const onHide = () => {
    // أصابع اللمس تضيع عند مغادرة الصفحة (لا يصل حدث رفع الإصبع): نفرّغ الأزرار كي لا يبقى البنزين مضغوطًا
    for (const k in input.t) input.t[k] = 0; document.querySelectorAll('.tb.on').forEach(b => b.classList.remove('on'));
    if (playing && !paused && !mapOpen && !tintOpen) setPaused(true); else if (audio) audio.suspend(true);
  };
  // منع انطفاء الشاشة أثناء اللعب (يُحرَّر القفل تلقائيًا عند الإخفاء، فنطلبه من جديد عند العودة)
  let wake = null;
  const keepAwake = async () => { try { if (isTouch && playing && navigator.wakeLock && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (_) { /* غير مسموح */ } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) onHide(); else keepAwake(); });
  addEventListener('pagehide', onHide);
  // الهاتف عموديًا: تغطي الشاشةَ رسالةُ «أدر الهاتف»، فنوقف اللعب كي لا تواصل السيارة سيرها تحتها
  matchMedia('(orientation: portrait)').addEventListener('change', e => { if (e.matches && isTouch) onHide(); });
  addEventListener('keydown', e => {
    if (e.repeat) return;
    if (mapOpen && (e.code === 'KeyM' || e.code === 'Escape')) { e.preventDefault(); input.pressed.delete(e.code); openMap(false); return; } // وإلا رأت حلقة اللعب الضغطة نفسها ففتحت الخريطة من جديد
    if (!playing || mapOpen || ui.modalStack.length) return;
    // Esc pauses (also when the page cannot lock the mouse pointer); P toggles. Esc never resumes, so leaving
    // pointer lock with Esc (which may also deliver this keydown) cannot pause and immediately unpause.
    if (e.code === 'Escape') { e.preventDefault(); if (!paused) setPaused(true); }
    else if (e.code === 'KeyP') { e.preventDefault(); setPaused(!paused); }
  });
  ui.buildTravel(places, p => {
    boardingNow?.cancel(); leaving = false;
    if (player.state === 'car') { const c = player.car; c.veh.place(p.x, p.z, c.heading); }
    else player.place(p.x, p.z, player.heading);
    rig.init = false; ui.toast('انتقلت إلى ' + p.name); setPaused(false);
  });
  canvas.addEventListener('click', () => {
    if (!playing) { playing = true; keepAwake(); ui.clickToPlay(false); ui.showHud(true); if (isTouch) document.getElementById('touch').classList.remove('hidden'); audio.start(); setPaused(false); return; }
    if (!input.locked && !paused && !mapOpen) input.lock();
  });
  document.getElementById('clickPlay').addEventListener('click', () => canvas.click());

  // engine off: the prompt at the bottom already says how to start it (a toast repeated the same line at the top)
  const seated = c => { if (c.veh.engineOn) ui.toast('المحرك يعمل — انطلق', 2200); };
  const boarding = new Boarding(player, cars, statics, ground, audio, (c, how) => {
    if (how === 'in') seated(c);
    else if (how === 'out') c.driver = null;
    else if (c.driver === 'player') c.driver = null;
  });
  // the bus, and a car with something against both doors: straight in or out, no animation
  const jumpIn = c => { c.driver = 'player'; player.state = 'car'; player.car = c; audio.play('door', 0.9); seated(c); };
  const jumpOut = () => {
    const c = player.car, v = c.veh;
    let placed = false;
    for (const sd of [1, -1]) {
      const x = v.pos.x + v.right.x * (c.spec.W / 2 + 0.75) * sd, z = v.pos.z + v.right.z * (c.spec.W / 2 + 0.75) * sd;
      const items = statics.query(x - 0.5, z - 0.5, x + 0.5, z + 0.5, []);
      const blocked = items.some(it => it.y1 > v.pos.y - 0.5 && (it.type === 0 ? (x > it.x0 - 0.4 && x < it.x1 + 0.4 && z > it.z0 - 0.4 && z < it.z1 + 0.4) : Math.hypot(x - it.x, z - it.z) < it.r + 0.4));
      if (!blocked) { player.place(x, z, c.heading); placed = true; break; }
    }
    if (!placed) { player.place(v.pos.x, v.pos.z, c.heading); player.pos.y = v.pos.y + c.spec.H; }
    player.restPose(); c.driver = null; player.state = 'foot'; player.car = null; v.input.throttle = 0; v.input.steer = 0;
    audio.play('door', 0.9);
  };
  let leaving = false; // F at low speed: brake to a stop, then get out
  const enterExit = () => {
    if (player.state === 'foot') {
      const c = cars.nearestCar(player.pos.x, player.pos.z, 2.4);
      if (!c || player.swim || (c.spec.name === 'bus' && c.mode === 'ai')) return;
      cars.toDynamic(c); c.empty = true; c.sleep = 0; c.veh.vel.set(0, 0, 0); // whoever drove it got out
      c.driver = 'player';
      if (!boarding.enter(c)) jumpIn(c);
    } else if (player.state === 'car') {
      if (Math.abs(player.car.veh.speed) > 9) { ui.toast('خفّف السرعة أولًا للنزول'); return; }
      leaving = true;
    }
  };
  const leaveWhenStopped = () => {
    const v = player.car.veh;
    v.input.throttle = 0; v.input.handbrake = 1;
    if (v.vel.length() > 0.5) return;
    leaving = false; v.vel.set(0, 0, 0);
    if (!boarding.exit(player.car)) { v.input.handbrake = 0; jumpOut(); }
  };

  boardingNow = boarding;
  const weather = new Weather(scene, sky, {
    drops: [4000, 7000, 11000, 15000][isTouch ? Math.min(Q, 1) : Q],
    onChange: name => { if (playing) ui.toast('الطقس: ' + name, 2600); },
    onThunder: vol => audio.thunder(vol),
  });
  const probe = Q >= 1 && !(isTouch && Q < 2) ? new CarProbe(renderer, scene, carMaterials, Q >= 2 ? 192 : 128) : null;
  window.__dbg = { pebbles, weather, probe, grass, alleys, audio, bloom, composer, scene, camera, renderer, world, city, cars, player, peds, sky, nature, heightAt, ground, statics, rig, ui, setPaused, enterExit,
    boarding, tp: (x, z) => { boarding.cancel(); if (player.state === 'car') player.car.veh.place(x, z, player.car.heading); else player.place(x, z, player.heading); rig.init = false; } };

  // ترشيح حاد لكل الخامات: المنخفض منها كان يتلألأ على النوافذ والتفاصيل أثناء الحركة
  scene.traverse(o => { for (const m of [].concat(o.material || [])) for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t && t.anisotropy < 8) { t.anisotropy = 8; if (t.image) t.needsUpdate = true; } });

  if (isIOS) scene.traverse(o => { for (const m of [].concat(o.material || [])) for (const t of [m.map, m.normalMap, m.roughnessMap, m.emissiveMap]) if (t && t.anisotropy > 4) t.anisotropy = 4; }); // ترشيح ٤× يكفي الآيفون (١٦× يضاعف قراءة الخامات على الأرض والواجهات)
  // warm up: compile every shader and upload every mesh now. Left to first sight, each one froze the game for up to a second.
  ui.showBuild('تجهيز الرسوميات'); await frame();
  sky.update(0, player.pos, true);
  if (probe) {
    for (const root of mirrored) probe.include(root);
    nature.group.traverse(o => { const e = o.material && o.material.emissive; if (o.isMesh && e && e.r + e.g + e.b > 0) probe.include(o); }); // street lamps
    scene.traverse(o => { if (o.isLight) probe.include(o); }); // same lights, same shader programs
    probe.update(player.pos); // fills all six faces before the car materials are compiled
  }
  for (const type in cars.types) if (cars.types[type].open) cars.openSet(type);
  {
    const undo = [];
    scene.traverse(o => {
      if (o.isLOD) return;
      const v = o.visible, c = o.frustumCulled, n = o.isInstancedMesh ? o.count : null;
      o.visible = true; o.frustumCulled = false; if (n === 0) o.count = 1;
      undo.push(() => { o.visible = v; o.frustumCulled = c; if (n !== null) o.count = n; });
    });
    camera.position.set(player.pos.x - 8, player.pos.y + 4, player.pos.z); camera.lookAt(player.pos.x, player.pos.y + 1, player.pos.z);
    setLampNight(1);
    if (composer) composer.render(); else renderer.render(scene, camera);
    setLampNight(sky.night);
    for (const f of undo) f();
  }
  // nothing in the landscape ever moves: stop recomputing thousands of matrices every frame
  for (const root of staticRoots) {
    root.updateMatrixWorld(true);
    root.traverse(o => { o.matrixAutoUpdate = false; o.matrixWorldAutoUpdate = false; });
  }
  // hide what the camera cannot see (behind it, or lost in the fog) and widen the view when it turns or jumps
  const culler = createViewCuller(scene, staticRoots); let cullAcc = 0, cullTick = 0;
  const diag = createDiag({ scene, renderer, kenney, nature, cars, grass }); let tLoop = 0, dUpd = 0, dRen = 0, dN = 0, lastCalls = 0, lastTris = 0;
  const viewDir = new THREE.Vector3();
  window.__dbg.culler = culler; window.__dbg.breakables = breakables; window.__dbg.rails = rails;
  ui.hideBuild(); ui.clickToPlay(true);
  try { localStorage.removeItem('sarab.boot'); localStorage.removeItem('sarab.step'); } catch (_) { /* ignore */ } dispatchEvent(new Event('sarab-ready')); // جهز العالم
  if (isTouch) { const seenT = new Set(), list = []; scene.traverse(o => { for (const m of [].concat(o.material || [])) for (const k in m) { const t = m[k]; if (t && t.isTexture && !seenT.has(t) && t.image) { seenT.add(t); list.push(t); } } }); const warm = () => { for (let i = 0; i < 3 && list.length; i++) { try { renderer.initTexture(list.pop()); } catch (_) { /* تجاهل */ } } if (list.length) requestAnimationFrame(warm); }; requestAnimationFrame(warm); }
  if (isIOS || new URLSearchParams(location.search).has('free')) { memFree.on = true; window.__dbg.freedMB = Math.round(sweep(scene) / 1e6); } // الآيفون: نحرّر نسخ الرؤوس بعد رفعها: لم تنهَر الصفحة

  const gov = createGovernor({ pinPr: isIOS, fixedLevel: isIOS ? [4, 2, 0][Math.min(Q, 2)] : null, renderer, quality: Q, prCap, ao: aoPass, bloom, smaa: smaaPass, nature, grass, shops,
    resize: pr => { renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight); if (composer) { composer.setPixelRatio(pr); composer.setSize(innerWidth, innerHeight); } } });
  window.__dbg.gov = gov; window.__dbg.light = light;

  const obstacles = [];
  renderer.setAnimationLoop(() => {
    tLoop = performance.now(); fitView();
    const rawDt = clock.getDelta(), dt = Math.min(rawDt, 0.05); sampleHz(rawDt);
    lastCalls = renderer.info.render.calls; lastTris = renderer.info.render.triangles; // نقرأ أرقام الإطار السابق قبل التصفير (كانت تظهر صفرًا)
    renderer.info.reset();
    if (playing && !paused && !window.__noGov) gov.sample(rawDt, refreshHz()); // حاكم الأداء (js/perf.js)
    gov.frame();
    fpsAcc += dt; fpsN++; if (fpsAcc > 0.5) { fpsShow = Math.round(fpsN / fpsAcc) + ' FPS • ×' + renderer.getPixelRatio().toFixed(2) + ' • ' + lastCalls + ' draw • ' + (lastTris / 1e6).toFixed(2) + 'M tri' + (dN ? ' • تحديث ' + (dUpd / dN).toFixed(1) + ' • رسم ' + (dRen / dN).toFixed(1) + ' مل.ث' : ''); fpsAcc = 0; fpsN = 0; dUpd = dRen = dN = 0; diag.show(isIOS && settings.fps); }
    ui.fps(settings.fps, fpsShow);
    if (paused) {
      if (!playing) rig.update(0, input, settings.sens, { car: null, player }, settings.inv);
      if (tintOpen && player.car) { // the workshop: slow turn round the car so every window is seen
        const c = player.car; orbit += dt * 0.35; const r = Math.min(4.6, c.spec.L * 0.75 + 1.4); // stays inside the garage walls
        camera.position.set(c.pos.x + Math.sin(orbit) * r, c.pos.y + c.spec.H + 0.9, c.pos.z + Math.cos(orbit) * r); const fx = -Math.sin(orbit), fz = -Math.cos(orbit), k = r * 0.3; camera.lookAt(c.pos.x - fz * k, c.pos.y + c.spec.H * 0.55, c.pos.z + fx * k); // car in the left part of the screen, beside the panel
        cars.render({ camPos: camera.position, night: sky.night });
      }
      render(); input.endFrame(); return;
    }
    gameT += dt;
    const st = input.state;
    // ---- actions
    if (input.hit('KeyF')) enterExit();
    if (input.hit('KeyM')) { openMap(true); input.endFrame(); return; }
    if (input.hit('Pause')) { setPaused(true); input.endFrame(); return; }
    if (input.hit('KeyC')) rig.view = (rig.view + 1) % 2;
    if (input.hit('KeyJ')) weather.cycle();
    if (input.hit('KeyV') && player.state === 'car') { // تبديل نظام القيادة: سبورت ⇄ أوفرود
      const v = player.car.veh;
      if (!player.car.spec.modes) ui.toast('هذه السيارة بنظام قيادة واحد', 1400);
      else { v.setMode(v.mode === 'sport' ? 'light' : v.mode === 'light' ? 'off' : 'sport'); ui.toast(v.mode === 'sport' ? 'نظام سبورت: دفع خلفي · ثبات وسرعة على الأسفلت' : v.mode === 'light' ? 'نظام دبل خفيف: دفع رباعي خفيف · درفت على الرمل والجبال والضواحي' : 'نظام دبل ثقيل أوفرود: دفع رباعي قوي · للرمال والطرق الوعرة', 2600); }
    }
    if (input.hit('KeyB') && player.state === 'car') { // نوع الدفع في الأوفرود
      const v = player.car.veh;
      if (!player.car.spec.modes) ui.toast('هذه السيارة بنظام قيادة واحد', 1400);
      else if (v.mode !== 'off') ui.toast('اختيار الدفع متاح في نظام دبل ثقيل أوفرود (V)', 1800);
      else { const d = v.cycleDrive(); ui.toast(d === 'awd' ? 'دبل ثقيل: أمامي وخلفي' : d === 'fwd' ? 'دفع أمامي' : 'دفع خلفي', 1800); }
    }
    if (input.hit('KeyI') && player.state === 'car') { // ignition: crank ~1 s, then the engine runs; again to switch it off
      const v = player.car.veh;
      if (v.engineOn) { if (Math.abs(v.speed) < 1.5) { v.engineOn = false; ui.toast('أُطفئ المحرك', 1200); } else ui.toast('توقّف أولًا لإطفاء المحرك', 1200); }
      else if (!(v.cranking > 0)) { v.cranking = 0.95; audio.play('engine_start', 0.8); }
    }
    if (player.state === 'car') { const v = player.car.veh; if (v.cranking > 0 && (v.cranking -= dt) <= 0) { v.cranking = 0; v.engineOn = true; v.flooded = false; v.rpm = 1300; } }
    if (input.hit('KeyR') && player.state === 'car') {
      const v = player.car.veh;
      // مغرّزة أو في الماء: تُسحب إلى آخر أرض صلبة مرت عليها
      const bogged = v.sink > 0.3 || v.flooded || v.wade > 0.25;
      // آخر أرض صلبة إن كانت قريبة، وإلا تُحرَّر في مكانها (لا نقل لمئات الأمتار وسط العراقيب)
      const near = v.firm && Math.hypot(v.firm.x - v.pos.x, v.firm.z - v.pos.z) < (v.flooded || v.wade > 0.25 ? 150 : 45);
      const to = bogged ? (near ? v.firm : dryNear(v.pos.x, v.pos.z, player.car.heading)) : { x: v.pos.x, z: v.pos.z, h: player.car.heading };
      const wet = v.flooded; v.place(to.x, to.z, to.h);
      if (bogged) ui.toast(wet ? 'سُحبت السيارة من الماء — شغّل المحرك' : 'أُخرجت السيارة من الغرز', 2200);
    }
    if (input.hit('KeyG') && player.state === 'car') {
      const v = player.car.veh;
      if (Math.abs(v.speed) > 1) ui.toast('توقّف أولًا لضبط ضغط الإطارات', 1500);
      else if (!airJob) { airJob = { t: 2.2, v, to: !v.deflated }; ui.toast(v.deflated ? 'جارٍ نفخ الإطارات…' : 'جارٍ تنفيس الإطارات…', 2000); }
    }
    if (airJob && (airJob.t -= dt) <= 0) {
      airJob.v.deflated = airJob.to;
      ui.toast(airJob.to ? 'الإطارات منفّسة: قُد بهدوء للخروج من الرمل' : 'نُفخت الإطارات', 2400); airJob = null;
    }
    let inCar = player.state === 'car';
    if (inCar) {
      const v = player.car.veh;
      v.input.throttle = (st.fwd ? 1 : 0) - (st.back ? 1 : 0);
      v.input.steer = st.steerA ? st.steerA : (st.right ? 1 : 0) - (st.left ? 1 : 0);
      v.input.handbrake = st.handbrake ? 1 : 0;
      if (leaving) leaveWhenStopped();
      inCar = player.state === 'car';
      if (st.horn && Math.random() < dt * 4) cars.events.push({ type: 'horn', x: v.pos.x, z: v.pos.z });
      if (inCar && v.inWater > 0.7) { // sinking car → swim out
        sinkT += dt;
        if (sinkT > 1.5) { const c = player.car; c.driver = null; player.state = 'foot'; player.car = null; v.input.throttle = 0; v.input.steer = 0; v.input.handbrake = 0; player.place(v.pos.x, v.pos.z, c.heading); player.pos.y = -1.25; ui.toast('غرقت السيارة! اسبح نحو الشاطئ'); sinkT = 0; inCar = false; leaving = false; }
      } else sinkT = 0;
    }
    // ---- simulation
    player.hideInCar = rig.view === 1; // first-person: the camera sits in the driver's head
    player.update(dt, st, rig.yaw, cars.cars);
    if (player.knocked) { player.knocked = false; audio.play('impact_light', 0.8); rig.shake = 0.6; }
    // هبوط ثقيل (سقوط من ارتفاع): صوت ارتطام خفيف يشتد بسرعة الارتطام مع اهتزاز بسيط للكاميرا
    if (player.landHit) { const k = Math.min(1, (player.landHit - 8) / 5); player.landHit = 0; audio.play('impact_light', 0.15 + 0.4 * k, 1.1 - 0.25 * k); rig.shake = Math.max(rig.shake, 0.12 + 0.3 * k); }
    const f = focus();
    obstacles.length = 0; if (player.state !== 'car') obstacles.push(player); peds.obstacles(obstacles);
    const m = regionMasks(f.x, f.z);
    // اتجاه النظر الفعلي وزاويته (مع هامش) لإخفاء السيارات والمشاة خلف الكاميرا
    camera.getWorldDirection(viewDir);
    const fl = Math.hypot(viewDir.x, viewDir.z), halfH = Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect);
    const view = fl > 0.35 ? { x: viewDir.x / fl, z: viewDir.z / fl, cos: Math.cos(Math.min(3, halfH + 0.55)), cx: camera.position.x, cz: camera.position.z } : null;
    peds.view = view;
    const tctx = { view, time: gameT, focus: f, obstacles, inCity: m.city > 0.3, camDir: { x: Math.sin(rig.yaw), z: Math.cos(rig.yaw) }, camPos: camera.position, night: sky.night, initial: firstTraffic };
    if (firstTraffic) { for (let k = 0; k < 30; k++) cars.update(0.0005, tctx); firstTraffic = false; tctx.initial = false; }
    parkingLife.update(dt, f, firstPark); firstPark = false;
    if (!diag.st.nosim) cars.update(dt, tctx);
    // السائق يُجلَّس بعد تحريك السيارات: كان يُجلَّس على موضعها في الإطار السابق فيظهر خارجها عند السرعة والدرفت
    if (player.state === 'car') player.sit(0);
    boarding.update(dt, st);
    carFx.update(dt, cars.cars, camera, sky.dayFactor, renderer.getPixelRatio(), waterAt);
    const puddleHit = carFx.wetFx(dt, cars.cars, peds.list, camera, surfaces.at, inCar ? player.car : null);
    if (puddleHit > 0.15) audio.splash(0.25 + 0.5 * puddleHit, 0.55);
    // إثارة الرمل: اهتزاز مع السرعة، وارتطام وغبار عند الهبوط من العرقوب
    if (inCar && player.car.veh) {
      const v = player.car.veh, sandy = v.surf && v.surf.soft > 0.3;
      if (sandy && !v.jumpT) rig.shake = Math.max(rig.shake, Math.min(0.16, Math.max(0, Math.abs(v.speed) - 5) * 0.007));
      if (v.landed) {
        const { air, impact } = v.landed; v.landed = null;
        const k = Math.min(1, impact / 9);
        if (sandy) carFx.landing(v, impact);
        if (k > 0.15) { audio.play('impact_light', 0.25 + 0.6 * k, 0.55); rig.shake = Math.max(rig.shake, 0.25 + 0.7 * k); }
        if (air > 0.85 && v.up.y > 0.6) ui.toast('قفزة ' + air.toFixed(1).replace('.', '٫').replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[d]) + ' ثانية!', 1600);
      }
    }
    if (player.stepEvent) {
      const e = player.stepEvent; player.stepEvent = null;
      const splashed = carFx.footstep(e, waterAt(e.x, e.z));
      if (!(e.depth > 0)) { if (splashed) audio.splash(e.land ? 0.45 : 0.13 + Math.min(0.12, e.speed * 0.02), e.land ? 0.8 : 1.15); else if (WET[0] > 0.3) audio.splash(0.05 * WET[0], 1.7); }
      if (e.depth > 0) audio.splash(e.land ? 0.7 : 0.22 + Math.min(0.2, e.speed * 0.03), e.land ? 0.7 : 1);
    }
    if (!diag.st.nosim) peds.update(dt, f, cars.cars, cars.events);
    // ---- events (crashes, horns)
    for (const e of cars.events) {
      if (e.type === 'glass') { audio.play('crash_glass', 0.9, 0.95 + Math.random() * 0.15, { x: e.x, y: f.y + 1, z: e.z }); continue; }
      if (e.type === 'doorshut') { audio.play('impact_light', 0.35, 0.65, { x: e.x, y: f.y + 1, z: e.z }); continue; }
      if (e.type !== 'crash') continue;
      const mine = player.car && (e.car === player.car || e.other === player.car);
      const vol = Math.min(1, e.speed / 16), pos = mine ? null : { x: e.x, y: f.y + 1, z: e.z };
      if (e.speed > 9) audio.play('crash_heavy', vol, 0.9 + Math.random() * 0.2, pos);
      else audio.play('impact_light', 0.4 + vol, 0.9 + Math.random() * 0.2, pos);
      if (mine) rig.shake = Math.max(rig.shake, Math.min(1.2, e.speed / 14));
    }
    cars.events.length = 0;
    // ---- الأجسام المكسورة: فيزياء سقوطها وأصواتها
    breakables.update(dt, f, cars.cars);
    for (const e of breakables.events) {
      const pos = { x: e.x, y: f.y + 1, z: e.z }, vol = Math.min(1, 0.35 + e.speed / 30);
      if (e.sound === 'metal') { audio.play('crash_heavy', vol * 0.7, 1.15, pos); audio.play('crash_glass', vol * 0.35, 1.1, pos); }
      else audio.play('impact_light', vol, e.sound === 'wood' ? 0.7 : 1.35, pos);
      if (player.state === 'car' && Math.hypot(e.x - f.x, e.z - f.z) < 6) rig.shake = Math.max(rig.shake, e.sound === 'metal' ? 0.5 : 0.25);
    }
    breakables.events.length = 0;
    // ---- camera, sky, world animation
    rig.update(dt, input, settings.sens, { car: inCar ? player.car : null, player }, settings.inv);
    { const t = focus(); SEE.value.set(t.x, t.y + (inCar ? 0.6 : 1.2), t.z); }
    weather.update(dt, camera);
    sky.update(dt * (input.keys.KeyT ? 60 : 1), camera.position);
    const gloom = Math.max(sky.night, weather.now.over * 0.6); // the street lamps come on under a dark sky too
    ocean.userData.uniforms.uTime.value += dt; oasis.userData.update(dt, sky.night);
    if (ocean.userData.uniforms.uNight) ocean.userData.uniforms.uNight.value = sky.night;
    facade.userData.uniforms.uNight.value = sky.night;
    NIGHT.value = THREE.MathUtils.smoothstep(sky.night, 0.2, 0.7);
    updateNature(nature, camera.position, sky.night, gameT);
    cullAcc += dt; if (!LOW_DETAIL || (cullTick++ & 1) === 0) { culler.update(cullAcc, camera); cullAcc = 0; } // الآيفون: قاطع الرؤية (٥ آلاف خلية) مرة كل إطارين
    // the cars' reflections: one face of the probe per frame, less often on a struggling machine
    if (probe) culler.around(f.x, f.z, 180, () => probe.update(f, gov.level >= 4 ? 8 : gov.level >= 2 ? 4 : 2));
    updateShops(shops, f, dt, audio); updateHouses(houses, f, dt, audio);
    updateBackdrop(backdrop, sky.night);
    setLampNight(gloom);
    if (roofProps.userData.blink) roofProps.userData.blink.emissiveIntensity = Math.sin(gameT * 3) > 0.3 ? 4 : 0.15;
    if (bloom) bloom.strength = 0.22 + gloom * 0.28;
    const lit = THREE.MathUtils.smoothstep(sky.night, 0.3, 0.6);
    heads.forEach((s, i) => {
      if (!inCar || lit < 0.01) { s.intensity = 0; return; }
      const c = player.car, v = c.veh, side = i ? -0.55 : 0.55;
      // منبع الضوء خلف زجاج المصباح الفعلي إن عُرف موضعه، وإلا موضع تقريبي
      const HL = c.spec.lamps && c.spec.lamps.head;
      if (HL) s.position.copy(v.pos).addScaledVector(v.fwd, HL.z - 0.12).addScaledVector(v.right, i ? -HL.x : HL.x).addScaledVector(v.up, HL.y - c.spec.cgH);
      else s.position.copy(v.pos).addScaledVector(v.fwd, c.spec.zmax - 0.3).addScaledVector(v.right, side).addScaledVector(v.up, 0.1);
      // شعاع منخفض واقعي: يمتد بعيدًا ويميل قليلًا للأسفل، ويتباعد يمينًا ويسارًا بزاوية خفيفة
      s.target.position.copy(s.position).addScaledVector(v.fwd, 28).addScaledVector(v.right, i ? -2.2 : 2.2).addScaledVector(v.up, -1.35);
      s.intensity = 85 * lit;
    });
    grass.update(dt, camera.position, gameT);
    pebbles.mesh.visible = gov.level < 3; if (pebbles.mesh.visible) pebbles.update(camera.position);
    alleyT -= dt; if (alleyT <= 0) { alleyT = 0.25; alleys.userData.update(camera.position, (isTouch && Q < 2 ? 0.7 : [0.8, 1, 1.2, 1.5][Q]) * gov.far); }
    // ---- audio
    const cv = inCar ? player.car.veh : null;
    audio.update({
      car: cv ? { rpm: cv.wheels.some(w => w.dig) ? Math.max(cv.rpm, 4200) : cv.rpm, throttle: cv.input.throttle, slip: cv.sim && cv.surf && cv.surf.rr > 0.02 ? 0 : cv.slip, speed: cv.speed, kind: cv.spec.name, shift: cv.shiftT > 0, on: cv.engineOn, surf: cv.surf, wade: cv.wade, dig: cv.wheels.some(w => w.dig) } : null, horn: inCar && st.horn,
      foot: { grounded: player.grounded && !player.swim, speed: player.speed, surface: player.stepSurface },
      day: 1 - sky.night, city: m.city, desert: m.desert, coast: Math.max(0, coastDist(f.x, f.z)), alt: f.y,
    });
    audio.listener(camera);
    audio.weather(weather.now.rain, inCar, cv ? WET[0] * Math.min(1, Math.max(0, Math.abs(cv.speed) - 2) / 22) : 0);
    // ---- HUD
    ui.tick(dt);
    zoneT -= dt; if (zoneT <= 0) { zoneT = 0.5; ui.setZone(zoneName(f.x, f.z, f.y, { gas, pier })); ui.setClock(sky.time); }
    ui.speedo(inCar ? player.car : null);
    document.body.classList.toggle('in-car', inCar);
    {
      const v = inCar ? player.car.veh : null, sandy = !!v && (v.deflated || v.sink > 0.05 || !!(v.surf && v.surf.soft > 0.3));
      document.body.classList.toggle('sandy', sandy);
      document.body.classList.toggle('modes', !!v && !!player.car.spec.modes);
      const label = v && v.deflated ? 'نفخ' : 'تنفيس', span = airLabel;
      if (span.textContent !== label) span.textContent = label;
    }
    const K = isTouch ? { F: 'زر «ركوب»', R: 'زر «إعادة»', E: 'هنا', I: 'زر «محرك»' } : { F: 'F', R: 'R', E: 'E', I: 'I' };
    promptKey = null;
    if (player.state === 'board') ui.prompt(null);
    else if (!inCar) { const c = cars.nearestCar(player.pos.x, player.pos.z, 2.4); const can = c && !(c.spec.name === 'bus' && c.mode === 'ai'); if (can) promptKey = 'KeyF'; ui.prompt(can ? 'اضغط ' + K.F + ' لركوب السيارة' : player.swim ? 'أنت تسبح — اتجه نحو الشاطئ' : null); }
    else {
      const v = player.car.veh, T = gas.tint, p = player.car.pos;
      const atShop = T && p.x > T.x0 && p.x < T.x1 && p.z > T.z0 && p.z < T.z1 && Math.abs(v.speed) < 1.5;
      if (atShop && input.hit('KeyE')) openTint();
      else if (atShop) { promptKey = 'KeyE'; ui.prompt('ورشة التظليل — اضغط ' + K.E + ' لاختيار تظليل النوافذ'); }
      else if (T && Math.hypot(p.x - T.x, p.z - T.z) < 30) ui.prompt('أدخل السيارة إلى داخل الورشة وتوقّف');
      else if (Math.abs(v.speed) < 0.5 && v.up.y < 0.3) { promptKey = 'KeyR'; ui.prompt('السيارة مقلوبة — اضغط ' + K.R + ' لإعادتها'); }
      else if (v.flooded) { promptKey = 'KeyR'; ui.prompt('غرق المحرك في الماء — اضغط ' + K.R + ' لسحب السيارة'); }
      else if (v.stuck) { promptKey = 'KeyG'; ui.prompt(v.deflated ? 'ادعس بهدوء — الإطارات المنفّسة ستخرجك' : 'غرزت! بدّل بين الأمام والخلف، أو نفّس الإطارات ' + (isTouch ? 'بزر «تنفيس»' : '(G)')); }
      else if (v.deflated && v.surf && v.surf.rr === 0 && Math.abs(v.speed) < 8) { promptKey = 'KeyG'; ui.prompt('خرجت من الرمل — توقّف وانفخ الإطارات ' + (isTouch ? 'بزر «نفخ»' : '(G)')); }
      else if (!v.engineOn) { promptKey = 'KeyI'; ui.prompt(v.cranking > 0 ? 'جارٍ تشغيل المحرك…' : 'المحرك متوقف — اضغط ' + K.I + ' لتشغيله'); }
      else ui.prompt(null);
    }
    if (waypoint) {
      routeT -= dt; if (routeT <= 0) { routeT = 2; route = ui.route(f.x, f.z, waypoint.x, waypoint.z); }
      if (Math.hypot(f.x - waypoint.x, f.z - waypoint.z) < 25) { waypoint = null; route = null; ui.toast('وصلت إلى وجهتك'); }
    }
    miniT -= dt; if (miniT <= 0) { miniT = 1 / 30; ui.drawMinimap(f.x, f.z, focusHeading(), rig.yaw, inCar ? player.car.veh.speed : player.speed, route, waypoint); }
    render();
    input.endFrame();
  });
  function render() { const a = performance.now(); dUpd += a - tLoop; if (composer) composer.render(); else renderer.render(scene, camera); dRen += performance.now() - a; dN++; }
}

// الغرف المجوّفة تكشف ما كان مدفونًا داخل المباني المصمتة: نزيله قبل بناء المواقف والمصادمات
function clearRooms(city, solids = []) {
  const rooms = city.houses || [], G = 40, grid = new Map(), walls = new Map();
  for (const h of solids) for (let i = Math.floor(h.x0 / G); i <= Math.floor(h.x1 / G); i++) for (let j = Math.floor(h.z0 / G); j <= Math.floor(h.z1 / G); j++) {
    const k = i + ',' + j; if (!walls.has(k)) walls.set(k, []); walls.get(k).push(h);
  }
  for (const h of rooms) for (let i = Math.floor(h.x0 / G); i <= Math.floor(h.x1 / G); i++) for (let j = Math.floor(h.z0 / G); j <= Math.floor(h.z1 / G); j++) {
    const k = i + ',' + j; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(h);
  }
  const hits = (x0, z0, x1, z1, grid_ = grid) => {
    for (let i = Math.floor(x0 / G); i <= Math.floor(x1 / G); i++) for (let j = Math.floor(z0 / G); j <= Math.floor(z1 / G); j++)
      for (const h of grid_.get(i + ',' + j) || []) if (x0 < h.x1 - 0.2 && x1 > h.x0 + 0.2 && z0 < h.z1 - 0.2 && z1 > h.z0 + 0.2) return true;
    return false;
  };
  const car = p => { const s = Math.abs(Math.sin(p.rot)), co = Math.abs(Math.cos(p.rot)), hx = s * 2.4 + co, hz = co * 2.4 + s; return !hits(p.x - hx, p.z - hz, p.x + hx, p.z + hz) && !hits(p.x - hx, p.z - hz, p.x + hx, p.z + hz, walls); };
  const P = city.parking;
  P.bays = P.bays.filter(car);
  for (const k of ['lines', 'stops', 'aprons', 'curbs']) if (P[k]) P[k] = P[k].filter(r => !hits(r.x0, r.z0, r.x1, r.z1));
  // ما صار تحت المباني الجاهزة: خطوط ومصدّات، ولوحة P بلا موقف قربها
  for (const k of ['lines', 'stops']) P[k] = P[k].filter(r => !hits(r.x0, r.z0, r.x1, r.z1, walls));
  P.signs = P.signs.filter(s => !hits(s.x - 0.5, s.z - 0.5, s.x + 0.5, s.z + 0.5, walls) && P.bays.some(b => Math.hypot(b.x - s.x, b.z - s.z) < 25));
  city.props.parked = city.props.parked.filter(car);
  // حاويات حُذف شكلها وبقيت مصادمتها تسدّ الأبواب
  const dumps = city.props.litter.filter(p => p.k === 'dumpster'), near = (a, b) => Math.abs(a - b) < 0.02;
  city.colliders = city.colliders.filter(o => {
    const w = o.x1 - o.x0, d = o.z1 - o.z0;
    if (!((near(w, 1.9) && near(d, 1.2)) || (near(w, 1.2) && near(d, 1.9)))) return true;
    return dumps.some(p => near(p.x, (o.x0 + o.x1) / 2) && near(p.z, (o.z0 + o.z1) / 2));
  });
}
