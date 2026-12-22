/** Quality levels, the auto-quality state machine and the resolution-drop ramp (pure, no DOM). */
export type QualityLevel = 'low' | 'medium' | 'high' | 'max';
export const QUALITY_LEVELS: readonly QualityLevel[] = ['low', 'medium', 'high', 'max'];

export const QUALITY_PARAMS: Record<QualityLevel, { minScale: number; targetPpp: number; dprCap: number }> = {
  low: { minScale: 0.6, targetPpp: 0.8, dprCap: 1 },
  medium: { minScale: 0.7, targetPpp: 1.1, dprCap: 1.5 },
  high: { minScale: 0.8, targetPpp: 1.5, dprCap: 2 },
  max: { minScale: 1.0, targetPpp: 2.5, dprCap: 2 },
};

export const AUTO = {
  windowFrames: 30,
  slowMs: 20,
  fastMs: 11,
  fastHoldMs: 3000,
  earlyFrames: 60,
  earlyWarmup: 5,
  earlyMaxMs: 8,
  initialBlockMs: 10_000,
  maxBlockMs: 60_000,
  failedUpMs: 30_000,
} as const;

export interface QualityState {
  level: QualityLevel;
  /** Highest level auto may reach ('medium' on small/touch screens). */
  maxLevel: QualityLevel;
  /** Milliseconds since load, summed from frame times. */
  t: number;
  frames: number;
  window: number[];
  early: number[];
  /** null until the first 60 frames have been seen. */
  maxAllowed: boolean | null;
  fastMs: number;
  upBlockedUntil: number;
  /** Length of the current up-block; doubles when a step up fails (is followed by a step down within 30 s). */
  backoff: number;
  /** Time of the last step up that has not yet been followed by a step down. */
  lastUpAt: number;
}

export function initialQualityState(smallScreen: boolean): QualityState {
  return {
    level: smallScreen ? 'medium' : 'high',
    maxLevel: smallScreen ? 'medium' : 'max',
    t: 0, frames: 0, window: [], early: [], maxAllowed: null, fastMs: 0, upBlockedUntil: 0,
    backoff: AUTO.initialBlockMs, lastUpAt: Number.NEGATIVE_INFINITY,
  };
}

const median = (a: readonly number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  return s.length === 0 ? 0 : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const idx = (l: QualityLevel) => QUALITY_LEVELS.indexOf(l);

/**
 * Feed one frame time (ms). Steps down when the median of the last 30 frames is above 20 ms; steps up after the median
 * has stayed below 11 ms for 3 s. 'max' needs the first 60 frames after load to have been fast (p90 < 8 ms, ignoring a
 * 5-frame warm-up). Hysteresis: a step down blocks stepping up for 10 s; if that step down comes within 30 s of a
 * step up (the step up failed), the block doubles (20 s, 40 s, up to 60 s).
 */
export function nextQuality(state: QualityState, frameMs: number): QualityState {
  const s: QualityState = { ...state, window: [...state.window], early: [...state.early] };
  s.t += frameMs;
  s.frames += 1;

  if (s.frames <= AUTO.earlyFrames) {
    s.early.push(frameMs);
    if (s.frames === AUTO.earlyFrames) {
      const sorted = s.early.slice(AUTO.earlyWarmup).sort((a, b) => a - b);
      const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];
      s.maxAllowed = p90 < AUTO.earlyMaxMs;
    }
  }

  s.window.push(frameMs);
  if (s.window.length > AUTO.windowFrames) s.window.shift();
  if (s.window.length < AUTO.windowFrames) return s;

  const m = median(s.window);
  if (m > AUTO.slowMs && idx(s.level) > 0) {
    s.level = QUALITY_LEVELS[idx(s.level) - 1];
    s.window = [];
    s.fastMs = 0;
    if (s.t - s.lastUpAt < AUTO.failedUpMs) s.backoff = Math.min(AUTO.maxBlockMs, s.backoff * 2); // the step up failed
    s.lastUpAt = Number.NEGATIVE_INFINITY;
    s.upBlockedUntil = s.t + s.backoff;
    return s;
  }
  s.fastMs = m < AUTO.fastMs ? s.fastMs + frameMs : 0;
  if (s.fastMs >= AUTO.fastHoldMs && s.t >= s.upBlockedUntil && idx(s.level) < idx(s.maxLevel)) {
    const target = QUALITY_LEVELS[idx(s.level) + 1];
    if (target !== 'max' || s.maxAllowed === true) {
      s.level = target;
      s.window = [];
      s.fastMs = 0;
      s.lastUpAt = s.t;
    }
  }
  return s;
}

// ---------------------------------------------------------------------------
// Resolution drop while the view moves
// ---------------------------------------------------------------------------

export const RES = { holdMs: 250, holdFrames: 3, rampMs: 30 } as const;

export interface ResState {
  scale: number;
  /** Time since the view last moved. */
  sinceMoveMs: number;
  /** Consecutive still frames since the view last moved (slow frames must not expire the hold in one step). */
  stillFrames?: number;
}

/**
 * While moving: drop to `minScale` at once. Recover only when the view has been still for 250 ms AND at least 3 frames,
 * so a drop stays visible even when a single frame takes longer than the hold time.
 */
export function nextResolutionScale(s: ResState, moving: boolean, dtMs: number, minScale: number): ResState {
  const lo = Math.min(1, Math.max(0.3, minScale));
  if (moving) return { scale: lo, sinceMoveMs: 0, stillFrames: 0 };
  const since = s.sinceMoveMs + dtMs;
  const still = (s.stillFrames ?? 0) + 1;
  if (since < RES.holdMs || still < RES.holdFrames) return { scale: Math.max(lo, s.scale), sinceMoveMs: since, stillFrames: still };
  const span = Math.max(1 - lo, 0.05);
  return { scale: Math.min(1, Math.max(lo, s.scale) + (dtMs * span) / RES.rampMs), sinceMoveMs: since, stillFrames: still };
}

/** Snap to steps of 0.05 so the canvas is not resized every frame; 1 is reached exactly. */
export function quantizeScale(scale: number): number {
  return scale >= 0.975 ? 1 : Math.round(scale * 20) / 20;
}
