/**
 * Petal plucking, hover detection and picking. Pure: no three.js, no DOM (the renderer owns the GPU side).
 */
import { StudioError } from '../contracts/types';
import { hash24 } from './assembly';
import { flowerSlot } from './lod';

export const PLUCK = {
  maxPlucked: 200,
  pullSec: 0.15,
  fallSec: 1.2,
  restOffset: 0.01,
  minRadius: 0.15,
  maxRadius: 0.7,
  pullDistance: 0.08,
} as const;
export const PLUCK_TOTAL_SEC = PLUCK.pullSec + PLUCK.fallSec;

// ---------------------------------------------------------------------------
// Group index (built once per cloud)
// ---------------------------------------------------------------------------

export interface GroupIndex {
  /** order[start[g] .. start[g+1]) = point indices of group g (counting sort, so no per-group arrays). */
  start: Uint32Array;
  order: Uint32Array;
  /** PartId per group (255 = no such group) and its flower slot. */
  part: Uint8Array;
  flower: Uint8Array;
  /** Index of every Petal point (for picking). */
  petalPoints: Uint32Array;
}

export function buildGroupIndex(groupIds: ArrayLike<number>, partIds: ArrayLike<number>, flowerSlots: ArrayLike<number>, count: number): GroupIndex {
  const G = 65536;
  const start = new Uint32Array(G + 1);
  const part = new Uint8Array(G).fill(255);
  const flower = new Uint8Array(G);
  for (let i = 0; i < count; i++) {
    const g = groupIds[i] & 0xffff;
    start[g + 1]++;
    if (part[g] === 255) { part[g] = partIds[i]; flower[g] = flowerSlot(flowerSlots[i]); }
  }
  for (let g = 0; g < G; g++) start[g + 1] += start[g];
  const fill = start.slice(0, G);
  const order = new Uint32Array(count);
  let petals = 0;
  for (let i = 0; i < count; i++) {
    order[fill[groupIds[i] & 0xffff]++] = i;
    if (partIds[i] === 0) petals++;
  }
  const petalPoints = new Uint32Array(petals);
  let k = 0;
  for (let i = 0; i < count; i++) if (partIds[i] === 0) petalPoints[k++] = i;
  return { start, order, part, flower, petalPoints };
}

export const groupIndices = (gi: GroupIndex, g: number): Uint32Array => gi.order.subarray(gi.start[g], gi.start[g + 1]);

// ---------------------------------------------------------------------------
// Pluck bookkeeping
// ---------------------------------------------------------------------------

export interface PluckedRecord { groupId: number; flower: number; t0: number }

export class PluckManager {
  private records = new Map<number, PluckedRecord>();
  constructor(private index: GroupIndex | null = null, private cap: number = PLUCK.maxPlucked) {}
  setIndex(index: GroupIndex | null): void { this.index = index; this.records.clear(); }
  get count(): number { return this.records.size; }
  has(g: number): boolean { return this.records.has(g); }
  list(): PluckedRecord[] { return [...this.records.values()]; }
  /** 'ok' = newly plucked, 'already' = idempotent no-op, 'full' = cap reached. Throws INVALID_PARAM for unknown / non-petal groups. */
  pluck(groupId: number, nowMs: number): 'ok' | 'already' | 'full' {
    const gi = this.index;
    if (!gi || !Number.isInteger(groupId) || groupId < 0 || groupId > 65535 || gi.start[groupId + 1] === gi.start[groupId]) {
      throw new StudioError('INVALID_PARAM', `pluckPart: unknown group ${String(groupId)}.`);
    }
    if (gi.part[groupId] !== 0) throw new StudioError('INVALID_PARAM', `pluckPart: group ${groupId} is not a petal.`);
    if (this.records.has(groupId)) return 'already';
    if (this.records.size >= this.cap) return 'full';
    this.records.set(groupId, { groupId, flower: gi.flower[groupId], t0: nowMs });
    return 'ok';
  }
  /** Returns the group ids that were plucked, in pluck order. */
  restoreAll(): number[] {
    const ids = [...this.records.keys()];
    this.records.clear();
    return ids;
  }
}

// ---------------------------------------------------------------------------
// Pose of a falling petal
// ---------------------------------------------------------------------------

type V3 = [number, number, number];
type Q = [number, number, number, number]; // x, y, z, w

const qMul = (a: Q, b: Q): Q => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qAxis = (ax: V3, angle: number): Q => {
  const l = Math.hypot(ax[0], ax[1], ax[2]) || 1, s = Math.sin(angle / 2) / l;
  return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(angle / 2)];
};
/** Shortest rotation taking unit vector a to unit vector b. */
const qFromTo = (a: V3, b: V3): Q => {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (d > 0.999999) return [0, 0, 0, 1];
  if (d < -0.999999) {
    const ax: V3 = Math.abs(a[0]) < 0.9 ? [0, -a[2], a[1]] : [-a[2], 0, a[0]];
    return qAxis(ax, Math.PI);
  }
  const c: V3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const q: Q = [c[0], c[1], c[2], 1 + d];
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};
const qSlerp = (a: Q, b: Q, t: number): Q => {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  let bb = b;
  if (d < 0) { bb = [-b[0], -b[1], -b[2], -b[3]]; d = -d; }
  if (d > 0.9995) {
    const r: Q = [a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t, a[3] + (bb[3] - a[3]) * t];
    const l = Math.hypot(...r);
    return [r[0] / l, r[1] / l, r[2] / l, r[3] / l];
  }
  const th = Math.acos(d), s = Math.sin(th);
  const wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return [a[0] * wa + bb[0] * wb, a[1] * wa + bb[1] * wb, a[2] * wa + bb[2] * wb, a[3] * wa + bb[3] * wb];
};
const qRot = (q: Q, v: V3): V3 => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
};
const smooth = (t: number) => { const s = t < 0 ? 0 : t > 1 ? 1 : t; return s * s * (3 - 2 * s); };

export interface PetalStats { count: number; centroid: V3; normal: V3; tangent: V3; radius: number; offsets: Float32Array }

export function petalStats(idx: ArrayLike<number>, positions: ArrayLike<number>, normals: ArrayLike<number>, tangents: ArrayLike<number>): PetalStats {
  let cx = 0, cy = 0, cz = 0, nx = 0, ny = 0, nz = 0, tx = 0, ty = 0, tz = 0;
  const n = idx.length;
  for (let j = 0; j < n; j++) {
    const i = idx[j] * 3;
    cx += positions[i]; cy += positions[i + 1]; cz += positions[i + 2];
    nx += normals[i]; ny += normals[i + 1]; nz += normals[i + 2];
    tx += tangents[i]; ty += tangents[i + 1]; tz += tangents[i + 2];
  }
  const inv = n > 0 ? 1 / n : 0;
  const nl = Math.hypot(nx, ny, nz) || 1, tl = Math.hypot(tx, ty, tz) || 1;
  const offsets = new Float32Array(n * 3);
  let radius = 0;
  for (let j = 0; j < n; j++) {
    const i = idx[j] * 3;
    const x = positions[i] - cx * inv, y = positions[i + 1] - cy * inv, z = positions[i + 2] - cz * inv;
    offsets[j * 3] = x; offsets[j * 3 + 1] = y; offsets[j * 3 + 2] = z;
    radius = Math.max(radius, Math.hypot(x, y, z));
  }
  return { count: n, centroid: [cx * inv, cy * inv, cz * inv], normal: [nx / nl, ny / nl, nz / nl], tangent: [tx / tl, ty / tl, tz / tl], radius, offsets };
}

export interface RestPose { x: number; y: number; z: number; yaw: number }

/** Deterministic resting place near the flower's stem base: 0.15-0.7 away, z = lowest stem z + 0.01. */
export function restPose(groupId: number, baseX: number, baseY: number, lowestStemZ: number, from?: V3): RestPose {
  const a = 2 * Math.PI * hash24(groupId, 11);
  const r = PLUCK.minRadius + (PLUCK.maxRadius - PLUCK.minRadius) * hash24(groupId, 12);
  if (from) { // straight down: keep the petal's own side of the stem, pulled in close to the base
    const dx = (from[0] - baseX) * 0.35, dy = (from[1] - baseY) * 0.35;
    const k = Math.min(1, 0.3 / (Math.hypot(dx, dy) || 1));
    const j = 0.06 * hash24(groupId, 12);
    return { x: baseX + dx * k + Math.cos(a) * j, y: baseY + dy * k + Math.sin(a) * j, z: lowestStemZ + PLUCK.restOffset, yaw: 2 * Math.PI * hash24(groupId, 13) };
  }
  return { x: baseX + Math.cos(a) * r, y: baseY + Math.sin(a) * r, z: lowestStemZ + PLUCK.restOffset, yaw: 2 * Math.PI * hash24(groupId, 13) };
}

export interface Disc { x: number; y: number; r: number; top?: number }
/** Petals may lie on each other, but centres stay this share of their summed radii apart (no clumps). */
export const SPREAD = 0.6;
export const REST_GAP = 0.01;

const flatQ = (stats: PetalStats, yaw: number): Q => qMul(qAxis([0, 0, 1], yaw), qFromTo(stats.normal, [0, 0, 1]));

/**
 * Turns the preferred resting place into a free one: the petal's bounding disc must not touch any disc in `taken`
 * (resting petals and stem bases). Searches a golden-angle spiral outward, so crowded floors spread instead of stacking.
 * z is raised so that the lowest point of the flattened petal touches the floor and nothing goes through it.
 */
export function settleRest(pref: RestPose, stats: PetalStats, taken: readonly Disc[]): RestPose & { r: number; top: number } {
  const r = stats.radius;
  const { x, y } = pref;
  const q = flatQ(stats, pref.yaw);
  let minZ = 0, maxZ = 0;
  for (let j = 0; j < stats.offsets.length; j += 3) {
    const h = qRot(q, [stats.offsets[j], stats.offsets[j + 1], stats.offsets[j + 2]])[2];
    minZ = Math.min(minZ, h); maxZ = Math.max(maxZ, h);
  }
  // each petal underneath adds only a paper-thin layer, so a pile never floats
  const under = taken.filter((d) => d.top !== undefined && Math.hypot(x - d.x, y - d.y) < r + d.r).length;
  const z = pref.z - minZ + 0.004 * Math.min(12, under);
  return { x, y, z, yaw: pref.yaw, r, top: z + maxZ };
}

export interface PetalPose { center: V3; q: Q; done: boolean }

/** Fraction of the fall at which the petal touches down; the rest of the time it rocks and comes to rest. */
export const TOUCHDOWN = 0.8;

/** Rigid pose of the petal `t` seconds after it was plucked: pull-off, an accelerating fall, then a damped settle. */
export function petalPose(stats: PetalStats, rest: RestPose, groupId: number, t: number): PetalPose {
  const qFlat = flatQ(stats, rest.yaw);
  if (!(t < PLUCK_TOTAL_SEC)) return { center: [rest.x, rest.y, rest.z], q: qFlat, done: true };
  const tt = Math.max(0, t);
  const c0 = stats.centroid, n = stats.normal;
  const pull = smooth(tt / PLUCK.pullSec);
  const pc: V3 = [c0[0] + n[0] * PLUCK.pullDistance * pull, c0[1] + n[1] * PLUCK.pullDistance * pull, c0[2] + n[2] * PLUCK.pullDistance * pull];
  const s = Math.max(0, Math.min(1, (tt - PLUCK.pullSec) / PLUCK.fallSec));
  const air = Math.min(1, s / TOUCHDOWN); // 0..1 while airborne
  const land = Math.max(0, (s - TOUCHDOWN) / (1 - TOUCHDOWN)); // 0..1 after touchdown
  const se = smooth(air);
  const drop = air * air * (0.6 + 0.4 * air); // gravity: slow to leave, fast to arrive
  const phase = 2 * Math.PI * hash24(groupId, 14);
  const sway = 0.05 * (Math.sin(2 * Math.PI * 1.6 * air + phase) - Math.sin(phase)) * (1 - air);
  const dx = rest.x - pc[0], dy = rest.y - pc[1];
  const dl = Math.hypot(dx, dy) || 1;
  const rock = 0.22 * Math.sin(3 * Math.PI * land) * (1 - land) * (1 - land); // zero at touchdown and at rest
  const center: V3 = [
    pc[0] + dx * se + (-dy / dl) * sway,
    pc[1] + dy * se + (dx / dl) * sway,
    pc[2] + (rest.z - pc[2]) * drop + Math.abs(Math.sin(rock)) * stats.radius, // lifted so rocking never cuts the floor
  ];
  const spinDir = hash24(groupId, 15) < 0.5 ? -1 : 1;
  const spin = qAxis(stats.normal, spinDir * Math.PI * (1 - se));
  const wobble = qAxis(stats.tangent, 0.6 * (Math.sin(2 * Math.PI * 1.6 * air + phase + Math.PI / 2) - Math.sin(phase + Math.PI / 2)) * (1 - air));
  const air_q = qMul(qMul(wobble, spin), qSlerp([0, 0, 0, 1], qFlat, se));
  const q = land > 0 ? qMul(qAxis([Math.cos(phase), Math.sin(phase), 0], rock), qFlat) : air_q;
  return { center, q, done: false };
}

/** Writes the transformed positions, normals and tangents of one petal into dest arrays at point offset `at`. */
export function applyPose(
  idx: ArrayLike<number>, stats: PetalStats, pose: PetalPose,
  src: { positions: ArrayLike<number>; normals: ArrayLike<number>; tangents: ArrayLike<number> },
  dst: { positions: Float32Array; normals: Float32Array; tangents: Float32Array }, at: number,
): void {
  const c0 = stats.centroid;
  for (let j = 0; j < idx.length; j++) {
    const i = idx[j] * 3, o = (at + j) * 3;
    const p = qRot(pose.q, [src.positions[i] - c0[0], src.positions[i + 1] - c0[1], src.positions[i + 2] - c0[2]]);
    dst.positions[o] = pose.center[0] + p[0]; dst.positions[o + 1] = pose.center[1] + p[1]; dst.positions[o + 2] = pose.center[2] + p[2];
    const n = qRot(pose.q, [src.normals[i], src.normals[i + 1], src.normals[i + 2]]);
    dst.normals[o] = n[0]; dst.normals[o + 1] = n[1]; dst.normals[o + 2] = n[2];
    const tg = qRot(pose.q, [src.tangents[i], src.tangents[i + 1], src.tangents[i + 2]]);
    dst.tangents[o] = tg[0]; dst.tangents[o + 1] = tg[1]; dst.tangents[o + 2] = tg[2];
  }
}

// ---------------------------------------------------------------------------
// Hover dwell
// ---------------------------------------------------------------------------

export const HOVER = { restPx: 4, clearPx: 6 } as const;

/**
 * Dwell detector. The pointer "rests" while it stays within 4 px of where the rest began. `tick` returns true once when
 * the rest has lasted `dwellMs`. After a hover has been shown (`setActive`), moving more than 6 px away clears it.
 */
export class HoverTracker {
  private ax = 0; private ay = 0; private since = -1; private fired = false;
  private active = false; private hx = 0; private hy = 0;
  /** Returns true when an active hover must be cleared because of this move. */
  move(x: number, y: number, nowMs: number): boolean {
    let clear = false;
    if (this.active && Math.hypot(x - this.hx, y - this.hy) > HOVER.clearPx) { this.active = false; clear = true; }
    if (this.since < 0 || Math.hypot(x - this.ax, y - this.ay) > HOVER.restPx) { this.ax = x; this.ay = y; this.since = nowMs; this.fired = false; }
    return clear;
  }
  tick(nowMs: number, dwellMs: number): boolean {
    if (this.since < 0 || this.fired || this.active || nowMs - this.since < dwellMs) return false;
    this.fired = true;
    return true;
  }
  get position(): [number, number] { return [this.ax, this.ay]; }
  setActive(on: boolean, x = this.ax, y = this.ay): void { this.active = on; this.hx = x; this.hy = y; }
  get isActive(): boolean { return this.active; }
  /** Forget everything (drag start, pointer left, cloud replaced). Returns true if a hover was active. */
  reset(): boolean { const was = this.active; this.active = false; this.since = -1; this.fired = false; return was; }
}

// ---------------------------------------------------------------------------
// Picking
// ---------------------------------------------------------------------------

export interface PickInput {
  petalPoints: ArrayLike<number>;
  positions: ArrayLike<number>;
  groups: ArrayLike<number>;
  /** 1 = this group is plucked (not in the main draw). */
  hidden?: Uint8Array;
  /** Column-major view matrices; width/height and the pointer are in CSS px. */
  modelView: ArrayLike<number>;
  projection: ArrayLike<number>;
  width: number;
  height: number;
  px: number;
  py: number;
  radiusPx?: number;
  /** Flower slot per point and the physics bend (same maths as physics.bendOffset); both needed to pick bent flowers. */
  flowers?: ArrayLike<number>;
  bend?: { pivots: ArrayLike<number>; tilt: ArrayLike<number> };
}

/** One pass over the petal points: among those within `radiusPx` of the pointer, the one nearest to the camera wins. */
export function pickPetal(inp: PickInput): number | null {
  const m = inp.modelView, P = inp.projection, pos = inp.positions;
  const rad = inp.radiusPx ?? 8;
  let bestD = Infinity, best: number | null = null;
  for (let j = 0; j < inp.petalPoints.length; j++) {
    const i = inp.petalPoints[j];
    const g = inp.groups[i];
    if (inp.hidden && inp.hidden[g]) continue;
    let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (inp.bend && inp.flowers) {
      const slot = (inp.flowers[i] as number) | 0;
      const tx = inp.bend.tilt[slot * 2], ty = inp.bend.tilt[slot * 2 + 1];
      if (tx !== 0 || ty !== 0) {
        const h = z - inp.bend.pivots[slot * 4 + 2];
        if (h > 0) {
          const inv = inp.bend.pivots[slot * 4 + 3], t = h * h * inv;
          x += tx * t; y += ty * t; z -= 0.5 * (tx * tx + ty * ty) * h * h * h * inv * inv;
        }
      }
    }
    const vx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const vy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const vz = m[2] * x + m[6] * y + m[10] * z + m[14];
    const d = -vz;
    if (!(d > 1e-6) || !(d < bestD)) continue;
    const cw = P[3] * vx + P[7] * vy + P[11] * vz + P[15];
    if (!(cw > 1e-6)) continue;
    const sx = ((P[0] * vx + P[4] * vy + P[8] * vz + P[12]) / cw * 0.5 + 0.5) * inp.width;
    const sy = (1 - ((P[1] * vx + P[5] * vy + P[9] * vz + P[13]) / cw * 0.5 + 0.5)) * inp.height;
    if (Math.hypot(sx - inp.px, sy - inp.py) <= rad) { bestD = d; best = g; }
  }
  return best;
}

/** Pull-to-pluck: drag distance that tears a petal off, how far it bends first, and the long press on touch. */
export const PULL = { detachPx: 110, maxAngle: 0.85, softPx: 70, springSec: 0.6, longPressMs: 450, slopPx: 8 } as const;
export interface Hinge { base: V3; axis: V3 }

/** Hinge at the petal point nearest the head centre; the axis is chosen so the petal swings toward `dir`. */
export function makeHinge(idx: ArrayLike<number>, pos: ArrayLike<number>, head: V3, centroid: V3, dir: V3): Hinge {
  let best = Infinity, base: V3 = centroid;
  for (let j = 0; j < idx.length; j++) {
    const i = idx[j] * 3, d = Math.hypot(pos[i] - head[0], pos[i + 1] - head[1], pos[i + 2] - head[2]);
    if (d < best) { best = d; base = [pos[i], pos[i + 1], pos[i + 2]]; }
  }
  const a = [centroid[0] - base[0], centroid[1] - base[1], centroid[2] - base[2]];
  let x = a[1] * dir[2] - a[2] * dir[1], y = a[2] * dir[0] - a[0] * dir[2], z = a[0] * dir[1] - a[1] * dir[0];
  if (Math.hypot(x, y, z) < 1e-9) { x = 1; y = 0; z = 0; }
  const l = Math.hypot(x, y, z);
  return { base, axis: [x / l, y / l, z / l] };
}

/** Resistance: the harder you pull, the less extra it gives. */
export const pullAngle = (px: number): number => PULL.maxAngle * (1 - Math.exp(-Math.max(0, px) / PULL.softPx));
/** Damped swing back after an early release. */
export const springAngle = (from: number, t: number): number => (t >= PULL.springSec ? 0 : from * Math.exp(-7 * t) * Math.cos(18 * t));

/** The whole petal rotated rigidly about its hinge. */
export function hingePose(stats: PetalStats, h: Hinge, angle: number): PetalPose {
  const q = qAxis(h.axis, angle), c = stats.centroid;
  const r = qRot(q, [c[0] - h.base[0], c[1] - h.base[1], c[2] - h.base[2]]);
  return { center: [h.base[0] + r[0], h.base[1] + r[1], h.base[2] + r[2]], q, done: false };
}

/** Carries the bent shape into the fall, fading it out so nothing jumps at the moment of tearing off. */
export function blendFromHinge(fall: PetalPose, stats: PetalStats, h: Hinge, angle: number, t: number): PetalPose {
  const k = 1 - smooth(t / 0.5);
  if (k <= 0) return fall;
  const bent = hingePose(stats, h, angle * k).center, c = stats.centroid;
  return { center: [fall.center[0] + bent[0] - c[0], fall.center[1] + bent[1] - c[1], fall.center[2] + bent[2] - c[2]],
    q: qMul(fall.q, qAxis(h.axis, angle * k)), done: fall.done };
}
