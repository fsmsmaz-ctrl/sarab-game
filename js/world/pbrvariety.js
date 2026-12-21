// Surface variety for asphalt, paving and concrete. The photographed textures (albedo, roughness, normal) repeat every few
// metres; this adds what a real street has and a tile never does, all computed per pixel in world space so nothing repeats:
//   albedo     slow tone drift, dust drifting to the gutters, oil stains, water streaks, dark joints, odd slabs
//   roughness  polished and dusty patches, damp patches that stay glossy, fresh tar in the cracks
//   normal     hairline cracks cut into the surface, slabs that sit a little crooked, patched strips
//   metallic   manhole covers and drain grates (everything else is a dielectric, metallic = 0)
// Cracks and patches are only drawn near the camera (and not at all in light mode).
export const PV = { lite: false };

export const PV_GLSL = /* glsl */`
uint pvU(uvec2 q) {
  q = q * 1664525u + 1013904223u; q.x += q.y * 1664525u; q.y += q.x * 1664525u; q ^= q >> 16u;
  q.x += q.y * 1664525u; q.y += q.x * 1664525u; q ^= q >> 16u; return q.x ^ q.y;
}
float pvH(vec2 p) { return float(pvU(uvec2(ivec2(floor(p)) + 32768)) >> 8u) / 16777216.0; }
vec2 pvH2(vec2 p) { uvec2 q = uvec2(ivec2(floor(p)) + 32768); return vec2(float(pvU(q) >> 8u), float(pvU(q + 7919u) >> 8u)) / 16777216.0; }
float pvN(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(pvH(i), pvH(i + vec2(1.0, 0.0)), f.x), mix(pvH(i + vec2(0.0, 1.0)), pvH(i + vec2(1.0)), f.x), f.y);
}
// distance to the nearest crack (the border between the two nearest cell points) and the direction across it
vec3 pvCrack(vec2 p) {
  vec2 ip = floor(p), fp = p - ip; float d1 = 8.0, d2 = 8.0; vec2 v1 = vec2(0.0), v2 = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j)), r = g + pvH2(ip + g) - fp; float d = dot(r, r);
    if (d < d1) { d2 = d1; v2 = v1; d1 = d; v1 = r; } else if (d < d2) { d2 = d; v2 = r; }
  }
  vec2 dir = normalize(v2 - v1 + 1e-5);
  return vec3(dot(0.5 * (v1 + v2), dir), dir);
}
// the hexagonal paving texture: which slab is this, as a hash, and the offset to its centre (texture units)
vec3 pvHex(vec2 uv) {
  vec2 s = vec2(1024.0, 984.0);
  vec2 a = vec2(0.0848, 0.056), b = vec2(0.0293, 0.156);
  vec2 ca = vec2(floor((uv.x - a.x) * 9.0 + 0.5) / 9.0 + a.x, floor((uv.y - a.y) * 5.0 + 0.5) / 5.0 + a.y);
  vec2 cb = vec2(floor((uv.x - b.x) * 9.0 + 0.5) / 9.0 + b.x, floor((uv.y - b.y) * 5.0 + 0.5) / 5.0 + b.y);
  vec2 da = (uv - ca) * s, db = (uv - cb) * s;
  bool useA = dot(da, da) < dot(db, db);
  vec2 c = useA ? ca : cb;
  return vec3(pvH(c * 97.0 + (useA ? 3.0 : 11.0)), pvH(c * 53.0 + 5.0 + (useA ? 0.0 : 7.0)), pvH(c * 31.0 + 19.0));
}

// kind: 0 city asphalt, 1 other asphalt, 2 hexagonal paving, 3 concrete. edge: metres to the nearest kerb or road edge.
// huv: texture coordinates of the hex paving. wet: how soaked the ground is (rain gives the same job to wet.js).
void pvApply(vec3 P, float kind, float edge, vec2 huv, float wet, inout vec3 col, inout float rough, inout vec2 tilt, inout float metal) {
  vec2 p = P.xz;
  float dist = length(vViewPosition);
  vec2 fp = fwidth(p); float fw = max(fp.x, fp.y);
  float lum = dot(col, vec3(0.3333));
  bool pave = kind > 1.5 && kind < 2.5;
  bool asph = kind < 1.5;

  // slow drift of tone across the street, and a finer mottling
  col *= (0.84 + 0.32 * pvN(p / 19.0)) * (0.93 + 0.14 * pvN(p / 3.7 + 11.0));

  // each paving slab is its own stone: tone, sheen, a slight tilt, and now and then a replacement slab
  if (pave) {
    vec3 h = pvHex(huv);
    col *= 0.88 + 0.22 * h.x;
    col *= h.y > 0.95 ? 1.25 : (h.y < 0.04 ? 0.8 : 1.0);\n    rough += (h.z - 0.5) * 0.2;
    tilt += (vec2(pvH(vec2(h.x, h.z) * 61.0), pvH(vec2(h.z, h.y) * 43.0)) - 0.5) * 0.06;
  }

  // dust gathers where the wind drops it: the gutters, and patches of the street
  float gut = exp(-max(edge, 0.0) / 0.9);
  float joint = pave ? 1.0 - smoothstep(0.1, 0.24, lum) : 0.0;
  float dust = clamp(smoothstep(0.55, 0.9, pvN(p / 8.0 + 3.0)) * 0.45 + gut * (0.35 + 0.4 * pvN(p / 2.5)) + joint * 0.5 * pvN(p / 1.3), 0.0, 1.0) * (1.0 - wet);
  col = mix(col, vec3(0.42, 0.33, 0.22) * (0.6 + 0.8 * lum), dust * 0.3);
  rough = mix(rough, 0.95, dust * 0.5);

  // damp patches that never quite dry, strongest along the gutters
  float damp = smoothstep(0.58, 0.82, pvN(p / 5.3 + 7.0)) * (0.3 + 0.7 * gut);
  col *= 1.0 - 0.3 * damp; rough = mix(rough, rough * 0.5, damp);

  // oil on the road, water streaks on the stone
  if (asph) {
    float oil = smoothstep(0.8, 0.9, pvN(p / 1.7 + 21.0)) * smoothstep(0.35, 0.6, pvN(p / 9.0));
    col *= 1.0 - 0.5 * oil; rough = mix(rough, 0.25, oil * 0.8);
  } else {
    col *= 1.0 - 0.2 * smoothstep(0.6, 0.85, pvN(p * vec2(1.1, 0.33) + 5.0));
  }

  // the grain of the surface: polished here, rough there
  rough += (pvN(p * 9.0) - 0.5) * 0.18 * (1.0 - smoothstep(25.0, 60.0, dist));

  #ifndef SAR_PV_LITE
  if (dist < 48.0) {
    float near = 1.0 - smoothstep(30.0, 48.0, dist);
    float thin = clamp(0.014 / max(fw, 0.014), 0.0, 1.0);                       // sub-pixel cracks fade instead of shimmering
    // a few big cracks in some stretches of road, hairlines in others
    vec2 warp = (vec2(pvN(p * 2.1), pvN(p * 2.1 + 5.7)) - 0.5) * 0.5;
    for (int s = 0; s < 2; s++) {
      if (pave && s == 0) continue;                                              // pavers do not crack in long lines, only hairlines
      float cell = (s == 0 ? 2.6 : 0.62) * (pave ? 0.8 : 1.0);
      float mask = s == 0 ? smoothstep(0.56, 0.72, pvN(p / 13.0 + 3.1)) : smoothstep(0.64, 0.8, pvN(p / 6.0 + 9.0)) * 0.7;
      if (mask <= 0.01) continue;
      vec3 k = pvCrack((p + warp * (s == 0 ? 1.0 : 0.4)) / cell);
      float w = (s == 0 ? 0.013 : 0.007) + 0.5 * fw, e = k.x * cell, t = clamp(e / (2.0 * w), 0.0, 1.0);
      float c = (1.0 - t * t * (3.0 - 2.0 * t)) * mask * near * thin;
      col *= 1.0 - (pave ? 0.3 : 0.6) * c; rough = mix(rough, asph ? 0.4 : 0.95, c * 0.6);     // fresh tar shines, dirty stone does not
      tilt += k.yz * (6.0 * t * (1.0 - t) / (2.0 * w)) * 0.011 * mask * near * step(t, 0.999);
    }
    if (asph) {
      // patched strips where the road was opened and closed again
      vec2 cs = vec2(6.5, 9.5), id = floor(p / cs), h = pvH2(id + vec2(3.0, 7.0));
      if (h.x < 0.12) {
        vec2 l = (p / cs - id - 0.5) * cs - (h - 0.5) * cs * 0.3, hs = cs * (0.13 + 0.1 * pvH2(id + 11.7));
        float d = max(abs(l.x) - hs.x, abs(l.y) - hs.y);
        float inside = 1.0 - smoothstep(-0.02, 0.02, d), cut = 1.0 - smoothstep(0.0, 0.03 + fw, abs(d));
        col *= mix(1.0, 0.62 + 0.25 * h.y, inside) * (1.0 - 0.45 * cut); rough = mix(rough, 0.6, inside);
      }
      if (kind < 0.5) {
        // manhole covers
        vec2 ms = vec2(37.0, 26.0), mid = floor(p / ms), mh = pvH2(mid + vec2(9.0, 2.0));
        if (mh.x < 0.55) {
          vec2 l = (p / ms - mid) * ms - (0.15 + 0.7 * pvH2(mid + 2.2)) * ms; float r = length(l);
          float disc = 1.0 - smoothstep(0.34, 0.37, r), ring = smoothstep(0.37, 0.39, r) * (1.0 - smoothstep(0.41, 0.43, r));
          float grid = step(0.42, abs(fract(l.x * 7.0) - 0.5)) + step(0.42, abs(fract(l.y * 7.0) - 0.5));
          col = mix(col, vec3(0.09, 0.085, 0.08) * (0.8 + 0.5 * pvN(p * 18.0)) * (1.0 - 0.35 * min(grid, 1.0)), disc);
          col *= 1.0 - 0.6 * ring; rough = mix(rough, 0.42, disc); metal = max(metal, disc * 0.92);
          tilt += normalize(l + 1e-4) * ring * 0.45;
        }
      }
    }
  }
  #endif
  rough = clamp(rough, 0.05, 1.0);
}
`;
