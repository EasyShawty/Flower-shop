/**
 * Tube-against-surface clearance test (used to keep lily stamens and pistil out of the petals).
 * Surfaces are triangulated once and binned in a uniform hash grid.
 */
import { cross, dot, sub, type Vec3 } from './math';
import type { SurfaceFn } from './surface';

const CELL = 0.08;
const NS = 32;
const NU = 16;

type Tri = [Vec3, Vec3, Vec3];
/** A triangle with its bounding sphere, for a cheap rejection before the exact distance. */
interface Binned {
  t: Tri;
  c: Vec3;
  r: number;
}

/** Distance from p to triangle abc (closest-point by Voronoi region). */
function triDistance(p: Vec3, [a, b, c]: Tri): number {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const at = (v: number, w: number): number =>
    Math.hypot(ap[0] - ab[0] * v - ac[0] * w, ap[1] - ab[1] * v - ac[1] * w, ap[2] - ab[2] * v - ac[2] * w);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return at(0, 0);
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return at(1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(d1 / (d1 - d3), 0);
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return at(0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(0, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + d5 - d6);
    return at(1 - w, w);
  }
  const den = 1 / (va + vb + vc);
  return at(vb * den, vc * den);
}

export function surfaceIndex(surfaces: readonly SurfaceFn[]) {
  const cells = new Map<number, Binned[]>();
  const key = (x: number, y: number, z: number): number => ((x + 128) * 256 + (y + 128)) * 256 + (z + 128);
  const cell = (v: number): number => Math.floor(v / CELL);
  const add = (t: Tri): void => {
    if (Math.hypot(...cross(sub(t[1], t[0]), sub(t[2], t[0]))) < 1e-12) return;
    const c: Vec3 = [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3];
    const b: Binned = { t, c, r: Math.max(...t.map((v) => Math.hypot(v[0] - c[0], v[1] - c[1], v[2] - c[2]))) };
    const lo = [0, 1, 2].map((k) => cell(Math.min(t[0][k], t[1][k], t[2][k]) - CELL / 2));
    const hi = [0, 1, 2].map((k) => cell(Math.max(t[0][k], t[1][k], t[2][k]) + CELL / 2));
    for (let x = lo[0]; x <= hi[0]; x++)
      for (let y = lo[1]; y <= hi[1]; y++)
        for (let z = lo[2]; z <= hi[2]; z++) {
          const k = key(x, y, z);
          const list = cells.get(k);
          if (list) list.push(b);
          else cells.set(k, [b]);
        }
  };
  for (const P of surfaces) {
    const g = Array.from({ length: NS + 1 }, (_, i) => Array.from({ length: NU + 1 }, (_, j) => P(i / NS, (j / NU) * 2 - 1)));
    for (let i = 0; i < NS; i++)
      for (let j = 0; j < NU; j++) {
        add([g[i][j], g[i + 1][j], g[i + 1][j + 1]]);
        add([g[i][j], g[i + 1][j + 1], g[i][j + 1]]);
      }
  }
  /** True when no surface is closer to p than r (r must be <= CELL / 2). */
  const clearAt = (p: Vec3, r: number): boolean =>
    !cells.get(key(cell(p[0]), cell(p[1]), cell(p[2])))?.some((b) => {
      const x = p[0] - b.c[0];
      const y = p[1] - b.c[1];
      const z = p[2] - b.c[2];
      const reach = b.r + r;
      return x * x + y * y + z * z < reach * reach && triDistance(p, b.t) < r;
    });
  /** True when the whole tube stays outside every surface; t below `from` is ignored. */
  const tubeClear = (pos: (t: number) => Vec3, radius: (t: number) => number, gap: number, from = 0): boolean => {
    const a = pos(from);
    const m = pos((from + 1) / 2);
    const z = pos(1);
    const len = Math.hypot(m[0] - a[0], m[1] - a[1], m[2] - a[2]) + Math.hypot(z[0] - m[0], z[1] - m[1], z[2] - m[2]);
    const steps = Math.max(12, Math.ceil(len / 0.01));
    for (let i = 0; i <= steps; i++) {
      const t = from + ((1 - from) * i) / steps;
      if (!clearAt(pos(t), radius(t) + gap)) return false;
    }
    return true;
  };
  return { clearAt, tubeClear };
}
