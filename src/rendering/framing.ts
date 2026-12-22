/** Pure camera-framing maths (no three.js) so it can be unit-tested in Node. */

export type Vec3 = [number, number, number];

export interface Bounds {
  min: Vec3;
  max: Vec3;
  center: Vec3;
  /** Radius of the sphere around `center` that contains the box (half the box diagonal). */
  radius: number;
}

/** Used before any cloud exists and for empty clouds: roughly a default single rose. */
export const DEFAULT_BOUNDS: Bounds = {
  min: [-1, -1, 0],
  max: [1, 1, 2.5],
  center: [0, 0, 1.25],
  radius: Math.hypot(2, 2, 2.5) / 2,
};

/** Direction from the orbit target to the initial camera (matches the prototype's 5,-8,3.5). Z up. */
export const DEFAULT_VIEW_DIRECTION: Vec3 = (() => {
  const v: Vec3 = [5, -8, 3.5];
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
})();

/** Bounding box of the first `count` points. Non-finite points are skipped. Empty -> DEFAULT_BOUNDS. */
export function computeBounds(positions: ArrayLike<number>, count: number): Bounds {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let seen = 0;
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    seen++;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  if (seen === 0) return { ...DEFAULT_BOUNDS };
  const radius = Math.max(Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2, 0.05);
  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
    center: [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2],
    radius,
  };
}

/** Distance from the target at which a sphere of `radius` fits the narrower field of view. */
export function frameDistance(radius: number, verticalFovRad: number, aspect: number, margin = 1.1): number {
  const a = Number.isFinite(aspect) && aspect > 0.05 ? aspect : 1;
  const horizontalFov = 2 * Math.atan(Math.tan(verticalFovRad / 2) * a);
  const half = Math.min(verticalFovRad, horizontalFov) / 2;
  return (radius * margin) / Math.sin(half);
}

export interface FitResult {
  center: Vec3;
  distance: number;
  /** Largest |ndc| reached along x and y when the camera is placed at this distance (for tests / reports). */
  extentX: number;
  extentY: number;
}

/**
 * Tight framing: place the camera along `dir` (unit vector from the target toward the camera, Z up) so the points'
 * real silhouette fills `fillShort` of the shorter screen side (and at most `fillLong` of the longer one). Exact for
 * perspective: every point gives a lower bound on the distance and the largest wins. The target is re-centred on the
 * silhouette first.
 */
export function fitView(
  positions: ArrayLike<number>, count: number, dir: Vec3, verticalFovRad: number, aspect: number,
  fillShort = 0.7, fillLong = 0.92,
): FitResult | null {
  if (count === 0) return null;
  const a = Number.isFinite(aspect) && aspect > 0.05 ? aspect : 1;
  const b0 = computeBounds(positions, count);
  const f: Vec3 = [-dir[0], -dir[1], -dir[2]];
  let rx = f[1] * 1 - f[2] * 0, ry = f[2] * 0 - f[0] * 1, rz = 0; // forward x worldUp(0,0,1)
  let rl = Math.hypot(rx, ry, rz);
  if (rl < 1e-6) { rx = 1; ry = 0; rz = 0; rl = 1; }
  rx /= rl; ry /= rl; rz /= rl;
  const ux = ry * f[2] - rz * f[1], uy = rz * f[0] - rx * f[2], uz = rx * f[1] - ry * f[0]; // right x forward

  const c = b0.center;
  let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3] - c[0], y = positions[i * 3 + 1] - c[1], z = positions[i * 3 + 2] - c[2];
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) continue;
    const pa = x * rx + y * ry + z * rz, pb = x * ux + y * uy + z * uz;
    if (pa < minA) minA = pa; if (pa > maxA) maxA = pa;
    if (pb < minB) minB = pb; if (pb > maxB) maxB = pb;
  }
  const mA = (minA + maxA) / 2, mB = (minB + maxB) / 2;
  const c1: Vec3 = [c[0] + rx * mA + ux * mB, c[1] + ry * mA + uy * mB, c[2] + rz * mA + uz * mB];

  const tanV = Math.tan(verticalFovRad / 2), tanH = tanV * a;
  const fillX = a >= 1 ? fillLong : fillShort, fillY = a >= 1 ? fillShort : fillLong;
  let d = 1e-3;
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3] - c1[0], y = positions[i * 3 + 1] - c1[1], z = positions[i * 3 + 2] - c1[2];
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) continue;
    const pa = Math.abs(x * rx + y * ry + z * rz), pb = Math.abs(x * ux + y * uy + z * uz);
    const toward = x * dir[0] + y * dir[1] + z * dir[2]; // + = closer to the camera
    const need = Math.max(pa / (fillX * tanH), pb / (fillY * tanV)) + toward;
    if (need > d) d = need;
  }
  let ex = 0, ey = 0;
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3] - c1[0], y = positions[i * 3 + 1] - c1[1], z = positions[i * 3 + 2] - c1[2];
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) continue;
    const depth = d - (x * dir[0] + y * dir[1] + z * dir[2]);
    if (depth <= 1e-6) continue;
    ex = Math.max(ex, Math.abs(x * rx + y * ry + z * rz) / (depth * tanH));
    ey = Math.max(ey, Math.abs(x * ux + y * uy + z * uz) / (depth * tanV));
  }
  return { center: c1, distance: d, extentX: ex, extentY: ey };
}
