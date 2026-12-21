// Retargets the Mixamo clips (Idle / Walk / Run) of a source rig onto any humanoid rig
// with Mixamo-like bone names, working in world space with T-pose compensation.
import * as THREE from 'three';

export const normName = n => n.replace(/^mixamorig[:_]?/, '').replace(/^.*:/, '');

function boneMap(root) {
  const m = new Map();
  root.traverse(o => { if (o.isBone && !m.has(normName(o.name))) m.set(normName(o.name), o); });
  return m;
}

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

function resetRoot(root) {
  const saved = [root.position.clone(), root.quaternion.clone(), root.scale.clone()];
  root.position.set(0, 0, 0); root.quaternion.identity(); root.scale.set(1, 1, 1);
  root.updateMatrixWorld(true);
  return () => { root.position.copy(saved[0]); root.quaternion.copy(saved[1]); root.scale.copy(saved[2]); root.updateMatrixWorld(true); };
}

function worldPos(o, out = new THREE.Vector3()) { return o.getWorldPosition(out); }
function worldQuat(o, out = new THREE.Quaternion()) { return o.getWorldQuaternion(out); }

// Saves the as-loaded local transforms of every bone (skeleton.pose() breaks rigs whose root
// bone sits under a scaled / rotated non-bone node, so we restore these instead).
function saveRest(root) {
  if (root.userData.__rest) return;
  const rest = [];
  root.traverse(o => { if (o.isBone) rest.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]); });
  root.userData.__rest = rest;
}
function applyPose(root, clip) {
  saveRest(root);
  for (const [o, p, q, s] of root.userData.__rest) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); }
  if (!clip) { root.updateMatrixWorld(true); return; }
  const mixer = new THREE.AnimationMixer(root);
  const a = mixer.clipAction(clip); a.play(); mixer.update(0);
  root.updateMatrixWorld(true);
  mixer.stopAllAction(); mixer.uncacheRoot(root);
}

// Bones whose direction is aligned to the source T-pose (single-child chains).
const CHAIN = [
  ['Spine', 'Spine1'], ['Spine1', 'Spine2'], ['Neck', 'Head'],
  ['LeftShoulder', 'LeftArm'], ['LeftArm', 'LeftForeArm'], ['LeftForeArm', 'LeftHand'], ['LeftHand', 'LeftHandMiddle1'],
  ['RightShoulder', 'RightArm'], ['RightArm', 'RightForeArm'], ['RightForeArm', 'RightHand'], ['RightHand', 'RightHandMiddle1'],
  ['LeftUpLeg', 'LeftLeg'], ['LeftLeg', 'LeftFoot'], ['LeftFoot', 'LeftToeBase'],
  ['RightUpLeg', 'RightLeg'], ['RightLeg', 'RightFoot'], ['RightFoot', 'RightToeBase'],
];

function facingYaw(bones) {
  const l = bones.get('LeftUpLeg'), r = bones.get('RightUpLeg');
  const lat = worldPos(r, new THREE.Vector3()).sub(worldPos(l, new THREE.Vector3()));
  const fwd = new THREE.Vector3(0, 1, 0).cross(lat); // up x right = forward
  return Math.atan2(fwd.x, fwd.z);
}

/**
 * src: { root, clips:{name:clip}, tpose: clip|null }
 * dst: { root, tpose: clip|null }
 * returns { clips: {Idle, Walk, Run}, yaw } where yaw is the target's facing angle (rad, 0 = +Z)
 */
export function retargetClips(src, dst, names = ['Idle', 'Walk', 'Run'], fps = 30) {
  const restoreS = resetRoot(src.root), restoreD = resetRoot(dst.root);
  const sb = boneMap(src.root), tb = boneMap(dst.root);

  // --- source rest (T-pose) ---
  applyPose(src.root, src.tpose);
  const sYaw = facingYaw(sb);
  const Rs0 = new Map(), sDir = new Map();
  for (const [n, b] of sb) Rs0.set(n, worldQuat(b));
  for (const [a, c] of CHAIN) if (sb.get(a) && sb.get(c)) sDir.set(a, worldPos(sb.get(c)).sub(worldPos(sb.get(a))).normalize());
  const sHips = sb.get('Hips'); const sHipRest = worldPos(sHips);
  const sFoot = sb.get('LeftFoot') ? worldPos(sb.get('LeftFoot')).y : 0;
  const sLeg = Math.max(0.1, sHipRest.y - sFoot);

  // --- target rest, aligned to the source T-pose directions ---
  applyPose(dst.root, dst.tpose);
  const tYaw = facingYaw(tb);
  const A = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), tYaw - sYaw); // source frame -> target frame
  const Ainv = A.clone().invert();
  for (const [a, c] of CHAIN) {
    const ba = tb.get(a), bc = tb.get(c), ds = sDir.get(a);
    if (!ba || !bc || !ds) continue;
    const dt = worldPos(bc).sub(worldPos(ba)).normalize();
    const want = ds.clone().applyQuaternion(A);
    const Q = new THREE.Quaternion().setFromUnitVectors(dt, want);
    const pw = ba.parent ? worldQuat(ba.parent) : new THREE.Quaternion();
    const bw = worldQuat(ba);
    ba.quaternion.copy(pw.invert().multiply(Q.multiply(bw)));
    ba.updateMatrixWorld(true);
  }
  const Rt0 = new Map();
  for (const [n, b] of tb) Rt0.set(n, worldQuat(b));
  const tHips = tb.get('Hips'); const tHipRest = worldPos(tHips);
  const tFoot = tb.get('LeftFoot') ? worldPos(tb.get('LeftFoot')).y : 0;
  const tLeg = Math.max(0.1, tHipRest.y - tFoot);
  const legScale = tLeg / sLeg;
  const tHipParentInv = tHips.parent ? tHips.parent.matrixWorld.clone().invert() : new THREE.Matrix4();

  // static parent world rotations for unmapped parents
  const order = []; dst.root.traverse(o => { if (o.isBone && tb.get(normName(o.name)) === o && sb.has(normName(o.name))) order.push(o); });
  const parentRest = new Map();
  for (const b of order) parentRest.set(b, b.parent ? worldQuat(b.parent) : new THREE.Quaternion());

  const out = {};
  for (const name of names) {
    const clip = src.clips[name]; if (!clip) continue;
    const frames = Math.max(2, Math.round(clip.duration * fps) + 1);
    const times = new Float32Array(frames);
    const qv = new Map(order.map(b => [b, new Float32Array(frames * 4)]));
    const pv = new Float32Array(frames * 3);
    const mixer = new THREE.AnimationMixer(src.root);
    const act = mixer.clipAction(clip); act.play();
    const Rt = new Map();
    for (let f = 0; f < frames; f++) {
      const t = Math.min(clip.duration, f / (frames - 1) * clip.duration);
      times[f] = t;
      act.time = t; mixer.update(0); src.root.updateMatrixWorld(true);
      Rt.clear();
      for (const b of order) {
        const n = normName(b.name);
        const s = sb.get(n);
        // D = Rs * Rs0^-1 (in source frame), moved into the target frame: A D A^-1
        const D = worldQuat(s, _q).multiply(_q2.copy(Rs0.get(n)).invert());
        const Dt = A.clone().multiply(D).multiply(Ainv);
        const rt = Dt.multiply(Rt0.get(n));
        Rt.set(b, rt);
        const pq = Rt.get(b.parent) || parentRest.get(b);
        const local = pq.clone().invert().multiply(rt);
        const arr = qv.get(b);
        if (f > 0) { // keep quaternion continuity
          const d = arr[(f - 1) * 4] * local.x + arr[(f - 1) * 4 + 1] * local.y + arr[(f - 1) * 4 + 2] * local.z + arr[(f - 1) * 4 + 3] * local.w;
          if (d < 0) { local.x *= -1; local.y *= -1; local.z *= -1; local.w *= -1; }
        }
        local.toArray(arr, f * 4);
      }
      // hips translation (in-place clips: bob + sway)
      const dp = worldPos(sHips, _v1).sub(sHipRest).multiplyScalar(legScale).applyQuaternion(A);
      _v2.copy(tHipRest).add(dp).applyMatrix4(tHipParentInv);
      _v2.toArray(pv, f * 3);
    }
    mixer.stopAllAction(); mixer.uncacheRoot(src.root);
    const tracks = [new THREE.VectorKeyframeTrack(tHips.name + '.position', times, pv)];
    for (const b of order) tracks.push(new THREE.QuaternionKeyframeTrack(b.name + '.quaternion', times, qv.get(b)));
    out[name] = new THREE.AnimationClip(name, clip.duration, tracks);
  }

  // leave both rigs in bind pose
  applyPose(src.root, null); applyPose(dst.root, null);
  restoreS(); restoreD();
  return { clips: out, yaw: tYaw };
}

export function facingOf(root) {
  const restore = resetRoot(root);
  const yaw = facingYaw(boneMap(root));
  restore();
  return yaw;
}
