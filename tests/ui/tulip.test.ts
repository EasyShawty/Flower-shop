import { describe, expect, it } from 'vitest';
import { DEFAULT_RENDER_STYLE, LIMITS, PartId, type GenerationRequest } from '../../src/contracts/types';
import { geometryEngine as g } from '../../src/geometry';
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
  it('survives a share link and becomes roses in a bouquet', () => {
    const defaults = { flower: g.defaultFlowerParams, bouquet: g.defaultBouquetParams };
    const out = decodeShare(encodeShare({ request: tulip(), style: DEFAULT_RENDER_STYLE }), defaults)!;
    expect(out.request).toMatchObject({ flower: { kind: 'tulip' } });
    const b = g.defaultBouquetParams();
    expect(g.validate({ type: 'bouquet', bouquet: { ...b, template: g.defaultFlowerParams('tulip') } })[0]?.severity).toBe('warning');
  });
});
