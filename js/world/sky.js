// Sky dome (atmosphere, sun, moon, Milky Way, clouds), stars, day-night cycle, lights and image-based lighting.
// Sky textures: Milky Way panorama ESO/S. Brunier (CC BY 4.0, eso.org/public/images/eso0932a); Moon map from the
// three.js examples (NASA data).
import * as THREE from 'three';
import { CloudPanorama } from './clouds.js';
import { AIR } from './airfog.js';
import { WIND } from './windsway.js';
import { FOG } from './fogfar.js';
import { LOW_DETAIL } from '../controls.js';

const tmp = new THREE.Vector3();
const smooth = THREE.MathUtils.smoothstep;
const col = (r, g, b) => new THREE.Color().setRGB(r, g, b);

// linear colours for each time of day; blended by the sun's height
const DAY = { zenith: col(0.055, 0.17, 0.52), horizon: col(0.52, 0.68, 0.90), glow: col(0.75, 0.80, 0.90), cloud: col(1.55, 1.48, 1.38), amb: col(0.36, 0.46, 0.66) };
const DUSK = { zenith: col(0.075, 0.11, 0.30), horizon: col(0.62, 0.40, 0.38), glow: col(1.75, 0.55, 0.12), cloud: col(1.90, 0.78, 0.34), amb: col(0.24, 0.20, 0.34) };
const NIGHT = { zenith: col(0.0022, 0.0038, 0.0115), horizon: col(0.020, 0.028, 0.052), glow: col(0.026, 0.036, 0.066), cloud: col(0.075, 0.095, 0.150), amb: col(0.012, 0.017, 0.032) };

const SKY_VS = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;   // always on the far plane
}`;

const SKY_FS = `
uniform vec3 uSunDir, uMoonDir, uZenith, uHorizon, uGlow, uCloudCol, uAmbCol, uSunCol;
uniform float uNight, uDisc, uMix, uSunUp, uOver, uHaze;
uniform mat3 uStarRot;
uniform sampler2D uCloudA, uCloudB, uMilky, uMoon;
varying vec3 vDir;

void main() {
  vec3 d = normalize(vDir);
  float y = max(d.y, 0.0);
  float cs = dot(d, uSunDir);
  vec3 c = mix(uHorizon, uZenith, pow(y, 0.48 + uHaze * 2.2));
  // the warm side of the sky: a band low over the sun, and the halo around it
  float side = max(dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz + 1e-5)), 0.0);
  c = mix(c, uGlow, clamp(pow(side, 4.0) * exp(-y * 5.5) * (1.0 - smoothstep(0.05, 0.55, abs(uSunDir.y))), 0.0, 1.0));
  c += uSunCol * uSunUp * (0.06 * pow(max(cs, 0.0), 6.0) + 0.32 * pow(max(cs, 0.0), 90.0));

  // cloud panorama
  float az = atan(d.z, d.x) / 6.2831853 + 0.5;
  vec2 cuv = vec2(az, sqrt(asin(min(y, 1.0)) / 1.5707963));
  vec4 cl = mix(texture2D(uCloudA, cuv), texture2D(uCloudB, cuv), uMix);
  float above = smoothstep(0.004, 0.10, d.y);
  float cover = cl.a * above;

  if (uNight > 0.001) {
    vec3 g = uStarRot * d;
    vec2 muv = vec2(0.5 - atan(g.z, g.x) / 6.2831853, asin(clamp(g.y, -1.0, 1.0)) / 3.14159265 + 0.5);
    vec3 m = textureLod(uMilky, muv, 0.0).rgb;            // one level: no seam where the longitude wraps
    m = max(m - 0.008, 0.0) * 1.45;
    c += m * smoothstep(0.55, 1.0, uNight) * smoothstep(0.0, 0.28, d.y) * (1.0 - cover) * (1.0 - uOver);
  }

  // cirrus, above everything but the cumulus
  c = mix(c, uCloudCol * 0.55 + uAmbCol * 0.55, cl.b * 0.5 * smoothstep(0.02, 0.22, d.y) * (1.0 - uOver));

  // the sun's disc
  c += uSunCol * uDisc * uSunUp * smoothstep(0.99990, 0.99995, cs) * 28.0;

  // the moon: a textured sphere with a soft halo
  float cm = dot(d, uMoonDir);
  if (uNight > 0.05 && cm > 0.0 && uOver < 0.9) {
    vec3 right = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0))), up = cross(right, uMoonDir);
    vec2 p = vec2(dot(d, right), dot(d, up)) / 0.027;
    float r2 = dot(p, p);
    float vis = smoothstep(0.25, 0.85, uNight) * smoothstep(-0.02, 0.05, d.y) * (1.0 - uOver);
    c += vec3(0.20, 0.25, 0.36) * vis * (0.55 * pow(cm, 2500.0) + 0.09 * pow(cm, 120.0));
    if (r2 < 1.0) {
      vec3 n = vec3(p, sqrt(1.0 - r2));
      vec2 uv = vec2(atan(n.x, n.z) / 6.2831853 + 0.5, asin(n.y) / 3.14159265 + 0.5);
      vec3 alb = textureLod(uMoon, uv, 2.5).rgb;
      float lit = smoothstep(-0.12, 0.35, dot(n, normalize(vec3(0.55, 0.20, 0.80))));
      vec3 face = alb * alb * 4.6 * (0.02 + 0.98 * lit) * (0.55 + 0.45 * pow(n.z, 0.4));
      c = mix(c, face + c * 0.3, vis * smoothstep(1.0, 0.93, r2));
    }
  }

  // cumulus: lit edges glow when you look towards the light
  if (cover > 0.0) {
    float silver = 1.0 + (1.7 * pow(max(cs, 0.0), 10.0) * uSunUp + 0.9 * pow(max(cm, 0.0), 40.0) * (1.0 - uSunUp)) * (1.0 - cl.a * 0.7);
    vec3 cc = (uCloudCol * cl.r * silver + uAmbCol * cl.g) * above;
    float haze = max(exp(-y * 11.0) * 0.85, uHaze * exp(-y * 2.5));                    // far clouds sink into the horizon's colour
    cc = mix(cc, uHorizon * cover, haze);
    c = c * (1.0 - cover) + cc;
  }

  c = mix(c, uHorizon, 1.0 - smoothstep(-0.02, 0.03, d.y));
  c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) * (0.0006 + c * 0.012);   // no banding
  gl_FragColor = vec4(max(c, 0.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const STAR_VS = `
attribute float aSize; attribute float aPhase; attribute vec3 aColor;
uniform float uTime, uScale, uMix; uniform sampler2D uCloudA, uCloudB;
varying vec3 vColor;
void main() {
  vec3 d = normalize(mat3(modelMatrix) * position);
  float y = max(d.y, 0.0);
  vec2 cuv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, sqrt(asin(min(y, 1.0)) / 1.5707963));
  float cover = mix(textureLod(uCloudA, cuv, 0.0).a, textureLod(uCloudB, cuv, 0.0).a, uMix);
  float tw = 1.0 + (0.30 - 0.22 * y) * sin(uTime * (2.0 + 5.0 * fract(aPhase * 7.13)) + aPhase * 40.0);
  vColor = aColor * tw * smoothstep(0.01, 0.22, d.y) * (1.0 - cover);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  gl_PointSize = max(aSize * uScale, 1.5);
}`;

const STAR_FS = `
uniform float uOpacity;
varying vec3 vColor;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float a = exp(-dot(p, p) * 17.0);
  gl_FragColor = vec4(vColor * a * uOpacity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function starGeometry(n) {
  const pos = new Float32Array(n * 3), color = new Float32Array(n * 3), size = new Float32Array(n), phase = new Float32Array(n);
  const tints = [[0.72, 0.82, 1.0], [0.90, 0.93, 1.0], [1.0, 1.0, 0.98], [1.0, 0.92, 0.78], [1.0, 0.80, 0.62]];
  for (let i = 0; i < n; i++) {
    const y = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(th) * r * 8000, y * 8000, Math.sin(th) * r * 8000], i * 3);
    // many faint stars, a few bright ones
    const m = Math.pow(Math.random(), 7), t = tints[Math.min(4, Math.floor(Math.random() * 5))];
    size[i] = 1.6 + m * 3.6 + Math.random() * 0.6;
    const b = 0.16 + Math.random() * 0.22 + m * 2.4;
    color.set([t[0] * b, t[1] * b, t[2] * b], i * 3);
    phase[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  return g;
}

export class SkySystem {
  constructor(renderer, scene, quality) {
    this.renderer = renderer; this.scene = scene;
    this.time = 16.5; // hours
    this.dayLength = 24 * 60; // real seconds per game day
    this.clouds = new CloudPanorama(renderer, quality.level ?? 2);
    this.elapsed = 0;
    this.weather = { cover: 0.55, over: 0, fog: 1, dust: 0, flash: 0 }; this.lastOver = 0;

    const loader = new THREE.TextureLoader();
    const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); black.needsUpdate = true;
    const u = this.uniforms = {
      uSunDir: { value: new THREE.Vector3() }, uMoonDir: { value: new THREE.Vector3() },
      uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
      uCloudCol: { value: new THREE.Color() }, uAmbCol: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() },
      uNight: { value: 0 }, uSunUp: { value: 1 }, uOver: { value: 0 }, uHaze: { value: 0 }, uMix: { value: 0 }, uStarRot: { value: new THREE.Matrix3() },
      uCloudA: { value: black }, uCloudB: { value: black }, uMilky: { value: black }, uMoon: { value: black },
    };
    loader.load('assets/textures/sky/milkyway.jpg', t => {
      t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.colorSpace = THREE.SRGBColorSpace;
      u.uMilky.value = t; this.envDirty = true;
    });
    loader.load('assets/textures/sky/moon.jpg', t => { t.colorSpace = THREE.SRGBColorSpace; u.uMoon.value = t; });

    const dome = disc => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.ShaderMaterial({
        vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, uniforms: { ...u, uDisc: { value: disc } },
      }));
      m.frustumCulled = false; m.renderOrder = 1000; // after the opaque world: only the sky pixels get shaded
      return m;
    };
    this.sky = dome(1); scene.add(this.sky);
    this.envSky = dome(0); // no sun disc in the reflections: the sun light already makes the glint
    this.envScene = new THREE.Scene(); this.envScene.add(this.envSky);
    // the ground half of the reflections: cars and glass mirror asphalt and sand, not a second sky
    this.envGround = new THREE.Mesh(new THREE.CircleGeometry(60, 32).rotateX(-Math.PI / 2).translate(0, -2, 0), new THREE.MeshBasicMaterial({ color: 0x3a342c }));
    this.envScene.add(this.envGround);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envTarget = null; this.envTimer = 0; this.lastEnvSun = new THREE.Vector3(0, -2, 0); this.envDirty = false;

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = quality.shadows > 0;
    const sz = quality.shadows || 1024;
    this.sun.shadow.mapSize.set(sz, sz);
    const sc = this.sun.shadow.camera; sc.left = -75; sc.right = 75; sc.top = 75; sc.bottom = -75; sc.near = 10; sc.far = 900;
    this.sun.shadow.bias = -0.0003; this.sun.shadow.normalBias = 0.35;
    scene.add(this.sun); scene.add(this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x5a4a3a, 0.35); scene.add(this.hemi);

    // stars
    this.starMat = new THREE.ShaderMaterial({
      vertexShader: STAR_VS, fragmentShader: STAR_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uOpacity: { value: 0 }, uMix: u.uMix, uCloudA: u.uCloudA, uCloudB: u.uCloudB },
    });
    this.stars = new THREE.Points(starGeometry([5000, 8000, 11000, 14000][quality.level ?? 2]), this.starMat);
    this.stars.frustumCulled = false; this.stars.renderOrder = -1; this.stars.matrixAutoUpdate = false; scene.add(this.stars);
    // the star sphere stays around the camera, turning with the Milky Way about a tilted pole
    this.starTurn = new THREE.Matrix4(); this.pole = new THREE.Vector3(0.0, 0.42, -0.9).normalize();
    this.galaxy = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(1.05, 0.6, 0.25));
    this.stars.onBeforeRender = (r, s, camera) => {
      this.stars.matrix.copy(this.starTurn).setPosition(tmp.setFromMatrixPosition(camera.matrixWorld));
      this.stars.matrixWorld.copy(this.stars.matrix);
      this.starMat.uniforms.uScale.value = r.getDrawingBufferSize(tmpV2).y / 900;
    };

    this.sunDir = new THREE.Vector3(); this.moonDir = new THREE.Vector3(); this.night = 0; this.fogColor = new THREE.Color();
    scene.fog = new THREE.FogExp2(0xc8d4dc, 0.0008);
    this.update(0, new THREE.Vector3(), true);
  }

  sunDirection(t, out) {
    const az = (t - 6) / 12 * Math.PI;
    const el = Math.sin((t - 6) / 12 * Math.PI) * 1.15;
    return out.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el) * 0.55 + 0.25).normalize();
  }

  get dayFactor() { return THREE.MathUtils.smoothstep(this.sunDir.y, -0.08, 0.18); }

  update(dt, focus, force = false) {
    this.time = (this.time + dt * 24 / this.dayLength) % 24;
    this.elapsed += dt;
    const d = this.sunDirection(this.time, this.sunDir);
    const day = smooth(d.y, -0.1, 0.12);
    const golden = Math.exp(-Math.pow(d.y / 0.16, 2)); // near horizon
    this.night = 1 - day;
    // light: sun by day, moon by night
    const moonDir = this.moonDir.copy(d).negate(); moonDir.y = Math.abs(moonDir.y) * 0.35 + 0.22; moonDir.normalize();
    const lightDir = day > 0.02 ? d : moonDir;
    const late = Math.exp(-Math.pow((d.y - 0.04) / 0.34, 2));      // low sun: the afternoon warms before the sunset itself
    const sunCol = SUN_COL.setRGB(1.0, 0.95 - late * 0.10 - golden * 0.30, 0.90 - late * 0.26 - golden * 0.46);
    this.sun.color.copy(day > 0.02 ? sunCol : MOON_COL);
    const w = this.weather, over = w.over, flash = w.flash || 0;
    this.sun.intensity = (day > 0.02 ? 3.2 * day * (1 - 0.22 * golden) : 0.75 * this.night) * (1 - 0.82 * over); // a low sun crosses more air and loses strength

    // sky colours
    const u = this.uniforms;
    const dusk = Math.exp(-Math.pow((d.y - 0.01) / 0.17, 2)), dark = 1 - smooth(d.y, -0.24, 0.04);
    for (const [name, key] of [['uZenith', 'zenith'], ['uHorizon', 'horizon'], ['uGlow', 'glow'], ['uCloudCol', 'cloud'], ['uAmbCol', 'amb']]) {
      u[name].value.copy(DAY[key]).lerp(DUSK[key], dusk).lerp(NIGHT[key], dark);
    }
    // under a lid of cloud everything turns grey; dust turns it to sand; lightning whitens it
    for (const [name, up, tint] of [['uZenith', 0.8, 0.62], ['uHorizon', 0.6, 1.0], ['uGlow', 0.6, 1.0], ['uCloudCol', 1.0, 0.55], ['uAmbCol', 0.9, 0.8]]) {
      const c = u[name].value, l = (c.r * 0.25 + c.g * 0.55 + c.b * 0.2) * (name === 'uCloudCol' ? 0.55 : 1);
      const dim = name === 'uCloudCol' ? 1 - 0.45 * over * over : 1 - (1 - up) * over - 0.15 * over * over;
      c.lerp(tmpC.setRGB(l * 0.93 * tint, l * 0.98 * tint, l * 1.08 * tint).multiplyScalar(dim), over);
      if (w.dust > 0.01) c.lerp(tmpC.setRGB(l * 1.5, l * 1.02, l * 0.6).multiplyScalar(name === 'uZenith' ? 0.9 : 1), w.dust * 0.85);
      if (flash > 0) c.addScalar(flash * (name === 'uCloudCol' ? 1.6 : name === 'uAmbCol' ? 0.7 : 0.25));
    }
    u.uOver.value = over; u.uHaze.value = Math.min(1, Math.max(0, (w.fog - 1.4) / 4));
    this.clouds.cover = w.cover;
    u.uSunDir.value.copy(d); u.uMoonDir.value.copy(moonDir); u.uNight.value = this.night;
    u.uSunCol.value.copy(sunCol); u.uSunUp.value = smooth(d.y, -0.06, 0.03) * (1 - over);
    this.starTurn.makeRotationAxis(this.pole, this.time / 24 * Math.PI * 2);
    u.uStarRot.value.setFromMatrix4(tmpM.copy(this.galaxy).multiply(tmpT.copy(this.starTurn).transpose()));
    this.starMat.uniforms.uOpacity.value = smooth(this.night, 0.55, 1.0) * (1 - over);
    this.starMat.uniforms.uTime.value = this.elapsed;

    // clouds: a slice per frame
    this.clouds.update(dt, lightDir);
    u.uCloudA.value = this.clouds.prev.texture; u.uCloudB.value = this.clouds.next.texture; u.uMix.value = this.clouds.mix;

    // shadow camera follows focus, texel-snapped
    const dist = 400;
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(lightDir, dist);
    const ts = 150 / (this.sun.shadow.mapSize.x || 1024);
    this.sun.target.position.x = Math.round(this.sun.target.position.x / ts) * ts; this.sun.target.position.z = Math.round(this.sun.target.position.z / ts) * ts;
    this.sun.position.x = this.sun.target.position.x + lightDir.x * dist; this.sun.position.z = this.sun.target.position.z + lightDir.z * dist;
    this.sun.target.updateMatrixWorld();
    this.hemi.intensity = 0.25 + 0.25 * day + 0.6 * this.night + 0.3 * over * day + 3.5 * flash;
    this.hemi.color.setRGB(0.55 + 0.2 * day, 0.65 + 0.2 * day, 0.85 + 0.1 * day);
    this.hemi.groundColor.setRGB(0.25 * day + 0.05, 0.2 * day + 0.05, 0.16 * day + 0.07);
    // fog is the colour of the horizon, so the far land melts into the sky
    const fc = this.fogColor.copy(u.uHorizon.value).lerp(u.uGlow.value, 0.18 * golden * (1 - over));
    this.scene.fog.color.copy(fc);
    this.scene.fog.density = 0.0008 * w.fog * (LOW_DETAIL ? 3 : 1); // الآيفون: ضباب أكثف فيُخفى البعيد مبكرًا ويقل الحمل
    FOG.far = LOW_DETAIL ? Math.max(170, Math.min(2000, 1.85 / this.scene.fog.density)) * FOG.k : 2000; // حيث يصير الضباب شبه معتم
    // aerial perspective: haze lying on the ground, gold towards a low sun, bluer with distance
    const hz = Math.min(2.2, 0.55 + 0.45 * w.fog);
    AIR[0] = 0.00042 * hz; AIR[1] = 0.011; AIR[2] = (0.25 + 0.95 * golden) * (1 - 0.7 * over) * day; AIR[3] = 0.8 * (1 - over * 0.6);
    WIND.uWT.value = this.elapsed; WIND.uWK.value = 0.75 + 0.9 * over + 0.5 * (w.storm || 0) + 0.5 * w.dust;
    AIR[4] = d.x; AIR[5] = d.y; AIR[6] = d.z;
    AIR[8] = u.uGlow.value.r * 0.55 + sunCol.r * 0.12; AIR[9] = u.uGlow.value.g * 0.55 + sunCol.g * 0.08; AIR[10] = u.uGlow.value.b * 0.55 + sunCol.b * 0.05;
    if (Math.abs(over - this.lastOver) > 0.12 && this.envTimer < 14) { this.lastOver = over; this.envDirty = true; this.envTimer = 20; }
    this.renderer.toneMappingExposure = (0.6 + 0.2 * this.night) * (1 + 0.14 * over * day) * (1 - 0.05 * golden); // grey days are not left murky, a low sun is not blown out
    // environment map refresh
    this.envTimer -= dt;
    // rebuilding the reflection map costs a frame: only when the sun has really moved
    if (force || this.envDirty || (this.envTimer <= 0 && this.lastEnvSun.distanceToSquared(d) > 0.012)) {
      this.envTimer = 20; this.lastEnvSun.copy(d); this.envDirty = false;
      const old = this.envTarget;
      const day = this.dayFactor; this.envGround.material.color.setRGB(0.16 * day + 0.01, 0.14 * day + 0.01, 0.12 * day + 0.012);
      this.envTarget = this.pmrem.fromScene(this.envScene, 0, 0.1, 1000);
      this.scene.environment = this.envTarget.texture;
      this.scene.environmentIntensity = 0.55 + 0.45 * day;
      if (old) old.dispose();
    }
  }
}

const tmpM = new THREE.Matrix4(), tmpT = new THREE.Matrix4(), tmpC = new THREE.Color();
const SUN_COL = new THREE.Color(), MOON_COL = new THREE.Color(0.55, 0.65, 1.0), tmpV2 = new THREE.Vector2(); // reused every frame: nothing is allocated in update()
