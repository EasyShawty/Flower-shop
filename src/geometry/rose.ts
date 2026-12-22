/**
 * Assembles a complete rose PointCloud from a sanitised FlowerParams.
 *
 * Frames: the head is built in head-local coordinates (+Z = flower axis, petals start near z=0),
 * then moved onto the end of the stem. The stem is built bending in the XZ plane; finally the
 * whole plant is rotated about Z by a seeded angle and scaled by `size`.
 */
import { PartId, type FlowerParams, type PointCloud } from '../contracts/types';
import { createRng, type Rng } from '../utils/rng';
import { mergePointClouds, transformPointCloud } from '../utils/pointcloud';
import {
  GOLDEN,
  PointWriter,
  TAU,
  cross,
  lerp,
  mixRgb,
  normalize,
  parseHex,
  scaleRgb,
  sub,
  type RGB,
  type Vec3,
} from './math';
import { buildLeaf } from './leaf';
import { makePetalColour } from './petal';
import { planFit, type Plan } from './plan';
import { greenTone, organHue, stemPalette } from './palette';
import { createSurface, orientFlip, sampleSurface } from './surface';
import { makeStem, sampleThorns, sampleTube } from './stem';

const AXIS_BELOW: Vec3 = [0, 0, -0.3];

function buildPetals(p: FlowerParams, plan: Plan, rng: Rng): PointCloud {
  let cap = 0;
  for (const g of plan.petals) cap += g.ns * g.nu;
  const w = new PointWriter(cap);
  w.part = PartId.Petal;
  const base = parseHex(p.colorPrimary) as RGB;
  const sec = p.colorSecondary ? (parseHex(p.colorSecondary) as RGB) : undefined;
  const N = plan.petals.length;
  plan.petals.forEach((g, k) => {
    const r = rng.fork(`petal-${k}`);
    const phases = [r.range(0, TAU), r.range(0, TAU), r.range(0, TAU), r.range(0, TAU), r.range(0, TAU)];
    const q = N > 1 ? k / (N - 1) : 0;
    const surf = createSurface(g.cfg, phases);
    w.group = k;
    sampleSurface(w, surf.P, {
      ns: g.ns,
      nu: g.nu,
      rng: r,
      flip: orientFlip(surf.P, (pt) => sub(pt, AXIS_BELOW)),
      colour: makePetalColour(base, sec, q, r),
      thickness: (s) => lerp(0.02, 0.01, s), // thin double layer, thicker at the base
    });
  });
  return w.finish();
}

function buildSepals(p: FlowerParams, plan: Plan, rng: Rng): PointCloud {
  let cap = 0;
  for (const g of plan.sepals) cap += g.ns * g.nu;
  const w = new PointWriter(cap);
  w.part = PartId.Sepal;
  const leaf = parseHex(p.colorLeaf) as RGB;
  plan.sepals.forEach((g, j) => {
    const r = rng.fork(`sepal-${j}`);
    const phases = [r.range(0, TAU), r.range(0, TAU), r.range(0, TAU)];
    const surf = createSurface(g.cfg, phases);
    w.group = j;
    const foot = greenTone(leaf, organHue(j), 1.02, 0.62);
    const tip = greenTone(leaf, organHue(j) - 0.11, 1.02, 1.14);
    const rib = greenTone(leaf, -0.12, 1, 1.5);
    sampleSurface(w, surf.P, {
      ns: g.ns,
      nu: g.nu,
      rng: r,
      flip: orientFlip(surf.P, (pt) => sub(pt, AXIS_BELOW)),
      colour: (s, u) => {
        const c = mixRgb(foot, tip, s); // warm young tips
        return mixRgb(c, rib, 0.55 * Math.exp(-((u / 0.09) ** 2)));
      },
      thickness: (s) => lerp(0.014, 0.007, s),
    });
  });
  return w.finish();
}

/** Small domed disc of stamens in the heart of the head. */
function buildCentre(p: FlowerParams, plan: Plan, rng: Rng): PointCloud {
  const n = plan.centre;
  const w = new PointWriter(n);
  w.part = PartId.Centre;
  w.group = 0;
  const col = parseHex(p.colorCentre) as RGB;
  const R = 0.09;
  const h = 0.06;
  const zc = 0.3;
  for (let i = 0; i < n; i++) {
    const rr = R * Math.sqrt((i + rng.next()) / n);
    const a = i * GOLDEN;
    const x = rr / R;
    const slope = (2 * h * rr) / (R * R);
    const nrm = normalize([slope * Math.cos(a), slope * Math.sin(a), 1]);
    const c = scaleRgb(col, 0.8 + 0.3 * x + (rng.next() - 0.5) * 0.06);
    w.push(
      [rr * Math.cos(a), rr * Math.sin(a), zc + h * (1 - x * x)],
      nrm,
      [-Math.sin(a), Math.cos(a), 0],
      c,
      (((a % TAU) + TAU) % TAU) / TAU,
      x,
    );
  }
  return w.finish();
}

export function generateRose(p: FlowerParams, plan: Plan = planFit(p)): PointCloud {
  const rng = createRng(p.seed);
  const stem = makeStem(p.stemHeight, p.stemBend, plan.opts?.stemRadiusScale ?? 1);

  // Head (head-local), then onto the end of the stem.
  const head = mergePointClouds([
    buildPetals(p, plan, rng.fork('petals')),
    buildSepals(p, plan, rng.fork('sepals')),
    buildCentre(p, plan, rng.fork('centre')),
  ]);
  const e1 = normalize(cross([0, 1, 0], stem.endTangent));
  const e2 = cross(stem.endTangent, e1);
  const T = stem.endTangent;
  const E = stem.end;
  // column-major, same layout as THREE.Matrix4.elements
  const headM = [e1[0], e1[1], e1[2], 0, e2[0], e2[1], e2[2], 0, T[0], T[1], T[2], 0, E[0], E[1], E[2], 1];
  const headW = transformPointCloud(head, headM);

  // Stem (thorns are carved out of the stem's own point budget so totals do not change)
  const leafCol = parseHex(p.colorLeaf) as RGB;
  const cap = plan.stem.nt * plan.stem.nth;
  const sw = new PointWriter(cap);
  sw.part = PartId.Stem;
  sw.group = 0;
  const srng = rng.fork('stem');
  const stemShade = stemPalette(leafCol);
  const tr = rng.fork('thorns');
  let nThorn = tr.int(3, 6);
  const maxPts = Math.floor(cap * 0.3);
  let per = Math.min(36, Math.floor(maxPts / nThorn));
  if (per < 8) {
    nThorn = Math.floor(maxPts / 8);
    per = 8;
  }
  const thornPts = nThorn >= 1 ? nThorn * per : 0;
  const ringsOff = thornPts > 0 ? Math.ceil(thornPts / plan.stem.nth) : 0;
  sampleTube(
    sw,
    { pos: stem.C, tan: stem.T, radius: stem.radius, ref: [0, 1, 0] },
    plan.stem.nt - ringsOff,
    plan.stem.nth,
    srng,
    (t, a) => stemShade(t, a, (srng.next() - 0.5) * 0.06),
  );
  if (nThorn >= 1) {
    const spare = ringsOff * plan.stem.nth - thornPts;
    const ts: number[] = [];
    const th: number[] = [];
    const cn: number[] = [];
    for (let k = 0; k < nThorn; k++) {
      ts.push(lerp(0.12, 0.85, (k + tr.next()) / nThorn));
      th.push(tr.range(0, TAU));
      cn.push(per + (k === 0 ? spare : 0));
    }
    const thornCol = mixRgb(leafCol, [0.45, 0.16, 0.12], 0.7);
    sampleThorns(sw, stem, ts, th, cn, tr, (a) => scaleRgb(thornCol, 1 - 0.3 * a));
  }
  const stemCloud = sw.finish();

  // Leaves
  const clouds: PointCloud[] = [headW, stemCloud];
  if (plan.leaves.length > 0) {
    let cap = 0;
    for (const l of plan.leaves) {
      cap += l.rachis.nt * l.rachis.nth + l.leaflet.ns * l.leaflet.nu * l.spec.leaflets;
    }
    const lw = new PointWriter(cap);
    let group = 0;
    plan.leaves.forEach((l, i) => {
      group = buildLeaf(lw, l.spec, stem, l, leafCol, rng.fork(`leaf-${i}`), group);
    });
    clouds.push(lw.finish());
  }

  // Whole plant: seeded rotation about Z (sets the bend direction), then uniform size.
  const all = mergePointClouds(clouds);
  all.flowerIds = new Uint16Array(all.count); // contract 1.2: a single flower is flower 0
  const seededAz = rng.fork('plant').range(0, TAU);
  const az = plan.opts?.azimuth ?? seededAz;
  const c = Math.cos(az) * p.size;
  const s = Math.sin(az) * p.size;
  const M = [c, s, 0, 0, -s, c, 0, 0, 0, 0, p.size, 0, 0, 0, 0, 1];
  return transformPointCloud(all, M);
}
