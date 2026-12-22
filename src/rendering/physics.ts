/**
 * Mouse physics, pure (no three.js, no DOM). Every flower is a damped spring with a tilt (tx, ty) in MODEL space, so
 * auto-rotate and orbiting cannot break it. The bend is applied to points as a function of their height above the
 * flower's pivot (its lowest point): the displacement grows with height squared, so the head moves most.
 * `bendOffset` is mirrored 1:1 in the vertex shader (shaders.ts) and used on the CPU by ASCII mode.
 */
import { MAX_FLOWERS, flowerSlot } from './lod';

export const PHYS = {
  /** Natural frequency (rad/s) and damping ratio: peak ~0.55 s after a hit, settled (<2%) in ~1.1 s. */
  omega: 8,
  zeta: 0.45,
  maxTilt: 0.5,
  substep: 1 / 90,
  /** Longest real time simulated in one call (about 22 sub-steps); a slower frame is caught up, not slowed down. */
  maxDt: 0.25,
  /** Sleep when every tilt is below sleepPos and every velocity below sleepVel (about omega x sleepPos). */
  sleepPos: 5e-4,
  sleepVel: 5e-3,
  /** Velocity added by a full-speed hit, in tilt units per second (gives a ~0.25 rad swing). */
  impulseV: 3.0,
  speedThreshold: 600,
  speedCap: 3000,
  /** A pointer within this many head radii (screen space) of a head hits that flower. */
  headReach: 1.1,
  neighbourScale: 0.3,
} as const;

export interface SpringState {
  tx: Float32Array;
  ty: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  awake: boolean;
}

export function createSprings(): SpringState {
  return {
    tx: new Float32Array(MAX_FLOWERS), ty: new Float32Array(MAX_FLOWERS),
    vx: new Float32Array(MAX_FLOWERS), vy: new Float32Array(MAX_FLOWERS), awake: false,
  };
}

export function resetSprings(s: SpringState): void {
  s.tx.fill(0); s.ty.fill(0); s.vx.fill(0); s.vy.fill(0);
  s.awake = false;
}

/** Add velocity along the unit direction (dx, dy). `amount` is in tilt units per second. */
export function addImpulse(s: SpringState, flower: number, dx: number, dy: number, amount: number): void {
  const f = flowerSlot(flower);
  const l = Math.hypot(dx, dy);
  if (!(l > 1e-9) || !Number.isFinite(amount)) return;
  s.vx[f] += (dx / l) * amount;
  s.vy[f] += (dy / l) * amount;
  s.awake = true;
}

/** Advance by `dtSec` (capped at 0.25 s of real time) in fixed 1/90 s semi-implicit Euler sub-steps: stable for any frame spike. */
export function stepSprings(s: SpringState, dtSec: number): void {
  if (!s.awake) return;
  let dt = Number.isFinite(dtSec) ? Math.min(Math.max(dtSec, 0), PHYS.maxDt) : 0;
  const k = PHYS.omega * PHYS.omega, c = 2 * PHYS.zeta * PHYS.omega;
  let moving = false;
  while (dt > 1e-9) {
    const h = Math.min(PHYS.substep, dt);
    dt -= h;
    for (let f = 0; f < MAX_FLOWERS; f++) {
      let tx = s.tx[f], ty = s.ty[f], vx = s.vx[f], vy = s.vy[f];
      vx += (-k * tx - c * vx) * h;
      vy += (-k * ty - c * vy) * h;
      tx += vx * h;
      ty += vy * h;
      const m = Math.hypot(tx, ty);
      if (m > PHYS.maxTilt) {
        const sc = PHYS.maxTilt / m;
        tx *= sc; ty *= sc;
        const out = (vx * tx + vy * ty) / PHYS.maxTilt; // outward speed
        if (out > 0) { vx -= (tx / PHYS.maxTilt) * out; vy -= (ty / PHYS.maxTilt) * out; }
      }
      s.tx[f] = tx; s.ty[f] = ty; s.vx[f] = vx; s.vy[f] = vy;
    }
  }
  for (let f = 0; f < MAX_FLOWERS; f++) {
    if (!Number.isFinite(s.tx[f] + s.ty[f] + s.vx[f] + s.vy[f])) { s.tx[f] = s.ty[f] = s.vx[f] = s.vy[f] = 0; }
    if (Math.abs(s.tx[f]) > PHYS.sleepPos || Math.abs(s.ty[f]) > PHYS.sleepPos || Math.abs(s.vx[f]) > PHYS.sleepVel || Math.abs(s.vy[f]) > PHYS.sleepVel) moving = true;
  }
  if (!moving) resetSprings(s); // everything below epsilon: snap to rest and sleep
}

/** Model-space displacement of a point `h` above the pivot. 0 at the pivot; grows with h^2; keeps the length roughly. */
export function bendOffset(h: number, tx: number, ty: number, invHeight: number): [number, number, number] {
  const hh = Math.max(h, 0);
  const t = hh * hh * invHeight;
  return [tx * t, ty * t, -0.5 * (tx * tx + ty * ty) * hh * hh * hh * invHeight * invHeight];
}

// ---------------------------------------------------------------------------
// Per-flower pivots and heads
// ---------------------------------------------------------------------------

export interface FlowerPhysics {
  exists: boolean;
  pivotX: number; pivotY: number; pivotZ: number;
  /** zmax - zmin of the flower (before bending). */
  height: number;
  headX: number; headY: number; headZ: number; headRadius: number;
}

/** Pivot = lowest points (stem base); head = centroid of petal points, radius ~ 1.2 x their RMS distance. */
export function computeFlowerPhysics(
  positions: ArrayLike<number>, partIds: ArrayLike<number>, slots: ArrayLike<number>, count: number,
): FlowerPhysics[] {
  const zmin = new Float64Array(MAX_FLOWERS).fill(Infinity), zmax = new Float64Array(MAX_FLOWERS).fill(-Infinity);
  const n = new Uint32Array(MAX_FLOWERS);
  for (let i = 0; i < count; i++) {
    const z = positions[i * 3 + 2];
    if (!Number.isFinite(z)) continue;
    const s = flowerSlot(slots[i]);
    n[s]++;
    if (z < zmin[s]) zmin[s] = z;
    if (z > zmax[s]) zmax[s] = z;
  }
  const px = new Float64Array(MAX_FLOWERS), py = new Float64Array(MAX_FLOWERS), pn = new Uint32Array(MAX_FLOWERS);
  const hx = new Float64Array(MAX_FLOWERS), hy = new Float64Array(MAX_FLOWERS), hz = new Float64Array(MAX_FLOWERS), hn = new Uint32Array(MAX_FLOWERS);
  for (let i = 0; i < count; i++) {
    const s = flowerSlot(slots[i]);
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) continue;
    const height = zmax[s] - zmin[s];
    if (z <= zmin[s] + Math.max(0.02, 0.02 * height)) { px[s] += x; py[s] += y; pn[s]++; }
    if (partIds[i] === 0) { hx[s] += x; hy[s] += y; hz[s] += z; hn[s]++; }
  }
  const hcx = new Float64Array(MAX_FLOWERS), hcy = new Float64Array(MAX_FLOWERS), hcz = new Float64Array(MAX_FLOWERS);
  for (let s = 0; s < MAX_FLOWERS; s++) if (hn[s] > 0) { hcx[s] = hx[s] / hn[s]; hcy[s] = hy[s] / hn[s]; hcz[s] = hz[s] / hn[s]; }
  const ss = new Float64Array(MAX_FLOWERS);
  for (let i = 0; i < count; i++) {
    const s = flowerSlot(slots[i]);
    if (partIds[i] !== 0 || hn[s] === 0) continue;
    const dx = positions[i * 3] - hcx[s], dy = positions[i * 3 + 1] - hcy[s], dz = positions[i * 3 + 2] - hcz[s];
    ss[s] += dx * dx + dy * dy + dz * dz;
  }
  const out: FlowerPhysics[] = [];
  for (let s = 0; s < MAX_FLOWERS; s++) {
    if (n[s] === 0) { out.push({ exists: false, pivotX: 0, pivotY: 0, pivotZ: 0, height: 1, headX: 0, headY: 0, headZ: 0, headRadius: 0 }); continue; }
    const height = Math.max(1e-3, zmax[s] - zmin[s]);
    const hasHead = hn[s] > 0;
    out.push({
      exists: true,
      pivotX: pn[s] ? px[s] / pn[s] : 0, pivotY: pn[s] ? py[s] / pn[s] : 0, pivotZ: zmin[s], height,
      headX: hasHead ? hcx[s] : 0, headY: hasHead ? hcy[s] : 0, headZ: hasHead ? hcz[s] : zmax[s] - 0.1 * height,
      headRadius: hasHead ? 1.2 * Math.sqrt(ss[s] / hn[s]) : 0.12 * height,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pointer -> impulses
// ---------------------------------------------------------------------------

/** 0 below the 600 px/s threshold, then min(speed, 3000) / 3000. */
export function pointerImpulseScale(speedPxPerSec: number): number {
  if (!(speedPxPerSec > PHYS.speedThreshold)) return 0;
  return Math.min(speedPxPerSec, PHYS.speedCap) / PHYS.speedCap;
}

export interface HeadOnScreen { sx: number; sy: number; r: number }

/**
 * Impulse coefficient per flower: 1 when the pointer is within 1.1 x head radius of the head, 0.3 for a neighbour whose
 * head lies within one head radius of a hit head, else 0. Null entries (no flower) get 0.
 */
export function impulseCoefficients(heads: ReadonlyArray<HeadOnScreen | null>, px: number, py: number): number[] {
  const out = heads.map(() => 0);
  const hit: number[] = [];
  heads.forEach((h, i) => {
    if (h && h.r > 0 && Math.hypot(px - h.sx, py - h.sy) <= PHYS.headReach * h.r) { out[i] = 1; hit.push(i); }
  });
  heads.forEach((h, i) => {
    if (!h || out[i] === 1) return;
    for (const j of hit) {
      const o = heads[j]!;
      if (Math.hypot(h.sx - o.sx, h.sy - o.sy) <= o.r) { out[i] = PHYS.neighbourScale; break; }
    }
  });
  return out;
}

/** Pointer speed from move events (px/s), exponentially smoothed; reads as 0 if no event arrived for 100 ms. */
export class PointerTracker {
  x = 0; y = 0; vx = 0; vy = 0; t = -1; inside = false;
  move(x: number, y: number, tMs: number): void {
    if (this.t >= 0 && tMs > this.t) {
      const dt = (tMs - this.t) / 1000;
      const a = dt < 0.25 ? 0.5 : 1;
      this.vx = this.vx * (1 - a) + ((x - this.x) / dt) * a;
      this.vy = this.vy * (1 - a) + ((y - this.y) / dt) * a;
    }
    this.x = x; this.y = y; this.t = tMs; this.inside = true;
  }
  leave(): void { this.inside = false; this.vx = 0; this.vy = 0; this.t = -1; }
  velocity(nowMs: number): { vx: number; vy: number; speed: number } {
    if (!this.inside || this.t < 0 || nowMs - this.t > 100) return { vx: 0, vy: 0, speed: 0 };
    return { vx: this.vx, vy: this.vy, speed: Math.hypot(this.vx, this.vy) };
  }
}

// ---------------------------------------------------------------------------
// Auto-rotate pause / resume
// ---------------------------------------------------------------------------

export const AUTO_ROTATE = { pauseAfterUpMs: 2000, rampMs: 600 } as const;
export interface AutoRotateState { factor: number; sinceUpMs: number }

/** Speed factor 0..1: 0 while the pointer is down and for 2 s after, then a smooth ramp back up over 0.6 s. */
export function nextAutoRotate(s: AutoRotateState, pointerDown: boolean, dtMs: number): AutoRotateState {
  if (pointerDown) return { factor: 0, sinceUpMs: 0 };
  const since = s.sinceUpMs + dtMs;
  if (since < AUTO_ROTATE.pauseAfterUpMs) return { factor: 0, sinceUpMs: since };
  const lin = Math.min(1, (since - AUTO_ROTATE.pauseAfterUpMs) / AUTO_ROTATE.rampMs);
  return { factor: lin * lin * (3 - 2 * lin), sinceUpMs: since };
}
