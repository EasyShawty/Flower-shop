/** Clamp / snap generation settings to PARAM_RANGES (never hard-codes the numbers). */
import { PARAM_RANGES, type FlowerParams } from '../contracts/types';

export interface Range {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

/** Clamp to [min,max] and snap to the step. Non-finite values fall back to min. */
export function snap(value: number, r: Range): number {
  if (!Number.isFinite(value)) return r.min;
  const c = Math.min(r.max, Math.max(r.min, value));
  const snapped = r.min + Math.round((c - r.min) / r.step) * r.step;
  return Number(Math.min(r.max, Math.max(r.min, snapped)).toFixed(4));
}

const HEX = /^#[0-9a-f]{6}$/i;
const safeHex = (v: string | undefined, fallback: string): string =>
  typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : fallback;

const FLOWER_NUMERIC = [
  'petalCount', 'petalCurl', 'openness', 'size', 'stemHeight', 'stemBend', 'leafCount', 'pointDensity',
] as const;

export function clampFlower(f: FlowerParams): FlowerParams {
  const out: FlowerParams = {
    ...f,
    seed: Number.isFinite(f.seed) ? Math.trunc(f.seed) : 1,
    colorPrimary: safeHex(f.colorPrimary, '#ffffff'),
    colorLeaf: safeHex(f.colorLeaf, '#2f7d32'),
    colorCentre: safeHex(f.colorCentre, '#f5c542'),
  };
  for (const k of FLOWER_NUMERIC) out[k] = snap(f[k], PARAM_RANGES[k]);
  if (f.colorSecondary !== undefined) out.colorSecondary = safeHex(f.colorSecondary, out.colorPrimary);
  return out;
}
