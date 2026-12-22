import { MAX_FLOWERS } from './lod';

/** Uniform array length: one slot per flower plus the slot used by plucked petals. */
const SLOTS = MAX_FLOWERS + 1;

/**
 * Points-mode shaders. Colour maths is done directly on sRGB values (no linear conversion).
 *
 * Lighting layers (all blended in by uLighting, so lighting = 0 is flat albedo):
 *   base      ambient + Lambert, SHARED with ASCII mode (constants 0.45 / 0.75, checked by a test)
 *   wrap      soft light wrap past the terminator
 *   glow      warm, albedo-tinted translucency when the light is behind the surface (per-part strength)
 *   sheen     broad satin highlight on petals, tighter/glossier on leaves (per-part table)
 *   ao        per-point ambient occlusion from the CPU (aAO = [front, back])
 *   detail    tiny uv-driven normal/brightness variation
 *   rim       subtle fresnel
 * ASCII mode keeps the simple formula (base + rim 0.20); it has no wrap, glow, sheen, AO or detail.
 */
export const POINTS_VERTEX = /* glsl */ `
uniform float uSize[${SLOTS}];     // per-flower sprite diameter, world units (coverage floor + detail compensation)
uniform float uKeep[${SLOTS}];     // per-flower fraction of points drawn (points with aRank > keep are dropped)
uniform float uScale;       // drawingBufferHeight / (2 * tan(fov / 2))
uniform float uLighting;    // 0..1
uniform float uDepthFade;   // 0..1
uniform float uNear;        // view distance where fading starts
uniform float uFar;         // view distance where fading is complete
uniform vec3  uBg;          // background colour, sRGB 0..1
uniform vec3  uKeyDir;      // world-space direction TOWARD the key light, normalised
uniform float uAsm;         // assembly progress; >= 1 = inactive (no cost)
uniform float uAsmAll;      // 1 = every point flies in; 0 = only points with aState == 2 (restored petals)
uniform vec3  uAsmP;        // assembly: scatter radius, cloud zmin, 1 / cloud height
uniform float uHiGroup;     // hover highlight: groupId to brighten (-1 = none)

uniform vec4  uPhys[${SLOTS}];   // per flower: pivot xyz (model space), 1 / flower height
uniform vec2  uTilt[${SLOTS}];   // per flower: mouse-physics tilt (tx, ty), model space

attribute vec3 aNormal;
attribute vec3 aTangent;
attribute vec3 aColor;
attribute vec2 aUv;
attribute float aPart;      // PartId: 0 petal, 1 stem, 2 leaf, 3 centre, 4 sepal, 5 other
attribute vec2 aAO;         // [front, back] ambient occlusion, 1 = open
attribute float aFlower;    // flower slot 0..MAX_FLOWERS-1
attribute float aGroup;     // groupId (petal / leaf / stem), reserved for plucking
attribute float aRank;      // stable 0..1; dropped when above the flower's keep fraction
attribute float aState;     // 0 normal, 1 plucked (not drawn here), 2 restored petal (assembles alone)

varying vec3 vColor;
varying float vBlock;       // 1 = square block (assembly flight), 0 = round dot

// Same 24-bit integer hash as assembly.ts hash24 (CPU and GPU agree).
uint hashU(uint x, uint y) {
  uint h = (x * 0x27d4eb2du) ^ (y * 0x165667b1u);
  h = (h ^ (h >> 15u)) * 0x85ebca6bu;
  h = (h ^ (h >> 13u)) * 0xc2b2ae35u;
  return h ^ (h >> 16u);
}
float hash24(int x, int y) { return float(hashU(uint(x), uint(y)) >> 8u) / 16777216.0; }

// x: sheen strength, y: sheen exponent (higher = tighter), z: translucency
vec3 partParams(float part) {
  int p = int(part + 0.5);
  if (p == 0) return vec3(0.10, 8.0, 1.00);   // petal: broad soft satin, strong translucency
  if (p == 1) return vec3(0.12, 24.0, 0.15);  // stem
  if (p == 2) return vec3(0.22, 42.0, 0.45);  // leaf: glossier, tighter
  if (p == 3) return vec3(0.05, 12.0, 0.25);  // centre
  if (p == 4) return vec3(0.14, 20.0, 0.50);  // sepal
  return vec3(0.08, 12.0, 0.30);
}

void main() {
  int fi = int(aFlower + 0.5);
  float keep = uKeep[fi];
  if (aState > 0.5 && aState < 1.5) {                // plucked: drawn by the extra draw call instead
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vColor = vec3(0.0);
    vBlock = 0.0;
    return;
  }
  if (aRank > keep) {                                // detail reduction: cull before any lighting work
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vColor = vec3(0.0);
    vBlock = 0.0;
    return;
  }
  float psize = uSize[fi];

  // Mouse physics: bend grows with height above the pivot squared (twin of physics.bendOffset).
  vec3 pos = position;
  vec4 ph = uPhys[fi];
  vec2 tl = uTilt[fi];
  float hh = max(position.z - ph.z, 0.0);
  float tq = hh * hh * ph.w;
  pos.x += tl.x * tq;
  pos.y += tl.y * tq;
  pos.z -= 0.5 * dot(tl, tl) * hh * hh * hh * ph.w * ph.w;

  // Assembly (twin of assembly.assemblyOffsetInto): scattered blocks fly in and snap together.
  float asmLocal = 1.0;
  float asmPulse = 0.0;
  vBlock = 0.0;
  if (uAsm < 1.0 && (uAsmAll > 0.5 || aState > 1.5)) {
    int idx = gl_VertexID;
    float delay = clamp((position.z - uAsmP.y) * uAsmP.z, 0.0, 1.0) * 0.45 + hash24(idx, 4) * 0.15;
    asmLocal = clamp((uAsm - delay) / 0.4, 0.0, 1.0);
    float e = asmLocal >= 1.0 ? 1.0 : 1.0 - exp2(-10.0 * asmLocal);
    float cz = hash24(idx, 1) * 2.0 - 1.0;
    float ph = 6.28318530718 * hash24(idx, 2);
    float rr = sqrt(max(0.0, 1.0 - cz * cz));
    float dist = (0.5 + 2.0 * hash24(idx, 3)) * uAsmP.x * (1.0 - e);
    pos += vec3(rr * cos(ph), rr * sin(ph), cz) * dist;
    if (asmLocal < 1.0) {
      float u = clamp((asmLocal - 0.85) / 0.15, 0.0, 1.0);
      asmPulse = sin(3.14159265 * u);
      vBlock = 1.0 - smoothstep(0.85, 1.0, asmLocal);
    }
  }

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);

  // Subtle surface detail: perturb the normal in the surface frame from uv.
  float d1 = sin(aUv.x * 83.0 + aUv.y * 17.0 + aPart * 1.7);
  float d2 = sin(aUv.y * 71.0 - aUv.x * 29.0 + aPart * 0.9);
  vec3 nObj = normalize(aNormal + 0.04 * (d1 * aTangent + d2 * cross(aNormal, aTangent)));

  vec3 n = normalize(normalMatrix * nObj);
  vec3 v = normalize(-mv.xyz);
  float ao = aAO.x;
  if (dot(n, v) < 0.0) { n = -n; ao = aAO.y; }       // two-sided: flip when facing away, use the other side's AO

  vec3 l = normalize(mat3(viewMatrix) * uKeyDir);
  vec3 pp = partParams(aPart);

  float ndl = dot(n, l);
  float ndv = max(dot(n, v), 0.0);
  float diff = max(ndl, 0.0);

  // Wrap lighting: extra light bleeding past the terminator.
  float wrap = clamp((ndl + 0.5) / 1.5, 0.0, 1.0);
  float wrapExtra = (wrap - diff) * 0.35;

  // Translucency: light behind the surface (relative to the viewer) glows warm, tinted by the albedo.
  float back = max(-ndl, 0.0);
  float through = pow(clamp(0.5 - 0.5 * dot(v, l), 0.0, 1.0), 2.0);
  float glow = back * through * pp.z;
  vec3 glowCol = aColor * vec3(1.25, 0.82, 0.58);

  // Satin sheen from the half vector, only on the lit side.
  vec3 h = normalize(l + v);
  float sheen = pow(max(dot(n, h), 0.0), pp.y) * pp.x * smoothstep(0.0, 0.25, ndl);
  vec3 sheenCol = mix(vec3(1.0), aColor, 0.3);

  float rim = pow(1.0 - ndv, 3.0) * 0.08;
  float detail = 1.0 + 0.04 * d1 * d2;

  float base = 0.45 + 0.75 * diff + wrapExtra;
  vec3 composed = aColor * (base * ao * detail + rim)
                + glowCol * (glow * 0.8 * mix(1.0, ao, 0.5))
                + sheenCol * (sheen * ao);
  vec3 lit = clamp(mix(aColor, composed, uLighting), 0.0, 1.0);
  if (abs(aGroup - uHiGroup) < 0.5) lit = clamp(lit * 1.35 + 0.08, 0.0, 1.0);   // hover highlight (whole petal)
  lit = clamp(lit + 0.25 * asmPulse, 0.0, 1.0);                                  // snap flash

  float d = -mv.z;
  float f = clamp((d - uNear) / max(uFar - uNear, 1e-4), 0.0, 1.0);
  vColor = mix(lit, uBg, f * uDepthFade);

  psize *= 1.0 + 0.35 * asmPulse;
  gl_PointSize = clamp(psize * uScale / max(d, 1e-4), 1.0, 96.0);
  gl_Position = projectionMatrix * mv;
}
`;

/** Soft round splat: smooth edge falloff resolved with an interleaved-gradient dither, so depth stays correct without sorting. */
export const POINTS_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vBlock;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float rd = length(c) * 2.0;                        // round: 0 centre .. 1 edge
  float rs = max(abs(c.x), abs(c.y)) * 2.0;          // square: same range
  float r = mix(rd, rs, vBlock);
  if (r > 1.0) discard;
  float alpha = mix(1.0 - smoothstep(0.7, 1.0, r), 1.0, vBlock);       // narrow soft rim: less grain than a wide dithered edge
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (alpha < ign) discard;
  gl_FragColor = vec4(vColor * (1.0 - 0.10 * r * r), 1.0);
}
`;
