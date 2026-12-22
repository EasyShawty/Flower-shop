import { describe, expect, it } from 'vitest';
import { AO_PARAMS, computeAmbientOcclusion, subsampleCloud } from '../../src/rendering/occlusion';
import { makeFakeCloud } from '../../src/rendering/dev/fakeCloud';

type Pt = { p: [number, number, number]; n: [number, number, number]; t: [number, number, number] };
function toInput(pts: Pt[]) {
  const positions = new Float32Array(pts.length * 3), normals = new Float32Array(pts.length * 3), tangents = new Float32Array(pts.length * 3);
  pts.forEach((q, i) => { positions.set(q.p, i * 3); normals.set(q.n, i * 3); tangents.set(q.t, i * 3); });
  return { count: pts.length, positions, normals, tangents };
}
function plane(half = 1, step = 0.02, z = 0): Pt[] {
  const out: Pt[] = [];
  for (let x = -half; x <= half + 1e-9; x += step) for (let y = -half; y <= half + 1e-9; y += step) out.push({ p: [x, y, z], n: [0, 0, 1], t: [1, 0, 0] });
  return out;
}
const floor = 1 - AO_PARAMS.maxDarken;

describe('computeAmbientOcclusion', () => {
  it('empty cloud returns an empty array; a single point is unoccluded', () => {
    expect(computeAmbientOcclusion({ count: 0, positions: [], normals: [], tangents: [] }).length).toBe(0);
    const one = computeAmbientOcclusion(toInput([{ p: [1, 2, 3], n: [0, 0, 1], t: [1, 0, 0] }]));
    expect(Array.from(one)).toEqual([1, 1]);
  });

  it('a flat plane gives AO near 1 on both sides', () => {
    const ao = computeAmbientOcclusion(toInput(plane()));
    let minV = 1;
    for (const v of ao) minV = Math.min(minV, v);
    expect(minV).toBeGreaterThanOrEqual(0.97);
  });

  it('a tilted plane is also open (the 1.28-voxel start distance clears its own voxels)', () => {
    const pts: Pt[] = [];
    const s = Math.SQRT1_2;
    for (let u = -1; u <= 1; u += 0.02) for (let v = -1; v <= 1; v += 0.02) pts.push({ p: [u * s, v, u * s], n: [-s, 0, s], t: [s, 0, s] });
    const ao = computeAmbientOcclusion(toInput(pts));
    let minV = 1;
    for (const v of ao) minV = Math.min(minV, v);
    expect(minV).toBeGreaterThanOrEqual(0.97);
  });

  it('a point inside a narrow cup is darker than the same plane away from it', () => {
    const pts = plane();
    const wall: Pt[] = [];
    const R = 0.09;
    for (let z = 0; z <= 0.3; z += 0.01) for (let a = 0; a < 2 * Math.PI; a += 0.05) {
      wall.push({ p: [R * Math.cos(a), R * Math.sin(a), z], n: [-Math.cos(a), -Math.sin(a), 0], t: [-Math.sin(a), Math.cos(a), 0] });
    }
    const all = [...pts, ...wall];
    const ao = computeAmbientOcclusion(toInput(all));
    const find = (x: number, y: number) => all.findIndex((q) => q.p[2] === 0 && Math.abs(q.p[0] - x) < 0.011 && Math.abs(q.p[1] - y) < 0.011);
    const inside = ao[find(0, 0) * 2];
    const open = ao[find(0.8, 0.8) * 2];
    expect(open).toBeGreaterThanOrEqual(0.97);
    expect(inside).toBeLessThan(open - 0.1);
    expect(inside).toBeGreaterThanOrEqual(floor);
  });

  it('is two-sided: a sheet under a roof is occluded on its front only', () => {
    const pts = [...plane(1, 0.02, 0), ...plane(1, 0.02, 0.15).map((q) => ({ ...q, n: [0, 0, -1] as [number, number, number] }))];
    const ao = computeAmbientOcclusion(toInput(pts));
    const i = pts.findIndex((q) => q.p[2] === 0 && Math.abs(q.p[0]) < 0.011 && Math.abs(q.p[1]) < 0.011);
    expect(ao[i * 2]).toBeLessThan(0.95); // front (up) sees the roof
    expect(ao[i * 2 + 1]).toBeGreaterThanOrEqual(0.99); // back (down) is open
  });

  it('is deterministic, bounded, and tolerates bad data', () => {
    const c = makeFakeCloud({ targetPoints: 8000 });
    const a = computeAmbientOcclusion(c), b = computeAmbientOcclusion(c);
    expect(Buffer.from(a.buffer).equals(Buffer.from(b.buffer))).toBe(true);
    for (const v of a) { expect(v).toBeGreaterThanOrEqual(floor - 1e-6); expect(v).toBeLessThanOrEqual(1); }
    expect(a.some((v) => v < 0.95)).toBe(true); // a rose has folds
    const bad = toInput(plane(0.2, 0.05));
    bad.positions[0] = NaN; bad.normals[3] = 0; bad.normals[4] = 0; bad.normals[5] = 0;
    for (const v of computeAmbientOcclusion(bad)) expect(Number.isFinite(v)).toBe(true);
  });

  it('runs well under a second for 100k points in Node (real figure is printed by the perf script)', () => {
    const c = makeFakeCloud();
    const t = performance.now();
    computeAmbientOcclusion(c);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});

describe('subsampleCloud (ASCII point cap)', () => {
  const cloud = makeFakeCloud({ targetPoints: 30_000 });
  it('returns the same arrays when under the cap', () => {
    const s = subsampleCloud(cloud, 50_000);
    expect(s.stride).toBe(1);
    expect(s.positions).toBe(cloud.positions);
  });
  it('keeps one real point per block, deterministically', () => {
    const s = subsampleCloud(cloud, 10_000);
    expect(s.stride).toBe(Math.ceil(cloud.count / 10_000));
    expect(s.count).toBe(Math.ceil(cloud.count / s.stride));
    expect(s.count).toBeLessThanOrEqual(10_000);
    const again = subsampleCloud(cloud, 10_000);
    expect(Buffer.from(s.positions.buffer).equals(Buffer.from(again.positions.buffer))).toBe(true);
    const src = new Set<string>();
    for (let i = 0; i < cloud.count; i++) src.add(`${cloud.positions[i * 3]},${cloud.positions[i * 3 + 1]},${cloud.positions[i * 3 + 2]}`);
    for (let i = 0; i < s.count; i++) expect(src.has(`${s.positions[i * 3]},${s.positions[i * 3 + 1]},${s.positions[i * 3 + 2]}`)).toBe(true);
  });
  it('handles an empty cloud', () => {
    const e = subsampleCloud({ count: 0, positions: new Float32Array(0), normals: new Float32Array(0), colors: new Float32Array(0) }, 100);
    expect(e.count).toBe(0);
  });
});
