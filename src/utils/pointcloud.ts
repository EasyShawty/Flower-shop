/**
 * PointCloud helpers. Owner: ART 1 (Compiler).
 * Everyone may import these; nobody may edit them.
 */
import { LIMITS, StudioError, type PointCloud } from '../contracts/types';

/** Zero-filled cloud with `count` points. Normals/tangents are NOT valid until you fill them. */
export function allocPointCloud(count: number): PointCloud {
  if (!Number.isInteger(count) || count < 0) {
    throw new StudioError('INVALID_PARAM', `allocPointCloud: bad count ${count}`);
  }
  return {
    count,
    positions: new Float32Array(count * 3),
    normals: new Float32Array(count * 3),
    tangents: new Float32Array(count * 3),
    colors: new Float32Array(count * 3),
    uv: new Float32Array(count * 2),
    partIds: new Uint8Array(count),
    groupIds: new Uint16Array(count),
  };
}

/**
 * Concatenate clouds. groupIds of later clouds are shifted so they stay unique.
 * Throws POINT_LIMIT_EXCEEDED above LIMITS.maxPoints and INTERNAL above LIMITS.maxGroups.
 */
export function mergePointClouds(clouds: readonly PointCloud[]): PointCloud {
  const total = clouds.reduce((sum, c) => sum + c.count, 0);
  if (total > LIMITS.maxPoints) {
    throw new StudioError('POINT_LIMIT_EXCEEDED', `Merged cloud has ${total} points (max ${LIMITS.maxPoints}).`, {
      total,
    });
  }
  const out = allocPointCloud(total);
  // Contract 1.2: carry flowerIds when any input has them (inputs without them count as flower 0).
  // Later clouds are shifted so ids stay unique, the same way groupIds are.
  if (clouds.some((c) => c.flowerIds)) out.flowerIds = new Uint16Array(total);
  let offset = 0;
  let groupOffset = 0;
  let flowerOffset = 0;
  for (const c of clouds) {
    out.positions.set(c.positions, offset * 3);
    out.normals.set(c.normals, offset * 3);
    out.tangents.set(c.tangents, offset * 3);
    out.colors.set(c.colors, offset * 3);
    out.uv.set(c.uv, offset * 2);
    out.partIds.set(c.partIds, offset);

    let maxGroup = -1;
    for (let i = 0; i < c.count; i++) {
      const g = c.groupIds[i];
      if (g > maxGroup) maxGroup = g;
      const shifted = g + groupOffset;
      if (shifted > LIMITS.maxGroups) {
        throw new StudioError('INTERNAL', 'Too many groups when merging point clouds.');
      }
      out.groupIds[offset + i] = shifted;
    }
    groupOffset += maxGroup + 1;
    if (out.flowerIds) {
      let maxFlower = -1;
      for (let i = 0; i < c.count; i++) {
        const f = c.flowerIds ? c.flowerIds[i] : 0;
        if (f > maxFlower) maxFlower = f;
        out.flowerIds[offset + i] = f + flowerOffset;
      }
      flowerOffset += maxFlower + 1;
    }
    offset += c.count;
  }
  return out;
}

/**
 * Returns a NEW cloud transformed by a 4x4 matrix in column-major order
 * (the same layout as THREE.Matrix4.elements). Positions use the full matrix;
 * normals and tangents use the 3x3 part and are re-normalised.
 * Only rotation + translation + UNIFORM scale are supported.
 */
export function transformPointCloud(cloud: PointCloud, m: ArrayLike<number>): PointCloud {
  if (m.length !== 16) throw new StudioError('INVALID_PARAM', 'transformPointCloud: matrix needs 16 numbers.');
  const out = allocPointCloud(cloud.count);
  out.colors.set(cloud.colors);
  out.uv.set(cloud.uv);
  out.partIds.set(cloud.partIds);
  out.groupIds.set(cloud.groupIds);
  if (cloud.flowerIds) out.flowerIds = cloud.flowerIds.slice();

  for (let i = 0; i < cloud.count; i++) {
    const k = i * 3;
    const x = cloud.positions[k];
    const y = cloud.positions[k + 1];
    const z = cloud.positions[k + 2];
    out.positions[k] = m[0] * x + m[4] * y + m[8] * z + m[12];
    out.positions[k + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    out.positions[k + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];

    rotateNormalise(m, cloud.normals, out.normals, k);
    rotateNormalise(m, cloud.tangents, out.tangents, k);
  }
  return out;
}

function rotateNormalise(m: ArrayLike<number>, src: Float32Array, dst: Float32Array, k: number): void {
  const x = src[k];
  const y = src[k + 1];
  const z = src[k + 2];
  const rx = m[0] * x + m[4] * y + m[8] * z;
  const ry = m[1] * x + m[5] * y + m[9] * z;
  const rz = m[2] * x + m[6] * y + m[10] * z;
  const len = Math.hypot(rx, ry, rz) || 1;
  dst[k] = rx / len;
  dst[k + 1] = ry / len;
  dst[k + 2] = rz / len;
}

/**
 * Checks every contract invariant. Returns human-readable problems ([] = valid).
 * Reports only the first offending index per check so the output stays short.
 */
export function validatePointCloud(cloud: PointCloud): string[] {
  const problems: string[] = [];
  const n = cloud.count;

  if (!Number.isInteger(n) || n < 0) return [`count is not a non-negative integer: ${n}`];
  if (n > LIMITS.maxPoints) problems.push(`count ${n} exceeds LIMITS.maxPoints (${LIMITS.maxPoints})`);

  const lengths: Array<[string, number, number]> = [
    ['positions', cloud.positions.length, n * 3],
    ['normals', cloud.normals.length, n * 3],
    ['tangents', cloud.tangents.length, n * 3],
    ['colors', cloud.colors.length, n * 3],
    ['uv', cloud.uv.length, n * 2],
    ['partIds', cloud.partIds.length, n],
    ['groupIds', cloud.groupIds.length, n],
  ];
  for (const [name, actual, expected] of lengths) {
    if (actual !== expected) problems.push(`${name}.length is ${actual}, expected ${expected}`);
  }
  if (cloud.flowerIds && cloud.flowerIds.length !== n) {
    problems.push(`flowerIds.length is ${cloud.flowerIds.length}, expected ${n}`);
  }
  if (problems.length > 0) return problems; // indexing below would be unsafe

  let firstBad: Record<string, number> = {};
  const flag = (check: string, i: number) => {
    if (!(check in firstBad)) firstBad[check] = i;
  };

  for (let i = 0; i < n; i++) {
    const k = i * 3;
    for (let a = 0; a < 3; a++) {
      if (!Number.isFinite(cloud.positions[k + a])) flag('positions are finite', i);
      const c = cloud.colors[k + a];
      if (!(c >= 0 && c <= 1)) flag('colors are within 0..1', i);
    }
    const nx = cloud.normals[k];
    const ny = cloud.normals[k + 1];
    const nz = cloud.normals[k + 2];
    const tx = cloud.tangents[k];
    const ty = cloud.tangents[k + 1];
    const tz = cloud.tangents[k + 2];
    if (!(Math.abs(Math.hypot(nx, ny, nz) - 1) <= 1e-3)) flag('normals are unit length', i);
    if (!(Math.abs(Math.hypot(tx, ty, tz) - 1) <= 1e-3)) flag('tangents are unit length', i);
    if (!(Math.abs(nx * tx + ny * ty + nz * tz) <= 0.02)) flag('tangents are perpendicular to normals', i);

    const u = cloud.uv[i * 2];
    const v = cloud.uv[i * 2 + 1];
    if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) flag('uv within 0..1', i);
    if (cloud.partIds[i] > 5) flag('partIds are 0..5', i);
  }

  for (const [check, i] of Object.entries(firstBad)) {
    problems.push(`${check}: first failure at point index ${i}`);
  }
  return problems;
}
