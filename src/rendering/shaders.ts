/**
 * Points-mode and words-mode shaders. Colour maths is done directly on sRGB values (no linear conversion).
 * Both share one block of lighting, brush and assembly code so words behave exactly like points.
 *
 * Lighting (blended in by uLighting): warm key with a little wrap, cool fill from the other side, low ambient, deeper
 * ambient occlusion between petals, warm light through thin petals, a soft cool rim, restrained sheen, and a highlight
 * shoulder so pale tips never burn out. `brushOffset` / assembly are twins of physics.ts and assembly.ts.
 */
import { MAX_FLOWERS } from './lod';
import { BRUSH, PART_SWAY, RUSTLE_PEAK } from './physics';

/** Uniform array length: one slot per flower plus the slot used by plucked petals. */
const SLOTS = MAX_FLOWERS + 1;
const f = (v: number) => v.toFixed(8);

const COMMON = /* glsl */ `
uniform float uScale;       // drawingBufferHeight / (2 * tan(fov / 2))
uniform float uLighting;    // 0..1
uniform float uDepthFade;   // 0..1
uniform float uNear;
uniform float uFar;
uniform vec3  uBg;          // background colour, sRGB 0..1
uniform vec3  uKeyDir;      // world-space direction TOWARD the key light
uniform float uAsm;         // assembly progress; >= 1 = inactive (no cost)
uniform float uAsmAll;      // 1 = every point drifts in; 0 = only restored petals (state 2)
uniform float uAsmRadius;   // cloud radius: drift distance scales with it
uniform float uHiGroup;     // hover highlight groupId (-1 = none)
uniform vec4  uTouch[${BRUSH.maxStamps}];     // brush stamps: x px, y px, radius px, start time
uniform vec4  uTouchDir[${BRUSH.maxStamps}];  // brush stamps: dir x, dir y (up), strength
uniform int   uTouchCount;
uniform vec4  uPivot[26];   // x, y, z of the stem base, 1 / height
uniform vec2  uTilt[26];    // tip offset per flower
vec3 bend(vec3 p, int f) {
  float h = max(p.z - uPivot[f].z, 0.0);
  p.xy += uTilt[f] * (h * h * uPivot[f].w);
  return p;
}
uniform float uTime;        // seconds
uniform vec2  uViewport;    // css px

// Same 24-bit integer hash as assembly.ts hash24.
uint hashU(uint x, uint y) {
  uint h = (x * 0x27d4eb2du) ^ (y * 0x165667b1u);
  h = (h ^ (h >> 15u)) * 0x85ebca6bu;
  h = (h ^ (h >> 13u)) * 0xc2b2ae35u;
  return h ^ (h >> 16u);
}
float hash24(int x, int y) { return float(hashU(uint(x), uint(y)) >> 8u) / 16777216.0; }

// Model-space drift and local progress of a point during assembly.
vec4 assembly(int index, float delay, float state) {
  if (!(uAsm < 1.0 && (uAsmAll > 0.5 || state > 1.5))) return vec4(0.0, 0.0, 0.0, 1.0);
  float local = uAsmAll > 0.5 ? clamp((uAsm - delay) / 0.3, 0.0, 1.0) : uAsm;
  float k = 1.0 - local;
  float cz = hash24(index, 1) * 2.0 - 1.0;
  float ph = 6.28318530718 * hash24(index, 2);
  float rr = sqrt(max(0.0, 1.0 - cz * cz));
  float dist = (0.04 + 0.08 * hash24(index, 3)) * uAsmRadius * k * k * k;
  return vec4(vec3(rr * cos(ph), rr * sin(ph), cz) * dist, local);
}

float rustle(float t) {
  if (t <= 0.0 || t >= ${f(BRUSH.life)}) return 0.0;
  float fade = 1.0 - smoothstep(0.55, ${f(BRUSH.life)}, t);
  return exp(-${f(BRUSH.decay)} * t) * sin(${f(BRUSH.omegaD)} * t) * fade / ${f(RUSTLE_PEAK)};
}

// View-space push of a point under the brush (twin of physics.brushOffset).
vec2 brushOffset(vec4 clip, float part, float group, float reach) {
  if (uTouchCount == 0 || clip.w <= 0.0) return vec2(0.0);
  vec2 sp = vec2((clip.x / clip.w * 0.5 + 0.5) * uViewport.x, (0.5 - clip.y / clip.w * 0.5) * uViewport.y);
  int g = int(group + 0.5);
  float ang = (hash24(g, 21) - 0.5) * 1.2;
  float lag = hash24(g, 22) * 0.06;
  mat2 turn = mat2(cos(ang), sin(ang), -sin(ang), cos(ang));
  vec2 o = vec2(0.0);
  for (int s = 0; s < ${BRUSH.maxStamps}; s++) {
    if (s >= uTouchCount) break;
    vec4 t = uTouch[s];
    float d = distance(sp, t.xy);
    if (d >= t.z * reach) continue;
    float w = (1.0 - smoothstep(0.0, 1.0, d / (t.z * reach))) * rustle(uTime - t.w - lag) * uTouchDir[s].z * ${f(BRUSH.amplitude)};
    o += (turn * uTouchDir[s].xy) * w;
  }
  float m = length(o);
  if (m > ${f(BRUSH.maxDisplacement)}) o *= ${f(BRUSH.maxDisplacement)} / m;
  int p = int(part + 0.5);
  float sway = p == 0 ? ${f(PART_SWAY[0])} : p == 1 ? ${f(PART_SWAY[1])} : p == 2 ? ${f(PART_SWAY[2])} : p == 3 ? ${f(PART_SWAY[3])} : p == 4 ? ${f(PART_SWAY[4])} : ${f(PART_SWAY[5])};
  return o * sway;
}

// x: sheen strength, y: sheen exponent, z: translucency
vec3 partParams(float part) {
  int p = int(part + 0.5);
  if (p == 0) return vec3(0.05, 10.0, 1.00);   // petal: barely any sheen (no washed-out tips), thin and translucent
  if (p == 1) return vec3(0.08, 24.0, 0.10);
  if (p == 2) return vec3(0.14, 36.0, 0.45);
  if (p == 3) return vec3(0.04, 12.0, 0.20);
  if (p == 4) return vec3(0.09, 20.0, 0.45);
  return vec3(0.06, 12.0, 0.30);
}

// n and v in view space, n already facing the viewer.
vec3 litColour(vec3 albedo, vec3 n, vec3 v, float ao, float part, float detail) {
  vec3 l = normalize(mat3(viewMatrix) * uKeyDir);
  vec3 fillDir = normalize(mat3(viewMatrix) * vec3(-uKeyDir.x, -uKeyDir.y, 0.25));
  vec3 pp = partParams(part);
  float ndl = dot(n, l);
  float ndv = max(dot(n, v), 0.0);
  float wrap = clamp((ndl + 0.3) / 1.3, 0.0, 1.0);
  float fill = 0.5 + 0.5 * max(dot(n, fillDir), 0.0);
  float deep = pow(ao, 1.7);                                   // deeper shade between petals

  vec3 light = vec3(0.20) * deep
             + vec3(1.08, 0.96, 0.82) * (0.70 * wrap) * mix(1.0, deep, 0.6)   // warm key
             + vec3(0.62, 0.76, 1.06) * (0.30 * fill) * deep;                 // cool fill
  vec3 col = albedo * light * detail;

  float back = max(-ndl, 0.0);                                  // light through thin petals
  float through = pow(clamp(0.5 - 0.5 * dot(v, l), 0.0, 1.0), 2.0);
  col += albedo * vec3(1.25, 0.72, 0.52) * (back * through * pp.z * 0.9 * mix(1.0, deep, 0.5));

  float rim = pow(1.0 - ndv, 3.0) * 0.16;                       // soft rim, tinted so it cannot bleach
  col += mix(albedo, vec3(0.68, 0.78, 1.0), 0.3) * albedo * rim * deep * 1.4;

  float sheen = pow(max(dot(n, normalize(l + v)), 0.0), pp.y) * pp.x * smoothstep(0.0, 0.25, ndl);
  col += mix(vec3(1.0), albedo, 0.7) * (sheen * deep);

  vec3 over = max(col - 0.76, 0.0);                             // highlight shoulder: never clips to white
  col = min(col, vec3(0.76)) + 0.20 * (1.0 - exp(-over / 0.20));
  return clamp(mix(albedo, col, clamp(uLighting * 1.35, 0.0, 1.0)), 0.0, 1.0);
}

vec3 finish(vec3 lit, float group, float viewDepth, float fade) {
  if (abs(group - uHiGroup) < 0.5) lit = clamp(lit * 1.3 + 0.07, 0.0, 1.0);
  float d = clamp((viewDepth - uNear) / max(uFar - uNear, 1e-4), 0.0, 1.0);
  return mix(uBg, mix(lit, uBg, d * uDepthFade), 0.35 + 0.65 * fade);
}
`;

export const POINTS_VERTEX = /* glsl */ `
${COMMON}
uniform float uSize[${SLOTS}];     // per-flower sprite diameter, world units
uniform float uKeep[${SLOTS}];     // per-flower fraction of points drawn
uniform float uDots;        // 1 = words mode: points are only small supporting dots

attribute vec3 aNormal;
attribute vec3 aTangent;
attribute vec3 aColor;
attribute vec2 aUv;
attribute vec4 aSoft;
uniform vec3 uRibbonMove;   // how far the ribbon has been drawn off, model space
uniform float uRibbonGone;  // 0..1 share of the ribbon that has crumbled
uniform float uUnwrap;      // 0..1 paper flying off: the loading flight in reverse
attribute float aPart;      // PartId: 0 petal, 1 stem, 2 leaf, 3 centre, 4 sepal, 5 other
attribute vec2 aAO;         // [front, back] ambient occlusion
attribute float aFlower;    // flower slot
attribute float aGroup;     // groupId
attribute float aRank;      // stable 0..1; dropped above the flower's keep fraction
attribute float aState;     // 0 normal, 1 plucked (drawn elsewhere), 2 restored petal (drifts back in)
attribute float aDelay;     // assembly start 0..0.7

varying vec3 vColor;
varying float vFade;

void cull() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vColor = vec3(0.0); vFade = 0.0; }

void main() {
  int fi = int(aFlower + 0.5);
  float keep = uKeep[fi];
  int part = int(aPart + 0.5);
  float dotScale = 1.0;
  if (uDots > 0.5) {                                  // words mode: stem and leaves stay, the rest thins to faint dots
    if (part == 1 || part == 2) dotScale = 0.9;
    else { keep = min(keep, 0.3); dotScale = 0.55; }
  }
  if ((aState > 0.5 && aState < 1.5) || aRank > keep) { cull(); return; }
  vec4 a = assembly(gl_VertexID, aDelay, aState);
  if (part == 5 && aGroup > 0.5) {
    float h = hash24(gl_VertexID, 31);
    if (uRibbonGone > h) { cull(); return; }
    float wave = sin(position.x * 9.0 + position.z * 7.0);
    a.xyz += uRibbonMove * (1.0 + 0.3 * wave);
    a.xyz.z -= uRibbonGone * uRibbonGone * (0.2 + 0.6 * h);
  } else if (part == 5 && uUnwrap > 0.0) {
    float local = 1.0 - clamp(uUnwrap * 1.3 - 0.3 * hash24(gl_VertexID, 32), 0.0, 1.0);
    float k = 1.0 - local;
    float cz = hash24(gl_VertexID, 1) * 2.0 - 1.0;
    float ph = 6.28318530718 * hash24(gl_VertexID, 2);
    float rr = sqrt(max(0.0, 1.0 - cz * cz));
    a = vec4(vec3(rr * cos(ph), rr * sin(ph), cz) * (0.04 + 0.08 * hash24(gl_VertexID, 3)) * uAsmRadius * k * k * k, local);
  }
  vFade = smoothstep(0.0, 1.0, a.w / 0.8);
  if (vFade <= 0.0) { cull(); return; }

  float d1 = sin(aUv.x * 83.0 + aUv.y * 17.0 + aPart * 1.7);
  float d2 = sin(aUv.y * 71.0 - aUv.x * 29.0 + aPart * 0.9);
  vec3 nObj = normalize(aNormal + 0.04 * (d1 * aTangent + d2 * cross(aNormal, aTangent)));

  vec4 mv = modelViewMatrix * vec4(aPart > 4.5 ? position + a.xyz : bend(position + a.xyz, fi), 1.0);
  if (aSoft.w >= 2.0) {  // petal: one push for the whole petal, growing from base to tip
    vec4 c = modelViewMatrix * vec4(bend(aSoft.xyz, fi), 1.0);
    mv.xy += brushOffset(projectionMatrix * c, aPart, aGroup, 2.0) * 1.6 * (aSoft.w - 2.0);
  } else mv.xy += brushOffset(projectionMatrix * mv, aPart, aGroup, 1.0);

  vec3 n = normalize(normalMatrix * nObj);
  vec3 v = normalize(-mv.xyz);
  float ao = aAO.x;
  if (dot(n, v) < 0.0) { n = -n; ao = aAO.y; }       // two-sided
  float depth = -mv.z;
  vColor = finish(litColour(aColor, n, v, ao, aPart, 1.0 + 0.04 * d1 * d2), aGroup, depth, vFade);

  float size = uSize[fi] * dotScale * (0.6 + 0.4 * vFade);
  gl_PointSize = clamp(size * uScale / max(depth, 1e-4), 1.0, 96.0);
  gl_Position = projectionMatrix * mv;
}
`;

/** Soft round splat; the edge and the assembly fade are dithered, so depth stays correct without sorting. */
export const POINTS_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vFade;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float alpha = 1.0 - smoothstep(0.7, 1.0, r);
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (alpha < ign) discard;
  if (vFade < 1.0 && fract(ign + 0.6180339887) > vFade) discard;
  gl_FragColor = vec4(vColor * (1.0 - 0.10 * r * r), 1.0);
}
`;

/** Instanced quads, one per word: along the tangent, facing the normal side (mirrored text is never shown). */
export const WORDS_VERTEX = /* glsl */ `
${COMMON}
uniform float uWordSize;    // text height, world units
uniform vec2  uGrid;        // atlas columns, rows

attribute vec3 iPos;
attribute vec3 iTan;
attribute vec3 iNor;
attribute vec3 iColor;
attribute vec2 iAO;
attribute float iPart;
attribute float iFlower;
attribute float iGroup;
attribute float iWord;
attribute float iSize;
attribute vec4 iFlow;        // step to the next word inward, lane-end kind
uniform float uWords;        // vocabulary size
attribute float iIndex;     // source point index (same drift as that point)
attribute float iDelay;
attribute float iState;

varying vec2 vUv;
varying vec3 vColor;
varying float vFade;

void main() {
  vec4 a = assembly(int(iIndex + 0.5), iDelay, iState);
  vFade = smoothstep(0.0, 1.0, a.w / 0.8);
  vec4 centre = modelViewMatrix * vec4(iPart > 4.5 ? iPos + a.xyz : bend(iPos + a.xyz + iFlow.xyz * fract(uTime * 0.7), int(iFlower + 0.5)), 1.0);
  vec3 n = normalize(normalMatrix * iNor);
  vec3 t = normalize(normalMatrix * iTan);
  vec3 v = normalize(-centre.xyz);
  float ao = iAO.x;
  if (dot(n, v) < 0.0) { n = -n; t = -t; ao = iAO.y; }
  centre.xy += brushOffset(projectionMatrix * centre, iPart, iGroup, 1.0);
  // read along the flow on screen, never upside down
  vec2 way = (modelViewMatrix * vec4(iFlow.xyz, 0.0)).xy;
  if (length(way) > 1e-4) {
    t = vec3(normalize(way), 0.0);
    if (t.x < 0.0) t = -t;
    n = vec3(0.0, 0.0, 1.0);
  }
  vec3 b = normalize(cross(n, t));
  float h = uWordSize * iSize * (0.6 + 0.4 * vFade);
  float f = fract(uTime * 0.7);
  if (iFlow.w == 1.0) h *= 1.0 - f;
  if (iFlow.w == 2.0) h *= f;
  vec3 p = centre.xyz + t * (position.x * h * 4.0) + b * (position.y * h) + n * (h * 0.15);
  float word = iFlow.w == 3.0 ? iWord : mod(iWord - floor(uTime * 0.7), uWords);
  float col = mod(word, uGrid.x);
  float row = floor(word / uGrid.x);
  vUv = vec2((col + position.x + 0.5) / uGrid.x, (row + 0.5 - position.y) / uGrid.y);
  vColor = finish(litColour(iColor, n, v, ao, iPart, 1.0), iGroup, -centre.z, vFade);
  gl_Position = vFade > 0.0 ? projectionMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const WORDS_FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vUv;
varying vec3 vColor;
varying float vFade;
void main() {
  if (texture2D(uAtlas, vUv).a < 0.4) discard;       // alpha test: no sorting needed
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (vFade < 1.0 && ign > vFade) discard;
  gl_FragColor = vec4(vColor, 1.0);
}
`;
