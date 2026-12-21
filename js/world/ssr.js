// Screen-space reflections for the wet ground: cars, buildings, palms and street lamps mirrored in the puddles and
// smeared down the wet asphalt. Which pixels reflect (and how much) comes in the alpha of the scene pass.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { WET, WET_NOISE } from './wet.js';

const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const FS = `
uniform sampler2D tColor, tDepth; uniform vec2 uProj, uNearFar, uWetT; uniform mat4 uCamWorld, uCamView;
varying vec2 vUv;
${WET_NOISE}
float viewZ(vec2 uv) { float d = textureLod(tDepth, uv, 0.0).x; return (uNearFar.x * uNearFar.y) / (uNearFar.y - d * (uNearFar.y - uNearFar.x)); }
vec3 viewPos(vec2 uv) { float z = viewZ(uv); return vec3((uv * 2.0 - 1.0) * z / uProj, -z); }
vec2 project(vec3 q) { return q.xy * uProj / -q.z * 0.5 + 0.5; }

void main() {
  vec4 c = texture2D(tColor, vUv);
  float refl = 1.0 - c.a;
  gl_FragColor = vec4(c.rgb, 1.0);
  if (refl < 0.03) return;
  vec3 p = viewPos(vUv);
  vec3 world = (uCamWorld * vec4(p, 1.0)).xyz;
  // wet ground lies close to level: the world's up, stirred by the drops, is a steadier normal than one from depth
  float near = 1.0 - smoothstep(12.0, 45.0, -p.z);
  vec2 rip = sarRipple(world.xz, uWetT.x) * uWetT.y * near;
  vec2 wob = (vec2(sarNoise(world.xz * 9.0), sarNoise(world.xz * 9.0 + 17.0)) - 0.5) * (1.0 - smoothstep(0.45, 0.8, refl)) * 0.06;
  vec3 n = normalize((uCamView * vec4(rip.x * 0.28 + wob.x, 1.0, rip.y * 0.28 + wob.y, 0.0)).xyz);
  vec3 v = normalize(p);
  vec3 r = reflect(v, n);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float step = 0.30, t = step * (0.35 + jitter), last = 0.0;
  vec2 hit = vec2(-1.0);
  for (int i = 0; i < 40; i++) {
    vec3 q = p + r * t;
    if (q.z > -0.3) break;
    vec2 uv = project(q);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
    float d = -q.z - viewZ(uv);
    if (d > 0.0 && d < 0.5 + step * 1.6) {
      float a = last, b = t;
      for (int j = 0; j < 5; j++) { float m = 0.5 * (a + b); vec3 s = p + r * m; if (-s.z - viewZ(project(s)) > 0.0) b = m; else a = m; }
      hit = project(p + r * b);
      break;
    }
    last = t; step *= 1.115; t += step;
  }
  if (hit.x < 0.0) return;                                   // nothing on screen: the sky reflection stays
  vec2 e = smoothstep(vec2(0.0), vec2(0.08), hit) * (1.0 - smoothstep(vec2(0.92), vec2(1.0), hit));
  // rougher wet asphalt drags reflections into vertical streaks
  float spread = (1.0 - smoothstep(0.35, 0.9, refl)) * 0.035 + 0.0015;
  vec3 h = vec3(0.0); float sum = 0.0;
  for (int k = -3; k <= 3; k++) {
    float w = 1.0 - abs(float(k)) / 4.0;
    vec2 uv = hit + vec2((jitter - 0.5) * spread * 0.12, (float(k) + jitter - 0.5) / 3.0 * spread);
    h += textureLod(tColor, clamp(uv, 0.001, 0.999), 0.0).rgb * w; sum += w;
  }
  h /= sum;
  float fres = 0.30 + 0.70 * pow(1.0 - clamp(dot(-v, n), 0.0, 1.0), 3.0);
  float k = clamp(refl * fres * 1.25, 0.0, 0.94) * e.x * e.y;
  gl_FragColor.rgb = mix(c.rgb, h, k);
}`;

export class SSRPass extends Pass {
  constructor(camera, depthTexture) {
    super();
    this.camera = camera;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, depthTest: false, depthWrite: false,
      uniforms: { tColor: { value: null }, tDepth: { value: depthTexture }, uProj: { value: new THREE.Vector2() }, uNearFar: { value: new THREE.Vector2() },
        uWetT: { value: new THREE.Vector2() }, uCamWorld: { value: new THREE.Matrix4() }, uCamView: { value: new THREE.Matrix4() } },
    });
    this.quad = new FullScreenQuad(this.mat);
  }
  render(renderer, writeBuffer, readBuffer) {
    const u = this.mat.uniforms, p = this.camera.projectionMatrix.elements;
    u.tColor.value = readBuffer.texture;
    u.uProj.value.set(p[0], p[5]); u.uNearFar.value.set(this.camera.near, this.camera.far);
    u.uWetT.value.set(WET[2], WET[4]);
    u.uCamWorld.value.copy(this.camera.matrixWorld); u.uCamView.value.copy(this.camera.matrixWorldInverse);
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
}
