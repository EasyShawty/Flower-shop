/** The on-screen "− n +" flower counter. It adds the current flower type. */
import { PARAM_RANGES, type GenerationRequest, type GeometryEngine, type RenderMode } from '../contracts/types';
import { WORDS_MAX_FLOWERS } from './words';
import { bouquetKinds, templateFor } from '../geometry/bouquet';
import { withCount } from './mix';

export const flowerCount = (r: GenerationRequest): number => (r.type === 'bouquet' ? r.bouquet.count : 1);

/** Most flowers that can be drawn in this mode. */
export function maxFlowers(mode: RenderMode): number {
  return mode === 'words' ? WORDS_MAX_FLOWERS : PARAM_RANGES.bouquetCount.max;
}

/** Turns a single flower into a bouquet of the same flower, and back again at 1. */
export function withFlowerCount(r: GenerationRequest, next: number, geometry: GeometryEngine): GenerationRequest {
  const count = Math.max(1, Math.min(PARAM_RANGES.bouquetCount.max, next));
  if (r.type === 'bouquet') {
    const bouquet = withCount(r.bouquet, count);
    return count === 1
      ? { type: 'flower', flower: templateFor(bouquet, bouquetKinds(bouquet)[0]) }
      : { type: 'bouquet', bouquet };
  }
  if (count === 1) return r;
  const d = geometry.defaultBouquetParams();
  return {
    type: 'bouquet',
    bouquet: { ...d, count, seed: r.flower.seed, template: { ...r.flower, pointDensity: d.template.pointDensity } },
  };
}
