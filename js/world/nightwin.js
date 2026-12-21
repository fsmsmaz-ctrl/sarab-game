// إنارة نوافذ العمارات الجاهزة ليلًا (كانت المدينة سوداء): بعض النوافذ مضاءة وبعضها مطفأ، بحسب موضعها في العالم.
export const NIGHT = { value: 0 }; // يحدّثه main.js من sky.night

// mask: تعبير GLSL يساوي ١ على زجاج النافذة
export function addNightGlow(sh, mask) {
  sh.uniforms.uKNight = NIGHT;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 nwP;')
    .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
{
  mat4 nwM = modelMatrix;
  #ifdef USE_INSTANCING
    nwM = modelMatrix * instanceMatrix;
  #endif
  // نرجع قليلًا داخل الجدار حتى لا ترتعش الخلية على حدّها
  nwP = (nwM * vec4(transformed, 1.0)).xyz - normalize(mat3(nwM) * objectNormal) * 0.35;
}`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 nwP; uniform float uKNight; float nwGlass = 0.0;')
    .replace('#include <map_fragment>', `#include <map_fragment>\nnwGlass = ${mask};`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  vec3 c = floor(vec3(nwP.x / 2.3, nwP.y / 3.0, nwP.z / 2.3));
  float h = fract(sin(dot(c, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float lit = step(0.5, h);
  vec3 col = mix(vec3(1.0, 0.72, 0.42), vec3(0.75, 0.85, 1.0), step(0.93, h));
  totalEmissiveRadiance += col * nwGlass * lit * uKNight * (0.5 + 1.1 * fract(h * 7.31));
  totalEmissiveRadiance += diffuseColor.rgb * vec3(0.055, 0.06, 0.09) * uKNight; // وهج المدينة على الجدران
}`);
}
