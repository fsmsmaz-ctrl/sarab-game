// الوضع الخفيف للأجهزة الضعيفة: تلوين أبسط يحفظ الخامات والألوان والظلال، ويستغني عن اللمعان وانعكاس السماء
// (ما عدا السيارات وزجاج المحلات: خاماتها تحمل KEEP_SPEC). يُستدعى قبل ترجمة أي خامة.
import * as THREE from 'three';
import { isIOS } from './controls.js';

// معالجات رسوميات مدمجة أو قديمة يثقل عليها التلوين الكامل
const WEAK = /Intel.*(U?HD) Graphics|Mali-(4|T)|Mali-G(31|51|52)|Adreno \(TM\) [3-5]\d\d|PowerVR|SwiftShader|llvmpipe/i;

export function wantsLight(choice) {
  if (choice === 'on') return true;
  if (choice === 'off') return false;
  if (isIOS) return true; // الآيفون: ذاكرة الصفحة محدودة
  try {
    const gl = document.createElement('canvas').getContext('webgl2'), ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    const name = gl ? gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : '';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return WEAK.test(name);
  } catch (_) { return false; }
}

export function enableLightShading() {
  const C = THREE.ShaderChunk;
  const spec = 'reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );';
  const env = 'radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );';
  C.lights_physical_pars_fragment = C.lights_physical_pars_fragment.replace(spec, '#ifdef KEEP_SPEC\n' + spec + '\n#endif');
  C.lights_fragment_maps = C.lights_fragment_maps.replace(env, '#ifdef KEEP_SPEC\n' + env + '\n#else\nradiance += iblIrradiance * RECIPROCAL_PI;\n#endif');
}
