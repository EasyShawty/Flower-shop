/**
 * Assembly animation ("nano blocks snap together"), pure: no three.js, no DOM.
 * `assemblyOffset` is mirrored 1:1 in the vertex shader (shaders.ts, same hash and same constants) and is used on the
 * CPU by ASCII mode. Offsets are in MODEL space and are added to a point's final position.
 */
export const ASM = {
  /** Each point flies for this fraction of the total time. */
  moveFrac: 0.4,
  /** delay = height * heightDelay + hash * hashDelay (stems rise first, petals last). */
  heightDelay: 0.45,
  hashDelay: 0.15,
  /** Last part of a point's flight: snap pulse and softening from block to dot. */
  snapFrac: 0.15,
  minScatter: 0.5,
  maxScatter: 2.5,
  pulseSize: 0.35,
  pulseGlow: 0.25,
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

export const easeOutExpo = (t: number): number => (t >= 1 ? 1 : t <= 0 ? 0 : 1 - Math.pow(2, -10 * t));

export interface AssemblyParams {
  /** Cloud radius: scatter distances are 0.5-2.5 x this. */
  radius: number;
  zmin: number;
  /** 1 / cloud height. */
  invHeight: number;
}

/**
 * Writes [ox, oy, oz, local] into `out`. `local` is the point's own flight progress 0..1 (0 = still waiting at the
 * scattered start, 1 = landed). progress >= 1 gives exactly [0, 0, 0, 1].
 */
export function assemblyOffsetInto(out: ArrayLike<number> & { [i: number]: number }, index: number, z: number, progress: number, p: AssemblyParams): void {
  if (!(progress < 1)) { out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 1; return; }
  const delay = clamp01((z - p.zmin) * p.invHeight) * ASM.heightDelay + hash24(index, 4) * ASM.hashDelay;
  const local = clamp01((progress - delay) / ASM.moveFrac);
  const remaining = 1 - easeOutExpo(local);
  const cz = hash24(index, 1) * 2 - 1;
  const ph = 2 * Math.PI * hash24(index, 2);
  const rr = Math.sqrt(Math.max(0, 1 - cz * cz));
  const dist = (ASM.minScatter + (ASM.maxScatter - ASM.minScatter) * hash24(index, 3)) * p.radius * remaining;
  out[0] = rr * Math.cos(ph) * dist;
  out[1] = rr * Math.sin(ph) * dist;
  out[2] = cz * dist;
  out[3] = local;
}

export function assemblyOffset(index: number, z: number, progress: number, p: AssemblyParams): { x: number; y: number; z: number; local: number } {
  const o = [0, 0, 0, 0];
  assemblyOffsetInto(o, index, z, progress, p);
  return { x: o[0], y: o[1], z: o[2], local: o[3] };
}

/** Shape and brightness during a point's flight: block 1 = square, 0 = round dot; pulse 0..1 peaks in the snap. */
export function assemblyShape(local: number): { block: number; pulse: number } {
  if (!(local < 1)) return { block: 0, pulse: 0 };
  const u = clamp01((local - (1 - ASM.snapFrac)) / ASM.snapFrac);
  const s = clamp01((local - (1 - ASM.snapFrac)) / ASM.snapFrac);
  return { block: 1 - s * s * (3 - 2 * s), pulse: Math.sin(Math.PI * u) };
}

/** Time bucket for ASCII's scrambled glyphs (80 ms buckets). */
export const scrambleBucket = (elapsedMs: number): number => Math.floor(elapsedMs / 80);
