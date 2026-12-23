import { describe, expect, it } from 'vitest';
import { softBend,
  AUTO_ROTATE, BRUSH, BrushField, PART_SWAY, PointerTracker, brushOffset, brushStrength, computeFlowerPhysics, nextAutoRotate, rustleEnvelope,
} from '../../src/rendering/physics';

const touch = (speed = 2000) => {
  const f = new BrushField();
  f.add(100, 100, 40, speed, 0, brushStrength(speed), 0);
  return f;
};
const mag = (v: [number, number]) => Math.hypot(v[0], v[1]);

describe('rustle: quick, well damped', () => {
  it('peaks at ~0.11 s, has one small overshoot and is settled by 0.65 s, exactly 0 by 0.7 s', () => {
    let peak = 0, tPeak = 0, trough = 0, crossings = 0, prev = 0, settled = 0;
    for (let t = 0.001; t < 1; t += 0.001) {
      const e = rustleEnvelope(t);
      if (e > peak) { peak = e; tPeak = t; }
      trough = Math.min(trough, e);
      if (prev !== 0 && e !== 0 && Math.sign(e) !== Math.sign(prev)) crossings++;
      if (Math.abs(e) > 0.03) settled = t;
      prev = e;
    }
    expect(peak).toBeCloseTo(1, 3);
    expect(tPeak).toBeGreaterThan(0.08); expect(tPeak).toBeLessThan(0.14);
    expect(crossings).toBeLessThanOrEqual(2);
    expect(-trough).toBeLessThan(0.1); // overshoot under 10% of the swing
    expect(settled).toBeLessThan(0.65);
    expect(rustleEnvelope(0.7)).toBe(0); expect(rustleEnvelope(-1)).toBe(0);
    console.log(`RUSTLE peak at ${tPeak.toFixed(2)} s, overshoot ${(-trough * 100).toFixed(1)}%, below 3% after ${settled.toFixed(2)} s`);
  });
});

describe('brush: only what the pointer passes moves', () => {
  it('moves points under the touch, not points outside its radius', () => {
    const f = touch();
    expect(mag(brushOffset(f, 100, 100, 0, 5, 0.15))).toBeGreaterThan(0.02);
    expect(brushOffset(f, 141, 100, 0, 5, 0.15)).toEqual([0, 0]);
    expect(brushOffset(f, 100, 400, 0, 5, 0.15)).toEqual([0, 0]);
    expect(mag(brushOffset(f, 130, 100, 0, 5, 0.15))).toBeLessThan(mag(brushOffset(f, 105, 100, 0, 5, 0.15)));
  });
  it('stems barely move; faster is stronger but capped, also when touches overlap', () => {
    const f = touch();
    expect(mag(brushOffset(f, 100, 100, 1, 5, 0.15))).toBeLessThan(mag(brushOffset(f, 100, 100, 0, 5, 0.15)) * 0.13);
    expect(PART_SWAY[1]).toBeLessThan(0.15);
    expect(brushStrength(200)).toBe(0);
    expect(brushStrength(600)).toBeLessThan(brushStrength(1500));
    expect(brushStrength(1e6)).toBe(1);
    const many = new BrushField();
    for (let i = 0; i < 40; i++) many.add(100, 100, 40, 3000, 0, 1, i * 0.2 - 8 + 8 * (i > 27 ? 1 : 0) * 0);
    const full = new BrushField();
    for (let i = 0; i < BRUSH.maxStamps; i++) full.add(100 + (i % 2) * 25, 100, 40, 3000, 0, 1, i * 0.001);
    expect(mag(brushOffset(full, 110, 100, 0, 5, 0.12))).toBeLessThanOrEqual(BRUSH.maxDisplacement * PART_SWAY[0] + 1e-9);
    expect(full.count).toBeLessThanOrEqual(BRUSH.maxStamps);
  });
  it('sleeps: every touch expires after 0.7 s and costs nothing afterwards', () => {
    const f = touch();
    expect(f.update(0.5)).toBe(true);
    expect(f.update(0.71)).toBe(false);
    expect(f.count).toBe(0);
    expect(brushOffset(f, 100, 100, 0, 1, 0.8)).toEqual([0, 0]);
  });
  it('slow movement or no movement adds no touch; pointer tracker measures speed', () => {
    const f = new BrushField();
    expect(f.add(1, 1, 20, 100, 0, brushStrength(100), 0)).toBe(false);
    expect(f.add(1, 1, 20, 0, 0, 1, 0)).toBe(false);
    const t = new PointerTracker();
    t.move(0, 0, 0); t.move(20, 0, 16); t.move(40, 0, 32);
    expect(t.velocity(40).speed).toBeGreaterThan(BRUSH.speedMin);
    expect(t.velocity(500).speed).toBe(0);
  });
});

describe('flower pivots and heads', () => {
  it('pivot = lowest point (stem base), head = petal centroid; works for a single flower (slot 0)', () => {
    const pos = new Float32Array([0, 0, 0, 0.01, 0, 0.005, 0, 0, 1, 0.1, 0, 2, -0.1, 0, 2]);
    const parts = [1, 1, 1, 0, 0];
    const p = computeFlowerPhysics(pos, parts, [0, 0, 0, 0, 0], 5);
    expect(p[0].exists).toBe(true);
    expect(p[0].pivotZ).toBe(0);
    expect(p[0].height).toBe(2);
    expect(p[0].headZ).toBeCloseTo(2, 6);
    expect(p[0].headRadius).toBeCloseTo(1.2 * 0.1, 6);
    expect(p[1].exists).toBe(false);
  });
});

describe('auto-rotate pause', () => {
  it('0 while the pointer is down and for 2 s after, then ramps smoothly to 1 within 0.6 s', () => {
    let s = { factor: 1, sinceUpMs: 1e9 };
    s = nextAutoRotate(s, true, 16);
    expect(s.factor).toBe(0);
    for (let t = 16; t < AUTO_ROTATE.pauseAfterUpMs; t += 16) { s = nextAutoRotate(s, false, 16); expect(s.factor).toBe(0); }
    const ramp: number[] = [];
    for (let t = 0; t < 700; t += 16) { s = nextAutoRotate(s, false, 16); ramp.push(s.factor); }
    for (let i = 1; i < ramp.length; i++) expect(ramp[i]).toBeGreaterThanOrEqual(ramp[i - 1]);
    expect(ramp[0]).toBeLessThan(0.1);
    expect(ramp[ramp.length - 1]).toBe(1);
    s = nextAutoRotate(s, true, 16);
    expect(s.factor).toBe(0);
  });
});


describe('soft petal bend', () => {
  it('holds the base and moves the tip most', () => {
    const w = softBend([0, 0, 0, 1, 0, 0, 2, 0, 0, -1, 0, 0], [0, 0, 0, 0], [1, 1, 1, 2], [0, 0, 0, 0], 4);
    expect(w[3]).toBe(2);
    expect(w[11]).toBe(3);
  });
});
