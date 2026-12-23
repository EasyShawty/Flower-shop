import { describe, expect, it } from 'vitest';
import { LIMITS, PartId, type BouquetParams, type GenerationRequest } from '../../src/contracts/types';
import { geometryEngine as E } from '../../src/geometry';
import { planBouquet } from '../../src/geometry/bouquet';
import { validatePointCloud } from '../../src/utils/pointcloud';

const bq = (over: Partial<BouquetParams> = {}): BouquetParams => ({ ...E.defaultBouquetParams(), ...over });
const req = (over: Partial<BouquetParams> = {}): GenerationRequest => ({ type: 'bouquet', bouquet: bq(over) });

/** Mean / max horizontal distance of the head centres (per Centre group) from the Z axis. */
function headSpread(c: ReturnType<typeof E.generate>): { mean: number; max: number } {
  const acc = new Map<number, [number, number, number]>();
  for (let i = 0; i < c.count; i++) {
    if (c.partIds[i] !== PartId.Centre) continue;
    const a = acc.get(c.groupIds[i]) ?? [0, 0, 0];
    a[0] += c.positions[i * 3];
    a[1] += c.positions[i * 3 + 1];
    a[2]++;
    acc.set(c.groupIds[i], a);
  }
  const d = [...acc.values()].map((a) => Math.hypot(a[0] / a[2], a[1] / a[2]));
  return { mean: d.reduce((s, x) => s + x, 0) / d.length, max: Math.max(...d) };
}

describe('bouquet', () => {
  it('1. 7-rose bouquet is contract-valid and deterministic', () => {
    const a = E.generate(req());
    const b = E.generate(req());
    expect(validatePointCloud(a)).toEqual([]);
    expect(Buffer.from(a.positions.buffer).equals(Buffer.from(b.positions.buffer))).toBe(true);
    const c = E.generate(req({ seed: 2 }));
    expect(Buffer.from(a.positions.buffer).equals(Buffer.from(c.positions.buffer))).toBe(false);
    console.info(`[bouquet] 7 roses: ${a.count} points`);
  });

  it('2. groupIds are unique across flowers (one part per group, 7 centres)', () => {
    const c = E.generate(req());
    const part = new Map<number, number>();
    for (let i = 0; i < c.count; i++) {
      const p = part.get(c.groupIds[i]);
      if (p === undefined) part.set(c.groupIds[i], c.partIds[i]);
      else expect(p).toBe(c.partIds[i]);
    }
    const centres = [...part.values()].filter((p) => p === PartId.Centre).length;
    const stems = [...part.values()].filter((p) => p === PartId.Stem).length;
    expect(centres).toBe(7);
    expect(stems).toBe(7);
  });

  it('3. 25 flowers: no throw, within maxPoints (density reduced)', () => {
    const r = req({ count: 25 });
    let count = 0;
    expect(() => {
      count = E.generate(r).count;
    }).not.toThrow();
    const plan = planBouquet(bq({ count: 25 }));
    console.info(
      `[bouquet] 25 roses: ${count} points (max ${LIMITS.maxPoints}); density 7 -> ${plan.density.toFixed(2)}, reduced=${plan.reduced}`,
    );
    expect(count).toBeLessThanOrEqual(LIMITS.maxPoints);
    expect(plan.reduced).toBe(true);
    expect(E.validate(r).some((i) => i.severity === 'error')).toBe(false);
  });

  it('4. 7 roses generate in < 2 s', () => {
    E.generate(req()); // warm-up
    const t0 = performance.now();
    E.generate(req());
    const ms = performance.now() - t0;
    console.info(`[bouquet] 7 roses: ${ms.toFixed(0)} ms (limit 2000)`);
    expect(ms).toBeLessThan(2000);
  });

  it('5. estimatePointCount within 25% for counts 1, 7, 25', () => {
    for (const count of [1, 7, 25]) {
      const est = E.estimatePointCount(req({ count }));
      const real = E.generate(req({ count })).count;
      console.info(`[bouquet] count ${count}: estimate ${est}, real ${real}`);
      expect(Math.abs(est - real) / real).toBeLessThanOrEqual(0.25);
    }
  });

  it('6. spread 1 is a flatter, wider dome than spread 0 (v1.3: spread = dome flatness)', () => {
    const fan = (c: ReturnType<typeof E.generate>) => {
      let zmax = -Infinity;
      for (let i = 0; i < c.count; i++) zmax = Math.max(zmax, c.positions[i * 3 + 2]);
      return headSpread(c).max / zmax; // widest head distance from the Z axis / total height (min z is 0)
    };
    const lo = fan(E.generate(req({ spread: 0 })));
    const hi = fan(E.generate(req({ spread: 1 })));
    console.info(`[bouquet] fan/height: spread0 ${lo.toFixed(2)}, spread1 ${hi.toFixed(2)}`);
    expect(hi).toBeGreaterThan(lo + 0.05); // narrower range: stems stay in a tall cone
  });

  it('validate: no bouquet warning; stays on the ground', () => {
    expect(E.validate(req()).some((i) => i.path === 'bouquet')).toBe(false);
    const c = E.generate(req({ heightVariation: 1, colorVariation: 1 }));
    let minZ = Infinity;
    for (let i = 0; i < c.count; i++) minZ = Math.min(minZ, c.positions[i * 3 + 2]);
    expect(Math.abs(minZ)).toBeLessThan(1e-4);
    expect(validatePointCloud(c)).toEqual([]);
  });
});
