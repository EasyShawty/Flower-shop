/** The on-screen "− n +" flower counter. Same flower type throughout: no mixing. */
import { PARAM_RANGES, type GenerationRequest, type GeometryEngine, type RenderMode } from '../contracts/types';
import { WORDS_MAX_FLOWERS } from './words';

export const flowerCount = (r: GenerationRequest): number => (r.type === 'bouquet' ? r.bouquet.count : 1);

/** Most flowers that can be drawn right now (tulips have no bouquet yet). */
export function maxFlowers(r: GenerationRequest, mode: RenderMode): number {
  if (r.type === 'flower' && r.flower.kind === 'tulip') return 1;
  return mode === 'words' ? WORDS_MAX_FLOWERS : PARAM_RANGES.bouquetCount.max;
}

/** Turns a single flower into a bouquet of the same flower, and back again at 1. */
export function withFlowerCount(r: GenerationRequest, next: number, geometry: GeometryEngine): GenerationRequest {
  const count = Math.max(1, Math.min(PARAM_RANGES.bouquetCount.max, next));
  if (r.type === 'bouquet') {
    return count === 1
      ? { type: 'flower', flower: r.bouquet.template }
      : { type: 'bouquet', bouquet: { ...r.bouquet, count } };
  }
  if (count === 1) return r;
  const d = geometry.defaultBouquetParams();
  return {
    type: 'bouquet',
    bouquet: { ...d, count, seed: r.flower.seed, template: { ...r.flower, pointDensity: d.template.pointDensity } },
  };
}
