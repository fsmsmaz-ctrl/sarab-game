// تنعيم زمني للحواف: يزيح الكاميرا جزءًا من البكسل في كل إطار، ويمزج الإطار بما قبله بعد إرجاع كل نقطة
// إلى موضعها السابق (من العمق). يسكّن رجفة النوافذ والتفاصيل الدقيقة أثناء المشي والركض.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const FS = `
uniform sampler2D tColor, tHist, tDepth; uniform vec2 uTexel, uProj, uNearFar; uniform mat4 uCamWorld, uPrev; uniform float uKeep;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tColor, vUv).rgb;
  // مدى ألوان الجيران: يمنع الأشباح خلف ما يتحرك
  vec3 lo = c, hi = c;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    vec3 s = texture2D(tColor, vUv + vec2(float(i), float(j)) * uTexel).rgb; lo = min(lo, s); hi = max(hi, s);
  }
  float d = texture2D(tDepth, vUv).x;
  float z = (uNearFar.x * uNearFar.y) / (uNearFar.y - d * (uNearFar.y - uNearFar.x));
  vec4 q = uPrev * (uCamWorld * vec4((vUv * 2.0 - 1.0) * z / uProj, -z, 1.0));
  vec2 uv = q.xy / q.w * 0.5 + 0.5;
  float keep = uKeep * step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0) * step(0.0, q.w);
  keep *= 1.0 - 0.25 * smoothstep(2.0, 20.0, length((uv - vUv) / uTexel)); // الحركة السريعة: اعتماد أقل على السابق
  gl_FragColor = vec4(mix(c, clamp(texture2D(tHist, uv).rgb, lo, hi), keep), 1.0);
}`;

const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };
const JITTER = Array.from({ length: 8 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);

export class TAAPass extends Pass {
  // aoPass: يرسم المشهد ويحفظ عمقه، فتُزاح الكاميرا أثناء رسمه فقط
  constructor(camera, aoPass) {
    super();
    this.camera = camera; this.frame = 0; this.fresh = true;
    const rt = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.hist = rt(); this.next = rt();
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, depthTest: false, depthWrite: false,
      uniforms: { tColor: { value: null }, tHist: { value: null }, tDepth: { value: aoPass.target.depthTexture }, uTexel: { value: new THREE.Vector2() },
        uProj: { value: new THREE.Vector2() }, uNearFar: { value: new THREE.Vector2() }, uCamWorld: { value: new THREE.Matrix4() }, uPrev: { value: new THREE.Matrix4() }, uKeep: { value: 0 } },
    });
    this.copy = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: 'uniform sampler2D tColor; varying vec2 vUv; void main() { gl_FragColor = texture2D(tColor, vUv); }', uniforms: { tColor: { value: null } }, depthTest: false, depthWrite: false });
    this.quad = new FullScreenQuad(this.mat);
    const draw = aoPass.render.bind(aoPass);
    aoPass.render = (...a) => {
      if (!this.enabled) return draw(...a);
      const e = camera.projectionMatrix.elements, x = e[8], y = e[9], [jx, jy] = JITTER[this.frame++ % JITTER.length], t = this.mat.uniforms.uTexel.value;
      e[8] = x + jx * 2 * t.x; e[9] = y + jy * 2 * t.y;
      draw(...a);
      e[8] = x; e[9] = y;
    };
  }
  setSize(w, h) { this.hist.setSize(w, h); this.next.setSize(w, h); this.mat.uniforms.uTexel.value.set(1 / w, 1 / h); this.fresh = true; }
  render(renderer, writeBuffer, readBuffer) {
    const u = this.mat.uniforms, cam = this.camera, p = cam.projectionMatrix.elements;
    u.tColor.value = readBuffer.texture; u.tHist.value = this.hist.texture;
    u.uProj.value.set(p[0], p[5]); u.uNearFar.value.set(cam.near, cam.far); u.uCamWorld.value.copy(cam.matrixWorld);
    u.uKeep.value = this.fresh ? 0 : 0.88;
    this.quad.material = this.mat; renderer.setRenderTarget(this.next); this.quad.render(renderer);
    this.copy.uniforms.tColor.value = this.next.texture;
    this.quad.material = this.copy; renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(renderer);
    u.uPrev.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    [this.hist, this.next] = [this.next, this.hist]; this.fresh = false;
  }
}
