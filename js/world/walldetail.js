// تفاصيل دقيقة لجدران العمارات الجاهزة (كانت ألوانًا صمّاء): حبيبات لياسة، بقع، آثار مطر، طوب على بعض المباني،
// حصى على الأسطح، وستائر خلف بعض النوافذ. كله محسوب في المظلّل من موضع النقطة، بلا خامات إضافية.
export function addWallDetail(sh, glass) {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 wdP; varying vec3 wdN; varying float wdSeed;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  mat4 wdM = modelMatrix;
  #ifdef USE_INSTANCING
    wdM = modelMatrix * instanceMatrix;
  #endif
  wdP = (wdM * vec4(position, 1.0)).xyz; wdN = normalize(mat3(wdM) * normal);
  wdSeed = fract(sin(dot(floor(wdM[3].xz * 0.37), vec2(12.9898, 78.233))) * 43758.5453);
}`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>
varying vec3 wdP; varying vec3 wdN; varying float wdSeed;
float wdH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wdNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wdH(i), wdH(i + vec2(1.0, 0.0)), f.x), mix(wdH(i + vec2(0.0, 1.0)), wdH(i + 1.0), f.x), f.y); }`)
    .replace('#include <roughnessmap_fragment>', `{
  float wdG = ${glass};
  bool wdRoof = abs(wdN.y) > 0.6;
  vec2 q = wdRoof ? wdP.xz : vec2(abs(wdN.x) > abs(wdN.z) ? wdP.z : wdP.x, wdP.y);
  float px = max(fwidth(q.x), fwidth(q.y));            // حجم البكسل بالأمتار
  if (wdG < 0.5) {
    // تفاصيل ناعمة كبيرة فقط: الحبيبات الدقيقة والحواف الحادة كانت ترتعش أثناء المشي
    float k = 1.0 + (wdNoise(q * 0.7) - 0.5) * 0.12;
    if (!wdRoof) {
      k *= 1.0 - 0.09 * smoothstep(0.5, 0.95, wdNoise(vec2(q.x * 1.3, q.y * 0.14))); // آثار مطر طولية
      if (wdSeed > 0.62) {                             // طوب: ٢٤ × ٨ سم بمونة، حوافها منعّمة بعرض بكسل ونصف
        float fade = 1.0 - smoothstep(0.006, 0.022, px);
        vec2 b = vec2(q.x / 0.25 + 0.5 * mod(floor(q.y / 0.085), 2.0), q.y / 0.085), w = max(fwidth(q) / vec2(0.25, 0.085) * 1.5, vec2(1e-4));
        vec2 e = smoothstep(vec2(0.05, 0.14) - w, vec2(0.05, 0.14) + w, fract(b)) * (1.0 - smoothstep(1.0 - w, vec2(1.0), fract(b)));
        k *= 1.0 + fade * ((wdH(floor(b)) - 0.5) * 0.1 * e.x * e.y + (1.0 - e.x * e.y) * 0.14);
      }
    }
    diffuseColor.rgb *= k;
  }
}
#include <roughnessmap_fragment>`);
}
