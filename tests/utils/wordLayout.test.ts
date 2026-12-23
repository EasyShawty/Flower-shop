import { describe, expect, it } from 'vitest';
import { PartId, type PointCloud } from '../../src/contracts/types';
import { geometryEngine as E } from '../../src/geometry';
import { layoutWords } from '../../src/utils/wordLayout';
import { allocPointCloud } from '../../src/utils/pointcloud';

const rose = (pointDensity: number): PointCloud =>
  E.generate({ type: 'flower', flower: { ...E.defaultFlowerParams('rose'), pointDensity } });

const same = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => a.length === b.length && Array.from(a).every((v, i) => v === b[i]);

describe('layoutWords', () => {
  const cloud = rose(7); // ~52k points
  const o = { density: 0.1, words: 6 };

  it('is deterministic', () => {
    const a = layoutWords(cloud, o);
    const b = layoutWords(cloud, o);
    for (const key of ['source', 'wordIndex', 'position', 'tangent', 'normal', 'color', 'size'] as const) {
      expect(same(a[key], b[key])).toBe(true);
    }
  });

  it('count = round(density*n) capped at max (default 8000)', () => {
    expect(layoutWords(cloud, { density: 0.01, words: 3 }).count).toBe(Math.round(0.01 * cloud.count));
    expect(layoutWords(cloud, { density: 0.5, words: 3 }).count).toBe(8000);
    expect(layoutWords(cloud, { density: 0.5, words: 3, max: 1234 }).count).toBe(1234);
    expect(layoutWords(cloud, { density: 0, words: 3 }).count).toBe(0);
    expect(layoutWords(cloud, { density: NaN, words: 3 }).count).toBe(0);
    expect(layoutWords(cloud, { density: 1, words: 3, max: 1e9 }).count).toBe(cloud.count);
  });

  it('is stable and monotone: raising density only ADDS points (prefix), sizes unchanged', () => {
    const lo = layoutWords(cloud, { density: 0.02, words: 6 });
    const mid = layoutWords(cloud, { density: 0.05, words: 6 });
    const hi = layoutWords(cloud, { density: 0.15, words: 6 });
    expect(lo.count).toBeLessThan(mid.count);
    expect(mid.count).toBeLessThan(hi.count);
    for (const [a, b] of [
      [lo, mid],
      [mid, hi],
      [lo, hi],
    ] as const) {
      expect(same(a.source, b.source.subarray(0, a.count))).toBe(true);
      expect(same(a.size, b.size.subarray(0, a.count))).toBe(true);
    }
    expect(new Set(hi.source).size).toBe(hi.count); // no duplicates
  });

  it('every word is used equally often (they follow sentence order, not selection order)', () => {
    const r = layoutWords(cloud, { density: 0.05, words: 7 });
    const used = new Array<number>(7).fill(0);
    for (let k = 0; k < r.count; k++) used[r.wordIndex[k]]++;
    expect(Math.max(...used) - Math.min(...used)).toBeLessThanOrEqual(1);
  });

  it('copies position/colour from the source point; size in 0.7..1.3', () => {
    const r = layoutWords(cloud, o);
    for (let k = 0; k < r.count; k += 37) {
      const i = r.source[k];
      for (let a = 0; a < 3; a++) {
        expect(r.position[k * 3 + a]).toBe(cloud.positions[i * 3 + a]);
        expect(r.color[k * 3 + a]).toBe(cloud.colors[i * 3 + a]);
      }
    }
    let lo = 9;
    let hi = 0;
    for (const v of r.size) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    expect(lo).toBeGreaterThanOrEqual(0.7);
    expect(hi).toBeLessThanOrEqual(1.3);
    expect(hi - lo).toBeGreaterThan(0.4); // actually varies
  });

  it('proportional per groupId (within 15%) and per part', () => {
    const r = layoutWords(cloud, { density: 0.1, words: 6, max: 100000 });
    const total = new Map<number, number>();
    const got = new Map<number, number>();
    const partTotal = new Map<number, number>();
    const partGot = new Map<number, number>();
    for (let i = 0; i < cloud.count; i++) {
      total.set(cloud.groupIds[i], (total.get(cloud.groupIds[i]) ?? 0) + 1);
      partTotal.set(cloud.partIds[i], (partTotal.get(cloud.partIds[i]) ?? 0) + 1);
    }
    for (const i of r.source) {
      got.set(cloud.groupIds[i], (got.get(cloud.groupIds[i]) ?? 0) + 1);
      partGot.set(cloud.partIds[i], (partGot.get(cloud.partIds[i]) ?? 0) + 1);
    }
    let checked = 0;
    let worst = 0;
    for (const [g, N] of total) {
      const want = (N * r.count) / cloud.count;
      if (want < 20) continue; // tiny groups cannot be proportional to 15%
      checked++;
      worst = Math.max(worst, Math.abs((got.get(g) ?? 0) - want) / want);
    }
    let worstPart = 0;
    for (const [p, N] of partTotal) {
      const want = (N * r.count) / cloud.count;
      worstPart = Math.max(worstPart, Math.abs((partGot.get(p) ?? 0) - want) / want);
    }
    console.info(`[words] per-group worst deviation ${(worst * 100).toFixed(1)}% over ${checked} groups; per-part worst ${(worstPart * 100).toFixed(1)}%`);
    expect(checked).toBeGreaterThan(10);
    expect(worst).toBeLessThanOrEqual(0.15);
    expect(worstPart).toBeLessThanOrEqual(0.05);
    expect(partGot.get(PartId.Stem)).toBeGreaterThan(0);
    expect(partGot.get(PartId.Leaf)).toBeGreaterThan(0);
  });

  it('even coverage: few empty voxels where the cloud is dense', () => {
    const r = layoutWords(cloud, { density: 0.1, words: 6 });
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < cloud.count; i++)
      for (let a = 0; a < 3; a++) {
        lo[a] = Math.min(lo[a], cloud.positions[i * 3 + a]);
        hi[a] = Math.max(hi[a], cloud.positions[i * 3 + a]);
      }
    const V = 14;
    const cell = (x: number, y: number, z: number) =>
      [x, y, z].map((v, a) => Math.min(V - 1, Math.floor(((v - lo[a]) / (hi[a] - lo[a])) * V))).reduce((s, c) => s * V + c, 0);
    const dense = new Map<number, number>();
    for (let i = 0; i < cloud.count; i++) {
      const c = cell(cloud.positions[i * 3], cloud.positions[i * 3 + 1], cloud.positions[i * 3 + 2]);
      dense.set(c, (dense.get(c) ?? 0) + 1);
    }
    const hit = new Set<number>();
    for (let k = 0; k < r.count; k++) hit.add(cell(r.position[k * 3], r.position[k * 3 + 1], r.position[k * 3 + 2]));
    let big = 0;
    let bald = 0;
    for (const [c, n] of dense)
      if (n >= 150) {
        big++;
        if (!hit.has(c)) bald++;
      }
    console.info(`[words] voxels with >=150 points: ${big}, without any word: ${bald}`);
    expect(bald / big).toBeLessThanOrEqual(0.05);
  });

  it('unit tangent and normal, even when the cloud has zeros', () => {
    const z = allocPointCloud(50); // all zero normals/tangents
    for (let i = 0; i < 50; i++) z.positions[i * 3] = i;
    const r = layoutWords(z, { density: 1, words: 2 });
    expect(r.count).toBe(50);
    for (let k = 0; k < r.count; k++) {
      expect(Math.hypot(r.normal[k * 3], r.normal[k * 3 + 1], r.normal[k * 3 + 2])).toBeCloseTo(1, 5);
      expect(Math.hypot(r.tangent[k * 3], r.tangent[k * 3 + 1], r.tangent[k * 3 + 2])).toBeCloseTo(1, 5);
    }
    const real = layoutWords(cloud, o);
    for (let k = 0; k < real.count; k += 11) {
      expect(Math.hypot(real.tangent[k * 3], real.tangent[k * 3 + 1], real.tangent[k * 3 + 2])).toBeCloseTo(1, 4);
      expect(Math.hypot(real.normal[k * 3], real.normal[k * 3 + 1], real.normal[k * 3 + 2])).toBeCloseTo(1, 4);
    }
  });

  it('empty cloud and tiny cloud do not throw', () => {
    expect(layoutWords(allocPointCloud(0), { density: 1, words: 3 }).count).toBe(0);
    expect(layoutWords(allocPointCloud(1), { density: 1, words: 3 }).count).toBe(1);
  });

  it('100k-point cloud lays out in < 100 ms', () => {
    const big = rose(10);
    expect(big.count).toBeGreaterThan(90_000);
    layoutWords(big, { density: 0.08, words: 6 }); // warm-up
    const times: number[] = [];
    for (let i = 0; i < 7; i++) {
      const t0 = performance.now();
      layoutWords(big, { density: 0.08, words: 6 });
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    console.info(`[words] ${big.count} points, 8000 words: median ${times[3].toFixed(1)} ms, min ${times[0].toFixed(1)}, max ${times[6].toFixed(1)}`);
    expect(times[3]).toBeLessThan(100);
  });
});
