/**
 * Level-of-detail maths (pure: no three.js, no DOM). Used by the points-mode renderer.
 *
 * - Coverage floor: a sprite is never smaller than ~1.15 x the typical point spacing (adjusted for dropped points).
 * - Per-flower keep fraction: from the flower's on-screen size and overlap, aiming at a target points-per-pixel.
 * - Stable per-point rank: a point is drawn while rank <= its flower's keep. Petal rim points rank lower, so they
 *   survive longest and silhouettes stay crisp.
 */
import { hash01 } from './ascii';

export const MAX_FLOWERS = 25;
/** Shader slot used by plucked petals (no bend, full detail). Flower slots are 0..MAX_FLOWERS-1. */
export const PLUCK_SLOT = MAX_FLOWERS;
export const KEEP_FLOOR = 0.25;
/** Fraction of a flower's bounding disc that it really covers on screen (head + stem, measured on the fake rose). */
export const FLOWER_COVERAGE = 0.3;
/** Sprite diameter / point spacing needed to hide gaps: a regular grid needs 1.41; real surfaces are uneven, so 1.7 (measured), more when points are dropped. */
export const SPACING_FACTOR_FULL = 1.7;
export const SPACING_FACTOR_THIN = 2.1;
export const MAX_SIZE_COMPENSATION = 1.8;
export const RANK_BINS = 64;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Flower ids beyond MAX_FLOWERS share the last slot. */
export const flowerSlot = (id: number): number => clamp(Math.floor(id) || 0, 0, MAX_FLOWERS - 1);

// ---------------------------------------------------------------------------
// Coverage floor
// ---------------------------------------------------------------------------

/**
 * Typical distance between neighbouring surface points. A surface crossing a voxel contributes about voxel^2 of
 * area, so area ~ occupied * voxel^2 and spacing ~ sqrt(area / count).
 */
export function spacingFromOccupancy(occupiedVoxels: number, voxelSize: number, pointCount: number): number {
  if (!(occupiedVoxels > 0 && voxelSize > 0 && pointCount > 0)) return 0;
  return voxelSize * Math.sqrt(occupiedVoxels / pointCount);
}

/** Spacing factor for a keep fraction: 1.7 at full detail rising to 2.1 at the 25% floor. */
export function spacingFactor(keep: number): number {
  const k = clamp(keep, KEEP_FLOOR, 1);
  return SPACING_FACTOR_FULL + ((SPACING_FACTOR_THIN - SPACING_FACTOR_FULL) * (1 - k)) / (1 - KEEP_FLOOR);
}

/**
 * World-unit sprite diameter for a flower that keeps fraction `keep` of its points: the requested size enlarged by
 * 1/sqrt(keep) (at most 1.8x) to compensate dropped points, but never below spacingFactor(keep) x the spacing of the
 * points that remain (spacing / sqrt(keep)), so no gaps open up.
 */
export function effectiveSpriteSize(pointSize: number, spacing: number, keep: number): number {
  const k = clamp(keep, KEEP_FLOOR, 1);
  const compensated = pointSize * Math.min(MAX_SIZE_COMPENSATION, 1 / Math.sqrt(k));
  const floor = (spacingFactor(k) * Math.max(0, spacing)) / Math.sqrt(k);
  return Math.max(compensated, floor);
}

// ---------------------------------------------------------------------------
// Per-point rank
// ---------------------------------------------------------------------------

/** 0..1, stable for a given index. Petal rim points (small/large u, v near 1) get half the rank, so they are dropped last. */
export function pointRank(index: number, partId: number, u: number, v: number): number {
  const h = hash01(index, 31337);
  const rim = partId === 0 && (u < 0.08 || u > 0.92 || v > 0.94);
  return rim ? h * 0.5 : h;
}

const PHI = 0.6180339887498949;
const fract = (v: number) => v - Math.floor(v);

/**
 * Spatially stratified ranks. Plain hashed ranks drop points in random clumps, which leaves pinholes where the dark
 * layer underneath shows through. Here the points of each ~3-spacing voxel get ranks spread evenly over 0..1
 * (golden-ratio sequence with a per-voxel offset), so any keep fraction thins every neighbourhood evenly.
 * Petal rim points still rank at half value. Deterministic; `spacing` <= 0 falls back to pointRank.
 */
export function computeRanks(
  positions: ArrayLike<number>, partIds: ArrayLike<number>, uv: ArrayLike<number>, count: number, spacing: number,
): Float32Array {
  const out = new Float32Array(count);
  let mnx = Infinity, mny = Infinity, mnz = Infinity, mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) continue;
    if (x < mnx) mnx = x; if (x > mxx) mxx = x;
    if (y < mny) mny = y; if (y > mxy) mxy = y;
    if (z < mnz) mnz = z; if (z > mxz) mxz = z;
  }
  const maxExt = Math.max(mxx - mnx, mxy - mny, mxz - mnz);
  const fallback = () => {
    for (let i = 0; i < count; i++) out[i] = pointRank(i, partIds[i], uv[i * 2], uv[i * 2 + 1]);
    return out;
  };
  if (!(maxExt > 1e-9) || !(spacing > 0)) return fallback();
  const cs = Math.max(3 * spacing, maxExt / 128);
  const nx = Math.floor((mxx - mnx) / cs) + 1, ny = Math.floor((mxy - mny) / cs) + 1, nz = Math.floor((mxz - mnz) / cs) + 1;
  const seen = new Uint32Array(nx * ny * nz);
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    let r: number;
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) {
      r = hash01(i, 31337);
    } else {
      const key = Math.floor((x - mnx) / cs) + Math.floor((y - mny) / cs) * nx + Math.floor((z - mnz) / cs) * nx * ny;
      r = fract(hash01(key, 99) + seen[key]++ * PHI);
    }
    const u = uv[i * 2], v = uv[i * 2 + 1];
    out[i] = partIds[i] === 0 && (u < 0.08 || u > 0.92 || v > 0.94) ? r * 0.5 : r;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Per-flower bounds and rank histogram
// ---------------------------------------------------------------------------

export interface FlowerBounds {
  count: number;
  cx: number;
  cy: number;
  cz: number;
  /** Half of the largest bounding-box extent. */
  radius: number;
}

/** `slots[i]` is the (already clamped) flower slot of point i. Always returns MAX_FLOWERS entries. */
export function computeFlowerBounds(positions: ArrayLike<number>, slots: ArrayLike<number>, count: number): FlowerBounds[] {
  const mn = new Float64Array(MAX_FLOWERS * 3).fill(Infinity);
  const mx = new Float64Array(MAX_FLOWERS * 3).fill(-Infinity);
  const cnt = new Uint32Array(MAX_FLOWERS);
  for (let i = 0; i < count; i++) {
    const s = flowerSlot(slots[i]);
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) continue;
    cnt[s]++;
    const k = s * 3;
    if (x < mn[k]) mn[k] = x; if (x > mx[k]) mx[k] = x;
    if (y < mn[k + 1]) mn[k + 1] = y; if (y > mx[k + 1]) mx[k + 1] = y;
    if (z < mn[k + 2]) mn[k + 2] = z; if (z > mx[k + 2]) mx[k + 2] = z;
  }
  const out: FlowerBounds[] = [];
  for (let s = 0; s < MAX_FLOWERS; s++) {
    const k = s * 3;
    if (cnt[s] === 0) { out.push({ count: 0, cx: 0, cy: 0, cz: 0, radius: 0 }); continue; }
    out.push({
      count: cnt[s],
      cx: (mn[k] + mx[k]) / 2, cy: (mn[k + 1] + mx[k + 1]) / 2, cz: (mn[k + 2] + mx[k + 2]) / 2,
      radius: Math.max(0.05, Math.max(mx[k] - mn[k], mx[k + 1] - mn[k + 1], mx[k + 2] - mn[k + 2]) / 2),
    });
  }
  return out;
}

/** Cumulative rank histogram per flower slot: cum[s*(BINS+1)+k] = number of points with rank bin < k. */
export function buildRankHistogram(ranks: ArrayLike<number>, slots: ArrayLike<number>, count: number): Uint32Array {
  const W = RANK_BINS + 1;
  const cum = new Uint32Array(MAX_FLOWERS * W);
  for (let i = 0; i < count; i++) {
    const bin = Math.min(RANK_BINS - 1, Math.floor(clamp(ranks[i], 0, 1) * RANK_BINS));
    cum[flowerSlot(slots[i]) * W + 1 + bin]++;
  }
  for (let s = 0; s < MAX_FLOWERS; s++) for (let k = 1; k < W; k++) cum[s * W + k] += cum[s * W + k - 1];
  return cum;
}

/** Number of points drawn when slot s keeps fraction keeps[s] (linear interpolation inside a bin). */
export function drawnPoints(cum: Uint32Array, keeps: ArrayLike<number>): number {
  const W = RANK_BINS + 1;
  let total = 0;
  for (let s = 0; s < MAX_FLOWERS; s++) {
    const x = clamp(keeps[s], 0, 1) * RANK_BINS;
    const i = Math.min(RANK_BINS - 1, Math.floor(x));
    const a = cum[s * W + i], b = cum[s * W + i + 1];
    total += a + (b - a) * (x - i);
  }
  return Math.round(total);
}

// ---------------------------------------------------------------------------
// Per-flower keep fraction
// ---------------------------------------------------------------------------

/** View-space description of one flower: centre (x, y), depth = distance in front of the camera, bounding radius. */
export interface FlowerView {
  count: number;
  x: number;
  y: number;
  depth: number;
  radius: number;
}

/** Area of the intersection of two discs. */
export function circleOverlapArea(d: number, r1: number, r2: number): number {
  if (d >= r1 + r2) return 0;
  if (d <= Math.abs(r1 - r2)) return Math.PI * Math.min(r1, r2) ** 2;
  const a = r1 * r1 * Math.acos(clamp((d * d + r1 * r1 - r2 * r2) / (2 * d * r1), -1, 1));
  const b = r2 * r2 * Math.acos(clamp((d * d + r2 * r2 - r1 * r1) / (2 * d * r2), -1, 1));
  const c = 0.5 * Math.sqrt(Math.max(0, (-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2)));
  return a + b - c;
}

/**
 * Target keep fraction per flower (null entries -> 1). `uScale` = drawing-buffer pixels per world unit at distance 1
 * (height / (2 tan(fov/2))). The flower's covered area is FLOWER_COVERAGE of its bounding disc; the part hidden behind
 * nearer flowers counts at half weight, so dense, overlapping bouquets drop more points than isolated flowers.
 * keep = targetPpp / (points per covered pixel), clamped to [KEEP_FLOOR, 1].
 */
export function computeKeepTargets(flowers: ReadonlyArray<FlowerView | null>, uScale: number, targetPpp: number): number[] {
  const n = flowers.length;
  const sx: number[] = [], sy: number[] = [], sr: number[] = [];
  for (const f of flowers) {
    if (!f || !(f.depth > 1e-6)) { sx.push(0); sy.push(0); sr.push(0); continue; }
    sx.push((f.x * uScale) / f.depth); sy.push((f.y * uScale) / f.depth); sr.push((f.radius * uScale) / f.depth);
  }
  const keeps: number[] = [];
  for (let i = 0; i < n; i++) {
    const f = flowers[i];
    if (!f || !(f.depth > 1e-6) || f.count === 0) { keeps.push(1); continue; }
    const disc = Math.PI * sr[i] * sr[i];
    let hidden = 0;
    for (let j = 0; j < n; j++) {
      const g = flowers[j];
      if (j === i || !g || !(g.depth > 1e-6) || g.depth >= f.depth) continue; // only nearer flowers hide this one
      hidden += circleOverlapArea(Math.hypot(sx[i] - sx[j], sy[i] - sy[j]), sr[i], sr[j]) / Math.max(disc, 1e-9);
    }
    hidden = Math.min(0.85, hidden);
    const covered = Math.max(1, disc * FLOWER_COVERAGE);
    const ppp = f.count / (covered * (1 - 0.5 * hidden));
    keeps.push(clamp(targetPpp / ppp, KEEP_FLOOR, 1));
  }
  return keeps;
}

/** Exponential approach so detail changes fade rather than pop (tau ~ 120 ms). */
export function smoothKeep(prev: number, target: number, dtMs: number): number {
  const a = 1 - Math.exp(-Math.max(0, dtMs) / 120);
  const v = prev + (target - prev) * a;
  return Math.abs(v - target) < 0.004 ? target : v;
}
