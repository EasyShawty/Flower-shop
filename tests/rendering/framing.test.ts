import { describe, expect, it } from 'vitest';
import { DEFAULT_BOUNDS, DEFAULT_VIEW_DIRECTION, computeBounds, frameDistance } from '../../src/rendering/framing';

describe('computeBounds', () => {
  it('finds the box, centre and bounding radius', () => {
    const b = computeBounds(new Float32Array([0, 0, 0, 2, 4, 6]), 2);
    expect(b.min).toEqual([0, 0, 0]);
    expect(b.max).toEqual([2, 4, 6]);
    expect(b.center).toEqual([1, 2, 3]);
    expect(b.radius).toBeCloseTo(Math.hypot(2, 4, 6) / 2, 6);
  });
  it('skips non-finite points and falls back when empty', () => {
    expect(computeBounds(new Float32Array([NaN, 0, 0, 1, 1, 1]), 2).min).toEqual([1, 1, 1]);
    expect(computeBounds(new Float32Array(0), 0)).toEqual(DEFAULT_BOUNDS);
  });
  it('never returns a zero radius (single point)', () => {
    expect(computeBounds(new Float32Array([1, 1, 1]), 1).radius).toBeGreaterThan(0);
  });
});

describe('frameDistance', () => {
  const fov = (45 * Math.PI) / 180;
  it('puts the sphere exactly inside the narrower fov (margin 1)', () => {
    const d = frameDistance(1, fov, 1, 1);
    expect(Math.asin(1 / d)).toBeCloseTo(fov / 2, 6);
  });
  it('backs off for tall (narrow) viewports and survives bad aspect', () => {
    expect(frameDistance(1, fov, 0.5)).toBeGreaterThan(frameDistance(1, fov, 2));
    expect(Number.isFinite(frameDistance(1, fov, 0))).toBe(true);
    expect(Number.isFinite(frameDistance(1, fov, NaN))).toBe(true);
  });
});

describe('DEFAULT_VIEW_DIRECTION', () => {
  it('is a unit vector looking from +x,-y,+z (Z up)', () => {
    expect(Math.hypot(...DEFAULT_VIEW_DIRECTION)).toBeCloseTo(1, 9);
    expect(DEFAULT_VIEW_DIRECTION[1]).toBeLessThan(0);
    expect(DEFAULT_VIEW_DIRECTION[2]).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// v1.4: tight framing
// ---------------------------------------------------------------------------
import { fitView } from '../../src/rendering/framing';
import { makeFakeBouquet, makeFakeCloud } from '../../src/rendering/dev/fakeCloud';

describe('fitView', () => {
  const fov = (45 * Math.PI) / 180;
  const box = (hx: number, hy: number, hz: number) => {
    const p: number[] = [];
    for (const x of [-hx, hx]) for (const y of [-hy, hy]) for (const z of [-hz, hz]) p.push(x, y, z + 1);
    return new Float32Array(p);
  };
  it('fills 70% of the shorter side and keeps everything on screen (wide and tall viewports)', () => {
    const pts = box(0.5, 0.5, 1.2); // tall object
    const wide = fitView(pts, 8, DEFAULT_VIEW_DIRECTION, fov, 1000 / 700)!;
    expect(wide.extentY).toBeCloseTo(0.7, 2);
    expect(wide.extentX).toBeLessThanOrEqual(0.92 + 1e-6);
    const tall = fitView(box(1.2, 0.5, 0.5), 8, DEFAULT_VIEW_DIRECTION, fov, 700 / 1000)!;
    expect(tall.extentX).toBeCloseTo(0.7, 2);
    expect(tall.extentY).toBeLessThanOrEqual(0.92 + 1e-6);
  });
  it('is much tighter than the bounding-sphere framing for a wide bouquet, and handles empty / degenerate input', () => {
    const c = makeFakeBouquet({ flowers: 25, totalPoints: 30_000 });
    const b = computeBounds(c.positions, c.count);
    expect(fitView(c.positions, c.count, DEFAULT_VIEW_DIRECTION, fov, 1.4)!.distance).toBeLessThan(frameDistance(b.radius, fov, 1.4) * 0.8);
    expect(fitView(new Float32Array(0), 0, DEFAULT_VIEW_DIRECTION, fov, 1)).toBeNull();
    expect(fitView(new Float32Array([1, 2, 3]), 1, DEFAULT_VIEW_DIRECTION, fov, NaN)!.distance).toBeGreaterThan(0);
    expect(fitView(box(0.5, 0.5, 1.2), 8, [0, 0, 1], fov, 1.4)!.extentY).toBeGreaterThan(0.3); // looking straight down
  });
  it('fake rose and 25-flower bouquet: reports how much of the view they fill (1000x700)', () => {
    const out: string[] = [];
    for (const [name, c] of [['1 rose', makeFakeCloud()], ['25 roses', makeFakeBouquet({ flowers: 25, totalPoints: 375_000 })]] as const) {
      const fit = fitView(c.positions, c.count, DEFAULT_VIEW_DIRECTION, fov, 1000 / 700)!;
      const old = (() => { const b = computeBounds(c.positions, c.count); return frameDistance(b.radius, fov, 1000 / 700); })();
      expect(fit.extentY).toBeCloseTo(0.7, 2);
      out.push(`${name}: height fills ${(100 * fit.extentY).toFixed(0)}% of the view height, width ${(100 * fit.extentX).toFixed(0)}% of view width; camera distance ${fit.distance.toFixed(2)} (old sphere fit ${old.toFixed(2)})`);
    }
    console.log('FRAMING\n' + out.join('\n'));
  });
});
