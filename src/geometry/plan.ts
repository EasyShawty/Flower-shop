/**
 * Point-budget planner. Decides every grid size WITHOUT sampling, so estimatePointCount()
 * and generate() agree exactly. If the total would exceed LIMITS.maxPoints, density is lowered.
 */
import { LIMITS, StudioError, type FlowerParams } from '../contracts/types';
import { createRng } from '../utils/rng';
import { TAU } from './math';
import { LEAFLET_ASPECT, leafSpecs, type LeafLayout, type LeafSpec } from './leaf';
import { SEPAL_COUNT, petalCfg, sepalCfg } from './petal';
import { gridFor, createSurface, type SurfaceCfg } from './surface';
import { makeStem } from './stem';
import { planLily } from './lily';
import { planTulip, type TulipPlan } from './tulip';

/** Total points of a default-proportion rose at pointDensity 7; scales with density^2. */
const T_REF = 52_000;
const FRAC = { petals: 0.76, sepals: 0.03, stem: 0.07, leaves: 0.11, centre: 0.03 };

/** Optional per-flower overrides used by the bouquet (a single flower uses none, so it is unchanged). */
export interface PlanOptions {
  /** Share of the point budget for the stem (default 0.07). */
  stemFrac?: number;
  /** Share of the point budget for ALL leaves (default 0.11). */
  leafFrac?: number;
  leaf?: LeafLayout;
  /** Multiplies the stem radius (default 1). */
  stemRadiusScale?: number;
  /** Plant rotation about Z in radians; default is a seeded angle. */
  azimuth?: number;
}

export interface GridPlan {
  cfg: SurfaceCfg;
  ns: number;
  nu: number;
}
export interface LeafPlan {
  spec: LeafSpec;
  rachis: { nt: number; nth: number };
  leaflet: { ns: number; nu: number };
}
export interface Plan {
  density: number;
  reduced: boolean;
  total: number;
  phi0: number;
  petals: GridPlan[];
  sepals: GridPlan[];
  stem: { nt: number; nth: number };
  leaves: LeafPlan[];
  centre: number;
  opts?: PlanOptions;
  /** Set for tulips only; the grids above are then unused. */
  tulip?: TulipPlan;
}

export function planFlower(p: FlowerParams, density: number, opts?: PlanOptions): Plan {
  if (p.kind === 'lily') return planLily(p, density, opts);
  if (p.kind === 'tulip') {
    const tulip = planTulip(p, density, opts);
    return {
      density, reduced: false, total: tulip.total, phi0: 0, petals: [], sepals: [],
      stem: tulip.stem, leaves: [], centre: 0, opts, tulip,
    };
  }
  const T = T_REF * (density / 7) ** 2;
  const rng = createRng(p.seed);
  const phi0 = rng.fork('head').range(0, TAU);
  const stemFrac = opts?.stemFrac ?? FRAC.stem;
  const leafFrac = p.leafCount > 0 ? (opts?.leafFrac ?? FRAC.leaves) : 0;
  const petalFrac = opts ? 1 - FRAC.sepals - FRAC.centre - stemFrac - leafFrac : FRAC.petals + (FRAC.leaves - leafFrac);

  // Petals: share of the budget proportional to area.
  const N = p.petalCount;
  const surfs = [];
  let areaSum = 0;
  for (let k = 0; k < N; k++) {
    const cfg = petalCfg(k, N, p.openness, p.petalCurl, phi0);
    const s = createSurface(cfg, null);
    surfs.push({ cfg, area: s.area });
    areaSum += s.area;
  }
  const petals: GridPlan[] = surfs.map(({ cfg, area }) => {
    const n = Math.max(16, Math.round((T * petalFrac * area) / areaSum));
    return { cfg, ...gridFor(n, area / (cfg.L * cfg.L)) };
  });

  const sepals: GridPlan[] = [];
  for (let j = 0; j < SEPAL_COUNT; j++) {
    const cfg = sepalCfg(j, p.openness, phi0);
    const s = createSurface(cfg, null);
    const n = Math.max(16, Math.round((T * FRAC.sepals) / SEPAL_COUNT));
    sepals.push({ cfg, ...gridFor(n, s.area / (cfg.L * cfg.L)) });
  }

  const rs = opts?.stemRadiusScale ?? 1;
  const stemCurve = makeStem(p.stemHeight, p.stemBend, rs);
  const nStem = Math.max(64, Math.round(T * stemFrac));
  const nth = Math.max(8, Math.round(Math.sqrt((nStem * TAU * 0.045 * rs) / stemCurve.length)));
  const stem = { nt: Math.max(8, Math.round(nStem / nth)), nth };

  const leaves: LeafPlan[] = leafSpecs(p.leafCount, opts?.leaf?.outward ? 0 : phi0 + 1, opts?.leaf).map((spec) => {
    const n = (T * leafFrac) / p.leafCount;
    const nR = Math.max(36, Math.round(0.08 * n));
    const rn = 6;
    const nL = Math.max(16, Math.round((n - nR) / spec.leaflets));
    return {
      spec,
      rachis: { nt: Math.max(6, Math.round(nR / rn)), nth: rn },
      leaflet: gridFor(nL, LEAFLET_ASPECT),
    };
  });

  const centre = Math.max(24, Math.round(T * FRAC.centre));

  let total = centre + stem.nt * stem.nth;
  for (const g of petals) total += g.ns * g.nu;
  for (const g of sepals) total += g.ns * g.nu;
  for (const l of leaves) {
    total += l.rachis.nt * l.rachis.nth + l.leaflet.ns * l.leaflet.nu * l.spec.leaflets;
  }
  return { density, reduced: false, total, phi0, petals, sepals, stem, leaves, centre, opts };
}

/** Plan at the requested density, lowering it until the cloud fits LIMITS.maxPoints. */
export function planFit(p: FlowerParams): Plan {
  let d = p.pointDensity;
  let plan = planFlower(p, d);
  let reduced = false;
  for (let it = 0; it < 30 && plan.total > LIMITS.maxPoints; it++) {
    d *= Math.max(0.5, Math.sqrt(LIMITS.maxPoints / plan.total) * 0.97);
    plan = planFlower(p, d);
    reduced = true;
  }
  if (plan.total > LIMITS.maxPoints) throw new StudioError('INTERNAL', 'Could not fit the flower in LIMITS.maxPoints.');
  plan.reduced = reduced;
  return plan;
}
