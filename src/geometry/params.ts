/**
 * Defaults, sanitising (clamp / reject) and validation of requests.
 * Never mutates its input.
 */
import {
  PARAM_RANGES,
  type BouquetParams,
  type FlowerKind,
  type FlowerParams,
  type ValidationIssue,
} from '../contracts/types';
import { clamp, parseHex } from './math';

export function defaultFlowerParams(kind: FlowerKind): FlowerParams {
  if (kind === 'lily') {
    return {
      kind: 'lily',
      seed: 1,
      petalCount: 6,
      petalCurl: 1,
      openness: 0.8,
      size: 1,
      stemHeight: 2,
      stemBend: 0.15,
      leafCount: 4,
      colorPrimary: '#ff7fae',
      colorSecondary: '#8f0a47',
      colorLeaf: '#2f9a63',
      colorCentre: '#d9822b',
      pointDensity: 7,
    };
  }
  return {
    kind: 'rose',
    seed: 1,
    petalCount: 17,
    petalCurl: 1,
    openness: 0.6,
    size: 1,
    stemHeight: 1.6,
    stemBend: 0.15,
    leafCount: 3,
    colorPrimary: '#ff5b91',
    colorLeaf: '#36aa75',
    colorCentre: '#ffd17c',
    pointDensity: 7,
  };
}

export function defaultBouquetParams(): BouquetParams {
  return {
    seed: 1,
    count: 7,
    // density 4 (not 7) keeps a default 7-rose bouquet around 120k points
    template: { ...defaultFlowerParams('rose'), pointDensity: 4 },
    spread: 0.5,
    heightVariation: 0.4,
    colorVariation: 0.3,
  };
}

// --------------------------------------------------------------------------- readers

type Obj = Record<string, unknown>;
type Range = { readonly min: number; readonly max: number };

const describe = (v: unknown): string => (typeof v === 'number' ? String(v) : v === null ? 'null' : typeof v);

function readNumber(
  obj: Obj,
  key: string,
  path: string,
  issues: ValidationIssue[],
  range: Range | null,
  integer: boolean,
): number {
  const raw = obj[key];
  const p = `${path}.${key}`;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    issues.push({ path: p, message: `must be a finite number (got ${describe(raw)}).`, severity: 'error' });
    return NaN;
  }
  let v = raw;
  if (integer && !Number.isInteger(v)) {
    v = key === 'seed' ? Math.trunc(v) : Math.round(v);
    issues.push({ path: p, message: `${raw} is not an integer; using ${v}.`, severity: 'warning' });
  }
  if (range && (v < range.min || v > range.max)) {
    const c = clamp(v, range.min, range.max);
    issues.push({
      path: p,
      message: `${raw} is outside ${range.min}..${range.max}; clamped to ${c}.`,
      severity: 'warning',
    });
    v = c;
  }
  return v;
}

function readColour(obj: Obj, key: string, path: string, issues: ValidationIssue[], optional: boolean): string | undefined {
  const raw = obj[key];
  if (raw === undefined && optional) return undefined;
  if (parseHex(raw) === null) {
    issues.push({ path: `${path}.${key}`, message: `must be a '#rrggbb' colour string.`, severity: 'error' });
    return undefined;
  }
  return (raw as string).toLowerCase();
}

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// --------------------------------------------------------------------------- sanitising

export function sanitizeFlower(input: unknown, path: string): { params: FlowerParams | null; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  if (!isObj(input)) {
    issues.push({ path, message: 'must be an object.', severity: 'error' });
    return { params: null, issues };
  }
  const kind = input.kind;
  if (kind !== 'rose' && kind !== 'lily' && kind !== 'tulip') {
    issues.push({ path: `${path}.kind`, message: `must be 'rose', 'lily' or 'tulip'.`, severity: 'error' });
  }
  const R = PARAM_RANGES;
  const seed = readNumber(input, 'seed', path, issues, null, true);
  const petalCount = readNumber(input, 'petalCount', path, issues, R.petalCount, true);
  const petalCurl = readNumber(input, 'petalCurl', path, issues, R.petalCurl, false);
  const openness = readNumber(input, 'openness', path, issues, R.openness, false);
  const size = readNumber(input, 'size', path, issues, R.size, false);
  const stemHeight = readNumber(input, 'stemHeight', path, issues, R.stemHeight, false);
  const stemBend = readNumber(input, 'stemBend', path, issues, R.stemBend, false);
  const leafCount = readNumber(input, 'leafCount', path, issues, R.leafCount, true);
  const pointDensity = readNumber(input, 'pointDensity', path, issues, R.pointDensity, true);
  const colorPrimary = readColour(input, 'colorPrimary', path, issues, false);
  const colorSecondary = readColour(input, 'colorSecondary', path, issues, true);
  const colorLeaf = readColour(input, 'colorLeaf', path, issues, false);
  const colorCentre = readColour(input, 'colorCentre', path, issues, false);

  if (issues.some((i) => i.severity === 'error')) return { params: null, issues };

  const params: FlowerParams = {
    kind: kind as FlowerKind,
    seed,
    petalCount,
    petalCurl,
    openness,
    size,
    stemHeight,
    stemBend,
    leafCount,
    colorPrimary: colorPrimary as string,
    colorLeaf: colorLeaf as string,
    colorCentre: colorCentre as string,
    pointDensity,
  };
  if (colorSecondary !== undefined) params.colorSecondary = colorSecondary;
  return { params, issues };
}

export type SanitizedRequest =
  | { type: 'flower'; flower: FlowerParams }
  | { type: 'bouquet'; bouquet: BouquetParams };

export function sanitizeRequest(input: unknown): { request: SanitizedRequest | null; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  if (!isObj(input) || (input.type !== 'flower' && input.type !== 'bouquet')) {
    issues.push({ path: 'type', message: `request.type must be 'flower' or 'bouquet'.`, severity: 'error' });
    return { request: null, issues };
  }
  if (input.type === 'flower') {
    const r = sanitizeFlower(input.flower, 'flower');
    issues.push(...r.issues);
    return { request: r.params ? { type: 'flower', flower: r.params } : null, issues };
  }
  const b = input.bouquet;
  if (!isObj(b)) {
    issues.push({ path: 'bouquet', message: 'must be an object.', severity: 'error' });
    return { request: null, issues };
  }
  const R = PARAM_RANGES;
  const seed = readNumber(b, 'seed', 'bouquet', issues, null, true);
  const count = readNumber(b, 'count', 'bouquet', issues, R.bouquetCount, true);
  const spread = readNumber(b, 'spread', 'bouquet', issues, R.spread, false);
  const heightVariation = readNumber(b, 'heightVariation', 'bouquet', issues, R.heightVariation, false);
  const colorVariation = readNumber(b, 'colorVariation', 'bouquet', issues, R.colorVariation, false);
  const wrap = b.wrap;
  if (wrap !== undefined && wrap !== 'paper' && wrap !== 'none') {
    issues.push({ path: 'bouquet.wrap', message: `must be 'paper' or 'none'.`, severity: 'error' });
  }
  const wrapColor = readColour(b, 'wrapColor', 'bouquet', issues, true);
  const ribbonColor = readColour(b, 'ribbonColor', 'bouquet', issues, true);
  const t = sanitizeFlower(b.template, 'bouquet.template');
  issues.push(...t.issues);
  let mix: BouquetParams['mix'];
  let looks: BouquetParams['looks'];
  if (b.mix !== undefined) {
    const raw = b.mix;
    if (!isObj(raw)) issues.push({ path: 'bouquet.mix', message: 'must be an object.', severity: 'error' });
    else {
      mix = {};
      for (const k of ['rose', 'lily', 'tulip'] as const) {
        if (raw[k] !== undefined) mix[k] = readNumber(raw, k, 'bouquet.mix', issues, { min: 0, max: R.bouquetCount.max }, true);
      }
    }
  }
  if (isObj(b.looks)) {
    looks = {};
    for (const k of ['rose', 'lily', 'tulip'] as const) {
      const raw = b.looks[k];
      if (!isObj(raw)) continue;
      const path = `bouquet.looks.${k}`;
      const colorPrimary = readColour(raw, 'colorPrimary', path, issues, false) as string;
      const colorCentre = readColour(raw, 'colorCentre', path, issues, false) as string;
      const colorSecondary = readColour(raw, 'colorSecondary', path, issues, true);
      looks[k] = { colorPrimary, colorCentre, ...(colorSecondary === undefined ? {} : { colorSecondary }) };
    }
  }
  if (issues.some((i) => i.severity === 'error') || !t.params) return { request: null, issues };
  return {
    request: {
      type: 'bouquet',
      bouquet: {
        seed,
        count,
        spread,
        heightVariation,
        colorVariation,
        template: t.params,
        ...(mix === undefined ? {} : { mix }),
        ...(looks === undefined ? {} : { looks }),
        ...(wrap === undefined ? {} : { wrap: wrap as 'paper' | 'none' }),
        ...(wrapColor === undefined ? {} : { wrapColor }),
        ...(ribbonColor === undefined ? {} : { ribbonColor }),
      },
    },
    issues,
  };
}

