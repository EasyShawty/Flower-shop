/**
 * Paper wrap and ribbon bow for bouquets of more than 4 flowers (bouquet frame, tie at the origin).
 *
 * The paper is fitted AROUND the finished flower points: for every direction about +Z its profile is
 * the concave hull of the farthest flower point at each height, plus a margin, so nothing can poke
 * through. It flares up from a narrow neck at the tie (and a short skirt below it); stems leave
 * through the open bottom and blooms rise above the rim.
 */
import { PartId, type PointCloud } from '../contracts/types';
import { createRng } from '../utils/rng';
import { PointWriter, TAU, clamp, lerp, mixRgb, scaleRgb, smoothstep, type RGB, type Vec3 } from './math';
import { gridFor, orientFlip, sampleSurface, type SurfaceFn } from './surface';

export const WRAP_DEFAULTS = { wrapColor: '#d8bc94', ribbonColor: '#9b2f4d' } as const;
/** Share of the bouquet's point budget given to the wrap and bow. */
export const WRAP_SHARE = 0.16;

const NA = 48;
const NZ = 40;
const MARGIN = 0.07;
const FRONT = -Math.PI / 2;

export interface WrapInput {
  clouds: readonly PointCloud[];
  /** Height of the rim (before its wave) and of the skirt's lower edge, relative to the tie. */
  top: number;
  bottom: number;
  /** Overall bow scale. */
  size: number;
  points: number;
  paper: RGB;
  ribbon: RGB;
  seed: number;
}

/** Paper radius as a function of (azimuth, height), never inside any flower point. */
function fitRadius(clouds: readonly PointCloud[], bottom: number, top: number): (a: number, z: number) => number {
  const dz = (top - bottom) / NZ;
  const env = Array.from({ length: NA }, () => new Array<number>(NZ).fill(0.05));
  for (const c of clouds) {
    for (let i = 0; i < c.count; i++) {
      const x = c.positions[i * 3];
      const y = c.positions[i * 3 + 1];
      const j = Math.floor((c.positions[i * 3 + 2] - bottom) / dz);
      if (j < 0 || j >= NZ) continue;
      const a = Math.floor(((Math.atan2(y, x) / TAU + 1) % 1) * NA) % NA;
      env[a][j] = Math.max(env[a][j], Math.hypot(x, y));
    }
  }
  const tie = clamp(Math.round(-bottom / dz), 1, NZ - 1);
  const profiles = env.map((col) => {
    // node j sits between bins j-1 and j
    const v = Array.from({ length: NZ + 1 }, (_, j) => Math.max(col[Math.max(0, j - 1)], col[Math.min(NZ - 1, j)]));
    // never narrower farther from the tie
    for (let j = tie + 1; j <= NZ; j++) v[j] = Math.max(v[j], v[j - 1]);
    for (let j = tie - 1; j >= 0; j--) v[j] = Math.max(v[j], v[j + 1]);
    // concave hull above the tie: straight, paper-like sides
    const hull = [tie];
    for (let j = tie + 1; j <= NZ; j++) {
      while (hull.length > 1) {
        const p = hull[hull.length - 2];
        const q = hull[hull.length - 1];
        if ((v[q] - v[p]) * (j - p) > (v[j] - v[p]) * (q - p)) break;
        hull.pop();
      }
      hull.push(j);
    }
    for (let h = 1; h < hull.length; h++)
      for (let j = hull[h - 1] + 1; j < hull[h]; j++) v[j] = lerp(v[hull[h - 1]], v[hull[h]], (j - hull[h - 1]) / (hull[h] - hull[h - 1]));
    return v;
  });
  // round it off: widen to the neighbours' maximum, then average (the result is still outside everything)
  const around = (src: number[][], f: (v: number[]) => number): number[][] =>
    src.map((col, a) => col.map((_, j) => f([-3, -2, -1, 0, 1, 2, 3].map((d) => src[(a + d + NA) % NA][j]))));
  const r = around(around(profiles, (v) => Math.max(...v)), (v) => v.reduce((s, x) => s + x, 0) / v.length);

  return (a, z) => {
    const fa = ((a / TAU + 2) % 1) * NA - 0.5;
    const a0 = Math.floor(fa);
    const ta = fa - a0;
    const fz = clamp((z - bottom) / dz, 0, NZ);
    const j = Math.min(NZ - 1, Math.floor(fz));
    const at = (k: number): number => {
      const col = r[(k + NA) % NA];
      return lerp(col[j], col[j + 1], fz - j);
    };
    return lerp(at(a0), at(a0 + 1), ta) + MARGIN;
  };
}

export function buildWrap(o: WrapInput): PointCloud {
  const rimMax = o.top * 1.3;
  const radius = fitRadius(o.clouds, o.bottom, rimMax);
  const pleat = (a: number): number => 0.045 * (1 - Math.abs(Math.sin(7 * a)));
  const paperR = (a: number, z: number): number => radius(a, z) + pleat(a) * smoothstep(0, 0.6 * o.top, Math.abs(z));
  // higher at the back, lower at the front, with soft folded corners
  const rim = (a: number): number => o.top * (1 - 0.18 * Math.cos(a - FRONT) + 0.1 * Math.abs(Math.sin(2.5 * a)));
  const around = (r: number, a: number, z: number): Vec3 => [r * Math.cos(a), r * Math.sin(a), z];

  const s0 = o.size;
  const knotZ = 0;
  const onPaper = (dx: number, z: number, lift: number): Vec3 => {
    const a = FRONT + dx / Math.max(paperR(FRONT, z), 0.2);
    return around(paperR(a, z) + lift, a, z);
  };

  const paper: SurfaceFn = (s, u) => {
    const a = u * Math.PI;
    const z = lerp(o.bottom, rim(a), s);
    return around(paperR(a, z) + 0.08 * smoothstep(0.75, 1, s), a, z);
  };
  const band: SurfaceFn = (s, u) => {
    const a = s * TAU;
    const z = knotZ + u * 0.07 * s0;
    return around(paperR(a, z) + 0.025, a, z);
  };
  const loop = (side: number): SurfaceFn => (s, u) => {
    const out = Math.sin(Math.PI * s);
    const z = knotZ + s0 * (0.16 * Math.sin(TAU * s) * side * side + 0.1 * out + u * (0.035 + 0.075 * out));
    return onPaper(side * s0 * 0.52 * out, z, 0.05 + 0.1 * s0 * out);
  };
  const tail = (side: number): SurfaceFn => (s, u) => {
    const z = knotZ - s0 * s * (side > 0 ? 0.62 : 0.5);
    const notch = s > 0.9 ? 0.05 * s0 * (1 - Math.abs(u)) * ((s - 0.9) / 0.1) : 0;
    return onPaper(side * s0 * (0.06 + 0.26 * s) + u * s0 * (0.05 + 0.025 * s), z + notch, 0.06 + 0.02 * Math.sin(5 * s));
  };
  const knot: SurfaceFn = (s, u) => onPaper(u * 0.09 * s0, knotZ + (s - 0.5) * 0.18 * s0, 0.07 + 0.07 * s0 * Math.sin(Math.PI * s) * (1 - u * u));

  // surface, share of the points, grid aspect (across / along), colour
  const paperCol = (s: number, u: number): RGB => {
    const fold = Math.abs(Math.sin(7 * u * Math.PI));
    const edge = smoothstep(0.955, 0.985, s);
    return mixRgb(scaleRgb(o.paper, 0.82 + 0.16 * fold + 0.08 * s), [1, 0.97, 0.92], 0.55 * edge);
  };
  const ribbonCol = (s: number, u: number): RGB => scaleRgb(o.ribbon, 0.85 + 0.25 * Math.sin(Math.PI * clamp(s, 0, 1)) * (1 - 0.5 * u * u));
  const parts: Array<[SurfaceFn, number, number, (s: number, u: number) => RGB]> = [
    [paper, 0.82, 3, paperCol],
    [band, 0.06, 0.05, ribbonCol],
    [loop(1), 0.035, 0.2, ribbonCol],
    [loop(-1), 0.035, 0.2, ribbonCol],
    [tail(1), 0.02, 0.18, ribbonCol],
    [tail(-1), 0.02, 0.18, ribbonCol],
    [knot, 0.01, 1, ribbonCol],
  ];

  // exactly o.points points: the paper takes whatever the grid rounding of the ribbon leaves over
  const ribbonGrids = parts.slice(1).map(([, share, aspect]) => gridFor(Math.round(o.points * share), aspect));
  const left = o.points - ribbonGrids.reduce((sum, g) => sum + g.ns * g.nu, 0);
  const w = new PointWriter(o.points);
  w.part = PartId.Other;
  const rng = createRng(o.seed).fork('wrap');
  parts.slice(1).forEach(([P, , , colour], k) => {
    w.group = k + 1;
    sampleSurface(w, P, { ...ribbonGrids[k], rng, flip: orientFlip(P, (p) => [p[0], p[1], 0]), colour });
  });

  w.group = 0;
  const flip = orientFlip(paper, (p) => [p[0], p[1], 0]);
  const g = gridFor(left, 3);
  const full = Math.min(g.ns, Math.floor(left / g.nu));
  sampleSurface(w, paper, { ns: full, nu: g.nu, rng, flip, colour: paperCol, thickness: () => 0.012 });
  const rest = left - full * g.nu;
  if (rest > 0) sampleSurface(w, paper, { ns: 1, nu: rest, rng, flip, colour: paperCol });
  return w.finish();
}
