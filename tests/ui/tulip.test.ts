import { describe, expect, it } from 'vitest';
import { DEFAULT_RENDER_STYLE, LIMITS, PartId, type GenerationRequest } from '../../src/contracts/types';
import { geometryEngine as g } from '../../src/geometry';
import { canRestore } from '../../src/controls/quiet';
import { parsePrompt } from '../../src/ai/parsePrompt';
import { BUILT_IN_DEFAULTS } from '../../src/ai/defaults';
import { decodeShare, encodeShare } from '../../src/controls/shareLink';

const tulip = (over = {}): GenerationRequest => ({ type: 'flower', flower: { ...g.defaultFlowerParams('tulip'), ...over } });

describe('tulip', () => {
  it('has 6 petals, finite points and an exact estimate', () => {
    const cloud = g.generate(tulip());
    expect(cloud.count).toBe(g.estimatePointCount(tulip()));
    expect(cloud.positions.every(Number.isFinite)).toBe(true);
    const petals = new Set<number>();
    for (let i = 0; i < cloud.count; i++) if (cloud.partIds[i] === PartId.Petal) petals.add(cloud.groupIds[i]!);
    expect(petals.size).toBe(6);
  });
  it('stays under the point limit and works without leaves', () => {
    expect(g.generate(tulip({ pointDensity: 15, leafCount: 0 })).count).toBeLessThanOrEqual(LIMITS.maxPoints);
  });
  it('survives a share link and works in a bouquet', () => {
    const defaults = { flower: g.defaultFlowerParams, bouquet: g.defaultBouquetParams };
    const out = decodeShare(encodeShare({ request: tulip(), style: DEFAULT_RENDER_STYLE }), defaults)!;
    expect(out.request).toMatchObject({ flower: { kind: 'tulip' } });
    const b = g.defaultBouquetParams();
    expect(g.validate({ type: 'bouquet', bouquet: { ...b, template: { ...g.defaultFlowerParams('tulip'), pointDensity: 4 } } })).toEqual([]);
    const posy: GenerationRequest = { type: 'bouquet', bouquet: { ...b, count: 7, template: { ...g.defaultFlowerParams('tulip'), pointDensity: 4 } } };
    const cloud = g.generate(posy);
    expect(cloud.count).toBe(g.estimatePointCount(posy));
    expect(cloud.positions.every(Number.isFinite)).toBe(true);
    expect(new Set(cloud.flowerIds).size).toBe(7);
    expect(parsePrompt('a bouquet of tulips', BUILT_IN_DEFAULTS).request).toMatchObject({ bouquet: { template: { kind: 'tulip' } } });
  });
});

it('offers restore when only the ribbon is off', () => {
  expect(canRestore({ plucked: 0, ribbonOff: true })).toBe(true);
});
