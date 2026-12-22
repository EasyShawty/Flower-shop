import { describe, expect, it } from 'vitest';
import { LIMITS, PartId } from '../../src/contracts/types';
import { validatePointCloud } from '../../src/utils/pointcloud';
import { makeFakeBouquet, makeFakeCloud } from '../../src/rendering/dev/fakeCloud';

describe('fake rose cloud', () => {
  const cloud = makeFakeCloud();

  it('passes validatePointCloud with []', () => {
    expect(validatePointCloud(cloud)).toEqual([]);
  });

  it('has about 100k points and stays under the hard cap', () => {
    expect(cloud.count).toBeGreaterThan(90_000);
    expect(cloud.count).toBeLessThan(110_000);
    expect(cloud.count).toBeLessThanOrEqual(LIMITS.maxPoints);
  });

  it('contains every plant part and unique group ids per part', () => {
    const parts = new Set(cloud.partIds);
    for (const id of [PartId.Petal, PartId.Stem, PartId.Leaf, PartId.Centre, PartId.Sepal]) expect(parts.has(id)).toBe(true);
    const owner = new Map<number, number>();
    for (let i = 0; i < cloud.count; i++) {
      const prev = owner.get(cloud.groupIds[i]);
      if (prev === undefined) owner.set(cloud.groupIds[i], cloud.partIds[i]);
      else expect(prev).toBe(cloud.partIds[i]);
    }
  });

  it('stem base is at the origin and the plant grows toward +Z', () => {
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < cloud.count; i++) {
      const z = cloud.positions[i * 3 + 2];
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    expect(minZ).toBeGreaterThan(-0.05);
    expect(minZ).toBeLessThan(0.05);
    expect(maxZ).toBeGreaterThan(2.2);
    expect(maxZ).toBeLessThan(2.8);
  });

  it('is deterministic and seed-sensitive', () => {
    const a = makeFakeCloud({ seed: 7, targetPoints: 5000 });
    const b = makeFakeCloud({ seed: 7, targetPoints: 5000 });
    const c = makeFakeCloud({ seed: 8, targetPoints: 5000 });
    expect(Buffer.from(a.positions.buffer).equals(Buffer.from(b.positions.buffer))).toBe(true);
    expect(Buffer.from(a.positions.buffer).equals(Buffer.from(c.positions.buffer))).toBe(false);
  });

  it('stays valid at extreme options', () => {
    for (const o of [
      { petals: 6, openness: 0, curl: 0, stemBend: 0, targetPoints: 1000 },
      { petals: 40, openness: 1, curl: 2, stemBend: 1, targetPoints: 20_000 },
      { petals: 999, openness: 5, curl: -3, stemBend: 9, targetPoints: 1e9 },
    ]) {
      const c = makeFakeCloud(o);
      expect(validatePointCloud(c)).toEqual([]);
      expect(c.count).toBeLessThanOrEqual(LIMITS.maxPoints);
    }
  });
});

describe('fake bouquet', () => {
  it('7 and 25 flowers are valid, carry flowerIds 0..n-1, and stay under the cap', () => {
    for (const [flowers, total] of [[7, 363_000], [25, 375_000]] as const) {
      const c = makeFakeBouquet({ flowers, totalPoints: total });
      expect(validatePointCloud(c)).toEqual([]);
      expect(c.count).toBeLessThanOrEqual(LIMITS.maxPoints);
      expect(c.count).toBeGreaterThan(total * 0.95);
      expect(new Set(c.flowerIds).size).toBe(flowers);
      let mx = 0; for (const f of c.flowerIds!) if (f > mx) mx = f; expect(mx).toBe(flowers - 1);
    }
  });
  it('is deterministic and a single flower keeps flowerIds all 0', () => {
    const a = makeFakeBouquet({ flowers: 3, totalPoints: 6000 }), b = makeFakeBouquet({ flowers: 3, totalPoints: 6000 });
    expect(Buffer.from(a.positions.buffer).equals(Buffer.from(b.positions.buffer))).toBe(true);
    expect(new Set(makeFakeBouquet({ flowers: 1, totalPoints: 4000 }).flowerIds)).toEqual(new Set([0]));
  });
});
