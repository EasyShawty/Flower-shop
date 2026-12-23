/**
 * Geometry engine. Rose, lily, tulip and bouquet (of rose or lily) are implemented.
 */
import {
  LIMITS,
  StudioError,
  type FlowerKind,
  type FlowerParams,
  type GenerationRequest,
  type GeometryEngine,
  type PointCloud,
  type ValidationIssue,
} from '../contracts/types';
import { defaultBouquetParams, defaultFlowerParams, sanitizeRequest, type SanitizedRequest } from './params';
import { planFit } from './plan';
import { generateRose } from './rose';
import { generateLily } from './lily';
import { generateTulip, planTulip } from './tulip';
import { generateBouquet, planBouquet } from './bouquet';

// params.ts only knows rose and lily, so a tulip is checked as a lily and then restored.
function sanitize(request: GenerationRequest): ReturnType<typeof sanitizeRequest> {
  // bouquet.ts cannot draw tulips yet: draw roses in the same colours and say so.
  if (request?.type === 'bouquet' && request.bouquet?.template?.kind === 'tulip') {
    const template = { ...request.bouquet.template, kind: 'rose' as const, petalCount: 17 };
    const res = sanitizeRequest({ type: 'bouquet', bouquet: { ...request.bouquet, template } });
    res.issues.push({ path: 'bouquet.template.kind', message: 'Tulip bouquets are not supported yet; using roses.', severity: 'warning' });
    return res;
  }
  if (request?.type !== 'flower' || request.flower?.kind !== 'tulip') return sanitizeRequest(request);
  const res = sanitizeRequest({ type: 'flower', flower: { ...request.flower, kind: 'lily' } });
  if (res.request?.type === 'flower') res.request.flower.kind = 'tulip';
  return res;
}

const planSingle = (p: FlowerParams) => (p.kind === 'tulip' ? planTulip(p) : planFit(p));

function sanitizeOrThrow(request: GenerationRequest): SanitizedRequest {
  const { request: r, issues } = sanitize(request);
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
    if (r.flower.kind === 'tulip') return generateTulip(r.flower, planTulip(r.flower));
    return r.flower.kind === 'lily' ? generateLily(r.flower, planFit(r.flower)) : generateRose(r.flower, planFit(r.flower));
  },

  estimatePointCount(request: GenerationRequest): number {
    const r = sanitizeOrThrow(request);
    if (r.type === 'bouquet') {
      return planBouquet(r.bouquet).total;
    }
    return planSingle(r.flower).total;
  },

  validate(request: GenerationRequest): ValidationIssue[] {
    const { request: r, issues } = sanitize(request);
    if (!r) return issues;
    const base = r.type === 'flower' ? 'flower' : 'bouquet.template';
    const plan = r.type === 'flower' ? planSingle(r.flower) : planBouquet(r.bouquet);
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
