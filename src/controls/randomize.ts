/**
 * Randomize (ART 4). The random source is passed in, so logic is deterministic in tests.
 * Ranges come from PARAM_RANGES; the bouquet count bounds from RANDOM_BOUQUET_COUNT.
 */
import { PARAM_RANGES, type FlowerParams, type GenerationRequest } from '../contracts/types';
import { clampFlower, snap, type Range } from '../ai/clamp';
import { RANDOM_BOUQUET_COUNT, SEED_MAX } from './constants';
import { applyPreset, COLOUR_PRESETS, type ColourPreset } from './presets';

/** Returns numbers in [0, 1). */
export type Rng = () => number;

/** Small seeded generator (mulberry32). */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (rng: Rng, r: Range): number => snap(r.min + rng() * (r.max - r.min), r);

/**
 * New seed, random petalCount (roses), petalCurl, openness, stemBend, leafCount and a random colour
 * preset; bouquets also get random spread, heightVariation, colorVariation and a count of 3 to 12.
 * Point density, size, stem height, leaf/centre colours and the render mode are kept.
 */
export function randomizeRequest(request: GenerationRequest, rng: Rng): GenerationRequest {
  const seed = Math.floor(rng() * (SEED_MAX + 1));
  const preset = COLOUR_PRESETS[Math.floor(rng() * COLOUR_PRESETS.length)] as ColourPreset;
  const flower = (f: FlowerParams): FlowerParams => {
    const petalCount = between(rng, PARAM_RANGES.petalCount);
    const petalCurl = between(rng, PARAM_RANGES.petalCurl);
    const openness = between(rng, PARAM_RANGES.openness);
    const stemBend = between(rng, PARAM_RANGES.stemBend);
    const leafCount = between(rng, PARAM_RANGES.leafCount);
    return clampFlower(
      applyPreset(
        { ...f, seed, petalCount: f.kind === 'rose' ? petalCount : f.petalCount, petalCurl, openness, stemBend, leafCount },
        preset,
      ),
    );
  };
  if (request.type === 'flower') return { type: 'flower', flower: flower(request.flower) };
  const template = flower(request.bouquet.template);
  const spread = between(rng, PARAM_RANGES.spread);
  const heightVariation = between(rng, PARAM_RANGES.heightVariation);
  const colorVariation = between(rng, PARAM_RANGES.colorVariation);
  const count = snap(
    RANDOM_BOUQUET_COUNT.min + Math.floor(rng() * (RANDOM_BOUQUET_COUNT.max - RANDOM_BOUQUET_COUNT.min + 1)),
    PARAM_RANGES.bouquetCount,
  );
  return {
    type: 'bouquet',
    bouquet: { ...request.bouquet, seed, template, count, spread, heightVariation, colorVariation },
  };
}
