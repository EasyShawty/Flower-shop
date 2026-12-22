/**
 * Keep a request under the comfortable point budget by lowering the template's
 * pointDensity, using the geometry's own estimatePointCount (passed in).
 * Pure: no DOM, no network.
 */
import { LIMITS, PARAM_RANGES, type GenerationRequest } from '../contracts/types';

function density(r: GenerationRequest): number {
  return r.type === 'flower' ? r.flower.pointDensity : r.bouquet.template.pointDensity;
}

function withDensity(r: GenerationRequest, pointDensity: number): GenerationRequest {
  return r.type === 'flower'
    ? { type: 'flower', flower: { ...r.flower, pointDensity } }
    : { type: 'bouquet', bouquet: { ...r.bouquet, template: { ...r.bouquet.template, pointDensity } } };
}

export function fitDensityToBudget(
  request: GenerationRequest,
  estimate: (r: GenerationRequest) => number,
  budget: number = LIMITS.defaultTargetPoints,
): { request: GenerationRequest; warnings: string[] } {
  try {
    const start = density(request);
    let d = start;
    let r = request;
    while (estimate(r) > budget && d > PARAM_RANGES.pointDensity.min) {
      d = Math.max(PARAM_RANGES.pointDensity.min, d - PARAM_RANGES.pointDensity.step);
      r = withDensity(r, d);
    }
    const label = budget.toLocaleString('en-US');
    if (estimate(r) > budget) {
      return { request: r, warnings: [`Still above ${label} points at the lowest point density; rendering may be slow.`] };
    }
    if (d < start) {
      return { request: r, warnings: [`Point density lowered from ${start} to ${d} to keep the scene under ${label} points.`] };
    }
    return { request: r, warnings: [] };
  } catch {
    return { request, warnings: [] };
  }
}
