/**
 * Parametric surfaces P(s,u): s in 0..1 runs base -> tip, u in -1..1 runs across the width.
 * Used for petals and sepals (createSurface) and for leaflets (any SurfaceFn).
 *
 * Model (head-local coordinates, +Z = flower axis):
 *  - A profile curve in the (radial, z) half-plane. Its direction angle from vertical is
 *      theta(s) = tilt0 + bend*(0.25 s + 0.75 s^2) + reflex*(max(0, s-0.7)/0.3)^2
 *    (the last term is the rim reflex that rolls outer petals outward).
 *  - The profile is swept around the axis: azimuth offset delta = u * span * outline(s).
 *    This is the reference generator's `angle = GOLDEN*k + u*span`, with a rounded outline
 *    envelope on top. `wrap` blends between a true cylindrical wrap (1) and a flat chord (0).
 *  - Cupping offsets the edges toward the concave side by cup * halfWidth * u^2.
 *  - A low-amplitude smooth ruffle (seeded phases) moves points along the convex normal.
 */
import { cross, normalize, sub, dot, clamp, smoothstep, type Vec3, type RGB, PointWriter } from './math';
import type { Rng } from '../utils/rng';

export type SurfaceFn = (s: number, u: number) => Vec3;

export interface SurfaceCfg {
  phi: number;
  L: number;
  r0: number;
  z0: number;
  tilt0: number;
  bend: number;
  reflex: number;
  span: number;
  rMin: number;
  wrap: number;
  twist: number;
  cup: number;
  ruffleAmp: number;
  outline: (s: number) => number;
  /** Optional per-petal detail (all default 0): rim/side ruffle amplitude, width asymmetry, tip skew. */
  edgeRuffle?: number;
  asym?: number;
  tipSkew?: number;
  /** Share of the bend that is linear in s (default 0.25; the rest is quadratic). */
  bendLin?: number;
  /** Where the rim reflex starts (default 0.7). */
  rimStart?: number;
}

export interface Surface {
  P: SurfaceFn;
  /** Approximate surface area (for allocating points). */
  area: number;
}

const TABLE = 48;

export function createSurface(cfg: SurfaceCfg, phases: readonly number[] | null): Surface {
  const { L, r0, z0 } = cfg;
  const kl = cfg.bendLin ?? 0.25;
  const kq = cfg.bendLin === undefined ? 0.75 : 1 - cfg.bendLin;
  const rs = cfg.rimStart ?? 0.7;
  const rw = cfg.rimStart === undefined ? 0.3 : 1 - cfg.rimStart;
  const theta = (s: number): number => {
    const rim = Math.max(0, s - rs) / rw;
    return cfg.tilt0 + cfg.bend * (kl * s + kq * s * s) + cfg.reflex * rim * rim;
  };

  // Profile table: cumulative (r, z) at nodes, integrated with the midpoint rule.
  const R = new Float64Array(TABLE + 1);
  const Z = new Float64Array(TABLE + 1);
  R[0] = r0;
  Z[0] = z0;
  const h = 1 / TABLE;
  for (let i = 0; i < TABLE; i++) {
    const th = theta((i + 0.5) * h);
    R[i + 1] = R[i] + L * Math.sin(th) * h;
    Z[i + 1] = Z[i] + L * Math.cos(th) * h;
  }

  const ph = phases ?? [0, 0, 0, 0, 0];
  const amp = phases ? cfg.ruffleAmp : 0;

  const P: SurfaceFn = (s, u) => {
    const sc = clamp(s, 0, 1);
    const i = Math.min(TABLE - 1, Math.floor(sc * TABLE));
    const local = sc - i * h;
    const thMid = theta(i * h + local / 2);
    const r = R[i] + L * Math.sin(thMid) * local;
    const z = Z[i] + L * Math.cos(thMid) * local;
    const th = theta(sc);
    const cth = Math.cos(th);
    const sth = Math.sin(th);

    // Asymmetry: one side a little wider, tip shifted sideways (u-dependent outline).
    const arg = cfg.tipSkew ? clamp(sc - cfg.tipSkew * u * sc * sc, 0, 1) : sc;
    let e = cfg.outline(arg);
    if (cfg.asym) e *= 1 + cfg.asym * u * sc;
    const rho = Math.max(r, cfg.rMin);
    const delta = u * cfg.span * e;
    let radial = r - cfg.wrap * rho * (1 - Math.cos(delta));
    const lat = rho * (delta + cfg.wrap * (Math.sin(delta) - delta));
    let zz = z;

    // Cupping: edges move toward the concave side (inward / upward).
    const cu = cfg.cup * rho * cfg.span * e * u * u;
    radial -= cu * cth;
    zz += cu * sth;

    // Ruffle along the convex normal.
    if (amp > 0) {
      const w =
        0.5 * Math.sin(ph[0] + 7 * u + 3 * sc) +
        0.35 * Math.sin(ph[1] + 11 * sc - 5 * u) +
        0.15 * Math.sin(ph[2] + 17 * u * sc);
      const a = amp * (0.35 + 0.65 * sc * sc) * w;
      radial += a * cth;
      zz -= a * sth;
    }

    // Wavy rim and sides, growing toward the edge (only when phases are given, i.e. real sampling).
    if (phases && cfg.edgeRuffle) {
      const rim = smoothstep(0.55, 1, sc);
      const side = Math.abs(u) ** 3 * smoothstep(0.2, 0.8, sc);
      const wv =
        rim * (0.7 * Math.sin(ph[3] + 7 * u) + 0.5 * Math.sin(ph[4] + 12 * u + 3 * sc)) +
        side * 0.6 * Math.sin(ph[4] * 1.7 + 10 * sc);
      const a2 = cfg.edgeRuffle * wv;
      radial += a2 * cth;
      zz -= a2 * sth;
    }

    const az = cfg.phi + cfg.twist * sc;
    const ca = Math.cos(az);
    const sa = Math.sin(az);
    return [radial * ca - lat * sa, radial * sa + lat * ca, zz];
  };

  let area = 0;
  for (let i = 0; i < TABLE; i++) {
    const s = (i + 0.5) * h;
    const r = 0.5 * (R[i] + R[i + 1]);
    area += 2 * Math.max(r, cfg.rMin) * cfg.span * cfg.outline(s) * L * h;
  }
  return { P, area };
}

// --------------------------------------------------------------------------- frames

const H = 1e-3;

/**
 * Unit normal and tangent at (s,u) from finite differences.
 *  n = dP/ds x dP/du (optionally flipped), t = dP/ds x n  (= across the width, left->right
 *  when looking at the front face with v pointing up; exactly perpendicular to n).
 * Derivatives are taken at s clamped away from the tip, where the width collapses to 0.
 */
export function frameAt(P: SurfaceFn, s: number, u: number, flip: boolean): { n: Vec3; t: Vec3 } {
  const sd = clamp(s, 0.004, 0.996);
  const a = P(sd + H, u);
  const b = P(sd - H, u);
  const c = P(sd, u + H);
  const d = P(sd, u - H);
  const ds = sub(a, b);
  const du = sub(c, d);
  let n = cross(ds, du);
  if (Math.hypot(n[0], n[1], n[2]) < 1e-12) n = [0, 0, 1];
  n = normalize(n);
  if (flip) n = [-n[0], -n[1], -n[2]];
  let t = cross(ds, n);
  if (Math.hypot(t[0], t[1], t[2]) < 1e-12) t = cross([0, 0, 1], n);
  if (Math.hypot(t[0], t[1], t[2]) < 1e-12) t = cross([1, 0, 0], n);
  return { n, t: normalize(t) };
}

/**
 * One sign per surface (so normals stay smooth): flip when the raw normal at the surface
 * centre points against `refDir(centrePoint)`.
 */
export function orientFlip(P: SurfaceFn, refDir: (p: Vec3) => Vec3): boolean {
  const p = P(0.55, 0);
  const { n } = frameAt(P, 0.55, 0, false);
  return dot(n, refDir(p)) < 0;
}

// --------------------------------------------------------------------------- sampling

export interface SampleOpts {
  ns: number;
  nu: number;
  rng: Rng;
  flip: boolean;
  colour: (s: number, u: number) => RGB;
  /**
   * Optional thickness (world units) as a function of s. When given, each surface is a thin double
   * layer: cells alternate (checkerboard) between a front layer (+n/2) and a back layer (-n/2, normal
   * flipped). Total point count is unchanged (about half per layer).
   */
  thickness?: (s: number) => number;
}

/** Stratified (jittered grid) sampling of a surface into a writer. Writes exactly ns*nu points. */
export function sampleSurface(w: PointWriter, P: SurfaceFn, o: SampleOpts): void {
  const { ns, nu, rng } = o;
  for (let i = 0; i < ns; i++) {
    for (let j = 0; j < nu; j++) {
      const s = clamp((i + rng.next()) / ns, 0, 1);
      const u = clamp(((j + rng.next()) / nu) * 2 - 1, -1, 1);
      const p = P(s, u);
      const f = frameAt(P, s, u, o.flip);
      if (o.thickness) {
        const back = (i + j) % 2 === 1;
        const off = (back ? -0.5 : 0.5) * o.thickness(s);
        const n: Vec3 = back ? [-f.n[0], -f.n[1], -f.n[2]] : f.n;
        w.push([p[0] + f.n[0] * off, p[1] + f.n[1] * off, p[2] + f.n[2] * off], n, f.t, o.colour(s, u), (u + 1) / 2, s);
      } else {
        w.push(p, f.n, f.t, o.colour(s, u), (u + 1) / 2, s);
      }
    }
  }
}

/** Choose a grid (ns along, nu across) holding about n points for a width/length ratio. */
export function gridFor(n: number, aspect: number, min = 4): { ns: number; nu: number } {
  const a = clamp(aspect, 0.1, 10);
  const ns = Math.max(min, Math.round(Math.sqrt(n / a)));
  const nu = Math.max(min, Math.round(n / ns));
  return { ns, nu };
}
