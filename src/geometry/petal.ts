/**
 * Rose petal and sepal shape configuration (see surface.ts for the surface model).
 *
 * q = k/(N-1) is a petal's rank from innermost (0) to outermost (1); o = openness; curl = petalCurl.
 * Assumptions (the reference code is only partly visible, so these are independent):
 *  - azimuth phi_k = phi0 + k*GOLDEN, angular half-width span = 1.35 - 0.50 q   (from the reference)
 *  - everything else (tilt, bend, reflex, lengths, outline) is tuned here and documented below.
 */
import { createRng, type Rng } from '../utils/rng';
import { GOLDEN, TAU, clamp, lerp, mixRgb, smoothstep, type RGB } from './math';
import type { SurfaceCfg } from './surface';

export const petalOutline = (s: number): number =>
  Math.sqrt(Math.max(0, Math.sin(Math.PI * (0.12 + 0.88 * s)))) * (0.5 + 0.5 * smoothstep(0, 0.3, s));

export const sepalOutline = (s: number): number =>
  Math.pow(Math.max(0, Math.sin(Math.PI * (0.06 + 0.94 * Math.pow(s, 0.8)))), 0.8);

export function petalCfg(k: number, N: number, o: number, curl: number, phi0: number): SurfaceCfg {
  const q = N > 1 ? k / (N - 1) : 0;
  const curlN = Math.min(curl, 1.5) / 1.5;
  // Per-petal irregularity from a deterministic generator derived from the seed-derived phi0
  // (no Math.random; the same petal always gets the same variation).
  const vr = createRng((Math.round(phi0 * 1e6) + k * 7919) >>> 0).fork('shape');
  const g = (): number => clamp(vr.gauss(), -2, 2);
  const gPhi = g();
  const gL = g();
  const gTilt = g();
  const gSpan = g();
  const gAsym = g();
  const gSkew = g();
  return {
    phi: phi0 + k * GOLDEN + 0.09 * (0.4 + 0.6 * q) * gPhi, // slight random rotation of each petal
    L: lerp(0.46, 0.95, Math.pow(q, 0.85)) * (1 + 0.05 * gL),
    r0: 0.02 + 0.2 * q,
    z0: 0.02 + 0.3 * (1 - q),
    // inner petals stay near vertical; outer ones tilt out as the flower opens
    tilt0: 0.04 + 0.22 * q * q + o * (0.06 + 0.7 * Math.pow(q, 1.2)) + 0.06 * (0.3 + 0.7 * q) * gTilt,
    // closed: tips curve back over the bud; open: petals bend outward
    bend: lerp(-0.34 * (0.25 + 0.75 * q), 0.25 + 0.45 * q, o),
    // rim roll on outer petals, stronger with openness and curl
    reflex: 0.35 * q * o * (0.4 + 0.6 * curlN),
    span: (1.35 - 0.5 * q) * (1 - 0.25 * o * q) * (1 + 0.1 * gSpan),
    rMin: 0.1 + 0.05 * q,
    wrap: 0.45 + 0.55 * Math.min(curl, 1),
    twist: 0.7 * (1 - q) * (1 - 0.6 * o),
    cup: 0.3 * curl * (0.35 + 0.65 * o),
    ruffleAmp: 0.01 * (0.3 + 0.7 * q),
    outline: petalOutline,
    edgeRuffle: 0.05 * Math.pow(q, 1.6) * (0.35 + 0.65 * o), // wavy rim on outer petals
    asym: clamp(0.1 * gAsym, -0.18, 0.18),
    tipSkew: 0.1 * gSkew * (0.5 + 0.5 * q),
  };
}

export const SEPAL_COUNT = 5;

export function sepalCfg(j: number, o: number, phi0: number): SurfaceCfg {
  return {
    phi: phi0 + 0.4 + (j * TAU) / SEPAL_COUNT,
    L: 0.42,
    r0: 0.24, // starts just outside the outer petals' attachment ring
    z0: -0.02,
    tilt0: lerp(0.5, 1.9, o), // hugging the bud -> reflexed
    bend: lerp(-0.2, 0.25, o),
    reflex: 0.2 * o,
    span: 0.28,
    rMin: 0.07,
    wrap: 0.5,
    twist: 0,
    cup: 0.25,
    ruffleAmp: 0.004,
    outline: sepalOutline,
  };
}

// --------------------------------------------------------------------------- petal colour (albedo only)

function rgbToHsl([r, g, b]: RGB): RGB {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const sat = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = (mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6;
  return [h, sat, l];
}

function hslToRgb([h, s, l]: RGB): RGB {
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

const bump = (x: number, w: number): number => Math.exp(-((x / w) ** 2));

/**
 * Colour function (s,u) -> RGB for one petal. All draws come from the petal's own generator.
 *  - base: darker + more saturated; rim: lighter + less saturated; gentle hue shift between them
 *  - per-petal tone: outer petals lighter, inner deeper, plus seeded lightness/saturation/hue jitter
 *  - fine veins from the base (fan + branches), slightly darker
 *  - thin lighter margin at the rim; colorSecondary (if any) tints the rim
 */
export function makePetalColour(base: RGB, sec: RGB | undefined, q: number, r: Rng): (s: number, u: number) => RGB {
  const [h0, s0, l0] = rgbToHsl(base);
  const jitL = clamp(r.gauss() * 0.07, -0.15, 0.15);
  const jitS = clamp(r.gauss() * 0.05, -0.1, 0.1);
  const jitH = clamp(r.gauss() * 0.008, -0.02, 0.02);
  const tone = (0.88 + 0.2 * q) * (1 + jitL);

  // The three draws below are kept exactly as before so petal POSITIONS never change; they only seed
  // wobble/branch start. All other vein randomness comes from a fork (independent of sampling).
  const m = r.int(6, 8);
  const old: Array<{ u: number; sb: number; ph: number }> = [];
  for (let k = 0; k < m; k++) {
    old.push({ u: ((k + 0.5) / m * 2 - 1) * 0.92 + r.range(-0.05, 0.05), sb: r.range(0.28, 0.6), ph: r.range(0, TAU) });
  }
  const vr = r.fork('veins');
  const contrast = 0.5 + vr.next() * 0.9; // per-petal strength: some petals nearly smooth
  const gaps: number[] = [];
  let gapSum = 0;
  for (let k = 0; k < m; k++) {
    const g = 0.35 + vr.next() * 1.3; // irregular spacing
    gaps.push(g);
    gapSum += g;
  }
  const veins: Array<{ u: number; sb: number; ph: number; str: number; w: number; fade: number; slope: number; br: number }> = [];
  let acc = 0;
  for (let k = 0; k < m; k++) {
    acc += gaps[k];
    const pos = (((acc - gaps[k] / 2) / gapSum) * 2 - 1) * 0.9;
    let str = 0.3 + 0.7 * vr.next();
    if (vr.next() < 0.18) str *= 0.25; // a few veins are barely there
    veins.push({
      u: pos + (old[k].u - ((k + 0.5) / m * 2 - 1) * 0.92) * 0.8,
      sb: old[k].sb,
      ph: old[k].ph,
      str,
      w: 0.025 + 0.035 * vr.next(),
      fade: 0.55 + 0.25 * vr.next(), // veins die out before the rim
      slope: 0.18 + 0.3 * vr.next(),
      br: 0.25 + 0.5 * vr.next(),
    });
  }

  return (s, u) => {
    const t = smoothstep(0, 1, Math.pow(s, 0.85));
    const h = h0 + lerp(-0.012, 0.012, t) + jitH;
    let sat = lerp(Math.min(1, s0 * 1.25), s0 * 0.78, t) + jitS;
    let l = lerp(l0 * 0.52, l0 + (1 - l0) * 0.2, t) * tone;

    let v = 0;
    for (const vn of veins) {
      const out = 1 - smoothstep(vn.fade, Math.min(1, vn.fade + 0.25), s);
      if (out <= 0) continue;
      const uc = vn.u + 0.025 * Math.sin(7 * s + vn.ph);
      let a = bump(u - uc, vn.w);
      if (s > vn.sb) {
        const d = (s - vn.sb) * vn.slope;
        a += vn.br * (bump(u - (uc + d), vn.w * 0.9) + bump(u - (uc - d), vn.w * 0.9)) * (1 - 0.5 * (s - vn.sb));
      }
      v += vn.str * out * a;
    }
    v = Math.min(1, v);
    l *= 1 - 0.075 * contrast * v * (0.6 + 0.4 * (1 - s)); // softer than v1.2 (was 0.14)
    sat *= 1 + 0.05 * contrast * v;

    const edge = smoothstep(0.93, 1, Math.max(s, Math.abs(u))); // thin lighter margin
    l += 0.07 * edge;
    sat *= 1 - 0.25 * edge;
    l *= 1 + (r.next() - 0.5) * 0.04;

    let c = hslToRgb([h, clamp(sat, 0, 1), clamp(l, 0.03, 0.97)]);
    if (sec) c = mixRgb(c, sec, smoothstep(0.6, 1, s) * 0.85 + 0.15 * smoothstep(0.8, 1, Math.abs(u)) * s);
    return c;
  };
}
