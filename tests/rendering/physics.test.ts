import { describe, expect, it } from 'vitest';
import {
  AUTO_ROTATE, PHYS, PointerTracker, addImpulse, bendOffset, computeFlowerPhysics, createSprings, impulseCoefficients,
  nextAutoRotate, pointerImpulseScale, stepSprings,
} from '../../src/rendering/physics';
import { MAX_FLOWERS } from '../../src/rendering/lod';

const run = (s: ReturnType<typeof createSprings>, seconds: number, dt = 1 / 60) => { for (let t = 0; t < seconds; t += dt) stepSprings(s, dt); };

describe('spring', () => {
  it('a hit swings out, settles within ~1.2 s and then sleeps', () => {
    const s = createSprings();
    addImpulse(s, 0, 1, 0, PHYS.impulseV);
    let peak = 0;
    for (let t = 0; t < 1.2; t += 1 / 60) { stepSprings(s, 1 / 60); peak = Math.max(peak, Math.abs(s.tx[0])); }
    expect(peak).toBeGreaterThan(0.15);
    expect(peak).toBeLessThanOrEqual(PHYS.maxTilt + 1e-6);
    expect(Math.abs(s.tx[0])).toBeLessThan(0.03); // settled after 1.2 s
    run(s, 1.5);
    expect(s.awake).toBe(false);
    expect(s.tx[0]).toBe(0);
    console.log(`SPRING full-speed hit: peak tilt ${peak.toFixed(3)} rad, |tx| at 1.2 s ${Math.abs(s.tx[0]).toExponential(1)}`);
  });
  it('is stable with huge dt spikes, repeated impulses, NaN input and the tilt cap', () => {
    const s = createSprings();
    for (let i = 0; i < 200; i++) {
      addImpulse(s, i % 3, Math.cos(i), Math.sin(i), 50);
      stepSprings(s, i % 7 === 0 ? 5 : i % 5 === 0 ? NaN : 0.016);
      for (let f = 0; f < MAX_FLOWERS; f++) {
        expect(Number.isFinite(s.tx[f] + s.ty[f] + s.vx[f] + s.vy[f])).toBe(true);
        expect(Math.hypot(s.tx[f], s.ty[f])).toBeLessThanOrEqual(PHYS.maxTilt + 1e-4);
      }
    }
    run(s, 4);
    expect(s.awake).toBe(false);
  });
  it('same result for 30, 60 and 144 fps frame steps (fixed sub-steps)', () => {
    const at = (dt: number) => { const s = createSprings(); addImpulse(s, 0, 1, 0, 2); run(s, 0.5, dt); return s.tx[0]; };
    expect(Math.abs(at(1 / 30) - at(1 / 144))).toBeLessThan(0.01);
    expect(Math.abs(at(1 / 60) - at(1 / 144))).toBeLessThan(0.01);
  });
  it('sleeps immediately with no impulse and ignores zero direction', () => {
    const s = createSprings();
    stepSprings(s, 1);
    addImpulse(s, 0, 0, 0, 5);
    expect(s.awake).toBe(false);
  });
});

describe('bend', () => {
  it('is exactly 0 at and below the pivot, grows with height squared, head moves most', () => {
    expect(bendOffset(0, 0.4, 0.2, 0.5)).toEqual([0, 0, -0]);
    expect(bendOffset(-1, 0.4, 0.2, 0.5)).toEqual([0, 0, -0]);
    const a = bendOffset(0.5, 0.3, 0, 1 / 2), b = bendOffset(1, 0.3, 0, 1 / 2), c = bendOffset(2, 0.3, 0, 1 / 2);
    expect(b[0] / a[0]).toBeCloseTo(4, 9);
    expect(c[0]).toBeCloseTo(0.3 * 2, 9); // head (h = height) moves tx * height
    expect(c[0]).toBeGreaterThan(b[0]);
    expect(c[2]).toBeLessThan(0); // shortening keeps the length roughly
  });
});

describe('impulse rules', () => {
  it('speed threshold 600 px/s, scaled by min(speed, 3000)/3000', () => {
    expect(pointerImpulseScale(599)).toBe(0);
    expect(pointerImpulseScale(600)).toBe(0);
    expect(pointerImpulseScale(1500)).toBeCloseTo(0.5, 9);
    expect(pointerImpulseScale(9000)).toBe(1);
    expect(pointerImpulseScale(NaN)).toBe(0);
  });
  it('hit within 1.1 head radii, neighbours within one head radius get 30%, others 0', () => {
    const heads = [{ sx: 100, sy: 100, r: 40 }, { sx: 130, sy: 100, r: 40 }, { sx: 300, sy: 100, r: 40 }, null];
    const c = impulseCoefficients(heads, 100 - 44, 100); // exactly 1.1 r from head 0
    expect(c).toEqual([1, 0.3, 0, 0]);
    expect(impulseCoefficients(heads, 55.5, 100)[0]).not.toBe(1);
    expect(impulseCoefficients(heads, 500, 500)).toEqual([0, 0, 0, 0]);
  });
  it('pointer tracker: speed from moves, 0 when stale or outside', () => {
    const t = new PointerTracker();
    t.move(0, 0, 0); t.move(20, 0, 16); t.move(40, 0, 32);
    expect(t.velocity(40).speed).toBeGreaterThan(PHYS.speedThreshold);
    expect(t.velocity(500).speed).toBe(0);
    t.leave();
    expect(t.velocity(40).speed).toBe(0);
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

describe('slow frames (software GL, 5 fps)', () => {
  it('simulated time keeps up with real time and the spring still sleeps within about 2.5 s', () => {
    const s = createSprings();
    addImpulse(s, 0, 1, 0, PHYS.impulseV);
    let t = 0;
    while (s.awake && t < 6) { stepSprings(s, 0.2); t += 0.2; } // 200 ms frames: NOT slowed by the old 0.1 s clamp
    expect(s.awake).toBe(false);
    expect(t).toBeLessThan(2.5);
    const fast = createSprings();
    addImpulse(fast, 0, 1, 0, PHYS.impulseV);
    let t2 = 0;
    while (fast.awake && t2 < 6) { stepSprings(fast, 1 / 60); t2 += 1 / 60; }
    console.log(`SLEEP TIME: 5 fps ${t.toFixed(1)} s vs 60 fps ${t2.toFixed(2)} s (real time)`);
    expect(Math.abs(t - t2)).toBeLessThan(0.5);
  });
  it('a tilt of 0.00025 rad with a small velocity counts as asleep', () => {
    const s = createSprings();
    s.tx[0] = 0.00025; s.vx[0] = 0.002; s.awake = true;
    stepSprings(s, 0.0001);
    expect(s.awake).toBe(false);
  });
});
