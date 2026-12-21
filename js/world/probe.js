// Live reflections for the cars: a small cube map of the surroundings, taken around the player one face per frame and
// used as the environment of paint and glass, so buildings, palms, lamps and sky slide across the bodywork.
import * as THREE from 'three';

export class CarProbe {
  constructor(renderer, scene, materials, size = 192) {
    this.renderer = renderer; this.scene = scene;
    this.target = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter });
    this.cube = new THREE.CubeCamera(3.0, 260, this.target); // near = 3 m: the player's own car stays out of its reflection
    this.cube.coordinateSystem = renderer.coordinateSystem; this.cube.updateCoordinateSystem();
    for (const c of this.cube.children) c.layers.set(1); // only what include() was given
    this.face = 0; this.filled = false; this.wait = 0;
    for (const m of materials) { m.envMap = this.target.texture; m.envMapIntensity *= 1.25; m.needsUpdate = true; }
  }

  include(root) { root.traverse(o => o.layers.enable(1)); }

  faceRender(i) {
    const r = this.renderer;
    r.setRenderTarget(this.target, i);
    r.render(this.scene, this.cube.children[i]);
  }

  // every = frames between faces (the governor slows it down on a struggling machine)
  update(at, every = 1) {
    if (this.filled && ++this.wait < every) return;
    this.wait = 0;
    const r = this.renderer, old = r.getRenderTarget(), auto = r.shadowMap.autoUpdate, need = r.shadowMap.needsUpdate;
    r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = false; // the shadow map of the last frame will do
    if (this.face === 0) this.cube.position.set(at.x, at.y + 1.3, at.z);
    this.cube.updateMatrixWorld(true);
    if (!this.filled) { for (let i = 0; i < 6; i++) this.faceRender(i); this.filled = true; this.target.texture.needsPMREMUpdate = true; }
    else { this.faceRender(this.face); if (++this.face >= 6) { this.face = 0; this.target.texture.needsPMREMUpdate = true; } }
    r.setRenderTarget(old); r.shadowMap.autoUpdate = auto; r.shadowMap.needsUpdate = need;
  }
}
