// The scene render with ambient occlusion: the soft contact shade under cars, along kerbs, in wheel arches, window
// reveals and street furniture. Renders into its own (multisampled) target that keeps the depth, estimates occlusion
// from that depth at half resolution, and writes colour × occlusion (blurred along surfaces) for the next pass.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const COMMON = `
uniform sampler2D tDepth; uniform vec2 uProj; uniform vec2 uNearFar; varying vec2 vUv;
float viewZ(vec2 uv) { float d = texture2D(tDepth, uv).x; return (uNearFar.x * uNearFar.y) / (uNearFar.y - d * (uNearFar.y - uNearFar.x)); } // metres ahead
vec3 viewPos(vec2 uv) { float z = viewZ(uv); return vec3((uv * 2.0 - 1.0) * z / uProj, -z); }`;

const AO = COMMON + `
uniform vec2 uTexel;
void main() {
  vec3 p = viewPos(vUv);
  float dist = -p.z;
  if (dist > 90.0) { gl_FragColor = vec4(1.0); return; }
  // the surface normal from the nearer neighbour on each side, so edges stay clean
  vec3 l = viewPos(vUv - vec2(uTexel.x, 0.0)), r = viewPos(vUv + vec2(uTexel.x, 0.0));
  vec3 d = viewPos(vUv - vec2(0.0, uTexel.y)), u = viewPos(vUv + vec2(0.0, uTexel.y));
  vec3 dx = abs(l.z - p.z) < abs(r.z - p.z) ? p - l : r - p;
  vec3 dy = abs(d.z - p.z) < abs(u.z - p.z) ? p - d : u - p;
  vec3 n = normalize(cross(dx, dy));
  const float R = 1.05;
  vec2 reach = min(vec2(0.12), R * uProj / dist * 0.5);
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  float occ = 0.0;
  for (int i = 0; i < 11; i++) {
    float f = (float(i) + 0.6) / 11.0, a = turn + float(i) * 2.399963;
    vec3 q = viewPos(vUv + vec2(cos(a), sin(a)) * reach * f) - p;
    float len = length(q);
    occ += max(0.0, dot(n, q) / (len + 1e-4) - 0.12) * (1.0 - smoothstep(R * 0.6, R * 1.6, len));
  }
  float ao = clamp(1.0 - occ / 11.0 * 2.5, 0.0, 1.0);
  gl_FragColor = vec4(mix(ao, 1.0, smoothstep(55.0, 90.0, dist)));
}`;

const APPLY = COMMON + `
uniform sampler2D tColor; uniform sampler2D tAO; uniform vec2 uTexel;
void main() {
  vec4 c = texture2D(tColor, vUv);
  float z = viewZ(vUv), sum = 0.0, w = 0.0;
  for (int i = -2; i < 2; i++) for (int j = -2; j < 2; j++) {
    vec2 uv = vUv + (vec2(float(i), float(j)) + 0.5) * uTexel;
    float k = 1.0 / (0.02 + abs(viewZ(uv) - z) / max(1.0, z) * 40.0);
    sum += texture2D(tAO, uv).r * k; w += k;
  }
  float ao = sum / w;
  // lights shine through the shade: bright (emissive) pixels are left alone
  float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  gl_FragColor = vec4(c.rgb * mix(ao, 1.0, smoothstep(1.0, 2.5, lum)), c.a);
}`;

export class AOPass extends Pass {
  constructor(scene, camera, samples = 4) {
    super();
    this.scene = scene; this.camera = camera; this.needsSwap = false;
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) });
    this.ao = new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType, depthBuffer: false });
    const shared = { tDepth: { value: this.target.depthTexture }, uProj: { value: new THREE.Vector2() }, uNearFar: { value: new THREE.Vector2() } };
    const make = (fragmentShader, extra) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms: { ...shared, ...extra }, depthTest: false, depthWrite: false });
    this.aoMat = make(AO, { uTexel: { value: new THREE.Vector2() } });
    this.applyMat = make(APPLY, { tColor: { value: this.target.texture }, tAO: { value: this.ao.texture }, uTexel: { value: new THREE.Vector2() } });
    // نسخ مباشر حين يطفئ حاكم الأداء الإظلام المحيطي (يبقى تنعيم الحواف كما هو)
    this.copyMat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: 'uniform sampler2D tColor; varying vec2 vUv; void main() { gl_FragColor = texture2D(tColor, vUv); }', uniforms: { tColor: { value: this.target.texture } }, depthTest: false, depthWrite: false });
    this.occlude = true;
    this.quad = new FullScreenQuad(this.aoMat);
    this.shared = shared;
  }
  setSize(w, h) {
    this.target.setSize(w, h);
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    this.ao.setSize(hw, hh);
    this.aoMat.uniforms.uTexel.value.set(1 / hw, 1 / hh);
    this.applyMat.uniforms.uTexel.value.set(1 / hw, 1 / hh);
  }
  render(renderer, writeBuffer, readBuffer) {
    renderer.setRenderTarget(this.target); renderer.clear(); renderer.render(this.scene, this.camera);
    if (!this.occlude) { this.quad.material = this.copyMat; renderer.setRenderTarget(this.renderToScreen ? null : readBuffer); this.quad.render(renderer); return; }
    const p = this.camera.projectionMatrix.elements;
    this.shared.uProj.value.set(p[0], p[5]); this.shared.uNearFar.value.set(this.camera.near, this.camera.far);
    this.quad.material = this.aoMat; renderer.setRenderTarget(this.ao); this.quad.render(renderer);
    this.quad.material = this.applyMat; renderer.setRenderTarget(this.renderToScreen ? null : readBuffer); this.quad.render(renderer);
  }
}
