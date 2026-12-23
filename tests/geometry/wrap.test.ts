/** Paper wrap and ribbon bow for bouquets of more than 4. */
import { describe, expect, it } from 'vitest';
import { PartId, type BouquetParams, type PointCloud } from '../../src/contracts/types';
import { geometryEngine as E } from '../../src/geometry';
import { validatePointCloud } from '../../src/utils/pointcloud';

const bq = (over: Partial<BouquetParams> = {}, kind: 'rose' | 'lily' = 'rose'): BouquetParams => ({
  ...E.defaultBouquetParams(),
  template: { ...E.defaultFlowerParams(kind), pointDensity: 3 },
  ...over,
});
const gen = (b: BouquetParams): PointCloud => E.generate({ type: 'bouquet', bouquet: b });
const others = (c: PointCloud): number => c.partIds.reduce((n, p) => n + (p === PartId.Other ? 1 : 0), 0);

/**
 * Share of flower points that lie outside the paper: for each, the farthest paper point in the same
 * small window of azimuth and height must be farther from the axis.
 */
function outsideShare(c: PointCloud): number {
  const NA = 96;
  const H = 0.08;
  const key = (a: number, j: number): number => j * NA + ((a + NA) % NA);
  const cell = (i: number): [number, number, number] => {
    const x = c.positions[i * 3];
    const y = c.positions[i * 3 + 1];
    return [Math.floor(((Math.atan2(y, x) / (2 * Math.PI) + 1) % 1) * NA), Math.floor(c.positions[i * 3 + 2] / H), Math.hypot(x, y)];
  };
  const paper = new Map<number, number>();
  let paperGroup = -1;
  for (let i = 0; i < c.count; i++) {
    if (c.partIds[i] !== PartId.Other) continue;
    if (paperGroup < 0) {
      // the paper is by far the largest Other group
      const size = new Map<number, number>();
      for (let k = i; k < c.count; k++) size.set(c.groupIds[k], (size.get(c.groupIds[k]) ?? 0) + 1);
      paperGroup = [...size].sort((a, b) => b[1] - a[1])[0][0];
    }
    if (c.groupIds[i] !== paperGroup) continue;
    const [a, j, r] = cell(i);
    paper.set(key(a, j), Math.max(paper.get(key(a, j)) ?? 0, r));
  }
  let skirt = Infinity; // lower edge: stems leave through the opening below it
  for (let i = 0; i < c.count; i++) if (c.partIds[i] === PartId.Other && c.groupIds[i] === paperGroup) skirt = Math.min(skirt, c.positions[i * 3 + 2]);
  let out = 0;
  let seen = 0;
  for (let i = 0; i < c.count; i++) {
    if (c.partIds[i] === PartId.Other || c.positions[i * 3 + 2] < skirt + H) continue;
    const [a, j, r] = cell(i);
    let far = 0;
    for (let da = -1; da <= 1; da++) for (let dj = -1; dj <= 1; dj++) far = Math.max(far, paper.get(key(a + da, j + dj)) ?? 0);
    if (far === 0) continue; // above the rim or below the skirt
    seen++;
    if (r > far) out++;
  }
  expect(seen).toBeGreaterThan(1000);
  return out / seen;
}

describe('wrap', () => {
  it('only above 4 flowers, and not with wrap none', () => {
    expect(others(gen(bq({ count: 4 })))).toBe(0);
    expect(others(gen(bq({ count: 5 })))).toBeGreaterThan(1000);
    expect(others(gen(bq({ count: 7, wrap: 'none' })))).toBe(0);
  });

  it('keeps the point total, matches the estimate, ids stay 0..n-1, deterministic', () => {
    for (const count of [5, 12, 25]) {
      const b = bq({ count });
      const c = gen(b);
      expect(validatePointCloud(c)).toEqual([]);
      expect(c.count).toBe(E.estimatePointCount({ type: 'bouquet', bouquet: b }));
      expect(c.count).toBe(E.estimatePointCount({ type: 'bouquet', bouquet: { ...b, wrap: 'none' } }));
      expect(new Set(c.flowerIds!).size).toBe(count);
      expect(c.flowerIds!.reduce((m, v) => Math.max(m, v), 0)).toBe(count - 1);
      expect(Buffer.from(gen(b).positions.buffer).equals(Buffer.from(c.positions.buffer))).toBe(true);
    }
  });

  it('colours can be set, bad values are rejected', () => {
    const a = gen(bq());
    const b = gen(bq({ wrapColor: '#203050', ribbonColor: '#ffffff' }));
    expect(Buffer.from(a.colors.buffer).equals(Buffer.from(b.colors.buffer))).toBe(false);
    expect(() => gen(bq({ wrapColor: 'blue' }))).toThrow();
    expect(() => gen(bq({ wrap: 'foil' as 'none' }))).toThrow();
  });

  for (const kind of ['rose', 'lily'] as const) {
    it(`${kind}: flowers do not poke through the paper`, () => {
      let worst = 0;
      for (const count of [5, 9, 25])
        for (const spread of [0, 1]) worst = Math.max(worst, outsideShare(gen(bq({ count, spread, heightVariation: 1 }, kind))));
      console.info(`[wrap ${kind}] worst share outside the paper ${worst.toFixed(5)}`);
      expect(worst).toBe(0);
    });
  }
});

describe('florist shape', () => {
  it('cone is narrow at the tie and much wider near the rim', () => {
    const c = gen(bq({ count: 9 }));
    // group ids are offset on merge: the paper is the largest Other group
    const size = new Map<number, number>();
    for (let i = 0; i < c.count; i++) if (c.partIds[i] === PartId.Other) size.set(c.groupIds[i], (size.get(c.groupIds[i]) ?? 0) + 1);
    const paper = [...size].sort((a, b) => b[1] - a[1])[0][0];
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < c.count; i++) {
      if (c.partIds[i] !== PartId.Other || c.groupIds[i] !== paper) continue;
      minZ = Math.min(minZ, c.positions[i * 3 + 2]);
      maxZ = Math.max(maxZ, c.positions[i * 3 + 2]);
    }
    /** Mean paper radius in a thin slice at fraction f of the paper height. */
    const radiusAt = (f: number): number => {
      const z = minZ + f * (maxZ - minZ);
      let sum = 0;
      let n = 0;
      for (let i = 0; i < c.count; i++) {
        if (c.partIds[i] !== PartId.Other || c.groupIds[i] !== paper || Math.abs(c.positions[i * 3 + 2] - z) > 0.05) continue;
        sum += Math.hypot(c.positions[i * 3], c.positions[i * 3 + 1]);
        n++;
      }
      return n ? sum / n : Infinity;
    };
    // the tie is where the paper is narrowest, with the skirt flaring out below it
    const slices = Array.from({ length: 19 }, (_, k) => radiusAt((k + 1) / 20));
    const neck = Math.min(...slices);
    expect(radiusAt(0.75)).toBeGreaterThan(2.5 * neck);
    expect(radiusAt(0.03)).toBeGreaterThan(1.3 * neck);
  });
});

describe('narrow cone, full opening', () => {
  for (const kind of ['rose', 'lily'] as const) {
    it(`${kind}: paper is only a little wider than the heads; ribbon keeps its own groups`, () => {
      const c = gen(bq({ count: 7 }, kind));
      let flower = 0;
      let paper = 0;
      const groups = new Map<number, number>();
      for (let i = 0; i < c.count; i++) if (c.partIds[i] === PartId.Other) groups.set(c.groupIds[i], (groups.get(c.groupIds[i]) ?? 0) + 1);
      const sheet = [...groups].sort((a, b) => b[1] - a[1])[0][0];
      for (let i = 0; i < c.count; i++) {
        const r = Math.hypot(c.positions[i * 3], c.positions[i * 3 + 1]);
        if (c.partIds[i] === PartId.Petal) flower = Math.max(flower, r);
        if (c.groupIds[i] === sheet) paper = Math.max(paper, r);
      }
      expect(paper).toBeLessThan(1.3 * flower);
      expect(groups.size).toBe(7); // paper + band, two loops, two tails, knot
    });
  }
});
