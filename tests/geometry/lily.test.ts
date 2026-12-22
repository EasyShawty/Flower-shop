import { describe, expect, it } from 'vitest';
import { LIMITS, PartId, type BouquetParams, type FlowerParams, type GenerationRequest } from '../../src/contracts/types';
import { geometryEngine as E } from '../../src/geometry';
import { validatePointCloud } from '../../src/utils/pointcloud';

const lily = (over: Partial<FlowerParams> = {}): FlowerParams => ({ ...E.defaultFlowerParams('lily'), ...over });
const flowerReq = (over: Partial<FlowerParams> = {}): GenerationRequest => ({ type: 'flower', flower: lily(over) });
const bouquetReq = (count: number, over: Partial<BouquetParams> = {}): GenerationRequest => ({
  type: 'bouquet',
  bouquet: { ...E.defaultBouquetParams(), count, template: lily({ pointDensity: 4 }), ...over },
});

function count(c: ReturnType<typeof E.generate>, part: number): number {
  let n = 0;
  for (let i = 0; i < c.count; i++) if (c.partIds[i] === part) n++;
  return n;
}

describe('lily', () => {
  it('default lily: valid, flowerIds all 0, same size scale as the rose', () => {
    const c = E.generate(flowerReq());
    expect(validatePointCloud(c)).toEqual([]);
    expect(c.flowerIds).toBeDefined();
    expect(c.flowerIds!.every((v) => v === 0)).toBe(true);
    const rose = E.generate({ type: 'flower', flower: E.defaultFlowerParams('rose') });
    expect(c.count).toBeGreaterThan(rose.count * 0.8);
    expect(c.count).toBeLessThan(rose.count * 1.2);
    expect(c.count).toBeLessThanOrEqual(LIMITS.maxPoints);
  });

  it('estimatePointCount equals the generated count; deterministic; seed matters', () => {
    const r = flowerReq();
    const a = E.generate(r);
    const b = E.generate(r);
    expect(E.estimatePointCount(r)).toBe(a.count);
    expect(Array.from(a.positions.slice(0, 600))).toEqual(Array.from(b.positions.slice(0, 600)));
    const other = E.generate(flowerReq({ seed: 2 }));
    expect(Array.from(other.positions.slice(0, 600))).not.toEqual(Array.from(a.positions.slice(0, 600)));
  });

  it('exactly six tepals, each its own group (plucking needs one group per tepal)', () => {
    const c = E.generate(flowerReq());
    const groups = new Set<number>();
    for (let i = 0; i < c.count; i++) if (c.partIds[i] === PartId.Petal) groups.add(c.groupIds[i]);
    expect(groups.size).toBe(6);
    // petal groups never collide with stem/leaf/centre groups
    const other = new Set<number>();
    for (let i = 0; i < c.count; i++) if (c.partIds[i] !== PartId.Petal) other.add(c.groupIds[i]);
    for (const g of groups) expect(other.has(g)).toBe(false);
    expect(count(c, PartId.Centre)).toBeGreaterThan(1500); // pistil + stamens + anthers
    expect(count(c, PartId.Leaf)).toBeGreaterThan(5000);
    expect(count(c, PartId.Stem)).toBeGreaterThan(2000);
  });

  it('petalCount is ignored; leafCount 0 gives no leaves; extremes stay valid', () => {
    expect(E.generate(flowerReq({ petalCount: 40 })).count).toBe(E.generate(flowerReq({ petalCount: 6 })).count);
    expect(count(E.generate(flowerReq({ leafCount: 0 })), PartId.Leaf)).toBe(0);
    for (const over of [
      { openness: 0, petalCurl: 0, pointDensity: 1 },
      { openness: 1, petalCurl: 2, stemBend: 1, stemHeight: 4, size: 0.5, leafCount: 8 },
      { colorSecondary: undefined },
    ] as Partial<FlowerParams>[]) {
      const c = E.generate(flowerReq(over));
      expect(validatePointCloud(c)).toEqual([]);
      expect(c.count).toBeLessThanOrEqual(LIMITS.maxPoints);
    }
  });

  it('validate: no NOT_IMPLEMENTED warning for lily', () => {
    expect(E.validate(flowerReq()).some((i) => /implemented/i.test(i.message))).toBe(false);
  });

  it('lily bouquets (7 and 25): valid, flowerIds, heads do not overlap', () => {
    for (const n of [7, 25]) {
      const c = E.generate(bouquetReq(n));
      expect(validatePointCloud(c)).toEqual([]);
      expect(new Set(c.flowerIds!).size).toBe(n);
      expect(c.count).toBeLessThanOrEqual(LIMITS.maxPoints);
      // centre of each flower's Centre points, and its petal reach
      const info = new Map<number, { c: number[]; n: number }>();
      for (let i = 0; i < c.count; i++) {
        if (c.partIds[i] !== PartId.Centre) continue;
        const f = c.flowerIds![i];
        const a = info.get(f) ?? { c: [0, 0, 0], n: 0 };
        for (let k = 0; k < 3; k++) a.c[k] += c.positions[i * 3 + k];
        a.n++;
        info.set(f, a);
      }
      const cen = [...info.entries()].sort((x, y) => x[0] - y[0]).map(([, a]) => a.c.map((v) => v / a.n));
      const reach = new Array<number[]>(n).fill([]).map(() => [] as number[]);
      for (let i = 0; i < c.count; i++) {
        if (c.partIds[i] !== PartId.Petal) continue;
        const f = c.flowerIds![i];
        reach[f].push(Math.hypot(c.positions[i * 3] - cen[f][0], c.positions[i * 3 + 1] - cen[f][1], c.positions[i * 3 + 2] - cen[f][2]));
      }
      const r = reach.map((d) => d.sort((a, b) => a - b)[Math.floor(d.length * 0.95)]);
      let worst = Infinity;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const d = Math.hypot(cen[i][0] - cen[j][0], cen[i][1] - cen[j][1], cen[i][2] - cen[j][2]);
          worst = Math.min(worst, d / (r[i] + r[j]));
        }
      }
      console.info(`[lily bouquet ${n}] points ${c.count}, worst head ratio ${worst.toFixed(2)}`);
      expect(worst).toBeGreaterThanOrEqual(0.8);
    }
  });
});
