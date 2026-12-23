/**
 * Paper wrap and ribbon bow for bouquets of more than 4 flowers (bouquet frame, tie at the origin).
 *
 * The paper is fitted AROUND the finished flower points, so nothing pokes through: a tall cone that
 * is narrow at the tie, three overlapping sheets with pointed folded edges, a flared skirt below the
 * tie, and a flat bow with long tails facing the front.
 */
import { PartId, type PointCloud } from '../contracts/types';
import { createRng } from '../utils/rng';
import { PointWriter, TAU, clamp, lerp, mixRgb, scaleRgb, smoothstep, type RGB, type Vec3 } from './math';
import { gridFor, orientFlip, sampleSurface, type SurfaceFn } from './surface';

export const WRAP_DEFAULTS = { wrapColor: '#d8bc94', ribbonColor: '#9b2f4d' } as const;
/** Share of the bouquet's point budget given to the wrap and bow. */
export const WRAP_SHARE = 0.42;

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
  const radius = fitRadius(o.clouds, o.bottom, o.top * 1.5);
  const pleat = (a: number): number => 0.035 * (1 - Math.abs(Math.sin(7 * a)));
  const paperR = (a: number, z: number): number => radius(a, z) + pleat(a) * smoothstep(0, 0.6 * o.top, Math.abs(z));
  const around = (r: number, a: number, z: number): Vec3 => [r * Math.cos(a), r * Math.sin(a), z];
  /** 0 in the valleys, 1 at the tips of `m` pointed corners. */
  const points = (a: number, m: number, phase: number): number => {
    const t = (((a / TAU) * m + phase) % 1 + 1) % 1;
    return (1 - Math.abs(2 * t - 1)) ** 1.5;
  };

  const paperCol = (shade: number) => (s: number, u: number): RGB => {
    const fold = Math.abs(Math.sin(7 * u * Math.PI));
    const edge = smoothstep(0.94, 0.975, s);
    return mixRgb(scaleRgb(o.paper, shade * (0.82 + 0.14 * fold + 0.1 * s)), [1, 0.97, 0.92], 0.6 * edge);
  };

  /** One sheet from height z0 up to its pointed rim; `lift` stacks the sheets outward. */
  const sheet = (z0: number, height: number, lift: number, m: number, phase: number): SurfaceFn => (s, u) => {
    const a = u * Math.PI;
    const rim = o.top * (height * (1 - 0.07 * Math.cos(a - FRONT)) + 0.16 * points(a, m, phase));
    // more samples where the cone is wide, so the density stays even
    const z = lerp(z0, rim, z0 === 0 ? s ** 0.65 : s);
    return around(paperR(a, z) + lift + 0.14 * smoothstep(0.7, 1, s), a, z);
  };
  const skirt: SurfaceFn = (s, u) => {
    const a = u * Math.PI;
    const hem = o.bottom * (0.82 + 0.18 * points(a, 9, 0));
    const z = hem * s;
    const flare = 0.75 * s0 * s ** 1.2;
    return around(paperR(a, z) + 0.02 + flare * (0.85 + 0.15 * Math.cos(14 * a)), a, z);
  };

  const s0 = o.size;
  // the bow is flat and faces the front, so long loops do not curl round the narrow neck
  const front = (x: number, z: number, lift: number): Vec3 => {
    const skirtOut = z < 0 ? 0.75 * s0 * clamp(z / o.bottom, 0, 1.2) ** 1.2 : 0;
    return [x, -(paperR(FRONT, z) + skirtOut + lift), z];
  };
  const band: SurfaceFn = (s, u) => {
    const a = s * TAU;
    const z = u * 0.11 * s0;
    return around(paperR(a, z) + 0.05, a, z);
  };
  const loop = (side: number): SurfaceFn => (s, u) => {
    const out = Math.sin(Math.PI * s);
    const z = s0 * (0.24 * Math.sin(TAU * s) + 0.12 * out + u * (0.05 + 0.13 * out));
    return front(side * s0 * 0.85 * out, z, 0.1 + 0.14 * s0 * out);
  };
  const tail = (side: number): SurfaceFn => (s, u) => {
    const z = -s0 * s * (side > 0 ? 0.8 : 0.7);
    const notch = s > 0.85 ? 0.14 * s0 * (1 - Math.abs(u)) * ((s - 0.85) / 0.15) : 0;
    return front(side * s0 * (0.08 + 0.42 * s) + u * s0 * (0.09 + 0.05 * s), z + notch, 0.12 + 0.03 * Math.sin(5 * s));
  };
  const knot: SurfaceFn = (s, u) => front(u * 0.15 * s0, (s - 0.5) * 0.28 * s0, 0.14 + 0.12 * s0 * Math.sin(Math.PI * s) * (1 - u * u));

  const ribbonCol = (s: number, u: number): RGB => scaleRgb(o.ribbon, 0.85 + 0.3 * Math.sin(Math.PI * clamp(s, 0, 1)) * (1 - 0.5 * u * u));
  // surface, share of the points, grid aspect (across / along), colour
  type Part = [SurfaceFn, number, number, (s: number, u: number) => RGB];
  const ribbons: Part[] = [
    [band, 0.035, 0.05, ribbonCol],
    [loop(1), 0.065, 0.2, ribbonCol],
    [loop(-1), 0.065, 0.2, ribbonCol],
    [tail(1), 0.04, 0.18, ribbonCol],
    [tail(-1), 0.04, 0.18, ribbonCol],
    [knot, 0.02, 1, ribbonCol],
  ];
  const sheets: Part[] = [
    [sheet(0.45 * o.top, 1.04, 0, 5, 0.1), 0.17, 6, paperCol(0.86)],
    [sheet(0.3 * o.top, 0.94, 0.06, 6, 0.55), 0.16, 5, paperCol(1.08)],
    [skirt, 0.11, 6, paperCol(0.95)],
  ];
  const body = sheet(0, 0.85, 0.12, 4, 0.3);

  // exactly o.points points: the body takes whatever the grid rounding leaves over
  const others = [...ribbons, ...sheets];
  const grids = others.map(([, share, aspect]) => gridFor(Math.round(o.points * share), aspect));
  const left = o.points - grids.reduce((sum, g) => sum + g.ns * g.nu, 0);
  const w = new PointWriter(o.points);
  w.part = PartId.Other;
  const rng = createRng(o.seed).fork('wrap');
  const outward = (p: Vec3): Vec3 => [p[0], p[1], 0];
  others.forEach(([P, , , colour], k) => {
    // all paper is group 0; each ribbon piece has its own group
    w.group = k < ribbons.length ? k + 1 : 0;
    sampleSurface(w, P, { ...grids[k], rng, flip: orientFlip(P, outward), colour });
  });

  w.group = 0;
  const flip = orientFlip(body, outward);
  const colour = paperCol(1);
  const g = gridFor(left, 3);
  const full = Math.min(g.ns, Math.floor(left / g.nu));
  sampleSurface(w, body, { ns: full, nu: g.nu, rng, flip, colour });
  const rest = left - full * g.nu;
  if (rest > 0) sampleSurface(w, body, { ns: 1, nu: rest, rng, flip, colour });
  return w.finish();
}
