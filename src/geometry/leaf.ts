/**
 * Compound rose leaf: a curved rachis (tube) with 3 or 5 serrated leaflets (pair(s) + terminal).
 * Each leaflet and each rachis is its own group.
 */
import type { Rng } from '../utils/rng';
import {
  PointWriter,
  clamp,
  cross,
  dot,
  lerp,
  madd,
  normalize,
  scaleRgb,
  type RGB,
  type Vec3,
} from './math';
import { orientFlip, sampleSurface, type SurfaceFn } from './surface';
import { sampleTube, type StemCurve } from './stem';

export interface LeafSpec {
  /** Position on the stem (Bezier parameter). */
  t: number;
  psi: number;
  scale: number;
  leaflets: 3 | 5;
}

export interface LeafLayout {
  /** Range of stem parameter t the leaves are spread over (default 0.28..0.78). */
  range?: [number, number];
  /** Multiplies every leaf size (default 1). */
  scale?: number;
  /** Leaves alternate left/right of local +X (the flower's outward direction) instead of spiralling. */
  outward?: boolean;
}

export function leafSpecs(count: number, psi0: number, layout: LeafLayout = {}): LeafSpec[] {
  const [t0, t1] = layout.range ?? [0.28, 0.78];
  const k = layout.scale ?? 1;
  const out: LeafSpec[] = [];
  for (let i = 0; i < count; i++) {
    const f = (i + 0.5) / count;
    out.push({
      t: lerp(t0, t1, f),
      psi: layout.outward
        ? psi0 + (i % 2 ? 1 : -1) * (0.5 + 0.25 * Math.floor(i / 2))
        : psi0 + i * 2.4, // ~137 deg: alternate sides, never stacked
      scale: lerp(1, 0.75, f) * k,
      leaflets: f <= 0.5 ? 5 : 3,
    });
  }
  return out;
}

export function leafletSize(spec: LeafSpec, terminal: boolean): { L: number; W: number } {
  const k = spec.scale * (terminal ? 1.15 : 1);
  return { L: 0.3 * k, W: 0.125 * k };
}

/** Width/length ratio of a leaflet's sampled area (used by the planner). */
export const LEAFLET_ASPECT = (2 * 0.125 * 0.58) / 0.3;

const outlineLeaflet = (s: number): number => {
  const base = Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(s, 0.8))), 0.75);
  const saw = (s * 10) % 1; // forward-pointing teeth
  return base * (1 - 0.11 * saw);
};
const smoothAbs = (x: number): number => Math.sqrt(x * x + 1e-4) - 1e-2;

export function buildLeaf(
  w: PointWriter,
  spec: LeafSpec,
  stem: StemCurve,
  plan: { rachis: { nt: number; nth: number }; leaflet: { ns: number; nu: number } },
  leafColour: RGB,
  rng: Rng,
  firstGroup: number,
): number {
  let group = firstGroup;
  const A = stem.C(spec.t);
  const out: Vec3 = [Math.cos(spec.psi), Math.sin(spec.psi), 0];
  const up: Vec3 = [0, 0, 1];
  const side = normalize(cross(up, out));
  const LR = (spec.leaflets === 5 ? 0.5 : 0.38) * spec.scale;
  const E = 0.62;
  const droop = 0.45;
  const O0 = madd(A, out, stem.radius(spec.t) * 0.8);
  const dir: Vec3 = [
    Math.cos(E) * out[0] + Math.sin(E) * up[0],
    Math.cos(E) * out[1] + Math.sin(E) * up[1],
    Math.cos(E) * out[2] + Math.sin(E) * up[2],
  ];
  const R = (tau: number): Vec3 => [
    O0[0] + tau * LR * dir[0],
    O0[1] + tau * LR * dir[1],
    O0[2] + tau * LR * dir[2] - tau * tau * LR * droop,
  ];
  const RT = (tau: number): Vec3 =>
    normalize([LR * dir[0], LR * dir[1], LR * dir[2] - 2 * tau * LR * droop]);

  const jit = clamp(rng.gauss() * 0.05, -0.1, 0.1);
  const leafBase = scaleRgb(leafColour, 1 + jit);

  // Rachis (petiole) tube.
  w.part = 2; // PartId.Leaf
  w.group = group++;
  sampleTube(
    w,
    { pos: R, tan: RT, radius: (t) => lerp(0.011, 0.006, t) * spec.scale, ref: side },
    plan.rachis.nt,
    plan.rachis.nth,
    rng,
    (t) => scaleRgb(leafBase, 0.85 + 0.2 * t),
  );

  const taus = spec.leaflets === 5 ? [0.42, 0.72] : [0.62];
  const alpha = 0.95;
  const leaflet = (tau: number, sideSign: number, terminal: boolean): void => {
    const O = R(tau);
    const T = RT(tau);
    const f = terminal
      ? T
      : normalize([
          T[0] * Math.cos(alpha) + side[0] * Math.sin(alpha) * sideSign,
          T[1] * Math.cos(alpha) + side[1] * Math.sin(alpha) * sideSign,
          T[2] * Math.cos(alpha) + side[2] * Math.sin(alpha) * sideSign,
        ]);
    const n0 = normalize(madd(up, f, -dot(f, up)));
    const l = cross(n0, f);
    const { L, W } = leafletSize(spec, terminal);
    const P: SurfaceFn = (s, u) => {
      const sc = clamp(s, 0, 1);
      const lat = u * W * outlineLeaflet(sc);
      const lift = 0.25 * smoothAbs(lat) - 0.35 * sc * sc * L;
      return [
        O[0] + f[0] * sc * L + l[0] * lat + n0[0] * lift,
        O[1] + f[1] * sc * L + l[1] * lat + n0[1] * lift,
        O[2] + f[2] * sc * L + l[2] * lat + n0[2] * lift,
      ];
    };
    const flip = orientFlip(P, () => n0); // show the upper face
    const lj = clamp(rng.gauss() * 0.04, -0.08, 0.08);
    w.part = 2;
    w.group = group++;
    sampleSurface(w, P, {
      ...plan.leaflet,
      rng,
      flip,
      colour: (s, u) => {
        const base = scaleRgb(leafBase, (0.74 + 0.32 * s) * (1 + lj));
        // Darker albedo lines: midrib + lateral veins running toward the tip.
        const mid = Math.exp(-((u / 0.06) ** 2));
        let lat = 0;
        for (let j = 0; j < 6; j++) {
          const sj = 0.1 + 0.13 * j;
          if (s <= sj) continue;
          const d = Math.abs(Math.abs(u) - (s - sj) * 1.1);
          lat = Math.max(lat, Math.exp(-((d / 0.04) ** 2)) * (1 - 0.6 * (s - sj)));
        }
        return scaleRgb(base, 1 - 0.3 * mid - 0.17 * lat);
      },
    });
  };

  for (const tau of taus) {
    leaflet(tau, 1, false);
    leaflet(tau, -1, false);
  }
  leaflet(1, 1, true);
  return group;
}

