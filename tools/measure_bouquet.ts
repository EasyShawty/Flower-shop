/**
 * Bouquet layout meter (compiler tool). Run from the project root:
 *   npx vite-node tools/measure_bouquet.ts
 * Prints one JSON line per case. Definitions:
 *  headRadius  = 95th percentile distance of a flower's petal points from its centre points' mean
 *  ratio       = distance between two head centres / (sum of their head radii); below 0.9 = overlap
 *  worstRatio  = smallest ratio over all pairs
 *  leafNearTie = share of the WHOLE cloud that is leaf, lies in the lowest 45% of the height,
 *                and is within 0.6 of the Z axis (the tie)
 *  stemShare   = share of the whole cloud that is stem
 *  fanOverH    = widest head distance from the Z axis divided by total height
 */
import { geometryEngine } from '../src/geometry/index';
import { planBouquet } from '../src/geometry/bouquet';
import { PartId } from '../src/contracts/types';

function run(label: string, over: { b?: Record<string, unknown>; t?: Record<string, unknown> }) {
  const b = geometryEngine.defaultBouquetParams();
  Object.assign(b, over.b ?? {});
  Object.assign(b.template, over.t ?? {});
  const t0 = Date.now();
  const cl = geometryEngine.generate({ type: 'bouquet', bouquet: b });
  const ms = Date.now() - t0;
  const plan = planBouquet(b);
  let off = 0;
  const heads: { c: number[]; r: number }[] = [];
  for (const p of plan.plans) {
    const lo = off;
    off += p.total;
    let cx = 0, cy = 0, cz = 0, nc = 0;
    for (let i = lo; i < off; i++)
      if (cl.partIds[i] === PartId.Centre) { cx += cl.positions[i*3]; cy += cl.positions[i*3+1]; cz += cl.positions[i*3+2]; nc++; }
    cx /= nc; cy /= nc; cz /= nc;
    const d: number[] = [];
    for (let i = lo; i < off; i++)
      if (cl.partIds[i] === PartId.Petal) d.push(Math.hypot(cl.positions[i*3]-cx, cl.positions[i*3+1]-cy, cl.positions[i*3+2]-cz));
    d.sort((a, b) => a - b);
    heads.push({ c: [cx, cy, cz], r: d[Math.floor(d.length * 0.95)] });
  }
  const n = heads.length;
  let pairs = 0, ov = 0, worst = 9, nnOv = 0;
  for (let i = 0; i < n; i++) {
    let nn = 9;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const dist = Math.hypot(heads[i].c[0]-heads[j].c[0], heads[i].c[1]-heads[j].c[1], heads[i].c[2]-heads[j].c[2]);
      const ratio = dist / (heads[i].r + heads[j].r);
      if (j > i) { pairs++; if (ratio < 0.9) ov++; worst = Math.min(worst, ratio); }
      nn = Math.min(nn, ratio);
    }
    if (nn < 0.9) nnOv++;
  }
  let zmin = 1e9, zmax = -1e9;
  for (let i = 0; i < cl.count; i++) { zmin = Math.min(zmin, cl.positions[i*3+2]); zmax = Math.max(zmax, cl.positions[i*3+2]); }
  const H = zmax - zmin;
  let leafLow = 0, stem = 0;
  for (let i = 0; i < cl.count; i++) {
    const rr = Math.hypot(cl.positions[i*3], cl.positions[i*3+1]);
    if (cl.partIds[i] === PartId.Leaf && cl.positions[i*3+2] < zmin + 0.45*H && rr < 0.6) leafLow++;
    if (cl.partIds[i] === PartId.Stem) stem++;
  }
  let fan = 0;
  for (const h of heads) fan = Math.max(fan, Math.hypot(h.c[0], h.c[1]));
  const pct = (x: number) => +(100 * x / cl.count).toFixed(1) + '%';
  console.log(JSON.stringify({ label, points: cl.count, ms, height: +H.toFixed(2), meanHeadR: +(heads.reduce((s,h)=>s+h.r,0)/n).toFixed(2),
    overlapPairs: `${ov}/${pairs}`, worstRatio: +worst.toFixed(2), headsOverlappingNearest: `${nnOv}/${n}`,
    leafNearTie: pct(leafLow), stemShare: pct(stem), fanOverH: +(fan/H).toFixed(2) }));
}

run('7 default', {});
run('7 spread 0', { b: { spread: 0 } });
run('7 spread 1', { b: { spread: 1 } });
run('7 leafCount 6', { t: { leafCount: 6 } });
run('25 default', { b: { count: 25 } });
run('25 spread 0', { b: { count: 25, spread: 0 } });
run('25 spread 1', { b: { count: 25, spread: 1 } });
run('25 leafCount 6', { b: { count: 25 }, t: { leafCount: 6 } });

const lily = () => ({ ...geometryEngine.defaultFlowerParams('lily'), pointDensity: 4 });
run('7 lily', { t: lily() });
run('25 lily', { b: { count: 25 }, t: lily() });
run('25 lily spread 0', { b: { count: 25, spread: 0 }, t: lily() });
