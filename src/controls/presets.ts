/** Colour presets for petals (primary + secondary set together) and the "Mixed" bouquet option. */
import type { BouquetParams, FlowerParams } from '../contracts/types';

export interface ColourPreset {
  id: string;
  label: string;
  primary: string;
  secondary: string;
}

export const COLOUR_PRESETS: readonly ColourPreset[] = [
  { id: 'classic-red', label: 'Classic red', primary: '#b3122d', secondary: '#e04860' },
  { id: 'blush-pink', label: 'Blush pink', primary: '#f4a6b8', secondary: '#fbd3dc' },
  { id: 'hot-pink', label: 'Hot pink', primary: '#e8458b', secondary: '#f58bb7' },
  { id: 'peach', label: 'Peach', primary: '#f7b08a', secondary: '#fbd2b8' },
  { id: 'coral', label: 'Coral', primary: '#ee6a50', secondary: '#f7a08e' },
  { id: 'sunshine', label: 'Sunshine', primary: '#f2cc3b', secondary: '#f8e48a' },
  { id: 'ivory', label: 'Ivory', primary: '#f6f1ea', secondary: '#e9dcc8' },
  { id: 'lavender', label: 'Lavender', primary: '#b79bdc', secondary: '#d8c8ee' },
  { id: 'orange', label: 'Orange', primary: '#f08a24', secondary: '#f7b768' },
  { id: 'plum', label: 'Plum', primary: '#5b2a86', secondary: '#8c5cb8' },
  { id: 'sky-blue', label: 'Sky blue', primary: '#4a78d6', secondary: '#8fb0ec' },
];

export function presetById(id: string): ColourPreset {
  const p = COLOUR_PRESETS.find((c) => c.id === id);
  if (!p) throw new Error(`Unknown colour preset: ${id}`);
  return p;
}

export function applyPreset(f: FlowerParams, p: ColourPreset): FlowerParams {
  return { ...f, colorPrimary: p.primary, colorSecondary: p.secondary };
}

export function isPresetSelected(f: FlowerParams, p: ColourPreset): boolean {
  return (
    f.colorPrimary.toLowerCase() === p.primary &&
    (f.colorSecondary ?? '').toLowerCase() === p.secondary
  );
}

/** colorVariation used by the "Mixed" bouquet option. */
export const MIXED_VARIATION = 0.8;

export const isMixed = (b: Pick<BouquetParams, 'colorVariation'>): boolean =>
  b.colorVariation >= MIXED_VARIATION - 1e-9;

export const setMixed = (b: BouquetParams, on: boolean): BouquetParams => ({
  ...b,
  colorVariation: on ? MIXED_VARIATION : 0,
});

/** One-tap lily varieties: petal, speckle and anther colours together. */
export const LILY_VARIETIES = [
  { label: 'White', colorPrimary: '#fbf8ef', colorSecondary: '#e6e0b8', colorCentre: '#d9a02b' },
  { label: 'Pink speckled', colorPrimary: '#ff9cc0', colorSecondary: '#8f0a47', colorCentre: '#b4531f' },
  { label: 'Orange', colorPrimary: '#ff8a1f', colorSecondary: '#6e1f05', colorCentre: '#7a2e12' },
] as const;
