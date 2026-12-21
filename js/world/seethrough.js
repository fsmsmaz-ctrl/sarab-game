// جذع نخلة أو عمود إنارة بين الكاميرا واللاعب (أو سيارته) كان يحجبه: يُثقَّب ما يقع على خط النظر وحده،
// دون تقريب الكاميرا (كان سيقفز مع كل عمود أثناء القيادة).
import * as THREE from 'three';

export const SEE = { value: new THREE.Vector3(0, -1e4, 0) }; // نقطة النظر، يحدّثها main.js

export function seeThrough(mat) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uSee = SEE;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 stP;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
{
  #ifdef USE_INSTANCING
    stP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
  #else
    stP = (modelMatrix * vec4(transformed, 1.0)).xyz;
  #endif
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 stP; uniform vec3 uSee;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
{
  vec3 ab = uSee - cameraPosition;
  float t = dot(stP - cameraPosition, ab) / max(dot(ab, ab), 1e-3);
  if (t > 0.0 && t < 0.88) {
    // ما يلاصق العدسة يُثقَّب أيضًا: الكاميرا داخل أوراق شجرة
    float d = min(length(stP - cameraPosition - ab * t), length(stP - cameraPosition) * 0.55);
    if (d < 1.05) discard; // قصّ نظيف: التدرّج المنقّط كان يبدو تشويشًا
  }
}`);
  };
  mat.customProgramCacheKey = () => key + '|see';
  return mat;
}
