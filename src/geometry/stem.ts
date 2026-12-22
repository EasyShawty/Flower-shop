/**
 * Stem: cubic Bezier from the origin up +Z, bending in the XZ plane (the whole plant is
 * rotated about Z afterwards by a seeded angle). Also the generic tube sampler used by
 * the stem and the leaf rachis.
 */
import type { Rng } from '../utils/rng';
import { GOLDEN, TAU, clamp, cross, lerp, normalize, smoothstep, type RGB, type Vec3, PointWriter } from './math';

export interface StemCurve {
  C(t: number): Vec3;
  /** Unit tangent. */
  T(t: number): Vec3;
  radius(t: number): number;
  length: number;
  end: Vec3;
  endTangent: Vec3;
}

export function makeStem(height: number, bend: number, radiusScale = 1): StemCurve {
  const H = height;
  const p0: Vec3 = [0, 0, 0];
  const p1: Vec3 = [0, 0, H / 3];
  const p2: Vec3 = [bend * 0.12 * H, 0, 0.62 * H];
  const p3: Vec3 = [bend * 0.3 * H, 0, H * (1 - 0.12 * bend)];

  const C = (t: number): Vec3 => {
    const a = (1 - t) ** 3;
    const b = 3 * (1 - t) ** 2 * t;
    const c = 3 * (1 - t) * t * t;
    const d = t ** 3;
    return [
      a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
      a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
      a * p0[2] + b * p1[2] + c * p2[2] + d * p3[2],
    ];
  };
  const T = (t: number): Vec3 => {
    const a = 3 * (1 - t) ** 2;
    const b = 6 * (1 - t) * t;
    const c = 3 * t * t;
    return normalize([
      a * (p1[0] - p0[0]) + b * (p2[0] - p1[0]) + c * (p3[0] - p2[0]),
      a * (p1[1] - p0[1]) + b * (p2[1] - p1[1]) + c * (p3[1] - p2[1]),
      a * (p1[2] - p0[2]) + b * (p2[2] - p1[2]) + c * (p3[2] - p2[2]),
    ]);
  };
  // Thicker at the base, thin neck, then a small swelling (the hip) under the flower head.
  const radius = (t: number): number =>
    (lerp(0.052, 0.04, t) + 0.045 * smoothstep(0.93, 1, t)) * (1 + 0.04 * Math.sin(40 * t)) * radiusScale;

  let length = 0;
  let prev = C(0);
  for (let i = 1; i <= 32; i++) {
    const c = C(i / 32);
    length += Math.hypot(c[0] - prev[0], c[1] - prev[1], c[2] - prev[2]);
    prev = c;
  }
  return { C, T, radius, length, end: C(1), endTangent: T(1) };
}

export interface TubeCurve {
  pos(t: number): Vec3;
  tan(t: number): Vec3;
  radius(t: number): number;
  /** Any vector never parallel to the tangent; fixes the angular origin. */
  ref: Vec3;
}

/**
 * Samples nt rings x nth points on a tube. Normal = radial direction, tangent = around the tube
 * (smooth, perpendicular to the normal). u = angle/2pi, v = t.
 */
export function sampleTube(
  w: PointWriter,
  curve: TubeCurve,
  nt: number,
  nth: number,
  rng: Rng,
  colour: (t: number, a: number) => RGB,
): void {
  for (let i = 0; i < nt; i++) {
    for (let j = 0; j < nth; j++) {
      const t = clamp((i + rng.next()) / nt, 0, 1);
      const a = (j + rng.next()) / nth;
      const th = a * TAU;
      const T = curve.tan(t);
      const N = normalize(cross(curve.ref, T));
      const B = cross(T, N);
      const c = Math.cos(th);
      const s = Math.sin(th);
      const n: Vec3 = [N[0] * c + B[0] * s, N[1] * c + B[1] * s, N[2] * c + B[2] * s];
      const tg: Vec3 = [-N[0] * s + B[0] * c, -N[1] * s + B[1] * c, -N[2] * s + B[2] * c];
      const P = curve.pos(t);
      const r = curve.radius(t);
      w.push([P[0] + n[0] * r, P[1] + n[1] * r, P[2] + n[2] * r], n, tg, colour(t, a), a, t);
    }
  }
}

/**
 * Small conical thorns on the stem. thorn k sits at stem parameter ts[k], angle thetas[k], and gets
 * counts[k] points. They point outward and slightly down. Part/group are whatever the writer has set.
 */
export function sampleThorns(
  w: PointWriter,
  stem: StemCurve,
  ts: readonly number[],
  thetas: readonly number[],
  counts: readonly number[],
  rng: Rng,
  colour: (a: number) => RGB,
): void {
  const R = 0.03;
  const h = 0.075;
  const gamma = 0.55;
  for (let k = 0; k < ts.length; k++) {
    const t = ts[k];
    const T = stem.T(t);
    const N = normalize(cross([0, 1, 0], T));
    const B = cross(T, N);
    const n: Vec3 = [
      N[0] * Math.cos(thetas[k]) + B[0] * Math.sin(thetas[k]),
      N[1] * Math.cos(thetas[k]) + B[1] * Math.sin(thetas[k]),
      N[2] * Math.cos(thetas[k]) + B[2] * Math.sin(thetas[k]),
    ];
    const C = stem.C(t);
    const r0 = stem.radius(t) * 0.9;
    const base: Vec3 = [C[0] + n[0] * r0, C[1] + n[1] * r0, C[2] + n[2] * r0];
    const dir = normalize([
      n[0] * Math.cos(gamma) - T[0] * Math.sin(gamma),
      n[1] * Math.cos(gamma) - T[1] * Math.sin(gamma),
      n[2] * Math.cos(gamma) - T[2] * Math.sin(gamma),
    ]);
    const e1 = normalize(cross(dir, T));
    const e2 = cross(dir, e1);
    const cnt = counts[k];
    for (let i = 0; i < cnt; i++) {
      const x = (i + rng.next()) / cnt;
      const a = 1 - Math.sqrt(Math.max(0, 1 - x * 0.98)); // area-uniform along the cone
      const phi = i * GOLDEN + rng.next() * 0.3;
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      const rad: Vec3 = [e1[0] * cp + e2[0] * sp, e1[1] * cp + e2[1] * sp, e1[2] * cp + e2[2] * sp];
      const rr = R * (1 - a);
      const pos: Vec3 = [
        base[0] + dir[0] * a * h + rad[0] * rr,
        base[1] + dir[1] * a * h + rad[1] * rr,
        base[2] + dir[2] * a * h + rad[2] * rr,
      ];
      const nrm = normalize([rad[0] * h + dir[0] * R, rad[1] * h + dir[1] * R, rad[2] * h + dir[2] * R]);
      const tg: Vec3 = [
        -e1[0] * sp + e2[0] * cp,
        -e1[1] * sp + e2[1] * cp,
        -e1[2] * sp + e2[2] * cp,
      ];
      w.push(pos, nrm, tg, colour(a), (((phi % TAU) + TAU) % TAU) / TAU, a);
    }
  }
}
