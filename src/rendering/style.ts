/**
 * Pure style helpers (no three.js, no DOM) so `npm test` can cover them in Node.
 * Invalid values are clamped or ignored, never thrown (API_CONTRACTS.md section 4).
 */
import { StudioError, type RenderMode, type RenderStyle } from '../contracts/types';

export const STYLE_LIMITS = {
  pointSize: { min: 0.002, max: 0.5 },
  lighting: { min: 0, max: 1 },
  depthFade: { min: 0, max: 1 },
  autoRotateSpeed: { min: -2 * Math.PI, max: 2 * Math.PI },
  asciiCellPx: { min: 4, max: 64 },
  wordSize: { min: 0.005, max: 1 },
  wordDensity: { min: 0, max: 1 },
  asciiRampLength: 64,
  maxWords: 256,
  maxWordLength: 32,
} as const;

const MODES: readonly RenderMode[] = ['points', 'ascii', 'words'];

/** Modes the renderer can draw (all of them since v1.6). */
export const IMPLEMENTED_MODES: readonly RenderMode[] = ['points', 'ascii', 'words'];

/**
 * Throws StudioError('NOT_IMPLEMENTED') if `patch.mode` is a valid mode that is not drawable yet.
 * Call BEFORE clampStyle so the whole patch is rejected and nothing (including the stored mode) changes.
 * Garbage mode values are not an error here: clampStyle ignores them like any other invalid value.
 */
export function assertModeSupported(patch: Partial<RenderStyle> | undefined): void {
  const m = patch?.mode as unknown;
  if (MODES.includes(m as RenderMode) && !IMPLEMENTED_MODES.includes(m as RenderMode)) {
    throw new StudioError('NOT_IMPLEMENTED', `Render mode '${String(m)}' is not implemented yet.`, { mode: m });
  }
}

function num(v: unknown, lo: number, hi: number, fallback: number): number {
  if (typeof v !== 'number' || Number.isNaN(v)) return fallback;
  return Math.min(hi, Math.max(lo, v)); // +/-Infinity clamp to the bounds
}

/** Merge `patch` into `base`, clamping numbers and ignoring invalid values. Returns a new object. */
export function clampStyle(patch: Partial<RenderStyle> | undefined, base: Readonly<RenderStyle>): RenderStyle {
  const p: Partial<Record<keyof RenderStyle, unknown>> = patch ?? {};
  const L = STYLE_LIMITS;

  const mode = MODES.includes(p.mode as RenderMode) ? (p.mode as RenderMode) : base.mode;
  const background =
    typeof p.background === 'string' && /^#[0-9a-fA-F]{6}$/.test(p.background)
      ? p.background.toLowerCase()
      : base.background;

  let asciiRamp = base.asciiRamp;
  if (typeof p.asciiRamp === 'string' && p.asciiRamp.length > 0) {
    asciiRamp = Array.from(p.asciiRamp).slice(0, L.asciiRampLength).join('');
  }

  let words = [...base.words];
  if (Array.isArray(p.words)) {
    const cleaned = (p.words as unknown[])
      .filter((w): w is string => typeof w === 'string')
      .map((w) => w.trim().slice(0, L.maxWordLength))
      .filter((w) => w.length > 0)
      .slice(0, L.maxWords);
    if (cleaned.length > 0) words = cleaned;
  }

  return {
    mode,
    background,
    pointSize: num(p.pointSize, L.pointSize.min, L.pointSize.max, base.pointSize),
    lighting: num(p.lighting, L.lighting.min, L.lighting.max, base.lighting),
    depthFade: num(p.depthFade, L.depthFade.min, L.depthFade.max, base.depthFade),
    autoRotate: typeof p.autoRotate === 'boolean' ? p.autoRotate : base.autoRotate,
    autoRotateSpeed: num(p.autoRotateSpeed, L.autoRotateSpeed.min, L.autoRotateSpeed.max, base.autoRotateSpeed),
    asciiRamp,
    asciiCellPx: num(p.asciiCellPx, L.asciiCellPx.min, L.asciiCellPx.max, base.asciiCellPx),
    asciiColor: p.asciiColor === 'mono' || p.asciiColor === 'source' ? p.asciiColor : base.asciiColor,
    words,
    loadStyle: p.loadStyle === 'parts' || p.loadStyle === 'rise' || p.loadStyle === 'swirl' || p.loadStyle === 'bloom' ? p.loadStyle : base.loadStyle,
    wordSize: num(p.wordSize, L.wordSize.min, L.wordSize.max, base.wordSize),
    wordDensity: num(p.wordDensity, L.wordDensity.min, L.wordDensity.max, base.wordDensity),
    // Contract 1.2 fields. Compiler stub: pass-through with validation. Art 3 owns the real limits.
    quality: p.quality === 'auto' || p.quality === 'low' || p.quality === 'medium' || p.quality === 'high' || p.quality === 'max' ? p.quality : base.quality,
    physics: typeof p.physics === 'boolean' ? p.physics : base.physics,
    assembly: typeof p.assembly === 'boolean' ? p.assembly : base.assembly,
    assemblyMs: num(p.assemblyMs, 100, 5000, base.assemblyMs),
  };
}

/** '#rrggbb' -> [r,g,b] in 0..1 (sRGB values, no colour-space conversion). Falls back to black. */
export function hexToRgb01(hex: string): [number, number, number] {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
