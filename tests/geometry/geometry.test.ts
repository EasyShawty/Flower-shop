import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIMITS, PartId, StudioError, type FlowerParams, type GenerationRequest } from '../../src/contracts/types';
import { geometryEngine as E } from '../../src/geometry';
import { validatePointCloud } from '../../src/utils/pointcloud';

const rose = (over: Partial<FlowerParams> = {}): GenerationRequest => ({
  type: 'flower',
  flower: { ...E.defaultFlowerParams('rose'), ...over },
});

function maxRadius(cloud: ReturnType<typeof E.generate>, part: number): number {
  let m = 0;
  for (let i = 0; i < cloud.count; i++) {
    if (cloud.partIds[i] !== part) continue;
    m = Math.max(m, Math.hypot(cloud.positions[i * 3], cloud.positions[i * 3 + 1]));
  }
  return m;
}

describe('geometryEngine (rose)', () => {
  it('1. default rose is contract-valid', () => {
    expect(validatePointCloud(E.generate(rose()))).toEqual([]);
  });

  it('2. deterministic; a different seed differs', () => {
    const a = E.generate(rose());
    const b = E.generate(rose());
    const c = E.generate(rose({ seed: 2 }));
    expect(Buffer.from(a.positions.buffer).equals(Buffer.from(b.positions.buffer))).toBe(true);
    expect(Buffer.from(a.positions.buffer).equals(Buffer.from(c.positions.buffer))).toBe(false);
  });

  it('3. default rose has 30k-80k points and is fast', () => {
    E.generate(rose()); // warm-up (JIT)
    const t0 = performance.now();
    const cloud = E.generate(rose());
    const ms = performance.now() - t0;
    console.info(`[perf] default rose: ${cloud.count} points in ${ms.toFixed(0)} ms (target < 500 ms)`);
    expect(cloud.count).toBeGreaterThanOrEqual(30_000);
    expect(cloud.count).toBeLessThanOrEqual(80_000);
    expect(ms).toBeLessThan(1000); // hard fail only far above the 500 ms target (CI machines vary)
  });

  it('4. uses Petal, Sepal, Stem, Leaf and Centre parts; groupIds are unique per part', () => {
    const c = E.generate(rose());
    const parts = new Set(c.partIds);
    for (const id of [PartId.Petal, PartId.Sepal, PartId.Stem, PartId.Leaf, PartId.Centre]) {
      expect(parts.has(id)).toBe(true);
    }
    const owner = new Map<number, number>();
    for (let i = 0; i < c.count; i++) {
      const prev = owner.get(c.groupIds[i]);
      if (prev === undefined) owner.set(c.groupIds[i], c.partIds[i]);
      else expect(prev).toBe(c.partIds[i]); // one group never spans two parts
    }
  });

  it('5. estimatePointCount is within 25% for densities 2, 7, 15', () => {
    for (const pointDensity of [2, 7, 15]) {
      const req = rose({ pointDensity });
      const est = E.estimatePointCount(req);
      const real = E.generate(req).count;
      expect(Math.abs(est - real) / real).toBeLessThanOrEqual(0.25);
    }
  });

  it('6. density 15, 40 petals, size 2 never exceeds maxPoints', () => {
    const req = rose({ pointDensity: 15, petalCount: 40, size: 2 });
    let count = 0;
    expect(() => {
      count = E.generate(req).count;
    }).not.toThrow();
    expect(count).toBeLessThanOrEqual(LIMITS.maxPoints);
    expect(count).toBeGreaterThan(0);
  });

  it('6b. worst-case valid request (density 15, 40 petals, 8 leaves) stays valid and under the limit', () => {
    const req = rose({ pointDensity: 15, petalCount: 40, leafCount: 8 });
    const c = E.generate(req);
    expect(c.count).toBeLessThanOrEqual(LIMITS.maxPoints);
    expect(validatePointCloud(c)).toEqual([]);
  });

  it('7. openness 1 is at least 1.5x wider than openness 0', () => {
    const closed = maxRadius(E.generate(rose({ openness: 0, stemBend: 0 })), PartId.Petal);
    const open = maxRadius(E.generate(rose({ openness: 1, stemBend: 0 })), PartId.Petal);
    console.info(`[shape] head radius closed=${closed.toFixed(3)} open=${open.toFixed(3)} ratio=${(open / closed).toFixed(2)}`);
    expect(open / closed).toBeGreaterThanOrEqual(1.5);
  });

  it('8. straight stem: head on the Z axis, lowest point at z=0', () => {
    const c = E.generate(rose({ stemBend: 0 }));
    let sx = 0;
    let sy = 0;
    let n = 0;
    let minZ = Infinity;
    for (let i = 0; i < c.count; i++) {
      minZ = Math.min(minZ, c.positions[i * 3 + 2]);
      if (c.partIds[i] === PartId.Centre) {
        sx += c.positions[i * 3];
        sy += c.positions[i * 3 + 1];
        n++;
      }
    }
    expect(Math.hypot(sx / n, sy / n)).toBeLessThan(0.1);
    expect(Math.abs(minZ)).toBeLessThan(0.02);
  });

  it('9. NaN throws INVALID_PARAM; petalCount 999 is clamped with a warning', () => {
    try {
      E.generate(rose({ openness: NaN }));
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(StudioError);
      expect((e as StudioError).code).toBe('INVALID_PARAM');
    }
    const req = rose({ petalCount: 999 });
    expect(() => E.generate(req)).not.toThrow();
    const issues = E.validate(req);
    expect(issues.some((i) => i.path === 'flower.petalCount' && i.severity === 'warning')).toBe(true);
    expect(issues.some((i) => i.severity === 'error')).toBe(false);
  });

  it('10. dev page has the required sliders and imports the engine', () => {
    const html = readFileSync('dev/geometry.html', 'utf8');
    for (const id of ['openness', 'petalCount', 'petalCurl', 'seed']) expect(html).toContain(`id="${id}"`);
    expect(html).toContain('geometry.ts');
    expect(readFileSync('dev/geometry.ts', 'utf8')).toContain('OrbitControls');
  });
});

describe('contract rules', () => {
  it('does not mutate the request', () => {
    const req = rose({ petalCount: 999 });
    const snapshot = JSON.stringify(req);
    E.generate(req);
    E.validate(req);
    E.estimatePointCount(req);
    expect(JSON.stringify(req)).toBe(snapshot);
  });

  it('validate() is [] for the defaults and never throws on garbage', () => {
    expect(E.validate(rose())).toEqual([]);
    expect(() => E.validate({ type: 'nope' } as unknown as GenerationRequest)).not.toThrow();
    expect(E.validate({ type: 'nope' } as unknown as GenerationRequest).some((i) => i.severity === 'error')).toBe(true);
    expect(E.validate(rose({ colorPrimary: 'pink' })).some((i) => i.severity === 'error')).toBe(true);
  });

  it('every parameter extreme stays contract-valid', () => {
    for (const over of [
      { petalCount: 6, leafCount: 0, pointDensity: 1, openness: 0, petalCurl: 0 },
      { petalCount: 40, leafCount: 8, pointDensity: 3, openness: 1, petalCurl: 2, stemBend: 1, stemHeight: 4, size: 0.5 },
      { petalCount: 17, colorSecondary: '#ffe08a', seed: -12345 },
    ]) {
      expect(validatePointCloud(E.generate(rose(over)))).toEqual([]);
    }
  });

  it('colour gradient: petal rims are lighter than petal bases', () => {
    const c = E.generate(rose());
    let lo = 0;
    let loN = 0;
    let hi = 0;
    let hiN = 0;
    for (let i = 0; i < c.count; i++) {
      if (c.partIds[i] !== PartId.Petal) continue;
      const lum = c.colors[i * 3] + c.colors[i * 3 + 1] + c.colors[i * 3 + 2];
      const v = c.uv[i * 2 + 1];
      if (v < 0.2) {
        lo += lum;
        loN++;
      } else if (v > 0.85) {
        hi += lum;
        hiN++;
      }
    }
    expect(hi / hiN).toBeGreaterThan(lo / loN);
  });
});
