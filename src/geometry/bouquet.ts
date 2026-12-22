/**
 * Bouquet (v1.3 layout): N flowers on a dome above a tie point.
 *
 *  - The tie point is the origin of the bouquet frame (everything is lifted so the lowest cut end is z=0).
 *  - Flower i's head centre sits at tie + R_i * d_i, where d_i is a direction on a spherical cap
 *    (Fermat spiral about +Z, half-angle thetaMax set by `spread`: 0 steep ... 1 flat).
 *    The dome centre is the tie, so a head's outward normal (= d_i) points away from the dome centre.
 *  - Stems are STRAIGHT lines through the tie, from a cut end Lb below it up to the head
 *    (stemBend is forced to 0 for bouquet flowers).
 *  - Spacing is exact, not hoped for: each head's radius is computed from its own petal surfaces
 *    (95th percentile of 3D distance from the head centre, like tools/measure_bouquet.ts), and the
 *    dome radius R is the smallest one for which every pair has  dist >= K * (r_i + r_j).
 *    `spread` and `heightVariation` change the shape but can never break that rule.
 *  - Large bouquets scale heads down (up to 22% at 25 flowers) and use long stems.
 *  - Leaves only on the upper stem, fewer, ~75% size, pointing outward; stems are slimmer (x0.6) and get
 *    a smaller point share; the freed budget goes to the petals.
 */
import { LIMITS, StudioError, type BouquetParams, type FlowerParams, type PointCloud } from '../contracts/types';
import { createRng } from '../utils/rng';
import { mergePointClouds, transformPointCloud } from '../utils/pointcloud';
import { GOLDEN, TAU, clamp, cross, lerp, parseHex, smoothstep, type RGB, type Vec3 } from './math';
import { petalCfg } from './petal';
import { planFlower, type Plan, type PlanOptions } from './plan';
import { generateRose } from './rose';
import { generateLily, lilyHeadInfo } from './lily';
import { createSurface } from './surface';

// --------------------------------------------------------------------------- colour jitter

function rgbToHsl([r, g, b]: RGB): RGB {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h /= 6;
  return [h, s, l];
}

function hslToRgb([h, s, l]: RGB): RGB {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number): number => {
    const x = ((t % 1) + 1) % 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}

const toHex = (c: RGB): string =>
  '#' +
  c
    .map((v) =>
      Math.round(clamp(v, 0, 1) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');

function jitterHex(hex: string, dh: number, dl: number, ds: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const [h, s, l] = rgbToHsl(rgb);
  return toHex(hslToRgb([(h + dh + 1) % 1, clamp(s + ds, 0, 1), clamp(l + dl, 0.08, 0.92)]));
}

/** Per-flower params before layout: template + forked seed + hue/lightness jitter. */
function baseFlowers(b: BouquetParams): FlowerParams[] {
  const root = createRng(b.seed);
  const out: FlowerParams[] = [];
  for (let i = 0; i < b.count; i++) {
    const r = root.fork(`flower-${i}`);
    const cr = r.fork('colour');
    const cv = b.colorVariation;
    const dh = (cr.next() * 2 - 1) * 0.08 * cv;
    const dl0 = cr.next() * 2 - 1;
    const dl = dl0 * (dl0 > 0 ? 0.05 : 0.14) * cv; // deepen freely, lighten only a little
    const ds = (cr.next() * 2 - 1) * 0.1 * cv;
    const f: FlowerParams = { ...b.template, seed: r.fork('seed').int(0, 0x7fffffff) };
    f.colorPrimary = jitterHex(b.template.colorPrimary, dh, dl, ds);
    if (b.template.colorSecondary) f.colorSecondary = jitterHex(b.template.colorSecondary, dh, dl, ds);
    out.push(f);
  }
  return out;
}

// --------------------------------------------------------------------------- head radius (no sampling)

/** Mean of a flower's Centre points in head-local coordinates (rose.ts buildCentre: z = 0.3 + 0.06*(1-x^2)). */
const CENTRE_Z = 0.33;
/** Slack on top of the analytic radius (ruffle, thickness) so the measured ratio stays >= 0.8. */
const RADIUS_SLACK = 1.03;
/** Required centre distance as a multiple of (r_i + r_j). */
const SPACING_K = 1.08;

/**
 * 95th percentile of the 3D distance of petal points from the head centre, for size 1.
 * Uses the same petal surfaces and the same (s,u) distribution as the real sampling, but no rng.
 */
export function headRadiusUnit(p: FlowerParams): number {
  const phi0 = createRng(p.seed).fork('head').range(0, TAU);
  const N = p.petalCount;
  const G = 16;
  const samples: Array<[number, number]> = [];
  let wSum = 0;
  const surfs = [];
  for (let k = 0; k < N; k++) {
    const s = createSurface(petalCfg(k, N, p.openness, p.petalCurl, phi0), null);
    surfs.push(s);
    wSum += s.area;
  }
  for (let k = 0; k < N; k++) {
    const { P, area } = surfs[k];
    const w = area / wSum / (G * G);
    for (let i = 0; i < G; i++) {
      for (let j = 0; j < G; j++) {
        const q = P((i + 0.5) / G, ((j + 0.5) / G) * 2 - 1);
        samples.push([Math.hypot(q[0], q[1], q[2] - CENTRE_Z), w]);
      }
    }
  }
  samples.sort((a, b) => a[0] - b[0]);
  let acc = 0;
  for (const [d, w] of samples) {
    acc += w;
    if (acc >= 0.95) return d * RADIUS_SLACK;
  }
  return samples[samples.length - 1][0] * RADIUS_SLACK;
}

/** Head radius (size 1) and head-local z of the head centre, for either flower kind. */
export function headInfo(p: FlowerParams): { radiusUnit: number; centreZ: number } {
  return p.kind === 'lily' ? lilyHeadInfo(p) : { radiusUnit: headRadiusUnit(p), centreZ: CENTRE_Z };
}

export function generateFlower(p: FlowerParams, plan: Plan): PointCloud {
  return p.kind === 'lily' ? generateLily(p, plan) : generateRose(p, plan);
}

// --------------------------------------------------------------------------- layout

export interface FlowerPose {
  /** Stem/head axis (unit), pointing away from the dome centre. */
  d: Vec3;
  /** Local +X maps here (outward, lies in the vertical plane through d). */
  x: Vec3;
  /** Cut end of the stem in the bouquet frame (tie at the origin). */
  base: Vec3;
}

export interface BouquetLayout {
  flowers: FlowerParams[];
  poses: FlowerPose[];
  opts: PlanOptions;
  /** Per-flower head radius and distance of the head centre from the tie. */
  headR: number[];
  headDist: number[];
  domeRadius: number;
}

export function layoutBouquet(b: BouquetParams): BouquetLayout {
  const n = b.count;
  const base = baseFlowers(b);
  const root = createRng(b.seed);
  const beta0 = root.fork('layout').range(0, TAU);
  const headScale = 1 - 0.22 * smoothstep(8, 25, n);
  const thetaMax = lerp(0.65, 1.2, b.spread);
  const hv = b.heightVariation;
  const nLeaves = n > 10 ? Math.min(3, b.template.leafCount) : b.template.leafCount;

  const sizes: number[] = [];
  const infos: Array<{ radiusUnit: number; centreZ: number }> = [];
  const radii: number[] = [];
  const dirs: Vec3[] = [];
  const fs: number[] = [];
  const betas: number[] = [];
  const thetas: number[] = [];
  for (let i = 0; i < n; i++) {
    const lr = root.fork(`flower-${i}`).fork('layout');
    const size = b.template.size * headScale * (1 + 0.08 * (lr.next() - 0.5));
    sizes.push(size);
    const info = headInfo(base[i]);
    infos.push(info);
    radii.push(size * info.radiusUnit);
    const ring = n > 1 ? Math.sqrt((i + 0.5) / n) : 0;
    const theta = thetaMax * ring;
    const beta = beta0 + i * GOLDEN + 0.2 * (lr.next() - 0.5);
    thetas.push(theta);
    betas.push(beta);
    // heightVariation staggers heads along the dome (centre pushed out, plus jitter)
    fs.push(1 + hv * (0.12 * (1 - ring) + 0.06 * (lr.next() * 2 - 1)));
    dirs.push([Math.sin(theta) * Math.cos(beta), Math.sin(theta) * Math.sin(beta), Math.cos(theta)]);
  }

  // Smallest dome radius for which every pair keeps dist >= K (r_i + r_j). Distances scale linearly with R.
  let R = b.template.stemHeight * b.template.size; // never lower than a single rose
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = fs[i] * dirs[i][0] - fs[j] * dirs[j][0];
      const dy = fs[i] * dirs[i][1] - fs[j] * dirs[j][1];
      const dz = fs[i] * dirs[i][2] - fs[j] * dirs[j][2];
      const unit = Math.hypot(dx, dy, dz);
      R = Math.max(R, (SPACING_K * (radii[i] + radii[j])) / Math.max(unit, 1e-6));
    }
  }

  const opts: PlanOptions = {
    stemFrac: 0.04,
    leafFrac: Math.min(0.11, 0.032 * nLeaves),
    leaf: { range: [0.62, 0.95], scale: 0.75, outward: true },
    stemRadiusScale: 0.6,
    azimuth: 0,
  };

  const flowers: FlowerParams[] = [];
  const poses: FlowerPose[] = [];
  const headDist: number[] = [];
  for (let i = 0; i < n; i++) {
    const Rh = R * fs[i];
    headDist.push(Rh);
    const Lb = 0.15 * Rh + 0.2; // cut end below the tie
    const stemLen = Lb + Rh - infos[i].centreZ * sizes[i]; // base -> stem top (head centre is CENTRE_Z*size above it)
    flowers.push({
      ...base[i],
      size: sizes[i],
      stemHeight: stemLen / sizes[i],
      stemBend: 0,
      leafCount: nLeaves,
    });
    const d = dirs[i];
    const ca = Math.cos(thetas[i]);
    const sa = Math.sin(thetas[i]);
    const x: Vec3 = [ca * Math.cos(betas[i]), ca * Math.sin(betas[i]), -sa];
    poses.push({ d, x, base: [-d[0] * Lb, -d[1] * Lb, -d[2] * Lb] });
  }
  return { flowers, poses, opts, headR: radii, headDist, domeRadius: R };
}

// --------------------------------------------------------------------------- planning

export interface BouquetPlan {
  flowers: FlowerParams[];
  plans: Plan[];
  poses: FlowerPose[];
  layout: BouquetLayout;
  /** Effective per-flower density after fitting LIMITS.maxPoints. */
  density: number;
  reduced: boolean;
  total: number;
}

/** Plans every flower (no sampling) and lowers the shared density until the sum fits maxPoints. */
export function planBouquet(b: BouquetParams): BouquetPlan {
  const layout = layoutBouquet(b);
  const planAll = (d: number): Plan[] => layout.flowers.map((f) => planFlower(f, d, layout.opts));
  const sum = (ps: Plan[]): number => ps.reduce((s, p) => s + p.total, 0);
  let d = b.template.pointDensity;
  let plans = planAll(d);
  let total = sum(plans);
  let reduced = false;
  for (let it = 0; it < 30 && total > LIMITS.maxPoints; it++) {
    d *= Math.max(0.5, Math.sqrt(LIMITS.maxPoints / total) * 0.97);
    plans = planAll(d);
    total = sum(plans);
    reduced = true;
  }
  if (total > LIMITS.maxPoints) throw new StudioError('INTERNAL', 'Could not fit the bouquet in LIMITS.maxPoints.');
  return { flowers: layout.flowers, plans, poses: layout.poses, layout, density: d, reduced, total };
}

// --------------------------------------------------------------------------- assembly

export function generateBouquet(b: BouquetParams, bp: BouquetPlan = planBouquet(b)): PointCloud {
  const clouds: PointCloud[] = [];
  for (let i = 0; i < b.count; i++) {
    const flower = generateFlower(bp.flowers[i], bp.plans[i]);
    const { d, x, base } = bp.poses[i];
    const y = cross(d, x);
    // local (x,y,z) -> world (x, y, d), column-major
    const mat = [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, d[0], d[1], d[2], 0, base[0], base[1], base[2], 1];
    clouds.push(transformPointCloud(flower, mat));
  }

  // Lift so the lowest point (a cut stem end) sits on z=0. Positions are our own copies.
  let minZ = Infinity;
  for (const cl of clouds) for (let k = 2; k < cl.count * 3; k += 3) minZ = Math.min(minZ, cl.positions[k]);
  for (const cl of clouds) for (let k = 2; k < cl.count * 3; k += 3) cl.positions[k] -= minZ;

  return mergePointClouds(clouds); // flowerIds are carried and offset per flower by mergePointClouds
}
