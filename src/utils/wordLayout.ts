/**
 * Word layout (typography mode): picks which points of a PointCloud get a word, and with what
 * direction / colour / size. Pure functions: no three.js, no DOM, no Math.random.
 * Imports only from ../contracts/types (the compiler moves this file to src/utils/ when merging).
 *
 * How the selection works (all deterministic, depends only on the cloud and the options):
 *  1. Every point gets a fixed key; the k points with the smallest keys are selected, so the selection for a
 *     lower density is always a PREFIX of the one for a higher density (raising density only adds points,
 *     the words of the points already chosen never change).
 *  2. Keys are stratified per groupId: inside a group (a petal, a leaf, the stem ...) the points are ordered
 *     along a Morton (z-order) curve and then taken in van der Corput order, which spreads any prefix
 *     evenly over the group's surface (blue-noise-like, no bald patches). A point of rank r in a group of
 *     N points gets key (r + phi_g) / N with a per-group hash offset phi_g in [0,1). Consequently any
 *     prefix contains about key * N_g points of every group g: words are proportional to the point share
 *     of each group, to within +-1 point.
 *  3. The k smallest keys are found with a histogram, O(n), no full sort.
 */
import type { PointCloud } from '../contracts/types';

export interface WordLayoutOptions {
  /** 0..1, share of the cloud's points that get a word. */
  density: number;
  /** Vocabulary size; wordIndex = selection order % words. */
  words: number;
  /** Cap on the number of instances (default 8000). */
  max?: number;
}

export interface WordInstances {
  count: number;
  /** Index of the source point in the cloud. */
  source: Uint32Array;
  /** Vocabulary entry (cyclic in selection order: k % words). */
  wordIndex: Uint16Array;
  /** 3*count. */
  position: Float32Array;
  /** 3*count. Unit, text direction (from cloud.tangents). */
  tangent: Float32Array;
  /** 3*count. Unit, facing side (from cloud.normals). */
  normal: Float32Array;
  /** 3*count. From cloud.colors. */
  color: Float32Array;
  /** count. Relative scale 0.7..1.3, stable per source point. */
  size: Float32Array;
}

const DEFAULT_MAX = 8000;
const IDX_BITS = 19; // up to 524,288 points (LIMITS.maxPoints is 400,000)
const MORTON_BITS = 18; // 6 bits per axis
const IDX_SPAN = 2 ** IDX_BITS;
const BINS = 4096;

/** 32-bit integer hash -> [0,1). */
function hash01(x: number): number {
  let h = Math.imul(x | 0, 0x9e3779b1) ^ 0x85ebca6b;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Spreads the low 6 bits of v so that there are two zero bits between each. */
function spread6(v: number): number {
  v = (v | (v << 8)) & 0x0300f00f;
  v = (v | (v << 4)) & 0x030c30c3;
  v = (v | (v << 2)) & 0x09249249;
  return v;
}

/** Reverses the lowest `bits` bits of x (van der Corput radical inverse in base 2, as an integer). */
function reverseBits(x: number, bits: number): number {
  x = ((x >>> 1) & 0x55555555) | ((x & 0x55555555) << 1);
  x = ((x >>> 2) & 0x33333333) | ((x & 0x33333333) << 2);
  x = ((x >>> 4) & 0x0f0f0f0f) | ((x & 0x0f0f0f0f) << 4);
  x = ((x >>> 8) & 0x00ff00ff) | ((x & 0x00ff00ff) << 8);
  x = (x >>> 16) | (x << 16);
  return (x >>> 0) >>> (32 - bits);
}

export function layoutWords(cloud: PointCloud, o: WordLayoutOptions): WordInstances {
  const n = cloud.count;
  const density = Number.isFinite(o.density) ? Math.min(1, Math.max(0, o.density)) : 0;
  const words = Math.min(65535, Math.max(1, Math.floor(Number.isFinite(o.words) ? o.words : 1)));
  const cap = Math.max(0, Math.floor(o.max ?? DEFAULT_MAX));
  const k = Math.min(Math.round(density * n), cap, n);
  if (k <= 0) return emptyInstances();

  const keys = computeKeys(cloud);

  // ---- k smallest (key, index) with a histogram: everything in lower bins + the needed part of one bin.
  const bin = new Uint16Array(n);
  const hist = new Uint32Array(BINS);
  for (let i = 0; i < n; i++) {
    const b = Math.min(BINS - 1, Math.floor((keys[i] / 2) * BINS));
    bin[i] = b;
    hist[b]++;
  }
  let acc = 0;
  let cut = 0;
  while (cut < BINS && acc + hist[cut] < k) acc += hist[cut++];
  const need = k - acc; // how many to take from bin `cut`
  const chosen: number[] = [];
  const edge: number[] = [];
  for (let i = 0; i < n; i++) {
    if (bin[i] < cut) chosen.push(i);
    else if (bin[i] === cut) edge.push(i);
  }
  edge.sort((a, b) => keys[a] - keys[b] || a - b);
  for (let j = 0; j < need; j++) chosen.push(edge[j]);
  chosen.sort((a, b) => keys[a] - keys[b] || a - b); // selection order

  const rank = new Map<number, number>();
  sentenceOrder(cloud, [...chosen]).forEach((i, r) => rank.set(i, r));

  // ---- outputs
  const out: WordInstances = {
    count: k,
    source: new Uint32Array(k),
    wordIndex: new Uint16Array(k),
    position: new Float32Array(k * 3),
    tangent: new Float32Array(k * 3),
    normal: new Float32Array(k * 3),
    color: new Float32Array(k * 3),
    size: new Float32Array(k),
  };
  for (let j = 0; j < k; j++) {
    const i = chosen[j];
    const m = j * 3;
    const s = i * 3;
    out.source[j] = i;
    out.wordIndex[j] = rank.get(i)! % words; // words read in sentence order
    out.position[m] = cloud.positions[s];
    out.position[m + 1] = cloud.positions[s + 1];
    out.position[m + 2] = cloud.positions[s + 2];
    out.color[m] = cloud.colors[s];
    out.color[m + 1] = cloud.colors[s + 1];
    out.color[m + 2] = cloud.colors[s + 2];
    out.size[j] = 0.7 + 0.6 * hash01(i * 2 + 1);

    // unit normal (fallback +Z), unit tangent perpendicular-ish to it (fallback built from the normal)
    let nx = cloud.normals[s];
    let ny = cloud.normals[s + 1];
    let nz = cloud.normals[s + 2];
    let nl = Math.hypot(nx, ny, nz);
    if (!(nl > 1e-6) || !Number.isFinite(nl)) {
      nx = 0;
      ny = 0;
      nz = 1;
      nl = 1;
    }
    nx /= nl;
    ny /= nl;
    nz /= nl;
    let tx = cloud.tangents[s];
    let ty = cloud.tangents[s + 1];
    let tz = cloud.tangents[s + 2];
    let tl = Math.hypot(tx, ty, tz);
    if (!(tl > 1e-6) || !Number.isFinite(tl)) {
      // cross(n, Z) or, when n is (anti)parallel to Z, cross(n, X)
      tx = ny;
      ty = -nx;
      tz = 0;
      tl = Math.hypot(tx, ty, tz);
      if (tl < 1e-6) {
        tx = 1;
        ty = 0;
        tz = 0;
        tl = 1;
      }
    }
    out.tangent[m] = tx / tl;
    out.tangent[m + 1] = ty / tl;
    out.tangent[m + 2] = tz / tl;
    out.normal[m] = nx;
    out.normal[m + 1] = ny;
    out.normal[m + 2] = nz;
  }
  return out;
}

/**
 * Reorders the chosen points so consecutive words read along a line: petal by petal, in angular lanes,
 * each lane running from the petal edge (far from the flower's head centre) inward.
 */
function sentenceOrder(cloud: PointCloud, chosen: number[], lanes?: Map<number, string>): number[] {
  const P = cloud.positions;
  const slot = (i: number) => cloud.flowerIds?.[i] ?? 0;
  const sum = new Map<number, number[]>();
  for (let i = 0; i < cloud.count; i++) {
    if (cloud.partIds[i] !== 0) continue;
    const c = sum.get(slot(i)) ?? [0, 0, 0, 0];
    c[0] += P[i * 3]; c[1] += P[i * 3 + 1]; c[2] += P[i * 3 + 2]; c[3]++;
    sum.set(slot(i), c);
  }
  const key = new Map<number, [number, number, number]>();
  for (const i of chosen) {
    const c = sum.get(slot(i)) ?? [0, 0, 0, 1];
    const dx = P[i * 3] - c[0] / c[3], dy = P[i * 3 + 1] - c[1] / c[3], dz = P[i * 3 + 2] - c[2] / c[3];
    const lane = Math.round(Math.atan2(dy, dx) * 8);
    lanes?.set(i, `${cloud.groupIds[i]}:${lane}`);
    key.set(i, [cloud.groupIds[i], lane, -Math.hypot(dx, dy, dz)]);
  }
  chosen.sort((a, b) => { const x = key.get(a)!, y = key.get(b)!; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || a - b; });
  return chosen;
}

/**
 * Per instance [dx, dy, dz, kind]: the step to the next word inward in its lane.
 * kind 0 = middle, 1 = last (fades out at the centre), 2 = first (fades in at the edge), 3 = alone (still).
 */
export function wordFlow(cloud: PointCloud, source: ArrayLike<number>): Float32Array {
  const lanes = new Map<number, string>();
  const order = sentenceOrder(cloud, Array.from(source), lanes);
  const at = new Map<number, number>();
  for (let k = 0; k < source.length; k++) at.set(source[k], k);
  const out = new Float32Array(source.length * 4), P = cloud.positions;
  order.forEach((i, r) => {
    const prev = order[r - 1], next = order[r + 1], o = at.get(i)! * 4;
    const first = prev === undefined || lanes.get(prev) !== lanes.get(i);
    const last = next === undefined || lanes.get(next) !== lanes.get(i);
    if (!last) for (let a = 0; a < 3; a++) out[o + a] = P[next * 3 + a] - P[i * 3 + a];
    out[o + 3] = first && last ? 3 : last ? 1 : first ? 2 : 0;
  });
  return out;
}

function emptyInstances(): WordInstances {
  return {
    count: 0,
    source: new Uint32Array(0),
    wordIndex: new Uint16Array(0),
    position: new Float32Array(0),
    tangent: new Float32Array(0),
    normal: new Float32Array(0),
    color: new Float32Array(0),
    size: new Float32Array(0),
  };
}

/** Per-point key in [0, 2): see the file header. */
function computeKeys(cloud: PointCloud): Float64Array {
  const n = cloud.count;
  const P = cloud.positions;
  const G = cloud.groupIds;

  // per-group bounding boxes (for the Morton quantisation)
  let maxG = 0;
  for (let i = 0; i < n; i++) if (G[i] > maxG) maxG = G[i];
  const bb = new Float32Array((maxG + 1) * 6);
  for (let g = 0; g <= maxG; g++) {
    bb[g * 6] = bb[g * 6 + 1] = bb[g * 6 + 2] = Infinity;
    bb[g * 6 + 3] = bb[g * 6 + 4] = bb[g * 6 + 5] = -Infinity;
  }
  for (let i = 0; i < n; i++) {
    const b = G[i] * 6;
    for (let a = 0; a < 3; a++) {
      const v = P[i * 3 + a];
      if (v < bb[b + a]) bb[b + a] = v;
      if (v > bb[b + 3 + a]) bb[b + 3 + a] = v;
    }
  }

  // one native sort on a composite integer key: group | morton | index  (< 2^53, exact in a double)
  const comp = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const b = G[i] * 6;
    const ex = bb[b + 3] - bb[b];
    const ey = bb[b + 4] - bb[b + 1];
    const ez = bb[b + 5] - bb[b + 2];
    const qx = ex > 0 ? Math.min(63, Math.floor(((P[i * 3] - bb[b]) / ex) * 64)) : 0;
    const qy = ey > 0 ? Math.min(63, Math.floor(((P[i * 3 + 1] - bb[b + 1]) / ey) * 64)) : 0;
    const qz = ez > 0 ? Math.min(63, Math.floor(((P[i * 3 + 2] - bb[b + 2]) / ez) * 64)) : 0;
    const morton = spread6(qx) | (spread6(qy) << 1) | (spread6(qz) << 2);
    comp[i] = (G[i] * 2 ** MORTON_BITS + morton) * IDX_SPAN + i;
  }
  comp.sort();

  const keys = new Float64Array(n);
  const order = new Uint32Array(n); // point indices in (group, morton) order
  for (let j = 0; j < n; j++) {
    const c = comp[j];
    order[j] = c - Math.floor(c / IDX_SPAN) * IDX_SPAN;
  }
  let start = 0;
  while (start < n) {
    const g = G[order[start]];
    let end = start + 1;
    while (end < n && G[order[end]] === g) end++;
    const N = end - start;
    const phi = hash01(g * 7919 + 17);
    // van der Corput order over the group's spatial order: rank r -> spatial position vdc(r)
    let bits = 0;
    while (2 ** bits < N) bits++;
    const M = 2 ** bits;
    let rank = 0;
    for (let j = 0; j < M; j++) {
      const q = bits === 0 ? 0 : reverseBits(j, bits);
      if (q < N) {
        keys[order[start + q]] = (rank + phi) / N;
        rank++;
      }
    }
    start = end;
  }
  return keys;
}
