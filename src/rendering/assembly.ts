/**
 * Assembly animation: the flower grows together quietly. Points drift in from close by and fade in: stem, then leaves,
 * then petals from the centre of each head outward. Pure (no three.js, no DOM). `assemblyOffsetInto` and `assemblyFade`
 * are mirrored in the vertex shader (same hash, same constants) and used on the CPU by ASCII mode.
 */
import { MAX_FLOWERS, flowerSlot } from './lod';

export const ASM = {
  /** Each point moves for this fraction of the total time. */
  flight: 0.3,
  /** Start distance as a fraction of the cloud radius (close by, never a far scatter). */
  minDrift: 0.04,
  maxDrift: 0.12,
  /** Default duration this module is tuned for (ms). */
  recommendedMs: 3000,
} as const;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** 24-bit hash in [0,1): integer maths identical to the GLSL version, so CPU and GPU agree. */
export function hash24(x: number, y: number): number {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h >>> 8) / 16777216;
}

export const smooth01 = (t: number): number => { const s = clamp01(t); return s * s * (3 - 2 * s); };

export interface HeadInfo { headX: number; headY: number; headZ: number; headRadius: number; pivotZ: number; height: number }

/**
 * Start time (0..0.7) of every point, computed once per cloud. Stem 0-0.2 (bottom up), leaves 0.2-0.3, sepals ~0.35,
 * petals and centre 0.38-0.68 by distance from their own head centre (inside first). Every point lands by progress 1.
 */
export function assemblyDelays(
  positions: ArrayLike<number>, partIds: ArrayLike<number>, slots: ArrayLike<number>, count: number, heads: ReadonlyArray<HeadInfo>,
  style: 'parts' | 'rise' | 'swirl' | 'bloom' = 'parts',
): Float32Array {
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const h = heads[Math.min(MAX_FLOWERS - 1, flowerSlot(slots[i]))];
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    const part = partIds[i];
    const up = h && h.height > 0 ? clamp01((z - h.pivotZ) / h.height) : 0;
    let d: number;
    if (part === 1) d = 0.2 * up;
    else if (part === 2) d = 0.2 + 0.1 * up;
    else {
      const r = h && h.headRadius > 0 ? clamp01(Math.hypot(x - h.headX, y - h.headY, z - h.headZ) / (1.2 * h.headRadius)) : 0;
      d = part === 4 ? 0.32 + 0.06 * r : 0.38 + 0.3 * r;
    }
    if (style !== 'parts' && h && h.height > 0) {
      if (style === 'rise') d = 0.66 * up;
      else if (style === 'swirl') d = 0.66 * (0.5 * (Math.atan2(y - h.headY, x - h.headX) / (2 * Math.PI) + 0.5) + 0.5 * up);
      else d = 0.66 * clamp01(Math.hypot(x - h.headX, y - h.headY, z - h.headZ) / h.height);
    }
    if (part === 5) d = 0.7; // paper wrap loads last
    out[i] = Number.isFinite(d) ? d + 0.02 * hash24(i, 4) : 0;
  }
  return out;
}

export interface AssemblyParams {
  /** Cloud radius: the drift distance scales with it. */
  radius: number;
}

/** Writes [ox, oy, oz, local]. local 0 = not started (invisible), 1 = in place. progress >= 1 gives exactly [0,0,0,1]. */
export function assemblyOffsetInto(out: { [i: number]: number }, index: number, delay: number, progress: number, p: AssemblyParams): void {
  if (!(progress < 1)) { out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 1; return; }
  const local = clamp01((progress - delay) / ASM.flight);
  const remain = (1 - local) * (1 - local) * (1 - local); // ease-out cubic
  const cz = hash24(index, 1) * 2 - 1;
  const ph = 2 * Math.PI * hash24(index, 2);
  const rr = Math.sqrt(Math.max(0, 1 - cz * cz));
  const dist = (ASM.minDrift + (ASM.maxDrift - ASM.minDrift) * hash24(index, 3)) * p.radius * remain;
  out[0] = rr * Math.cos(ph) * dist;
  out[1] = rr * Math.sin(ph) * dist;
  out[2] = cz * dist;
  out[3] = local;
}

export function assemblyOffset(index: number, delay: number, progress: number, p: AssemblyParams): { x: number; y: number; z: number; local: number } {
  const o = [0, 0, 0, 0];
  assemblyOffsetInto(o, index, delay, progress, p);
  return { x: o[0], y: o[1], z: o[2], local: o[3] };
}

/** Opacity of a point at its local progress (the shader dithers with it; ASCII dims with it). */
export const assemblyFade = (local: number): number => smooth01(local / 0.8);
