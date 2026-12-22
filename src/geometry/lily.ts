/**
 * Lily (milestone G2): 6 tepals (3 outer, 3 inner, recurved tips), one pistil, 6 stamens with anthers,
 * spots from `colorSecondary`, a slim stem and lance-shaped leaves that alternate up the stem.
 *
 * It reuses the rose plumbing: the same Plan shape (so the bouquet can plan and measure it), the same
 * stem curve, the same tube/surface samplers. Everything is deterministic (seeded forks, no Math.random).
 * Head-local frame: +Z is the flower axis, the tepals start near z=0.
 *
 * Part ids: tepals = Petal (each tepal its own group, so one can be plucked), pistil and stamens = Centre,
 * leaves = Leaf, stem = Stem.
 */
import { PartId, type FlowerParams, type PointCloud } from '../contracts/types';
import { createRng, type Rng } from '../utils/rng';
import { mergePointClouds, transformPointCloud } from '../utils/pointcloud';
import {
  PointWriter,
  TAU,
  clamp,
  cross,
  lerp,
  madd,
  mixRgb,
  normalize,
  parseHex,
  scaleRgb,
  smoothstep,
  type RGB,
  type Vec3,
} from './math';
import { leafSpecs, type LeafSpec } from './leaf';
import { leafPalette, petalPalette, stemPalette } from './palette';
import { createSurface, gridFor, orientFlip, sampleSurface, type SurfaceCfg, type SurfaceFn } from './surface';
import { makeStem, sampleTube } from './stem';
import { surfaceIndex } from './collide';
import type { GridPlan, LeafPlan, Plan, PlanOptions } from './plan';

export const LILY_TEPALS = 6;

/** Total points of a default-proportion lily at pointDensity 7 (about the same as a rose); scales with density^2. */
const T_REF = 52_000;
const FRAC = { tepals: 0.64, centre: 0.07, stem: 0.07, leaves: 0.22 };
/** Default stem thickness (a lily stem is slimmer than a rose stem). */
const STEM_RADIUS = 0.6;

// --------------------------------------------------------------------------- tepals

const tepalOutline =
  (inner: boolean) =>
  (s: number): number =>
    Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(s, 0.72))), inner ? 0.72 : 0.9);

/** k = 0..2 outer tepals, 3..5 inner tepals (rotated by 60 degrees, a little wider, wavier edges). */
export function tepalCfg(k: number, o: number, curl: number, phi0: number): SurfaceCfg {
  const inner = k >= 3;
  const j = inner ? k - 3 : k;
  const c = Math.min(curl, 2) / 2; // 0..1
  const vr = createRng((Math.round(phi0 * 1e6) + k * 6151) >>> 0).fork('tepal');
  const g = (): number => clamp(vr.gauss(), -2, 2);
  const gPhi = g();
  const gL = g();
  const gTilt = g();
  const gAsym = g();
  const gSkew = g();
  return {
    phi: phi0 + j * (TAU / 3) + (inner ? Math.PI / 3 : 0) + 0.05 * gPhi,
    L: (inner ? 1.0 : 1.08) * (1 + 0.04 * gL),
    r0: 0.03,
    z0: 0,
    // bud (o=0): tepals rise, bulge and CONVERGE to a point (negative bend); open: trumpet that curls over
    tilt0: lerp(0.3, 0.55, o) + 0.04 * gTilt,
    bend: lerp(-0.62, 1.5, o),
    bendLin: 0.7, // the curl is spread over the whole tepal, not squeezed into the tip
    rimStart: 0.55,
    reflex: (0.1 + 0.75 * o) * (0.4 + 0.8 * c) * (inner ? 0.85 : 1), // recurved tips
    // the bud is wrapped around the axis and each tepal is wider, so the six tepals close with no gaps
    span: (inner ? 0.74 : 0.6) * (1 + 0.75 * (1 - o) * (1 - o)),
    rMin: lerp(0.2, 0.12, o),
    wrap: 0.95 * Math.pow(1 - o, 0.8),
    twist: (inner ? -0.12 : 0.12) * (1 + 1.5 * (1 - o)),
    cup: 0.1 + 0.12 * c,
    ruffleAmp: 0.005,
    outline: tepalOutline(inner),
    edgeRuffle: (inner ? 0.03 : 0.012) * (0.4 + 0.6 * o),
    asym: clamp(0.08 * gAsym, -0.15, 0.15),
    tipSkew: 0.08 * gSkew,
  };
}

/** Colour (s,u) -> RGB for one tepal: green throat, pale body, soft midrib, spots from the secondary colour. */
function makeTepalColour(base: RGB, sec: RGB | undefined, inner: boolean, o: number, r: Rng): (s: number, u: number) => RGB {
  const spotCol = sec ? scaleRgb(sec, 0.72) : scaleRgb(base, 0.55);
  const tipCol = sec ? mixRgb(base, sec, 0.35) : base;
  const jitter = 1 + clamp(r.gauss() * 0.03, -0.06, 0.06);
  const vr = r.fork('spots');
  const nSpots = vr.int(26, 42);
  const spots: Array<{ s: number; u: number; rs: number; ru: number }> = [];
  for (let i = 0; i < nSpots; i++) {
    const s = vr.range(0.12, 0.72);
    // spots cluster near the midrib and thin out toward the edges
    const u = (vr.next() * 2 - 1) * (0.25 + 0.55 * (1 - s));
    const sz = vr.range(0.015, 0.04);
    spots.push({ s, u, rs: sz * 1.6, ru: sz * 2.6 });
  }
  const midPhase = vr.range(0, TAU);
  const toneAt = petalPalette(base);
  const spotFade = smoothstep(0.1, 0.55, o); // a bud is plain; spots appear as it opens
  return (s, u) => {
    // body
    let c: RGB = toneAt(smoothstep(0, 1, s), jitter * (inner ? 0.9 : 1), 0); // inner deeper
    // green-yellow throat at the base
    c = mixRgb(c, [0.66, 0.82, 0.24], (1 - smoothstep(0, 0.28, s)) * 0.6);
    // faint colour toward the tip and rim (from the secondary colour)
    const edge = smoothstep(0.82, 1, Math.max(s, Math.abs(u)));
    c = mixRgb(c, tipCol, 0.35 * smoothstep(0.6, 1, s) + 0.12 * edge);
    // soft midrib: slightly lighter on outer tepals, a darker groove on inner ones
    const mid = Math.exp(-((u / 0.07) ** 2)) * (1 - 0.4 * s) * (0.8 + 0.2 * Math.sin(midPhase + 6 * s));
    c = inner ? scaleRgb(c, 1 - 0.08 * mid) : mixRgb(c, [0.82, 0.9, 0.45], 0.2 * mid);
    // parallel veins, very faint
    const vein = Math.pow(Math.abs(Math.sin(u * 7.5 + 1.1 * Math.sin(3 * s))), 14);
    c = scaleRgb(c, 1 - 0.035 * vein * smoothstep(0.05, 0.3, s));
    // spots
    if (s > 0.1 && s < 0.78) {
      let a = 0;
      for (const sp of spots) {
        const ds = (s - sp.s) / sp.rs;
        const du = (u - sp.u) / sp.ru;
        const d2 = ds * ds + du * du;
        if (d2 < 4) a = Math.max(a, Math.exp(-d2 * 1.4));
      }
      if (a > 0) c = mixRgb(c, spotCol, Math.min(0.9, a) * spotFade);
    }
    return c;
  };
}

// --------------------------------------------------------------------------- centre (pistil + stamens)

interface CentreCounts {
  pistil: { nt: number; nth: number };
  filament: { nt: number; nth: number };
  anther: { nt: number; nth: number };
  total: number;
}

/** Exact point counts of the centre for a budget `n` (used by both the planner and the generator). */
export function centreCounts(n: number): CentreCounts {
  const nth = 6;
  const pistilNt = Math.max(6, Math.round((0.2 * n) / nth));
  const per = Math.max(24, Math.floor((n - pistilNt * nth) / 6));
  const fil = { nt: Math.max(4, Math.round((0.4 * per) / nth)), nth };
  const antNth = 8;
  const ant = { nt: Math.max(3, Math.floor((per - fil.nt * fil.nth) / antNth)), nth: antNth };
  const pistil = { nt: pistilNt, nth };
  const total = pistil.nt * pistil.nth + 6 * (fil.nt * fil.nth + ant.nt * ant.nth);
  return { pistil, filament: fil, anther: ant, total };
}

const fdTangent = (pos: (t: number) => Vec3): ((t: number) => Vec3) => (t) => {
  const h = 1e-3;
  const a = pos(Math.min(1, t + h));
  const b = pos(Math.max(0, t - h));
  const d: Vec3 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  return Math.hypot(d[0], d[1], d[2]) < 1e-9 ? [0, 0, 1] : normalize(d);
};

export interface CentreTube {
  group: number;
  pos: (t: number) => Vec3;
  radius: (t: number) => number;
}

/** The exact tepal surfaces that are drawn (same phases as the sampling). Head-local. */
export function lilyTepalSurfaces(p: FlowerParams, cfgs?: SurfaceCfg[]) {
  const root = createRng(p.seed);
  const phi0 = root.fork('head').range(0, TAU);
  const trng = root.fork('tepals');
  return Array.from({ length: LILY_TEPALS }, (_, k) => {
    const r = trng.fork(`tepal-${k}`);
    const phases = [r.range(0, TAU), r.range(0, TAU), r.range(0, TAU), r.range(0, TAU), r.range(0, TAU)];
    return createSurface(cfgs?.[k] ?? tepalCfg(k, p.openness, p.petalCurl, phi0), phases);
  });
}

/** Shape of the pistil (index 0) or of stamen k (index k+1): multipliers on the natural pose. */
export interface CentreFit {
  spread: number;
  length: number;
  /** Extra azimuth, radians. */
  turn: number;
  /** Distance of the filament base from the axis (default: inside the tepal attachment). */
  root?: number;
}
const NATURAL: CentreFit = { spread: 1, length: 1, turn: 0 };
/** The layout measures the centre with this wider root, so bouquet spacing stays exactly as before. */
const LAYOUT_ROOT = 0.035;

/**
 * Centre lines and radii of the pistil and stamens, head-local. Entry 0 is the pistil,
 * then filament k at 1 + 2k and its anther at 2 + 2k (the same numbers as the groupIds).
 */
export function lilyCentreTubes(p: FlowerParams, rng: Rng, fit: readonly CentreFit[] = []): CentreTube[] {
  const o = clamp(p.openness, 0, 1);
  const az = rng.fork('layout').range(0, TAU);
  const Lp = lerp(0.4, 0.85, o); // shorter in the bud so nothing pokes through the tepals
  const tubes: CentreTube[] = [];

  // Pistil: slim curved tube with a three-lobed (here: thickened) stigma on top.
  const pf = fit[0] ?? NATURAL;
  const lean = (0.04 + 0.14 * o) * pf.spread;
  const pa = az + pf.turn;
  const pl = Lp * pf.length;
  tubes.push({
    group: 0,
    pos: (t) => [lean * Math.cos(pa) * t * t, lean * Math.sin(pa) * t * t, pl * t - 0.04 * pf.length * t * t],
    radius: (t) => 0.014 + 0.022 * smoothstep(0.9, 1, t) - 0.003 * t,
  });

  // Stamens: a curving filament with a swinging anther (a small bulging tube) at the end.
  const Rf = lerp(0.015, 0.5, o);
  const F = 1.05 * Lp;
  for (let k = 0; k < 6; k++) {
    const sr = rng.fork(`stamen-${k}`);
    const f = fit[k + 1] ?? NATURAL;
    const a = az + Math.PI / 6 + (k * TAU) / 6 + sr.range(-0.08, 0.08) + f.turn;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const fl = F * (1 + sr.range(-0.05, 0.05)) * f.length;
    const filPos = (t: number): Vec3 => {
      const rad = (f.root ?? 0.012) + Rf * f.spread * Math.pow(t, 1.1);
      return [rad * ca, rad * sa, 0.03 + fl * (t - 0.45 * t * t)]; // arches outward, the tip bends down a little
    };
    tubes.push({ group: 1 + 2 * k, pos: filPos, radius: (t) => lerp(0.008, 0.005, t) });
    // Anther: lies across the filament tip (versatile anther), tilted a little.
    const end = filPos(1);
    const tEnd = fdTangent(filPos)(1);
    const swing: Vec3 = [-sa, ca, 0];
    // in the bud the anthers lie along the filament; they swing across it as the flower opens
    const w = smoothstep(0.2, 0.8, o);
    const tw = lerp(1, 0.3, w);
    const sw = 0.95 * w;
    const axis = normalize([tEnd[0] * tw + swing[0] * sw, tEnd[1] * tw + swing[1] * sw, tEnd[2] * tw + swing[2] * sw]);
    const half = lerp(0.065, 0.12, o); // small anthers while the bud is closed
    tubes.push({
      group: 2 + 2 * k,
      pos: (t) => madd(end, axis, (t * 2 - 1) * half),
      radius: (t) => lerp(0.026, 0.043, o) * Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.55) + 0.004,
    });
  }
  return tubes;
}

// Candidate poses, the closest to the natural one first. Shortening costs more than closing in.
const CANDIDATES: readonly CentreFit[] = [1, 0.85, 0.7, 0.55, 0.4, 0.25, 0.1, 0]
  .flatMap((spread) =>
    [1, 0.88, 0.76, 0.64, 0.5].flatMap((length) =>
      [0, 0.2, -0.2, 0.4, -0.4].map((turn) => ({ spread, length, turn })),
    ),
  )
  .sort((a, b) => cost(a) - cost(b));

function cost(f: CentreFit): number {
  return 1 - f.spread + 2 * (1 - f.length) + 0.6 * Math.abs(f.turn);
}

const fitCache = new Map<string, CentreFit[]>();

/** Pose of the pistil and each stamen such that none passes through a tepal (touching is allowed). */
export function fitCentre(p: FlowerParams): CentreFit[] {
  const key = `${p.seed}|${p.openness}|${p.petalCurl}`;
  const hit = fitCache.get(key);
  if (hit) return hit;
  const index = surfaceIndex(lilyTepalSurfaces(p).map((s) => s.P));
  const rng = createRng(p.seed).fork('centre');
  const fits: CentreFit[] = [];
  for (let part = 0; part <= 6; part++) {
    const found = CANDIDATES.find((c) => {
      fits[part] = c;
      return lilyCentreTubes(p, rng, fits)
        .filter((t) => Math.ceil(t.group / 2) === part)
        .every((t) => index.tubeClear(t.pos, t.radius, 0.004));
    });
    fits[part] = found ?? CANDIDATES[CANDIDATES.length - 1];
  }
  if (fitCache.size >= 64) fitCache.clear();
  fitCache.set(key, fits);
  return fits;
}

function buildCentre(p: FlowerParams, n: number, rng: Rng, fit?: readonly CentreFit[]): PointCloud {
  const cnt = centreCounts(n);
  const w = new PointWriter(cnt.total);
  w.part = PartId.Centre;
  const anther = parseHex(p.colorCentre) as RGB;
  const rust = mixRgb(scaleRgb(anther, 0.8), [0.55, 0.26, 0.1], 0.55);

  for (const tube of lilyCentreTubes(p, rng, fit)) {
    const k = Math.floor((tube.group - 1) / 2);
    const kind = tube.group === 0 ? 'pistil' : tube.group % 2 ? 'fil' : 'ant';
    const g = kind === 'pistil' ? cnt.pistil : kind === 'fil' ? cnt.filament : cnt.anther;
    const tan = fdTangent(tube.pos);
    w.group = tube.group;
    sampleTube(
      w,
      { pos: tube.pos, tan, radius: tube.radius, ref: kind === 'pistil' ? [0, 1, 0.2] : [0, 0, 1] },
      g.nt,
      g.nth,
      kind === 'pistil' ? rng.fork('pistil') : rng.fork(`stamen-${k}`).fork(kind),
      (t, ang) =>
        kind === 'pistil'
          ? t > 0.92
            ? mixRgb([0.85, 0.9, 0.5], [0.95, 0.85, 0.4], (t - 0.92) / 0.08)
            : mixRgb([0.9, 0.95, 0.78], [0.8, 0.9, 0.6], t)
          : kind === 'fil'
            ? mixRgb([0.93, 0.95, 0.82], [0.85, 0.92, 0.7], t)
            : scaleRgb(mixRgb(rust, anther, 0.25 + 0.2 * Math.sin(ang * TAU)), 0.9 + 0.2 * t),
    );
  }
  return w.finish();
}

/**
 * Mean of the Centre points in head-local coordinates (deterministic; used by the bouquet layout).
 * Uses the natural pose, so the layout does not depend on how the stamens were fitted.
 */
export function lilyCentreMean(p: FlowerParams): Vec3 {
  const cloud = buildCentre(p, 600, createRng(p.seed).fork('centre'), Array<CentreFit>(7).fill({ ...NATURAL, root: LAYOUT_ROOT }));
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < cloud.count; i++) {
    x += cloud.positions[i * 3];
    y += cloud.positions[i * 3 + 1];
    z += cloud.positions[i * 3 + 2];
  }
  return [x / cloud.count, y / cloud.count, z / cloud.count];
}

// --------------------------------------------------------------------------- leaves

const leafOutline = (s: number): number => Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(s, 0.65))), 0.85);

function lilyLeafSize(spec: LeafSpec): { L: number; W: number } {
  return { L: 0.95 * spec.scale, W: 0.11 * spec.scale };
}

const LEAF_ASPECT = (2 * 0.11 * 0.55) / 0.95;

function buildLilyLeaf(
  w: PointWriter,
  spec: LeafSpec,
  stemC: (t: number) => Vec3,
  stemRadius: (t: number) => number,
  plan: { leaflet: { ns: number; nu: number } },
  leafColour: RGB,
  rng: Rng,
  group: number,
): number {
  const A = stemC(spec.t);
  const out: Vec3 = [Math.cos(spec.psi), Math.sin(spec.psi), 0];
  const up: Vec3 = [0, 0, 1];
  const side = normalize(cross(up, out));
  const O = madd(A, out, stemRadius(spec.t) * 0.7);
  // Variety: every leaf gets its own length, width, elevation, droop and sideways curve. Lower leaves
  // (small t) are longer, flatter and droop more; upper leaves are shorter and more upright.
  const vr = rng.fork('shape');
  const g = (): number => clamp(vr.gauss(), -2, 2);
  const hFrac = clamp((spec.t - 0.1) / 0.8, 0, 1);
  const lenF = 1 + 0.16 * g();
  const widF = 1 + 0.18 * g();
  const E = lerp(0.3, 0.8, hFrac) + 0.12 * g();
  const droop = lerp(0.85, 0.3, hFrac) * (1 + 0.25 * g());
  const sideBend = 0.16 * g();
  const dir: Vec3 = [Math.cos(E) * out[0], Math.cos(E) * out[1], Math.sin(E)];
  const dims = lilyLeafSize(spec);
  const L = dims.L * lenF;
  const W = dims.W * widF;
  const P: SurfaceFn = (s, u) => {
    const sc = clamp(s, 0, 1);
    const lat = u * W * leafOutline(sc) + sideBend * sc * sc * L; // the blade also curves sideways
    const lift = 0.3 * Math.abs(u * W * leafOutline(sc)) - droop * sc * sc * L * 0.5; // V-fold, tip droops
    return [
      O[0] + dir[0] * sc * L + side[0] * lat,
      O[1] + dir[1] * sc * L + side[1] * lat,
      O[2] + dir[2] * sc * L + side[2] * lat + lift,
    ];
  };
  const flip = orientFlip(P, () => up); // show the upper face
  const jit = clamp(rng.gauss() * 0.04, -0.08, 0.08);
  w.part = PartId.Leaf;
  w.group = group;
  const shade = leafPalette(scaleRgb(leafColour, 1 + jit), group, clamp((spec.t - 0.15) / 0.65, 0, 1));
  sampleSurface(w, P, {
    ...plan.leaflet,
    rng,
    flip,
    colour: (s, u) => {
      const mid = Math.exp(-((u / 0.06) ** 2));
      const par = Math.pow(Math.abs(Math.sin(u * 9)), 12); // parallel veins
      return shade(s, mid, 0.75 * par, 0.6 * par);
    },
  });
  return group + 1;
}

// --------------------------------------------------------------------------- plan

export function planLily(p: FlowerParams, density: number, opts?: PlanOptions): Plan {
  const T = T_REF * (density / 7) ** 2;
  const rng = createRng(p.seed);
  const phi0 = rng.fork('head').range(0, TAU);
  const stemFrac = opts?.stemFrac ?? FRAC.stem;
  const leafFrac = p.leafCount > 0 ? (opts?.leafFrac ?? FRAC.leaves) : 0;
  const tepalFrac = opts ? 1 - FRAC.centre - stemFrac - leafFrac : FRAC.tepals + (FRAC.leaves - leafFrac);

  const surfs = [];
  let areaSum = 0;
  for (let k = 0; k < LILY_TEPALS; k++) {
    const cfg = tepalCfg(k, p.openness, p.petalCurl, phi0);
    const s = createSurface(cfg, null);
    surfs.push({ cfg, area: s.area });
    areaSum += s.area;
  }
  const petals: GridPlan[] = surfs.map(({ cfg, area }) => {
    const n = Math.max(16, Math.round((T * tepalFrac * area) / areaSum));
    return { cfg, ...gridFor(n, area / (cfg.L * cfg.L)) };
  });

  const rs = opts?.stemRadiusScale ?? STEM_RADIUS;
  const stemCurve = makeStem(p.stemHeight, p.stemBend, rs);
  const nStem = Math.max(64, Math.round(T * stemFrac));
  const nth = Math.max(8, Math.round(Math.sqrt((nStem * TAU * 0.045 * rs) / stemCurve.length)));
  const stem = { nt: Math.max(8, Math.round(nStem / nth)), nth };

  const layout = { range: [0.1, 0.9] as [number, number], ...(opts?.leaf ?? {}) };
  const leaves: LeafPlan[] = leafSpecs(p.leafCount, opts?.leaf?.outward ? 0 : phi0 + 1, layout).map((spec) => {
    const n = (T * leafFrac) / p.leafCount;
    return { spec, rachis: { nt: 0, nth: 0 }, leaflet: gridFor(Math.max(24, Math.round(n)), LEAF_ASPECT) };
  });

  // `centre` is the BUDGET handed to buildCentre; the exact count is centreCounts(centre).total
  const centre = Math.max(120, Math.round(T * FRAC.centre));

  let total = centreCounts(centre).total + stem.nt * stem.nth;
  for (const g of petals) total += g.ns * g.nu;
  for (const l of leaves) total += l.leaflet.ns * l.leaflet.nu;
  return { density, reduced: false, total, phi0, petals, sepals: [], stem, leaves, centre, opts };
}

// --------------------------------------------------------------------------- bouquet helper (no sampling)

export interface HeadInfo {
  /** 95th percentile distance of tepal points from the head centre, for size 1. */
  radiusUnit: number;
  /** Head-local z of the head centre (mean of the Centre points), for size 1. */
  centreZ: number;
}

export function lilyHeadInfo(p: FlowerParams): HeadInfo {
  const phi0 = createRng(p.seed).fork('head').range(0, TAU);
  const centre = lilyCentreMean(p);
  const G = 16;
  const samples: Array<[number, number]> = [];
  const surfs = [];
  let wSum = 0;
  for (let k = 0; k < LILY_TEPALS; k++) {
    const s = createSurface(tepalCfg(k, p.openness, p.petalCurl, phi0), null);
    surfs.push(s);
    wSum += s.area;
  }
  for (let k = 0; k < LILY_TEPALS; k++) {
    const { P, area } = surfs[k];
    const wt = area / wSum / (G * G);
    for (let i = 0; i < G; i++) {
      for (let j = 0; j < G; j++) {
        const q = P((i + 0.5) / G, ((j + 0.5) / G) * 2 - 1);
        samples.push([Math.hypot(q[0] - centre[0], q[1] - centre[1], q[2] - centre[2]), wt]);
      }
    }
  }
  samples.sort((a, b) => a[0] - b[0]);
  let acc = 0;
  let r = samples[samples.length - 1][0];
  for (const [d, wt] of samples) {
    acc += wt;
    if (acc >= 0.95) {
      r = d;
      break;
    }
  }
  return { radiusUnit: r * 1.03, centreZ: centre[2] };
}

// --------------------------------------------------------------------------- generate

export function generateLily(p: FlowerParams, plan: Plan): PointCloud {
  const rng = createRng(p.seed);
  const stem = makeStem(p.stemHeight, p.stemBend, plan.opts?.stemRadiusScale ?? STEM_RADIUS);

  // Tepals (head-local)
  let cap = 0;
  for (const g of plan.petals) cap += g.ns * g.nu;
  const tw = new PointWriter(cap);
  tw.part = PartId.Petal;
  const base = parseHex(p.colorPrimary) as RGB;
  const sec = p.colorSecondary ? (parseHex(p.colorSecondary) as RGB) : undefined;
  const trng = rng.fork('tepals');
  const surfaces = lilyTepalSurfaces(p, plan.petals.map((g) => g.cfg));
  plan.petals.forEach((g, k) => {
    const r = trng.fork(`tepal-${k}`);
    for (let i = 0; i < 5; i++) r.next(); // the phase draws, made in lilyTepalSurfaces
    const surf = surfaces[k];
    tw.group = k;
    sampleSurface(tw, surf.P, {
      ns: g.ns,
      nu: g.nu,
      rng: r,
      flip: orientFlip(surf.P, (pt) => [-pt[0], -pt[1], 0.6]), // visible face = the inside of the trumpet
      colour: makeTepalColour(base, sec, k >= 3, p.openness, r),
      thickness: (s) => lerp(0.016, 0.008, s),
    });
  });
  const head = mergePointClouds([tw.finish(), buildCentre(p, plan.centre, rng.fork('centre'), fitCentre(p))]);

  const e1 = normalize(cross([0, 1, 0], stem.endTangent));
  const e2 = cross(stem.endTangent, e1);
  const T = stem.endTangent;
  const E = stem.end;
  const headM = [e1[0], e1[1], e1[2], 0, e2[0], e2[1], e2[2], 0, T[0], T[1], T[2], 0, E[0], E[1], E[2], 1];
  const headW = transformPointCloud(head, headM);

  // Stem
  const leafCol = parseHex(p.colorLeaf) as RGB;
  const sw = new PointWriter(plan.stem.nt * plan.stem.nth);
  sw.part = PartId.Stem;
  sw.group = 0;
  const srng = rng.fork('stem');
  const stemShade = stemPalette(leafCol);
  sampleTube(
    sw,
    { pos: stem.C, tan: stem.T, radius: stem.radius, ref: [0, 1, 0] },
    plan.stem.nt,
    plan.stem.nth,
    srng,
    (t, a) => stemShade(t, a, (srng.next() - 0.5) * 0.06),
  );
  const clouds: PointCloud[] = [headW, sw.finish()];

  // Leaves
  if (plan.leaves.length > 0) {
    let lc = 0;
    for (const l of plan.leaves) lc += l.leaflet.ns * l.leaflet.nu;
    const lw = new PointWriter(lc);
    let group = 0;
    plan.leaves.forEach((l, i) => {
      group = buildLilyLeaf(lw, l.spec, stem.C, stem.radius, l, leafCol, rng.fork(`leaf-${i}`), group);
    });
    clouds.push(lw.finish());
  }

  const all = mergePointClouds(clouds);
  all.flowerIds = new Uint16Array(all.count); // a single flower is flower 0
  const az = plan.opts?.azimuth ?? rng.fork('plant').range(0, TAU);
  const c = Math.cos(az) * p.size;
  const s = Math.sin(az) * p.size;
  const M = [c, s, 0, 0, -s, c, 0, 0, 0, 0, p.size, 0, 0, 0, 0, 1];
  return transformPointCloud(all, M);
}
