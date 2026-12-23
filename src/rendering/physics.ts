/**
 * Pointer interaction, pure (no three.js, no DOM): brushing through the flowers like a hand through a bush. Each fast
 * pointer movement leaves short-lived "touches" in screen space; only the points under a touch move, with a quick,
 * well damped rustle. `brushOffset` is mirrored in the vertex shader and used on the CPU by ASCII mode.
 * Also: per-flower pivots/heads, pointer velocity and the auto-rotate pause.
 */
import { hash24, smooth01 } from './assembly';
import { MAX_FLOWERS, flowerSlot } from './lod';

export const BRUSH = {
  maxStamps: 12,
  /** A stamp is gone after this long (s). */
  life: 0.7,
  /** Damped rustle: e^(-decay t) sin(omegaD t). One small overshoot (~7%), settled in ~0.6 s. */
  decay: 6.5,
  omegaD: 7.6,
  /** Peak displacement in world units at full strength, and the cap when stamps overlap. */
  amplitude: 0.06,
  maxDisplacement: 0.08,
  /** Radius of the touched area in world units (projected to px at the flower's distance). */
  radiusWorld: 0.2,
  speedMin: 250,
  speedFull: 2000,
  /** New stamp once the pointer is this many radii from the last one. */
  spacing: 0.5,
} as const;

/** How much each PartId moves: petal, stem (barely), leaf, centre, sepal, other. Mirrored in the shader. */
export const PART_SWAY = [1, 0.12, 1.1, 0.4, 0.5, 0.8] as const;

const PEAK_T = Math.atan(BRUSH.omegaD / BRUSH.decay) / BRUSH.omegaD;
export const RUSTLE_PEAK = Math.exp(-BRUSH.decay * PEAK_T) * Math.sin(BRUSH.omegaD * PEAK_T);

/** Rustle over time since the touch, peak 1 at ~0.11 s; fades to exactly 0 at `life`. */
export function rustleEnvelope(t: number): number {
  if (!(t > 0) || t >= BRUSH.life) return 0;
  const fade = 1 - smooth01((t - 0.55) / (BRUSH.life - 0.55));
  return (Math.exp(-BRUSH.decay * t) * Math.sin(BRUSH.omegaD * t) * fade) / RUSTLE_PEAK;
}

/** 0 below 250 px/s; 0.3 .. 1 up to 2000 px/s; capped at 1. */
export function brushStrength(speedPxPerSec: number): number {
  if (!(speedPxPerSec > BRUSH.speedMin)) return 0;
  return 0.3 + 0.7 * Math.min(1, (speedPxPerSec - BRUSH.speedMin) / (BRUSH.speedFull - BRUSH.speedMin));
}

/** The recent touches, laid out as the shader's uniform arrays. */
export class BrushField {
  /** [x px, y px, radius px, start time s] per stamp. */
  readonly touch = new Float32Array(BRUSH.maxStamps * 4);
  /** [dir x, dir y (screen, y UP), strength, 0] per stamp. */
  readonly dir = new Float32Array(BRUSH.maxStamps * 4);
  count = 0;
  private next = 0;
  private lastX = Infinity; private lastY = Infinity; private lastT = -Infinity;

  /** `vx, vy` in screen px/s (y down). Returns true if a stamp was added. */
  add(x: number, y: number, radiusPx: number, vx: number, vy: number, strength: number, nowSec: number): boolean {
    const l = Math.hypot(vx, vy);
    if (!(strength > 0 && radiusPx > 0 && l > 0)) return false;
    if (Math.hypot(x - this.lastX, y - this.lastY) < BRUSH.spacing * radiusPx && nowSec - this.lastT < 0.15) return false;
    const i = this.next * 4;
    this.touch.set([x, y, radiusPx, nowSec], i);
    this.dir.set([vx / l, -vy / l, Math.min(1, strength), 0], i);
    this.next = (this.next + 1) % BRUSH.maxStamps;
    this.count = Math.min(BRUSH.maxStamps, this.count + 1);
    this.lastX = x; this.lastY = y; this.lastT = nowSec;
    return true;
  }

  /** True while any touch is still moving something; clears itself once all have expired. */
  update(nowSec: number): boolean {
    if (this.count === 0) return false;
    for (let s = 0; s < this.count; s++) if (nowSec - this.touch[s * 4 + 3] < BRUSH.life) return true;
    this.clear();
    return false;
  }

  clear(): void {
    this.count = 0; this.next = 0; this.touch.fill(0); this.dir.fill(0);
    this.lastX = this.lastY = Infinity; this.lastT = -Infinity;
  }
}

/**
 * View-space (x, y) displacement of a point that projects to (sx, sy) css px. Only points within a stamp's radius move;
 * each group (petal, leaf) rustles with its own small delay and angle. Twin of brushOffset in shaders.ts.
 */
export function brushOffset(f: BrushField, sx: number, sy: number, part: number, group: number, nowSec: number): [number, number] {
  let ox = 0, oy = 0;
  const angle = (hash24(group, 21) - 0.5) * 1.2, lag = hash24(group, 22) * 0.06;
  const ca = Math.cos(angle), sa = Math.sin(angle);
  for (let s = 0; s < f.count; s++) {
    const i = s * 4, r = f.touch[i + 2];
    const d = Math.hypot(sx - f.touch[i], sy - f.touch[i + 1]);
    if (!(d < r)) continue;
    const w = (1 - smooth01(d / r)) * rustleEnvelope(nowSec - f.touch[i + 3] - lag) * f.dir[i + 2] * BRUSH.amplitude;
    ox += (ca * f.dir[i] - sa * f.dir[i + 1]) * w;
    oy += (sa * f.dir[i] + ca * f.dir[i + 1]) * w;
  }
  const m = Math.hypot(ox, oy);
  const k = (m > BRUSH.maxDisplacement ? BRUSH.maxDisplacement / m : 1) * (PART_SWAY[part] ?? PART_SWAY[5]);
  return [ox * k, oy * k];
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
    if (!Number.isFinite(z) || partIds[i] === 5) continue; // the paper wrap is not part of flower 0
    const s = flowerSlot(slots[i]);
    n[s]++;
    if (z < zmin[s]) zmin[s] = z;
    if (z > zmax[s]) zmax[s] = z;
  }
  const px = new Float64Array(MAX_FLOWERS), py = new Float64Array(MAX_FLOWERS), pn = new Uint32Array(MAX_FLOWERS);
  const hx = new Float64Array(MAX_FLOWERS), hy = new Float64Array(MAX_FLOWERS), hz = new Float64Array(MAX_FLOWERS), hn = new Uint32Array(MAX_FLOWERS);
  for (let i = 0; i < count; i++) {
    if (partIds[i] === 5) continue;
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

/** Stem sway: one damped spring per flower. Tip offset grows with height squared, so the base never moves. */
export class SwayField {
  readonly tilt = new Float32Array((MAX_FLOWERS + 1) * 2);
  private vel = new Float32Array((MAX_FLOWERS + 1) * 2);
  /** Push one flower (velocity in model x, y); flowers with heads close by get a smaller nudge. */
  kick(slot: number, vx: number, vy: number, flowers: ReadonlyArray<FlowerPhysics>): void {
    const a = flowers[slot];
    if (!a?.exists) return;
    flowers.forEach((b, s) => {
      if (!b.exists) return;
      const k = s === slot ? 1 : Math.hypot(a.headX - b.headX, a.headY - b.headY) < 1.5 * (a.headRadius + b.headRadius) ? 0.3 : 0;
      this.vel[s * 2] += vx * k; this.vel[s * 2 + 1] += vy * k;
    });
  }
  /** Damping ratio 0.6: springs back with one small overshoot. */
  step(dt: number): void {
    const h = Math.min(dt, 0.05);
    for (let i = 0; i < this.tilt.length; i++) {
      this.vel[i] += (-81 * this.tilt[i] - 10.8 * this.vel[i]) * h;
      this.tilt[i] = Math.max(-0.25, Math.min(0.25, this.tilt[i] + this.vel[i] * h));
    }
  }
  clear(): void { this.tilt.fill(0); this.vel.fill(0); }
}

/**
 * Per point [petal centre x, y, z, 2 + bend weight]: a touched petal moves by its centre's push times the
 * weight, which is 0 at its base and 1 at its tip, so it bends as one piece. Zero for non-petals.
 */
export function softBend(positions: ArrayLike<number>, partIds: ArrayLike<number>, groups: ArrayLike<number>, flowers: ArrayLike<number>, count: number): Float32Array {
  const out = new Float32Array(count * 4);
  const petals = new Map<number, number[]>(), head = new Map<number, number[]>();
  for (let i = 0; i < count; i++) {
    if (partIds[i] !== 0) continue;
    (petals.get(groups[i]) ?? petals.set(groups[i], []).get(groups[i])!).push(i);
    const h = head.get(flowers[i]) ?? head.set(flowers[i], [0, 0, 0, 0]).get(flowers[i])!;
    for (let a = 0; a < 3; a++) h[a] += positions[i * 3 + a];
    h[3]++;
  }
  for (const idx of petals.values()) {
    const h = head.get(flowers[idx[0]])!;
    const dist = (i: number, p: number[]) => Math.hypot(positions[i * 3] - p[0], positions[i * 3 + 1] - p[1], positions[i * 3 + 2] - p[2]);
    const hc = [h[0] / h[3], h[1] / h[3], h[2] / h[3]];
    let base = idx[0];
    const c = [0, 0, 0];
    for (const i of idx) {
      if (dist(i, hc) < dist(base, hc)) base = i;
      for (let a = 0; a < 3; a++) c[a] += positions[i * 3 + a] / idx.length;
    }
    const b = [positions[base * 3], positions[base * 3 + 1], positions[base * 3 + 2]];
    const far = idx.reduce((m, i) => Math.max(m, dist(i, b)), 1e-6);
    for (const i of idx) out.set([c[0], c[1], c[2], 2 + (dist(i, b) / far) ** 2], i * 4);
  }
  return out;
}
