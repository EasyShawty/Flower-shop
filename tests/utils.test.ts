import { describe, expect, it } from 'vitest';
import { LIMITS, StudioError, type PointCloud } from '../src/contracts/types';
import { createRng } from '../src/utils/rng';
import {
  allocPointCloud,
  mergePointClouds,
  transformPointCloud,
  validatePointCloud,
} from '../src/utils/pointcloud';

/** A contract-valid cloud: points on a unit sphere, one group. */
function sphereCloud(count: number, groupId = 0): PointCloud {
  const c = allocPointCloud(count);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const z = 1 - ((i + 0.5) / count) * 2;
    const r = Math.sqrt(1 - z * z);
    const a = i * golden;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    c.positions.set([x, y, z], i * 3);
    c.normals.set([x, y, z], i * 3);
    // tangent = normalised (−y, x, 0); fall back at the poles
    const tl = Math.hypot(y, x) || 1;
    c.tangents.set([-y / tl, x / tl, 0], i * 3);
    c.colors.set([0.5, 0.5, 0.5], i * 3);
    c.uv.set([0.5, i / count], i * 2);
    c.partIds[i] = 0;
    c.groupIds[i] = groupId;
  }
  return c;
}

describe('rng', () => {
  it('is deterministic for the same seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
  });

  it('differs for different seeds', () => {
    expect(createRng(1).next()).not.toBe(createRng(2).next());
  });

  it('stays within range', () => {
    const r = createRng(7);
    for (let i = 0; i < 1000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      const n = r.int(3, 5);
      expect([3, 4, 5]).toContain(n);
    }
  });

  it('fork does not depend on how many numbers were already drawn', () => {
    const a = createRng(9);
    const b = createRng(9);
    for (let i = 0; i < 50; i++) b.next();
    expect(a.fork('petal-3').next()).toBe(b.fork('petal-3').next());
    expect(a.fork('petal-3').next()).not.toBe(a.fork('petal-4').next());
  });
});

describe('pointcloud', () => {
  it('accepts a well-formed cloud', () => {
    expect(validatePointCloud(sphereCloud(500))).toEqual([]);
  });

  it('catches NaN positions, non-unit normals and bad colours', () => {
    const c = sphereCloud(10);
    c.positions[4] = Number.NaN;
    c.normals[6] = 5;
    c.colors[0] = 2;
    const problems = validatePointCloud(c).join('\n');
    expect(problems).toContain('positions are finite');
    expect(problems).toContain('normals are unit length');
    expect(problems).toContain('colors are within 0..1');
  });

  it('catches mismatched array lengths', () => {
    const c = sphereCloud(10);
    c.uv = new Float32Array(3);
    expect(validatePointCloud(c)[0]).toContain('uv.length');
  });

  it('merges clouds and keeps groupIds unique', () => {
    const merged = mergePointClouds([sphereCloud(5, 0), sphereCloud(7, 0)]);
    expect(merged.count).toBe(12);
    expect(new Set(merged.groupIds).size).toBe(2);
    expect(validatePointCloud(merged)).toEqual([]);
  });

  it('refuses to merge past the point limit', () => {
    const big = allocPointCloud(LIMITS.maxPoints);
    try {
      mergePointClouds([big, allocPointCloud(1)]);
      expect.unreachable('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(StudioError);
      expect((e as StudioError).code).toBe('POINT_LIMIT_EXCEEDED');
    }
  });

  it('transforms: translate and 90 degree rotation about Z (column-major)', () => {
    const c = allocPointCloud(1);
    c.positions.set([1, 0, 0]);
    c.normals.set([1, 0, 0]);
    c.tangents.set([0, 1, 0]);
    // rotate +90 deg about Z, then translate (0,0,5)
    const m = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 5, 1];
    const t = transformPointCloud(c, m);
    expect(Array.from(t.positions)).toEqual([0, 1, 5]);
    expect(Array.from(t.normals).map(Math.round)).toEqual([0, 1, 0]);
    expect(Array.from(t.tangents).map(Math.round)).toEqual([-1, 0, 0]);
    // original untouched
    expect(Array.from(c.positions)).toEqual([1, 0, 0]);
  });
});
