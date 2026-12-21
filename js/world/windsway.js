// Wind in the trees and palms. Their materials are static; this bends them in the vertex shader: a slow gust that
// leans the whole crown (more the higher the vertex), and a quick flutter of the fronds and leaves on top of it.
// Each instance has its own phase from its position, so a row of palms never nods together. sky.js drives the uniforms.
import * as THREE from 'three';

export const WIND = { uWT: { value: 0 }, uWK: { value: 1 } }; // time, strength (grows with the storm)

export function applyWind(mat, flutter = 1) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uWT = WIND.uWT; sh.uniforms.uWK = WIND.uWK;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWT; uniform float uWK;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  #ifdef USE_INSTANCING
    vec3 wip = vec3(instanceMatrix[3]);
  #else
    vec3 wip = vec3(0.0);
  #endif
  float wph = wip.x * 0.21 + wip.z * 0.17;
  float whk = smoothstep(0.4, 8.0, max(position.y, 0.0)); whk *= whk;                 // the trunk base stays put
  float wg = sin(uWT * 0.85 + wph) * 0.6 + sin(uWT * 1.9 + wph * 1.7) * 0.4 + 0.55;  // gusts
  transformed.xz += vec2(0.8, 0.45) * wg * whk * 0.34 * uWK;
  float wf = smoothstep(1.5, 7.0, max(position.y, 0.0)) * ${flutter.toFixed(2)};
  transformed += vec3(sin(uWT * 3.3 + position.x * 2.1 + wph), sin(uWT * 4.1 + position.z * 1.7 + wph * 1.3) * 0.5, cos(uWT * 2.9 + position.z * 2.3 + wph)) * 0.05 * wf * (0.5 + 0.5 * wg) * uWK;
}`);
  };
  mat.customProgramCacheKey = () => 'wind' + flutter;
  return mat;
}
