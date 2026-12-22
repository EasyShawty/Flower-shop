/**
 * Small maths / colour / writer helpers for the geometry engine (ART 2).
 * Pure functions, no globals, no Math.random.
 */
import { PartId, StudioError, type PointCloud } from '../contracts/types';
import { allocPointCloud } from '../utils/pointcloud';

export type Vec3 = [number, number, number];
export type RGB = [number, number, number];

export const TAU = Math.PI * 2;
/** Golden angle in radians (137.508 deg). Same constant as GOLDEN in the reference rose generator. */
export const GOLDEN = Math.PI * (3 - Math.sqrt(5));

export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const normalize = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** a + b*k, handy for building frames. */
export const madd = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

// --------------------------------------------------------------------------- colour

const HEX = /^#[0-9a-fA-F]{6}$/;

/** '#rrggbb' -> sRGB 0..1, or null when malformed. */
export function parseHex(hex: unknown): RGB | null {
  if (typeof hex !== 'string' || !HEX.test(hex)) return null;
  return [
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255,
  ];
}
export const mixRgb = (a: RGB, b: RGB, t: number): RGB => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
export const scaleRgb = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];

// --------------------------------------------------------------------------- writer

/**
 * Fixed-capacity writer for one PointCloud. Set `part` and `group` before pushing.
 * `finish()` trims to the number of points actually written.
 */
export class PointWriter {
  readonly cloud: PointCloud;
  part: PartId = PartId.Other;
  group = 0;
  private i = 0;

  constructor(readonly capacity: number) {
    this.cloud = allocPointCloud(capacity);
  }

  get written(): number {
    return this.i;
  }

  push(p: Vec3, n: Vec3, t: Vec3, c: RGB, u: number, v: number): void {
    const i = this.i;
    if (i >= this.capacity) throw new StudioError('INTERNAL', 'PointWriter capacity exceeded.');
    const k = i * 3;
    const c0 = this.cloud;
    c0.positions[k] = p[0];
    c0.positions[k + 1] = p[1];
    c0.positions[k + 2] = p[2];
    c0.normals[k] = n[0];
    c0.normals[k + 1] = n[1];
    c0.normals[k + 2] = n[2];
    c0.tangents[k] = t[0];
    c0.tangents[k + 1] = t[1];
    c0.tangents[k + 2] = t[2];
    c0.colors[k] = clamp(c[0], 0, 1);
    c0.colors[k + 1] = clamp(c[1], 0, 1);
    c0.colors[k + 2] = clamp(c[2], 0, 1);
    c0.uv[i * 2] = clamp(u, 0, 1);
    c0.uv[i * 2 + 1] = clamp(v, 0, 1);
    c0.partIds[i] = this.part;
    c0.groupIds[i] = this.group;
    this.i = i + 1;
  }

  finish(): PointCloud {
    const n = this.i;
    if (n === this.capacity) return this.cloud;
    const c = this.cloud;
    return {
      count: n,
      positions: c.positions.slice(0, n * 3),
      normals: c.normals.slice(0, n * 3),
      tangents: c.tangents.slice(0, n * 3),
      colors: c.colors.slice(0, n * 3),
      uv: c.uv.slice(0, n * 2),
      partIds: c.partIds.slice(0, n),
      groupIds: c.groupIds.slice(0, n),
    };
  }
}
