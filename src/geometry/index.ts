/**
 * Geometry engine. Rose, lily, tulip and bouquet (of any of them) are implemented.
 */
import {
  LIMITS,
  StudioError,
  type FlowerKind,
  type GenerationRequest,
  type GeometryEngine,
  type PointCloud,
  type ValidationIssue,
} from '../contracts/types';
import { defaultBouquetParams, defaultFlowerParams, sanitizeRequest, type SanitizedRequest } from './params';
import { planFit } from './plan';
import { generateRose } from './rose';
import { generateLily } from './lily';
import { generateTulip } from './tulip';
import { generateBouquet, planBouquet } from './bouquet';

function sanitizeOrThrow(request: GenerationRequest): SanitizedRequest {
  const { request: r, issues } = sanitizeRequest(request);
  const errors = issues.filter((i) => i.severity === 'error');
  if (!r || errors.length > 0) {
    throw new StudioError('INVALID_PARAM', errors.map((e) => `${e.path}: ${e.message}`).join(' '), errors);
  }
  return r;
}

export const geometryEngine: GeometryEngine = {
  generate(request: GenerationRequest): PointCloud {
    const r = sanitizeOrThrow(request);
    if (r.type === 'bouquet') {
      return generateBouquet(r.bouquet, planBouquet(r.bouquet));
    }
    if (r.flower.kind === 'tulip') return generateTulip(r.flower, planFit(r.flower));
    return r.flower.kind === 'lily' ? generateLily(r.flower, planFit(r.flower)) : generateRose(r.flower, planFit(r.flower));
  },

  estimatePointCount(request: GenerationRequest): number {
    const r = sanitizeOrThrow(request);
    if (r.type === 'bouquet') {
      return planBouquet(r.bouquet).total;
    }
    return planFit(r.flower).total;
  },

  validate(request: GenerationRequest): ValidationIssue[] {
    const { request: r, issues } = sanitizeRequest(request);
    if (!r) return issues;
    const base = r.type === 'flower' ? 'flower' : 'bouquet.template';
    const plan = r.type === 'flower' ? planFit(r.flower) : planBouquet(r.bouquet);
    if (plan.reduced) {
      issues.push({
        path: `${base}.pointDensity`,
        message: `Too many points for the limit; density lowered to about ${plan.density.toFixed(1)}.`,
        severity: 'warning',
      });
    } else if (plan.total > LIMITS.defaultTargetPoints) {
      issues.push({
        path: `${base}.pointDensity`,
        message: `About ${plan.total} points; rendering may be slow (target ${LIMITS.defaultTargetPoints}).`,
        severity: 'warning',
      });
    }
    return issues;
  },

  defaultFlowerParams(kind: FlowerKind) {
    if (kind === 'tulip') {
      return {
        ...defaultFlowerParams('lily'),
        kind,
        openness: 0.35,
        leafCount: 2,
        colorPrimary: '#e8344e',
        colorSecondary: '#ffb03a',
        colorCentre: '#3b2a20',
      };
    }
    return defaultFlowerParams(kind);
  },

  defaultBouquetParams() {
    return defaultBouquetParams();
  },
};
