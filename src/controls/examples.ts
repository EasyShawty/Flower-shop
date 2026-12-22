/** Six ready-made roses/bouquets (roses only for now). Built from the engine's own defaults. */
import type {
  FlowerParams,
  GenerationRequest,
  GeometryEngine,
  RenderMode,
} from '../contracts/types';
import { clampFlower, snap } from '../ai/clamp';
import { PARAM_RANGES } from '../contracts/types';
import { lilySupported } from './lily';
import { applyPreset, MIXED_VARIATION, presetById } from './presets';

type Defaults = Pick<GeometryEngine, 'defaultFlowerParams' | 'defaultBouquetParams'>;

export interface StudioExample {
  id: string;
  label: string;
  /** Render mode set together with the request. */
  mode: RenderMode;
  /** Hidden unless the engine supports lilies. */
  requires?: 'lily';
  build: (g: Defaults) => GenerationRequest;
}

const rose = (g: Defaults, preset: string, over: Partial<FlowerParams>): FlowerParams =>
  clampFlower(applyPreset({ ...g.defaultFlowerParams('rose'), ...over }, presetById(preset)));

const bouquet = (
  g: Defaults,
  template: FlowerParams,
  over: { seed: number; count: number; spread: number; heightVariation: number; colorVariation: number },
): GenerationRequest => ({
  type: 'bouquet',
  bouquet: {
    ...g.defaultBouquetParams(),
    ...over,
    count: snap(over.count, PARAM_RANGES.bouquetCount),
    spread: snap(over.spread, PARAM_RANGES.spread),
    heightVariation: snap(over.heightVariation, PARAM_RANGES.heightVariation),
    colorVariation: snap(over.colorVariation, PARAM_RANGES.colorVariation),
    template,
  },
});

const lily = (g: Defaults, preset: string, over: Partial<FlowerParams>): FlowerParams =>
  clampFlower({ ...g.defaultFlowerParams('lily'), ...over, colorPrimary: presetById(preset).primary });

export const EXAMPLES: readonly StudioExample[] = [
  {
    id: 'classic-red-rose',
    label: 'Classic red rose',
    mode: 'points',
    build: (g) => ({ type: 'flower', flower: rose(g, 'classic-red', { seed: 11, openness: 0.65, stemBend: 0.15 }) }),
  },
  {
    id: 'blush-bouquet',
    label: 'Blush bouquet (7)',
    mode: 'points',
    build: (g) =>
      bouquet(g, rose(g, 'blush-pink', { seed: 23, openness: 0.7, stemBend: 0.3 }), {
        seed: 23, count: 7, spread: 0.5, heightVariation: 0.35, colorVariation: 0.15,
      }),
  },
  {
    id: 'big-mixed-bouquet',
    label: 'Big mixed bouquet (25)',
    mode: 'points',
    build: (g) =>
      bouquet(g, rose(g, 'hot-pink', { seed: 31, openness: 0.75, stemBend: 0.35 }), {
        seed: 31, count: 25, spread: 0.85, heightVariation: 0.6, colorVariation: MIXED_VARIATION,
      }),
  },
  {
    id: 'tight-bud',
    label: 'Tight bud',
    mode: 'points',
    build: (g) => ({
      type: 'flower',
      flower: rose(g, 'coral', { seed: 47, openness: 0.08, petalCount: 30, petalCurl: 0.6, stemBend: 0.2 }),
    }),
  },
  {
    id: 'open-pink-rose',
    label: 'Open pink rose',
    mode: 'points',
    build: (g) => ({
      type: 'flower',
      flower: rose(g, 'hot-pink', { seed: 59, openness: 1, petalCount: 26, petalCurl: 1.4, stemBend: 0.1 }),
    }),
  },
  {
    id: 'sunset-bouquet',
    label: 'Sunset bouquet',
    mode: 'points',
    build: (g) =>
      bouquet(g, rose(g, 'orange', { seed: 71, openness: 0.8, stemBend: 0.4 }), {
        seed: 71, count: 9, spread: 0.6, heightVariation: 0.5, colorVariation: 0.7,
      }),
  },
  {
    id: 'white-lilies',
    label: 'White lilies (5)',
    mode: 'points',
    requires: 'lily',
    build: (g) =>
      bouquet(g, lily(g, 'ivory', { seed: 83, openness: 0.9 }), {
        seed: 83, count: 5, spread: 0.45, heightVariation: 0.3, colorVariation: 0.1,
      }),
  },
  {
    id: 'pink-lily',
    label: 'Pink lily',
    mode: 'points',
    requires: 'lily',
    build: (g) => ({ type: 'flower', flower: lily(g, 'blush-pink', { seed: 97, openness: 0.9 }) }),
  },
];

/** The examples this engine can show (lily examples only when lilies work). */
export function availableExamples(
  g: Pick<GeometryEngine, 'validate' | 'defaultFlowerParams'>,
): StudioExample[] {
  const lilies = lilySupported(g);
  return EXAMPLES.filter((e) => e.requires !== 'lily' || lilies);
}

