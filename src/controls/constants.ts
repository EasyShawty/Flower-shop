/**
 * Constants for the controls (ART 4).
 * Generation sliders take min/max/step from PARAM_RANGES (src/contracts/types.ts).
 * Render settings that have no PARAM_RANGES entry live here, in one place.
 */
import type { FlowerKind, RenderMode } from '../contracts/types';

export const RENDER_RANGES = {
  /** World units (points mode). The default style uses 0.025. */
  pointSize: { min: 0.005, max: 0.1, step: 0.001 },
  lighting: { min: 0, max: 1, step: 0.01 },
  depthFade: { min: 0, max: 1, step: 0.01 },
  /** Radians per second. The default style uses 0.09. */
  autoRotateSpeed: { min: 0, max: 1, step: 0.01 },
} as const;

/** Upper bound for the "randomise" button (seeds are any integer; this keeps them readable). */
export const SEED_MAX = 999_999_999;

export const FLOWER_KIND_OPTIONS: ReadonlyArray<{ value: FlowerKind; label: string }> = [
  { value: 'rose', label: 'Rose' },
  { value: 'lily', label: 'Lily' },
  { value: 'tulip', label: 'Tulip' },
];

export const REQUEST_TYPE_OPTIONS = [
  { value: 'flower', label: 'Single flower' },
  { value: 'bouquet', label: 'Bouquet' },
] as const;

export const RENDER_MODE_OPTIONS: ReadonlyArray<{ value: RenderMode; label: string }> = [
  { value: 'points', label: 'Points' },
  { value: 'ascii', label: 'ASCII' },
  { value: 'words', label: 'Words' },
];

/** Bounds for the number of flowers the Randomize button picks for a bouquet. */
export const RANDOM_BOUQUET_COUNT = { min: 3, max: 12 } as const;

export const EXPORT_FILENAME = 'flower-studio.png';

export const EXPORT_SIZES = [
  { id: 'current', label: 'Current size' },
  { id: 'hd', label: '1920 × 1080', width: 1920, height: 1080 },
  { id: 'uhd', label: '3840 × 2160', width: 3840, height: 2160 },
] as const;
export type ExportSizeId = (typeof EXPORT_SIZES)[number]['id'];

/** How long the "settings reset" undo toast stays. */
export const UNDO_TOAST_MS = 5000;

/** ASCII cell size in CSS pixels (no PARAM_RANGES entry); used when reading a share link. */
export const ASCII_CELL_RANGE = { min: 4, max: 32 } as const;

/** How long the Copy link button says "Copied". */
export const COPIED_MS = 2000;

/** How long a quiet "not available yet" message stays. */
export const NOTICE_MS = 3500;

export const QUALITY_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'max', label: 'Max' },
] as const;

/** Word list limits in the editor (the renderer accepts more: see maxWords/maxWordLength in rendering/style.ts). */
export const WORD_LIMITS = { maxWords: 30, maxWordLength: 20 } as const;

/** Words-mode ranges, the same as the renderer's STYLE_LIMITS.wordSize / wordDensity (rendering/style.ts). */
export const WORD_RANGES = {
  wordSize: { min: 0.005, max: 1, step: 0.005 },
  wordDensity: { min: 0, max: 1, step: 0.01 },
} as const;

export const LOAD_STYLE_OPTIONS = [
  { value: 'parts', label: 'Parts' },
  { value: 'rise', label: 'Rise' },
  { value: 'swirl', label: 'Swirl' },
  { value: 'bloom', label: 'Bloom' },
] as const;
