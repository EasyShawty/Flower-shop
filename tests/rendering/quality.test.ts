import { describe, expect, it } from 'vitest';
import {
  AUTO, QUALITY_PARAMS, RES, initialQualityState, nextQuality, nextResolutionScale, quantizeScale,
  type QualityState,
} from '../../src/rendering/quality';

function run(state: QualityState, ms: number, seconds: number): QualityState {
  let s = state;
  for (let t = 0; t < seconds * 1000; t += ms) s = nextQuality(s, ms);
  return s;
}

describe('nextQuality', () => {
  it('starts at high (medium on small screens, never above medium there)', () => {
    expect(initialQualityState(false).level).toBe('high');
    expect(initialQualityState(true).level).toBe('medium');
    expect(run(initialQualityState(true), 5, 60).level).toBe('medium');
  });
  it('steps down when the median of 30 frames is above 20 ms, one level per full window, and stops at low', () => {
    let s = initialQualityState(false);
    const levels: string[] = [];
    for (let i = 0; i < 100; i++) { s = nextQuality(s, 30); if (levels[levels.length - 1] !== s.level) levels.push(s.level); }
    expect(levels).toEqual(['high', 'medium', 'low']);
  });
  it('one slow frame or a short hitch does not step down', () => {
    let s = initialQualityState(false);
    for (let i = 0; i < 200; i++) s = nextQuality(s, i % 10 === 0 ? 60 : 12);
    expect(s.level).toBe('high');
  });
  it('steps up only after 3 s below 11 ms and after the up-block; max needs a fast start', () => {
    // Slow for a while, then fast.
    let s = run(initialQualityState(false), 30, 2); // -> low (slow start, so max is not allowed)
    expect(s.level).toBe('low');
    expect(s.maxAllowed).toBe(false);
    const steps: Array<[number, string]> = [];
    let prev = s.level;
    for (let i = 0; i < 20000; i++) { s = nextQuality(s, 6); if (s.level !== prev) { steps.push([Math.round(s.t), s.level]); prev = s.level; } }
    expect(steps.map((x) => x[1])).toEqual(['medium', 'high']); // never 'max'
    expect(steps[0][0]).toBeGreaterThanOrEqual(AUTO.initialBlockMs);
    expect(steps[1][0] - steps[0][0]).toBeGreaterThanOrEqual(AUTO.fastHoldMs);
    console.log('QUALITY slow->fast sequence (t ms, level):', JSON.stringify(steps));
  });
  it("reaches 'max' when the first 60 frames were under 8 ms and it stays fast", () => {
    const s = run(initialQualityState(false), 5, 20);
    expect(s.maxAllowed).toBe(true);
    expect(s.level).toBe('max');
  });
  it('hysteresis: a failed step up steps back down and blocks the next attempt for longer', () => {
    let s = run(initialQualityState(false), 30, 2); // low
    s = run(s, 6, 14); // fast long enough: up to medium
    expect(s.level).not.toBe('low');
    const upAt = s.upBlockedUntil;
    s = run(s, 30, 2); // slow again: down
    expect(s.level).toBe('low');
    expect(s.upBlockedUntil).toBeGreaterThan(upAt);
    expect(s.backoff).toBeGreaterThan(AUTO.initialBlockMs);
    const flips: string[] = [];
    let prev = s.level;
    for (let i = 0; i < 4000; i++) { s = nextQuality(s, 6); if (s.level !== prev) { flips.push(s.level); prev = s.level; } }
    expect(flips.length).toBeLessThanOrEqual(2);
  });
  it('quality parameters are ordered', () => {
    expect(QUALITY_PARAMS.low.minScale).toBeLessThan(QUALITY_PARAMS.max.minScale);
    expect(QUALITY_PARAMS.low.dprCap).toBeLessThanOrEqual(QUALITY_PARAMS.high.dprCap);
    expect(QUALITY_PARAMS.low.minScale).toBeGreaterThanOrEqual(0.6);
    expect(QUALITY_PARAMS.high.dprCap).toBeLessThanOrEqual(2);
  });
});

describe('resolution drop', () => {
  const frame = 16;
  it('drops at once while moving, holds 250 ms, and is back at exactly 1 within 300 ms', () => {
    let s = { scale: 1, sinceMoveMs: 1e9 };
    s = nextResolutionScale(s, true, frame, 0.7);
    expect(s.scale).toBe(0.7);
    for (let t = frame; t <= 320; t += frame) {
      s = nextResolutionScale(s, false, frame, 0.7);
      if (t <= 240) expect(s.scale).toBeCloseTo(0.7, 9);
      if (t >= 300) expect(quantizeScale(s.scale)).toBe(1);
    }
  });
  it('slow frames cannot undo the drop in one step: it stays for at least two still frames (13b)', () => {
    for (const ms of [200, 400, 1000]) {
      let s = nextResolutionScale({ scale: 1, sinceMoveMs: 1e9 }, true, ms, 0.8);
      expect(quantizeScale(s.scale)).toBe(0.8);
      s = nextResolutionScale(s, false, ms, 0.8);
      s = nextResolutionScale(s, false, ms, 0.8);
      expect(quantizeScale(s.scale)).toBe(0.8);
      s = nextResolutionScale(s, false, ms, 0.8);
      expect(quantizeScale(s.scale)).toBe(1);
    }
  });
  it("level max never drops; a movement resets the hold", () => {
    expect(nextResolutionScale({ scale: 1, sinceMoveMs: 1e9 }, true, 16, QUALITY_PARAMS.max.minScale).scale).toBe(1);
    let s = nextResolutionScale({ scale: 0.7, sinceMoveMs: 0 }, false, 200, 0.7);
    s = nextResolutionScale(s, true, 16, 0.7);
    s = nextResolutionScale(s, false, 200, 0.7);
    expect(s.scale).toBeCloseTo(0.7, 9);
    expect(RES.holdMs).toBe(250);
  });
  it('quantizes to 0.05 steps and snaps near 1', () => {
    expect(quantizeScale(0.974)).toBe(0.95);
    expect(quantizeScale(0.98)).toBe(1);
    expect(quantizeScale(0.62)).toBe(0.6);
  });
});
