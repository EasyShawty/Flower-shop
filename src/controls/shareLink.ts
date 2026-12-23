/**
 * Share link (ART 4): the request and the render settings as compact JSON in base64url,
 * in the page address hash as #s=... . The camera is NOT included.
 * Decoding never throws; anything broken is ignored or replaced by the engine default,
 * values are clamped to PARAM_RANGES, and anything over 4 KB is ignored.
 */
import {
  DEFAULT_RENDER_STYLE,
  PARAM_RANGES,
  type FlowerKind,
  type FlowerParams,
  type GenerationRequest,
  type RenderMode,
  type RenderQuality,
  type RenderStyle,
} from '../contracts/types';
import { clampFlower, snap } from '../ai/clamp';
import { ASCII_CELL_RANGE, RENDER_RANGES, WORD_LIMITS } from './constants';

export const SHARE_VERSION = 1;
export const SHARE_MAX_HASH_CHARS = 4096;

export const SHARE_STYLE_KEYS = [
  'mode', 'background', 'pointSize', 'lighting', 'depthFade', 'asciiCellPx', 'asciiColor',
  'quality', 'physics', 'assembly', 'autoRotate', 'loadStyle', 'words',
] as const;
export type ShareStyle = Partial<Pick<RenderStyle, (typeof SHARE_STYLE_KEYS)[number]>>;

export interface SharedState {
  request: GenerationRequest;
  style: ShareStyle;
}

export interface ShareDefaults {
  flower: (kind: FlowerKind) => FlowerParams;
  bouquet: () => import('../contracts/types').BouquetParams;
}

// ---- base64url (UTF-8 safe) ----

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): string | null {
  try {
    const pad = '='.repeat((4 - (s.length % 4)) % 4);
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

// ---- encode ----

const FLOWER_KEYS = [
  'kind', 'seed', 'petalCount', 'petalCurl', 'openness', 'size', 'stemHeight', 'stemBend', 'leafCount',
  'colorPrimary', 'colorSecondary', 'colorLeaf', 'colorCentre', 'pointDensity',
] as const;

function flowerOut(f: FlowerParams): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of FLOWER_KEYS) {
    const v = f[k];
    if (v === undefined) continue;
    out[k] = typeof v === 'string' && v.startsWith('#') ? v.toLowerCase() : v;
  }
  return out;
}

export function encodeShare(state: { request: GenerationRequest; style: ShareStyle | RenderStyle }): string {
  const r = state.request;
  const request =
    r.type === 'flower'
      ? { t: 'f', f: flowerOut(r.flower) }
      : {
          t: 'b',
          b: {
            seed: r.bouquet.seed, count: r.bouquet.count, spread: r.bouquet.spread,
            heightVariation: r.bouquet.heightVariation, colorVariation: r.bouquet.colorVariation,
            wrap: r.bouquet.wrap, wrapColor: r.bouquet.wrapColor, ribbonColor: r.bouquet.ribbonColor,
            template: flowerOut(r.bouquet.template),
            mix: r.bouquet.mix, looks: r.bouquet.looks,
          },
        };
  const style: Record<string, unknown> = {};
  for (const k of SHARE_STYLE_KEYS) {
    const v = state.style[k];
    // The default word list is left out to keep links short.
    if (k === 'words' && String(v) === String(DEFAULT_RENDER_STYLE.words)) continue;
    if (v !== undefined) style[k] = typeof v === 'string' && v.startsWith('#') ? v.toLowerCase() : v;
  }
  return toBase64Url(JSON.stringify({ v: SHARE_VERSION, r: request, s: style }));
}

export function buildShareUrl(
  origin: string,
  pathname: string,
  state: { request: GenerationRequest; style: ShareStyle | RenderStyle },
): string {
  return `${origin}${pathname}#s=${encodeShare(state)}`;
}

// ---- decode ----

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const HEX = /^#[0-9a-f]{6}$/i;
const isHex = (x: unknown): x is string => typeof x === 'string' && HEX.test(x);
const clampTo = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function flowerIn(raw: unknown, fallbackKind: FlowerKind, d: ShareDefaults): FlowerParams {
  const o = isObj(raw) ? raw : {};
  const kind: FlowerKind = o.kind === 'rose' || o.kind === 'lily' || o.kind === 'tulip' ? o.kind : fallbackKind;
  const base = d.flower(kind);
  const f: FlowerParams = { ...base, kind };
  if (isNum(o.seed)) f.seed = Math.trunc(o.seed);
  for (const k of ['petalCount', 'petalCurl', 'openness', 'size', 'stemHeight', 'stemBend', 'leafCount', 'pointDensity'] as const) {
    const v = o[k];
    if (isNum(v)) f[k] = v;
  }
  if (isHex(o.colorPrimary)) f.colorPrimary = o.colorPrimary;
  if (isHex(o.colorLeaf)) f.colorLeaf = o.colorLeaf;
  if (isHex(o.colorCentre)) f.colorCentre = o.colorCentre;
  // A missing secondary colour stays missing (identical round trip).
  if (isHex(o.colorSecondary)) f.colorSecondary = o.colorSecondary;
  else delete f.colorSecondary;
  return clampFlower(f);
}

function styleIn(raw: unknown): ShareStyle {
  const o = isObj(raw) ? raw : {};
  const s: ShareStyle = {};
  if (o.mode === 'points' || o.mode === 'ascii' || o.mode === 'words') s.mode = o.mode as RenderMode;
  if (isHex(o.background)) s.background = o.background.toLowerCase();
  if (isNum(o.pointSize)) s.pointSize = clampTo(o.pointSize, RENDER_RANGES.pointSize.min, RENDER_RANGES.pointSize.max);
  if (isNum(o.lighting)) s.lighting = clampTo(o.lighting, RENDER_RANGES.lighting.min, RENDER_RANGES.lighting.max);
  if (isNum(o.depthFade)) s.depthFade = clampTo(o.depthFade, RENDER_RANGES.depthFade.min, RENDER_RANGES.depthFade.max);
  if (isNum(o.asciiCellPx)) s.asciiCellPx = Math.round(clampTo(o.asciiCellPx, ASCII_CELL_RANGE.min, ASCII_CELL_RANGE.max));
  if (o.asciiColor === 'mono' || o.asciiColor === 'source') s.asciiColor = o.asciiColor;
  if (typeof o.quality === 'string' && ['auto', 'low', 'medium', 'high', 'max'].includes(o.quality)) {
    s.quality = o.quality as RenderQuality;
  }
  if (typeof o.physics === 'boolean') s.physics = o.physics;
  if (typeof o.assembly === 'boolean') s.assembly = o.assembly;
  if (typeof o.autoRotate === 'boolean') s.autoRotate = o.autoRotate;
  if (o.loadStyle === 'parts' || o.loadStyle === 'rise' || o.loadStyle === 'swirl' || o.loadStyle === 'bloom') {
    s.loadStyle = o.loadStyle;
  }
  if (Array.isArray(o.words)) {
    const words = o.words
      .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
      .slice(0, WORD_LIMITS.maxWords)
      .map((w) => Array.from(w.trim()).slice(0, WORD_LIMITS.maxWordLength).join(''));
    if (words.length > 0) s.words = words;
  }
  return s;
}

/** Decode the part after "#s=". Returns null if it is not a usable share payload. Never throws. */
export function decodeShare(encoded: string, d: ShareDefaults): SharedState | null {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
    const text = fromBase64Url(encoded);
    if (text === null) return null;
    const payload: unknown = JSON.parse(text);
    if (!isObj(payload) || payload.v !== SHARE_VERSION || !isObj(payload.r)) return null;
    const r = payload.r;
    let request: GenerationRequest;
    if (r.t === 'f') {
      request = { type: 'flower', flower: flowerIn(r.f, 'rose', d) };
    } else if (r.t === 'b' && isObj(r.b)) {
      const base = d.bouquet();
      const b = r.b;
      request = {
        type: 'bouquet',
        bouquet: {
          seed: isNum(b.seed) ? Math.trunc(b.seed) : base.seed,
          count: snap(isNum(b.count) ? b.count : base.count, PARAM_RANGES.bouquetCount),
          spread: snap(isNum(b.spread) ? b.spread : base.spread, PARAM_RANGES.spread),
          heightVariation: snap(isNum(b.heightVariation) ? b.heightVariation : base.heightVariation, PARAM_RANGES.heightVariation),
          colorVariation: snap(isNum(b.colorVariation) ? b.colorVariation : base.colorVariation, PARAM_RANGES.colorVariation),
          template: flowerIn(b.template, base.template.kind, d),
        },
      };
      // Missing ones stay missing (identical round trip).
      delete request.bouquet.mix;
      delete request.bouquet.looks;
      const mix = isObj(b.mix) ? b.mix : null;
      if (mix) {
        request.bouquet.mix = {};
        for (const k of ['rose', 'lily', 'tulip'] as const) {
          const v = mix[k];
          if (isNum(v)) request.bouquet.mix[k] = Math.round(clampTo(v, 0, PARAM_RANGES.bouquetCount.max));
        }
      }
      if (isObj(b.looks)) {
        request.bouquet.looks = {};
        for (const k of ['rose', 'lily', 'tulip'] as const) {
          const v = b.looks[k];
          if (!isObj(v) || !isHex(v.colorPrimary) || !isHex(v.colorCentre)) continue;
          request.bouquet.looks[k] = {
            colorPrimary: v.colorPrimary,
            colorCentre: v.colorCentre,
            ...(isHex(v.colorSecondary) ? { colorSecondary: v.colorSecondary } : {}),
          };
        }
      }
      if (b.wrap === 'paper' || b.wrap === 'none') request.bouquet.wrap = b.wrap;
      else delete request.bouquet.wrap;
      for (const k of ['wrapColor', 'ribbonColor'] as const) {
        const v = b[k];
        if (isHex(v)) request.bouquet[k] = v.toLowerCase();
        else delete request.bouquet[k];
      }
    } else {
      return null;
    }
    return { request, style: styleIn(payload.s) };
  } catch {
    return null;
  }
}

/** Reads "#s=..." from a location hash. Ignores anything else and anything over 4 KB. */
export function parseShareHash(hash: string, d: ShareDefaults): SharedState | null {
  if (typeof hash !== 'string' || hash.length > SHARE_MAX_HASH_CHARS) return null;
  const m = /^#s=([A-Za-z0-9_-]+)$/.exec(hash);
  return m && m[1] ? decodeShare(m[1], d) : null;
}
