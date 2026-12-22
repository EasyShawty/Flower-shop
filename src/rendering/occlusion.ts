/**
 * Pure per-cloud preprocessing (no three.js, no DOM): ambient occlusion and the ASCII point cap.
 *
 * AO: a coarse occupancy voxel grid (<= 48 cells on the longest axis) is filled with the points. For every point
 * a fixed, deterministic set of samples is taken in the hemisphere around its normal (one straight along the normal
 * plus a ring of 6 at 50 degrees from it, each at 3 distances) and the weighted fraction of occupied voxels darkens it.
 * Samples start >= 1.28 voxels away from the point's own surface, so a flat plane gives AO 1. Both hemispheres are
 * computed, because the renderer is two-sided: [front, back] per point (back = the side facing -normal).
 */
import { hash01 } from './ascii';
import { spacingFromOccupancy } from './lod';

export const AO_PARAMS = {
  resolution: 48,
  /** Sample distances in voxel sizes, and their weights. */
  distances: [2.0, 3.5, 5.5] as readonly number[],
  weights: [1.0, 0.7, 0.5] as readonly number[],
  ringCount: 6,
  /** Elevation of the ring samples above the surface plane's normal axis: angle from the normal. */
  ringAngleDeg: 50,
  /** AO is never darker than 1 - maxDarken. */
  maxDarken: 0.7,
} as const;

export interface AoInput {
  count: number;
  positions: ArrayLike<number>;
  normals: ArrayLike<number>;
  tangents: ArrayLike<number>;
}

/** Returns 2*count floats in [1-maxDarken, 1]: [front0, back0, front1, back1, ...]. 1 = unoccluded. */
export function computeAmbientOcclusion(
  input: AoInput,
  resolution: number = AO_PARAMS.resolution,
  /** Optional out-parameter: typical point spacing, estimated from the same voxel grid (0 if unknown). */
  stats?: { spacing: number },
): Float32Array {
  if (stats) stats.spacing = 0;
  const n = input.count;
  const out = new Float32Array(n * 2).fill(1);
  if (n === 0) return out;
  const pos = input.positions, nor = input.normals, tan = input.tangents;

  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) continue;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const maxExt = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
  if (!(maxExt > 1e-9)) return out; // empty / single point / all non-finite

  const res = Math.max(4, Math.floor(resolution));
  const cs = maxExt / (res - 1);
  const inv = 1 / cs;
  const nx = Math.floor((maxX - minX) * inv) + 1;
  const ny = Math.floor((maxY - minY) * inv) + 1;
  const nz = Math.floor((maxZ - minZ) * inv) + 1;
  const occ = new Uint8Array(nx * ny * nz);
  const sxy = nx * ny;
  for (let i = 0; i < n; i++) {
    const ix = Math.floor((pos[i * 3] - minX) * inv);
    const iy = Math.floor((pos[i * 3 + 1] - minY) * inv);
    const iz = Math.floor((pos[i * 3 + 2] - minZ) * inv);
    if (ix >= 0 && ix < nx && iy >= 0 && iy < ny && iz >= 0 && iz < nz) occ[ix + iy * nx + iz * sxy] = 1;
  }

  if (stats) {
    let occupied = 0;
    for (let i = 0; i < occ.length; i++) occupied += occ[i];
    stats.spacing = spacingFromOccupancy(occupied, cs, n);
  }

  // Sample set in the local frame (a along tangent, b along bitangent, c along the hemisphere axis), in world units.
  const ang = (AO_PARAMS.ringAngleDeg * Math.PI) / 180;
  const sinE = Math.sin(ang), cosE = Math.cos(ang);
  const sa: number[] = [], sb: number[] = [], sc: number[] = [], sw: number[] = [];
  AO_PARAMS.distances.forEach((dv, di) => {
    const d = dv * cs, w = AO_PARAMS.weights[di];
    sa.push(0); sb.push(0); sc.push(d); sw.push(w);
    for (let k = 0; k < AO_PARAMS.ringCount; k++) {
      const az = (k * 2 * Math.PI) / AO_PARAMS.ringCount;
      sa.push(sinE * Math.cos(az) * d); sb.push(sinE * Math.sin(az) * d); sc.push(cosE * d); sw.push(w);
    }
  });
  const S = sw.length;
  let wSum = 0;
  for (let s = 0; s < S; s++) wSum += sw[s];

  const lookup = (x: number, y: number, z: number): number => {
    const ix = Math.floor((x - minX) * inv), iy = Math.floor((y - minY) * inv), iz = Math.floor((z - minZ) * inv);
    if (ix < 0 || ix >= nx || iy < 0 || iy >= ny || iz < 0 || iz >= nz) return 0;
    return occ[ix + iy * nx + iz * sxy];
  };

  for (let i = 0; i < n; i++) {
    const k = i * 3;
    const px = pos[k], py = pos[k + 1], pz = pos[k + 2];
    if (!(Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(pz))) continue;
    let nxv = nor[k], nyv = nor[k + 1], nzv = nor[k + 2];
    const nl = Math.hypot(nxv, nyv, nzv);
    if (!(nl > 1e-6)) continue;
    nxv /= nl; nyv /= nl; nzv /= nl;
    // Orthonormal frame from the supplied tangent (falls back to any perpendicular).
    let tx = tan[k], ty = tan[k + 1], tz = tan[k + 2];
    const td = tx * nxv + ty * nyv + tz * nzv;
    tx -= nxv * td; ty -= nyv * td; tz -= nzv * td;
    let tl = Math.hypot(tx, ty, tz);
    if (!(tl > 1e-6)) {
      if (Math.abs(nxv) < 0.9) { tx = 0; ty = -nzv; tz = nyv; } else { tx = nzv; ty = 0; tz = -nxv; }
      tl = Math.hypot(tx, ty, tz);
    }
    tx /= tl; ty /= tl; tz /= tl;
    const bx = nyv * tz - nzv * ty, by = nzv * tx - nxv * tz, bz = nxv * ty - nyv * tx;

    for (let side = 0; side < 2; side++) {
      const sg = side === 0 ? 1 : -1;
      let hit = 0;
      for (let s = 0; s < S; s++) {
        const a = sa[s], b = sb[s], c = sc[s] * sg;
        if (lookup(px + a * tx + b * bx + c * nxv, py + a * ty + b * by + c * nyv, pz + a * tz + b * bz + c * nzv)) hit += sw[s];
      }
      out[i * 2 + side] = 1 - AO_PARAMS.maxDarken * (hit / wSum);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// ASCII point cap
// ---------------------------------------------------------------------------

export interface CloudArrays {
  count: number;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  /** Optional per-point flower slot and PartId; carried through the subsample. */
  flowers?: Float32Array;
  parts?: Uint8Array;
  groups?: Float32Array;
  delays?: Float32Array;
}

/**
 * If count > maxPoints, keep one point per block of `stride = ceil(count/maxPoints)` consecutive points, chosen by a
 * hash of the block index (deterministic, and immune to aliasing with structured point order). Otherwise returns the
 * input arrays untouched (no copy). Used only for ASCII projection, never for points mode or AO.
 */
export function subsampleCloud(src: CloudArrays, maxPoints: number): CloudArrays & { stride: number } {
  const n = src.count;
  const stride = Math.max(1, Math.ceil(n / Math.max(1, maxPoints)));
  if (stride === 1) return { ...src, stride: 1 };
  const blocks = Math.ceil(n / stride);
  const positions = new Float32Array(blocks * 3);
  const normals = new Float32Array(blocks * 3);
  const colors = new Float32Array(blocks * 3);
  const flowers = src.flowers ? new Float32Array(blocks) : undefined;
  const parts = src.parts ? new Uint8Array(blocks) : undefined;
  const groups = src.groups ? new Float32Array(blocks) : undefined;
  const delays = src.delays ? new Float32Array(blocks) : undefined;
  for (let b = 0; b < blocks; b++) {
    const start = b * stride;
    const size = Math.min(stride, n - start);
    const i = start + Math.min(size - 1, Math.floor(hash01(b, 7919) * size));
    if (flowers) flowers[b] = src.flowers![i];
    if (parts) parts[b] = src.parts![i];
    if (groups) groups[b] = src.groups![i];
    if (delays) delays[b] = src.delays![i];
    for (let a = 0; a < 3; a++) {
      positions[b * 3 + a] = src.positions[i * 3 + a];
      normals[b * 3 + a] = src.normals[i * 3 + a];
      colors[b * 3 + a] = src.colors[i * 3 + a];
    }
  }
  return { count: blocks, positions, normals, colors, flowers, parts, groups, delays, stride };
}
