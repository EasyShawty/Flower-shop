/** Albedo colour helpers shared by rose and lily (colour only: no geometry, no rng). */
import { TAU, clamp, lerp, mixRgb, smoothstep, type RGB } from './math';

export function rgbToHsl([r, g, b]: RGB): RGB {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const sat = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = (mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6;
  return [h, sat, l];
}

export function hslToRgb([h, s, l]: RGB): RGB {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number): number => {
    const x = ((t % 1) + 1) % 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}

/**
 * Petal gradient that never washes out. Chroma (colourfulness) is taken from the user's colour and held
 * or boosted while lightness changes, so a saturated choice stays saturated at the tip, and a white or
 * pale choice stays white/pale (no invented colour). Returns a function so the user's colour is converted
 * once per petal, not once per point.
 *  t: 0 base .. 1 tip.  tone: per-petal lightness factor.  vein: lightness factor (<= 1).
 */
export function petalPalette(base: RGB): (t: number, tone: number, hueShift: number, vein?: number, lift?: number) => RGB {
  const [h0, s0, l0] = rgbToHsl(base);
  const chroma0 = (1 - Math.abs(2 * l0 - 1)) * s0;
  const deep = lerp(0.52, 0.82, smoothstep(0.7, 0.95, l0)); // pale colours are deepened only gently
  const tip = l0 + Math.min(0.08, (1 - l0) * 0.14);
  const top = Math.max(l0, tip);
  return (t, tone, hueShift, vein = 1, lift = 0) => {
    const l = clamp(Math.min(lerp(l0 * deep, tip, t) * tone, top) * vein + lift, 0.03, 0.97);
    const chroma = chroma0 * lerp(1.35, 1.18, t);
    const sat = clamp(chroma / Math.max(1e-3, 1 - Math.abs(2 * l - 1)), 0, 1);
    return hslToRgb([h0 + lerp(-0.018, 0.008, t) + hueShift, sat, l]);
  };
}

/** A variant of a foliage colour: hue shift in turns (negative = toward yellow for greens). */
export function greenTone(base: RGB, hueShift: number, satMul: number, lightMul: number): RGB {
  const [h, s, l] = rgbToHsl(base);
  return hslToRgb([h + hueShift, clamp(s * satMul, 0, 1), clamp(l * lightMul, 0.03, 0.9)]);
}

/** Per-organ hue offset from a group id (golden-ratio sequence): some bluish-deep, some olive. */
export const organHue = (group: number): number => -0.085 + 0.11 * ((group * 0.6180339887 + 0.3) % 1);

/**
 * Colour function for one leaf blade. young: 0 old/low leaf .. 1 young/high leaf.
 * Per point: s base->tip, mid/lateral vein intensity 0..1, flank darkening. Veins are lighter
 * yellow-green with slightly darker flanks so they read on a dark background.
 */
export function leafPalette(base: RGB, group: number, young: number): (s: number, mid: number, lateral: number, flank: number) => RGB {
  const hue = organHue(group) - 0.035 * young;
  const bright = 1 + 0.12 * young;
  const foot = greenTone(base, hue, 1.02, 0.64 * bright);
  const tip = greenTone(base, hue, 1.02, 1.0 * bright);
  const warm = greenTone(base, -0.2, 1.1, 1.18 + 0.14 * young);
  const vein = greenTone(base, -0.12, 1.0, 1.55);
  return (s, mid, lateral, flank) => {
    let c = mixRgb(foot, tip, s);
    c = mixRgb(c, warm, smoothstep(0.62, 1, s) * (0.25 + 0.5 * young));
    c = mixRgb(c, vein, clamp(0.7 * mid + 0.5 * lateral, 0, 0.8));
    const k = 1 - 0.14 * flank;
    return [c[0] * k, c[1] * k, c[2] * k];
  };
}

/** Stem colour: deep olive at the foot, fresh warm green under the head, with faint lengthwise streaks. */
export function stemPalette(base: RGB): (t: number, a: number, noise: number) => RGB {
  const low = greenTone(base, -0.07, 0.9, 0.6);
  const high = greenTone(base, -0.14, 0.95, 1.05);
  return (t, a, noise) => {
    const c = mixRgb(low, high, Math.pow(t, 1.3));
    const k = 1 + 0.11 * Math.sin(a * TAU * 5 + 7 * t) + noise;
    return [c[0] * k, c[1] * k, c[2] * k];
  };
}
