/**
 * Tulip (basic): a cup of 6 petals (3 outer, 3 inner), one small centre, a stem and long blade leaves.
 * Deterministic. Part ids match the lily: each petal is its own group, so it can be plucked.
 */
import { PartId, type FlowerParams, type PointCloud } from '../contracts/types';
import { createRng } from '../utils/rng';
import { mergePointClouds, transformPointCloud } from '../utils/pointcloud';
import { PointWriter, TAU, clamp, cross, lerp, madd, normalize, parseHex, mixRgb, scaleRgb, smoothstep, type RGB, type Vec3 } from './math';
import { leafPalette, petalPalette, stemPalette } from './palette';
import type { Plan, PlanOptions } from './plan';
import { gridFor, orientFlip, sampleSurface, type SurfaceFn } from './surface';
import { makeStem, sampleTube } from './stem';

export const TULIP_PETALS = 6;
const T_REF = 52_000;
const FRAC = { petals: 0.68, centre: 0.02, stem: 0.08, leaves: 0.22 };

/** Grid sizes without sampling, so estimatePointCount() and generate() agree. */
export function planTulip(p: FlowerParams, density: number, opts?: PlanOptions) {
  const T = T_REF * (density / 7) ** 2;
  const stemFrac = opts?.stemFrac ?? FRAC.stem;
  const leafFrac = p.leafCount > 0 ? (opts?.leafFrac ?? FRAC.leaves) : 0;
  const petal = gridFor(Math.round((T * (1 - FRAC.centre - stemFrac - leafFrac)) / TULIP_PETALS), 0.6);
  const nth = 10;
  const stem = { nt: Math.max(8, Math.round((T * stemFrac) / nth)), nth };
  const leaf = p.leafCount > 0 ? gridFor(Math.max(24, Math.round((T * leafFrac) / p.leafCount)), 0.25) : { ns: 0, nu: 0 };
  const centre = { nt: Math.max(8, Math.round((T * FRAC.centre) / 8)), nth: 8 };
  const total =
    TULIP_PETALS * petal.ns * petal.nu + stem.nt * stem.nth + p.leafCount * leaf.ns * leaf.nu + centre.nt * centre.nth;
  return { total, petal, stem, leaf, centre };
}
export type TulipPlan = ReturnType<typeof planTulip>;

/** Head-local z of the middle of the cup, and the 95th percentile petal distance from it (size 1). */
export function tulipHeadInfo(p: FlowerParams): { radiusUnit: number; centreZ: number } {
  const centreZ = 0.38;
  const d: number[] = [];
  for (let k = 0; k < TULIP_PETALS; k++) {
    const P = petalSurface(k, p, 0);
    for (let i = 0; i < 16; i++) {
      for (let j = 0; j < 16; j++) {
        const q = P((i + 0.5) / 16, ((j + 0.5) / 16) * 2 - 1);
        d.push(Math.hypot(q[0], q[1], q[2] - centreZ));
      }
    }
  }
  d.sort((a, b) => a - b);
  return { radiusUnit: d[Math.floor(0.95 * d.length)]! * 1.03, centreZ };
}

/** Head-local petal: +Z is the flower axis. k < 3 outer, k >= 3 inner. */
function petalSurface(k: number, p: FlowerParams, phi0: number): SurfaceFn {
  const inner = k >= 3;
  const phi = phi0 + (k % 3) * (TAU / 3) + (inner ? Math.PI / 3 : 0);
  const H = inner ? 0.74 : 0.72;
  const R = inner ? 0.27 : 0.3;
  const o = clamp(p.openness, 0, 1);
  return (s, u) => {
    const sc = clamp(s, 0, 1);
    const width = Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(sc, 0.8))), 0.45);
    const belly = Math.sin((Math.PI / 2) * Math.min(1, sc * 1.7));
    // closed tulips pull their tips in; open ones flare
    const r = 0.03 + R * belly - R * 0.6 * (1 - o) * sc ** 3 + 0.35 * o * o * sc ** 2;
    const theta = phi + u * 0.95 * width;
    const curl = 0.02 * p.petalCurl * u * u * sc; // edges lift a little
    return [(r + curl) * Math.cos(theta), (r + curl) * Math.sin(theta), H * sc * (1 - 0.18 * o * sc)];
  };
}

export function generateTulip(p: FlowerParams, full: Plan): PointCloud {
  const plan = full.tulip!;
  const opts = full.opts;
  const rs = opts?.stemRadiusScale ?? 1;
  const rng = createRng(p.seed);
  const phi0 = rng.fork('head').range(0, TAU);
  const stem = makeStem(p.stemHeight, p.stemBend, 0.7 * rs);
  const base = parseHex(p.colorPrimary) as RGB;
  const tip = p.colorSecondary ? (parseHex(p.colorSecondary) as RGB) : base;
  const tone = petalPalette(base);

  const pw = new PointWriter(TULIP_PETALS * plan.petal.ns * plan.petal.nu);
  pw.part = PartId.Petal;
  for (let k = 0; k < TULIP_PETALS; k++) {
    const P = petalSurface(k, p, phi0);
    pw.group = k;
    sampleSurface(pw, P, {
      ...plan.petal,
      rng: rng.fork(`petal-${k}`),
      flip: orientFlip(P, (pt) => [pt[0], pt[1], 0.2]),
      colour: (s, u) => {
        const c = tone(smoothstep(0, 1, s), k >= 3 ? 0.92 : 1, 0);
        const mixed = mixRgb(c, tip, 0.5 * smoothstep(0.6, 1, s));
        return scaleRgb(mixed, 1 - 0.1 * Math.exp(-((u / 0.08) ** 2)));
      },
      thickness: (s) => lerp(0.016, 0.008, s),
    });
  }

  const cw = new PointWriter(plan.centre.nt * plan.centre.nth);
  cw.part = PartId.Centre;
  cw.group = 0;
  const centreCol = parseHex(p.colorCentre) as RGB;
  sampleTube(
    cw,
    { pos: (t) => [0, 0, 0.4 * t], tan: () => [0, 0, 1], radius: (t) => 0.02 + 0.025 * smoothstep(0.7, 1, t), ref: [0, 1, 0] },
    plan.centre.nt,
    plan.centre.nth,
    rng.fork('centre'),
    (t) => scaleRgb(centreCol, 0.85 + 0.2 * t),
  );

  const e1 = normalize(cross([0, 1, 0], stem.endTangent));
  const e2 = cross(stem.endTangent, e1);
  const T = stem.endTangent;
  const E = stem.end;
  const headM = [e1[0], e1[1], e1[2], 0, e2[0], e2[1], e2[2], 0, T[0], T[1], T[2], 0, E[0], E[1], E[2], 1];
  const head = transformPointCloud(mergePointClouds([pw.finish(), cw.finish()]), headM);

  const leafCol = parseHex(p.colorLeaf) as RGB;
  const sw = new PointWriter(plan.stem.nt * plan.stem.nth);
  sw.part = PartId.Stem;
  sw.group = 0;
  const shade = stemPalette(leafCol);
  const srng = rng.fork('stem');
  sampleTube(sw, { pos: stem.C, tan: stem.T, radius: stem.radius, ref: [0, 1, 0] }, plan.stem.nt, plan.stem.nth, srng, (t, a) =>
    shade(t, a, (srng.next() - 0.5) * 0.06),
  );
  const clouds: PointCloud[] = [head, sw.finish()];

  if (p.leafCount > 0) {
    const lw = new PointWriter(p.leafCount * plan.leaf.ns * plan.leaf.nu);
    lw.part = PartId.Leaf;
    for (let i = 0; i < p.leafCount; i++) {
      // bouquet: leaves sit on the upper stem, shorter, and point away from the middle (+X)
      const outward = opts?.leaf?.outward === true;
      const t = (outward ? 0.55 : 0.04) + (0.3 * i) / p.leafCount;
      const psi = outward ? (i - (p.leafCount - 1) / 2) * 0.7 : phi0 + i * 2.4;
      const out: Vec3 = [Math.cos(psi), Math.sin(psi), 0];
      const side = normalize(cross([0, 0, 1], out));
      const O = madd(stem.C(t), out, stem.radius(t) * 0.8);
      const L = p.stemHeight * (outward ? 0.3 : 0.8 - 0.08 * i);
      const P: SurfaceFn = (s, u) => {
        const sc = clamp(s, 0, 1);
        const lat = u * 0.14 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(sc, 0.7))), 0.8);
        const q = madd(madd(O, out, 0.55 * sc * sc + 0.08 * sc), side, lat);
        return [q[0], q[1], q[2] + L * (sc - 0.2 * sc ** 3) + 0.35 * Math.abs(lat)];
      };
      lw.group = i;
      const leaf = leafPalette(leafCol, i, 0.3);
      sampleSurface(lw, P, {
        ...plan.leaf,
        rng: rng.fork(`leaf-${i}`),
        flip: orientFlip(P, () => [0, 0, 1]),
        colour: (s, u) => leaf(s, Math.exp(-((u / 0.06) ** 2)), 0.4 * Math.pow(Math.abs(Math.sin(u * 9)), 12), 0),
      });
    }
    clouds.push(lw.finish());
  }

  const all = mergePointClouds(clouds);
  all.flowerIds = new Uint16Array(all.count);
  const az = opts?.azimuth ?? rng.fork('plant').range(0, TAU);
  const c = Math.cos(az) * p.size;
  const s = Math.sin(az) * p.size;
  return transformPointCloud(all, [c, s, 0, 0, -s, c, 0, 0, 0, 0, p.size, 0, 0, 0, 0, 1]);
}
