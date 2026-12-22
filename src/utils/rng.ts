/**
 * Seeded random numbers. Owner: ART 1 (Compiler).
 *
 * RULE: geometry code must NEVER call Math.random(). Use this instead so that
 * the same seed always produces the same flower.
 */

export interface Rng {
  /** Uniform in [0, 1). */
  next(): number;
  /** Uniform in [min, max). */
  range(min: number, max: number): number;
  /** Uniform integer in [min, maxInclusive]. */
  int(min: number, maxInclusive: number): number;
  /** Normal distribution, mean 0, standard deviation 1. */
  gauss(): number;
  pick<T>(items: readonly T[]): T;
  /**
   * Independent generator derived from the ORIGINAL seed and a label. It does not
   * depend on how many numbers this generator has already produced, so adding a
   * random call in one place does not change other flowers/petals.
   * Example: rng.fork(`petal-${k}`)
   */
  fork(label: string | number): Rng;
}

/** FNV-1a string hash -> unsigned 32-bit. */
function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32-based generator. */
export function createRng(seed: number): Rng {
  const base = Math.trunc(seed) >>> 0;
  let state = base;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    range: (min, max) => min + next() * (max - min),
    int: (min, maxInclusive) => min + Math.floor(next() * (maxInclusive - min + 1)),
    gauss: () => {
      let u = 0;
      while (u === 0) u = next();
      const v = next();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    pick: (items) => items[Math.floor(next() * items.length)],
    fork: (label) => createRng(Math.imul(base ^ hashString(String(label)), 0x9e3779b1) >>> 0),
  };
}
