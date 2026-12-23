import { describe, expect, it } from 'vitest';
import { geometryEngine as g } from '../../src/geometry';
import { flowerCount, maxFlowers, withFlowerCount } from '../../src/controls/flowerCount';

const lily = { type: 'flower' as const, flower: { ...g.defaultFlowerParams('lily'), colorPrimary: '#ff8a1f' } };

describe('flower counter', () => {
  it('adds the same flower and returns to a single one', () => {
    const two = withFlowerCount(lily, 2, g);
    expect(two).toMatchObject({ type: 'bouquet', bouquet: { count: 2, template: { kind: 'lily', colorPrimary: '#ff8a1f' } } });
    expect(flowerCount(two)).toBe(2);
    expect(withFlowerCount(two, 1, g).type).toBe('flower');
  });
  it('lets tulips form a bouquet and limits words mode', () => {
    const tulip = { type: 'flower' as const, flower: g.defaultFlowerParams('tulip') };
    expect(withFlowerCount(tulip, 2, g)).toMatchObject({ bouquet: { template: { kind: 'tulip' } } });
    expect(maxFlowers('words')).toBe(2);
  });
});
