// View culler: keeps the world out of the renderer (and out of the shadow pass) where the player cannot see it.
//  - everything behind the camera (outside a widened view cone) is hidden, except a safety ring close by, because
//    buildings just behind the camera still cast shadows into view and are reflected in glass;
//  - everything beyond FAR is hidden (the fog has swallowed it by then);
//  - the cone widens with how fast the camera turns and how fast it moves, and a jump (teleport, respawn) shows
//    everything for a moment, so a sudden turn finds the world already drawn. Hiding is only a visibility flag: the
//    meshes stay uploaded on the GPU, so showing them again costs nothing and cannot stutter.
import * as THREE from 'three';
import { FOG } from './fogfar.js';
import { LOW_DETAIL } from '../controls.js';

const KEEP = LOW_DETAIL ? 35 : 85;         // metres around the camera that are always drawn (the sun's shadow box reaches 75 m)
const FAR = 2000;        // beyond this the fog is opaque anyway
const BASE_MARGIN = LOW_DETAIL ? 0.18 : 0.3; // radians added to the half field of view
const TMP = new THREE.Vector3(), FWD = new THREE.Vector3(), SPH = new THREE.Sphere();

export function createViewCuller(scene, roots) {
  const cells = [];
  scene.updateMatrixWorld(true);
  const seen = new Set();
  const visit = o => {
    if (seen.has(o) || !(o.isMesh || o.isInstancedMesh) || o.isSkinnedMesh || o.frustumCulled === false || !o.geometry) return;
    seen.add(o);
    const m = o.material;
    if (m && !Array.isArray(m) && m.transparent && m.depthWrite === false) return;   // glows, pools, decals: other systems own them
    if (o.isInstancedMesh) { if (!o.boundingSphere) o.computeBoundingSphere(); SPH.copy(o.boundingSphere); }
    else { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); SPH.copy(o.geometry.boundingSphere); }
    SPH.applyMatrix4(o.matrixWorld);
    if (SPH.radius < 10 || SPH.radius > 3500) return;
    const managed = o.userData.maxDist !== undefined || o.userData.cx !== undefined || o.userData.lod !== undefined;
    cells.push({ o, x: SPH.center.x, z: SPH.center.z, r: SPH.radius, managed, mine: false });
  };
  for (const root of roots) root.traverse(visit);

  const st = { total: cells.length, shown: cells.length, hidden: 0, margin: BASE_MARGIN, yawRate: 0 };
  let lastYaw = null, lastX = 0, lastZ = 0, reveal = 0, yawRate = 0;

  function update(dt, camera) {
    camera.getWorldDirection(FWD);
    const cx = camera.position.x, cz = camera.position.z;
    const yaw = Math.atan2(FWD.x, FWD.z);
    dt = Math.max(dt, 1e-3);
    if (lastYaw !== null) {
      let dy = yaw - lastYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      const inst = Math.abs(dy) / dt;
      yawRate = Math.max(inst, yawRate * Math.exp(-dt * 3));          // peak hold, then relax over about a third of a second
      const jump = Math.hypot(cx - lastX, cz - lastZ);
      if (jump > 80 || dt > 0.25) reveal = 1.0;                       // teleport, respawn or a long hitch: show it all
    }
    lastYaw = yaw; lastX = cx; lastZ = cz;
    reveal = Math.max(0, reveal - dt);

    const fl = Math.hypot(FWD.x, FWD.z);
    if (fl < 0.2) reveal = Math.max(reveal, 0.1);                     // looking straight up or down: the cone is meaningless
    const fx = fwdN(FWD.x, fl), fz = fwdN(FWD.z, fl);
    const halfV = THREE.MathUtils.degToRad(camera.fov) / 2;
    const halfH = Math.atan(Math.tan(halfV) * camera.aspect);
    const margin = BASE_MARGIN + Math.min(2.4, yawRate * 0.55);       // a quick flick looks ~0.55 s ahead
    const limit = halfH + margin;
    st.margin = margin; st.yawRate = yawRate;
    const all = reveal > 0 || limit >= Math.PI;

    let hidden = 0;
    const cosLim = limit < Math.PI ? Math.cos(limit) : -1;       // مسار سريع: ما داخل المخروط بوضوح يظهر دون حساب مثلثي
    for (const c of cells) {
      const vx = c.x - cx, vz = c.z - cz, d = Math.sqrt(vx * vx + vz * vz);
      let show = true;
      if (d - c.r > Math.min(FAR, FOG.far)) show = false;
      else if (!all && d - c.r > KEEP) {
        const cosA = (vx * fx + vz * fz) / d;
        if (cosA < cosLim + 0.0001 || c.r > d * 0.05) {            // خارج المخروط أو خلية كبيرة قريبة: الحساب الدقيق
          const half = Math.asin(Math.min(1, c.r / d));
          const ang = Math.acos(Math.max(-1, Math.min(1, cosA)));
          show = ang - half < limit;
        }
      }
      const o = c.o;
      if (!show) { if (o.visible) { o.visible = false; c.mine = true; } hidden++; }
      else if (c.mine && !c.managed) { o.visible = o.userData.want !== false; c.mine = false; } // لا تُظهر ما أخفاه مستوى التفاصيل
      else if (c.mine) c.mine = false;
    }
    st.hidden = hidden; st.shown = cells.length - hidden;
  }
  const fwdN = (v, l) => (l > 1e-4 ? v / l : 0);
  // run fn with everything near (x, z) shown, also what the camera cannot see (for the reflection probe)
  function around(x, z, reach, fn) {
    const shown = [];
    for (const c of cells) if (c.mine && !c.managed && !c.o.visible && c.o.userData.want !== false && Math.hypot(c.x - x, c.z - z) - c.r < reach) { c.o.visible = true; shown.push(c.o); }
    fn();
    for (const o of shown) o.visible = false;
  }
  return { update, around, stats: st, cells };
}

