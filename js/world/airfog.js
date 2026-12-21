// Aerial perspective. The stock fog is one even haze by distance. This adds what the air really does to a far view:
//   - a layer of haze that hugs the ground and thins with height, so distant streets and dunes sit in it while the
//     mountain tops and the sky above stay clear;
//   - light scattered towards the sun: looking into a low sun the haze glows gold, looking away it stays blue-grey;
//   - a slight blue shift with distance, so far buildings step back from the near ones.
// It is added to the fog of every standard material (ground, buildings, cars); sky.js fills AIR each frame.
import * as THREE from 'three';

// uAir[0] = density, height falloff, sun scatter, blue shift;  uAir[1] = direction to the sun;  uAir[2] = colour of the glow
export const AIR = new Float32Array(12);

let installed = false;
export function installAirFog() {
  if (installed) return;
  installed = true;
  for (const k of ['standard', 'physical']) THREE.ShaderLib[k].uniforms.uAir = { value: AIR };
  const C = THREE.ShaderChunk;
  C.fog_pars_fragment = C.fog_pars_fragment + `
#ifdef USE_FOG
  #ifdef STANDARD
    uniform vec4 uAir[3];
  #endif
#endif`;
  const base = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';
  if (!C.fog_fragment.includes(base)) { console.warn('airfog: fog chunk changed, skipped'); return; }
  C.fog_fragment = C.fog_fragment.replace(base, `
  vec3 sarFogCol = fogColor;
  #ifdef STANDARD
  {
    vec3 sarRay = - vViewPosition * mat3(viewMatrix);                 // camera to this point, in world space
    float sarT = length(sarRay); vec3 rd = sarRay / max(sarT, 1e-3);
    float b = uAir[0].y, k = clamp(b * rd.y * sarT, -3.0, 6.0);
    // haze thinning exponentially with height, integrated along the ray
    float run = abs(k) < 1e-3 ? sarT : (1.0 - exp(-k)) / (b * rd.y);
    float tau = uAir[0].x * exp(-b * max(cameraPosition.y, 0.0)) * run;
    fogFactor = 1.0 - (1.0 - fogFactor) * exp(-tau);
    float toSun = pow(max(dot(rd, uAir[1].xyz), 0.0), 4.0);
    sarFogCol = mix(sarFogCol, uAir[2].rgb, toSun * uAir[0].z * smoothstep(0.02, 0.4, fogFactor));
    sarFogCol *= mix(vec3(1.0), vec3(0.90, 0.97, 1.10), uAir[0].w * smoothstep(120.0, 1400.0, sarT));
  }
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, sarFogCol, fogFactor );`);
}
