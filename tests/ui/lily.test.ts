import { describe, expect, it } from 'vitest';
import { mockGeometry, mockGeometryNoLily } from '../../src/components/dev/mocks';
import { lilySupported } from '../../src/controls/lily';
import type { GeometryEngine } from '../../src/contracts/types';

describe('lily feature detection', () => {
  it('true for an engine that supports lily (mock without the warning)', () => {
    expect(mockGeometry.validate({ type: 'flower', flower: mockGeometry.defaultFlowerParams('lily') })).toEqual([]);
    expect(lilySupported(mockGeometry)).toBe(true);
  });
  it('false for an engine that reports NOT_IMPLEMENTED for lily', () => {
    const issues = mockGeometryNoLily.validate({ type: 'flower', flower: mockGeometryNoLily.defaultFlowerParams('lily') });
    expect(issues.some((i) => /NOT_IMPLEMENTED/.test(i.message))).toBe(true);
    expect(lilySupported(mockGeometryNoLily)).toBe(false);
  });
  it('unrelated warnings do not count as "not implemented"', () => {
    const g: Pick<GeometryEngine, 'validate' | 'defaultFlowerParams'> = {
      defaultFlowerParams: mockGeometry.defaultFlowerParams,
      validate: () => [{ path: 'flower.petalCount', message: 'outside 6..40; will be clamped', severity: 'warning' }],
    };
    expect(lilySupported(g)).toBe(true);
  });
  it('is false (not an exception) if the engine throws while checking', () => {
    expect(lilySupported({ defaultFlowerParams: mockGeometry.defaultFlowerParams, validate: () => { throw new Error('boom'); } })).toBe(false);
    expect(lilySupported({ defaultFlowerParams: () => { throw new Error('no lily'); }, validate: () => [] })).toBe(false);
  });
  it('only the lily request is checked: a rose-only warning does not hide lilies', () => {
    const g: Pick<GeometryEngine, 'validate' | 'defaultFlowerParams'> = {
      defaultFlowerParams: mockGeometry.defaultFlowerParams,
      validate: (r) => (r.type === 'flower' && r.flower.kind === 'lily' ? [] : [{ path: 'x', message: 'NOT_IMPLEMENTED rose', severity: 'warning' }]),
    };
    expect(lilySupported(g)).toBe(true);
  });
});
