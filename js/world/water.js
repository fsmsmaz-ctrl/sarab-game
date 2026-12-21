// Ocean: physically lit standard material + animated normals, depth colour and shore foam.
import * as THREE from 'three';
import { HALF, N } from './worldgen.js';

export function buildDepthTexture(height) {
  const S = 513, data = new Uint8Array(S * S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const h = height[Math.min(N - 1, j * 2) * N + Math.min(N - 1, i * 2)];
    data[j * S + i] = Math.max(0, Math.min(255, (h + 24) / 36 * 255));
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RedFormat, THREE.UnsignedByteType);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

export function createOcean(normalTex, depthTex) {
  normalTex.wrapS = normalTex.wrapT = THREE.RepeatWrapping;
  const mat = new THREE.MeshStandardMaterial({ color: 0x0a3a4a, roughness: 0.06, metalness: 0.0, transparent: true, envMapIntensity: 1.2 });
  const uniforms = { uTime: { value: 0 }, uWN: { value: normalTex }, uDepth: { value: depthTex }, uHalf: { value: HALF }, uNight: { value: 0 } };
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uTime; uniform sampler2D uWN; uniform sampler2D uDepth; uniform float uHalf; uniform float uNight;
varying vec3 vWPos; float wDepth; float wFoam; vec3 wN;`)
      .replace('#include <map_fragment>', `
vec2 wp = vWPos.xz;
vec2 duv = (wp + uHalf) / (2.0 * uHalf) * (512.0/513.0) + 0.5/513.0;
float inside = step(0.0, duv.x) * step(duv.x, 1.0) * step(0.0, duv.y) * step(duv.y, 1.0);
float th = mix(-24.0, texture(uDepth, duv).r * 36.0 - 24.0, inside);
wDepth = max(0.0, -th);
float camD = length(vWPos - cameraPosition);
vec3 n1 = texture(uWN, wp / 21.0 + vec2(uTime * 0.021, uTime * 0.013)).xyz * 2.0 - 1.0;
vec3 n2 = texture(uWN, wp / 57.0 + vec2(-uTime * 0.011, uTime * 0.017)).xyz * 2.0 - 1.0;
vec3 n3 = texture(uWN, wp / 6.3 + vec2(uTime * 0.04, -uTime * 0.03)).xyz * 2.0 - 1.0;
float fade = 1.0 - smoothstep(150.0, 1800.0, camD);
wN = normalize(vec3(n1.xy + n2.xy + n3.xy * 0.6 * fade, 2.2 + (1.0 - fade) * 4.0));
// shore waves + foam
float shore = 1.0 - smoothstep(0.0, 1.6, wDepth);
float wave = sin(wDepth * 3.2 - uTime * 1.6 + texture(uWN, wp / 40.0).r * 4.0) * 0.5 + 0.5;
float fn = texture(uWN, wp / 3.7 + uTime * 0.02).b;
wFoam = clamp(shore * (0.35 + 0.65 * wave) * smoothstep(0.25, 0.75, fn + shore * 0.5), 0.0, 1.0);
vec3 deep = vec3(0.005, 0.045, 0.075), mid = vec3(0.02, 0.17, 0.22), shallow = vec3(0.07, 0.42, 0.42);
vec3 wc = mix(shallow, mid, smoothstep(0.3, 5.0, wDepth));
wc = mix(wc, deep, smoothstep(5.0, 30.0, wDepth));
wc *= 1.0 - 0.8 * uNight;
diffuseColor.rgb = mix(wc, vec3(0.92), wFoam);
// deep water is opaque: the seabed mesh ends at the map's square edge and used to show through as a dark rectangle
diffuseColor.a = mix(mix(0.45, 0.93, smoothstep(0.0, 4.0, wDepth)) + 0.07 * smoothstep(6.0, 14.0, wDepth), 1.0, wFoam);
`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.05, 0.6, wFoam) + (1.0 - fade) * 0.06;')
      .replace('#include <normal_fragment_maps>', `normal = normalize((viewMatrix * vec4(normalize(vec3(wN.x, wN.z, -wN.y)), 0.0)).xyz);`);
  };
  const geo = new THREE.PlaneGeometry(36000, 36000, 1, 1); geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0; mesh.receiveShadow = false; mesh.renderOrder = 2; mesh.frustumCulled = false;
  mesh.userData.uniforms = uniforms;
  return mesh;
}
