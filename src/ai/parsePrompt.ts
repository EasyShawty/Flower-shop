/**
 * Rule-based prompt parser (ART 4). Pure: no DOM, no network, no randomness.
 * Never throws; the result is always clamped to PARAM_RANGES.
 */
import {
  PARAM_RANGES,
  type BouquetParams,
  type FlowerKind,
  type FlowerParams,
  type GenerationRequest,
  type ParseResult,
  type RenderMode,
} from '../contracts/types';
import { clampFlower, snap } from './clamp';
import type { InterpreterDefaults } from './defaults';
import * as L from './lexicon';

export const MAX_PROMPT_CHARS = 1000;

export function tokenize(text: string): string[] {
  return text.toLowerCase().replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

function fallback(d: InterpreterDefaults, warning: string): ParseResult {
  return {
    request: { type: 'flower', flower: clampFlower(d.flower('rose')) },
    warnings: [warning],
    confidence: 0,
  };
}

interface Quantity {
  value: number;
  vague?: 'few' | 'many' | 'several';
  len: number;
}

function readQuantity(t: readonly string[], i: number): Quantity | null {
  const w = t[i] ?? '';
  const next = t[i + 1] ?? '';
  const dozen = (v: number, len: number): Quantity =>
    t[i + len] === 'dozen' ? { value: v * 12, len: len + 1 } : { value: v, len };
  if (/^\d{1,4}$/.test(w)) return dozen(Number(w), 1);
  if (w in L.TENS) {
    const ten = L.TENS[w] ?? 0;
    const unit = L.UNITS[next];
    return unit !== undefined ? dozen(ten + unit, 2) : dozen(ten, 1);
  }
  if (w in L.NUMBER_WORDS) return dozen(L.NUMBER_WORDS[w] ?? 0, 1);
  if (w === 'half' && next === 'dozen') return { value: 6, len: 2 };
  if (w === 'half' && next === 'a' && t[i + 2] === 'dozen') return { value: 6, len: 3 };
  if (w === 'dozen') return { value: 12, len: 1 };
  if (w in L.PAIR_WORDS) return { value: L.PAIR_WORDS[w] ?? 2, len: 1 };
  if (w === 'few') return { value: 3, vague: 'few', len: 1 };
  if (w === 'several') return { value: 5, vague: 'several', len: 1 };
  if (L.VAGUE_WORDS.has(w)) return { value: 12, vague: 'many', len: 1 };
  return null;
}

type Target = { kind: 'petal' | 'leaf' | 'flower' | 'stem'; j: number };

/** What does a number count? Look at the next few words. */
function findTarget(t: readonly string[], from: number): Target | null {
  for (let j = from; j < Math.min(t.length, from + 4); j++) {
    const w = t[j] ?? '';
    if (w === 'with' || readQuantity(t, j)) return null;
    if (L.PETAL_WORDS.has(w)) return { kind: 'petal', j };
    if (L.LEAF_WORDS.has(w)) return { kind: 'leaf', j };
    if (L.STEM_WORDS.has(w)) return { kind: 'stem', j };
    if (L.ROSE_WORDS.has(w) || L.LILY_WORDS.has(w) || L.TULIP_WORDS.has(w) || L.GENERIC_FLOWER_WORDS.has(w)) return { kind: 'flower', j };
  }
  return null;
}

function parseInner(input: string, d: InterpreterDefaults): ParseResult {
  const warnings: string[] = [];
  let text = typeof input === 'string' ? input : '';
  if (text.length > MAX_PROMPT_CHARS) {
    text = text.slice(0, MAX_PROMPT_CHARS);
    warnings.push(`Prompt shortened to the first ${MAX_PROMPT_CHARS} characters.`);
  }
  const t = tokenize(text);
  const n = t.length;
  if (n === 0) return fallback(d, 'Empty prompt: using the default rose.');

  const used: boolean[] = new Array<boolean>(n).fill(false);
  const mark = (...idx: number[]) => idx.forEach((k) => { if (k >= 0 && k < n) used[k] = true; });
  const at = (i: number) => t[i] ?? '';
  let matched = 0;

  // Intensity words are harmless on their own; they only change the word after them.
  t.forEach((w, i) => {
    if (L.INTENSIFIERS.has(w) || L.WEAKENERS.has(w) || L.FULLERS.has(w) || w === 'half') mark(i);
  });

  const fp: Partial<FlowerParams> = {};
  const bp: Partial<Pick<BouquetParams, 'spread' | 'heightVariation' | 'colorVariation'>> = {};
  let count: number | undefined;
  let bouquetSize: 'big' | 'small' | undefined;
  const limited = (label: string, wanted: number, r: { min: number; max: number; step: number }): number => {
    const v = snap(wanted, r);
    if (v !== wanted) warnings.push(`${label} limited to ${v} (allowed ${r.min} to ${r.max}).`);
    return v;
  };

  // 1. Numbers and what they count.
  for (let i = 0; i < n; i++) {
    const q = readQuantity(t, i);
    if (!q) continue;
    const target = findTarget(t, i + q.len);
    const said = t.slice(i, i + q.len).join(' ');
    mark(...Array.from({ length: q.len }, (_, k) => i + k));
    if (!target) {
      warnings.push(`Ignored "${said}": not sure what it counts.`);
    } else {
      mark(target.j);
      matched++;
      if (target.kind === 'petal') {
        const v = q.vague === 'few' ? 12 : q.vague === 'several' ? 20 : q.vague === 'many' ? 34 : q.value;
        fp.petalCount = limited('Petal count', v, PARAM_RANGES.petalCount);
      } else if (target.kind === 'leaf') {
        const v = q.vague === 'few' ? 2 : q.vague === 'several' ? 4 : q.vague === 'many' ? 7 : q.value;
        fp.leafCount = limited('Leaf count', v, PARAM_RANGES.leafCount);
      } else if (target.kind === 'flower') {
        count = limited('Flower count', q.value, PARAM_RANGES.bouquetCount);
      } else {
        warnings.push(`Ignored "${said}": the number of stems is not adjustable.`);
      }
    }
    i += q.len - 1;
  }

  // 2. Flower kind, single vs bouquet.
  let kind: FlowerKind | undefined;
  let plural = false;
  let singleWord = false;
  let bouquetWord = false;
  t.forEach((w, i) => {
    const k: FlowerKind | null = L.ROSE_WORDS.has(w) ? 'rose' : L.LILY_WORDS.has(w) ? 'lily' : L.TULIP_WORDS.has(w) ? 'tulip' : null;
    if (k) {
      if (kind && kind !== k) warnings.push(`Several flowers were mentioned; using ${kind}.`);
      else if (!kind) { kind = k; matched++; }
      mark(i);
    }
    if (L.GENERIC_FLOWER_WORDS.has(w)) mark(i);
    if (L.PLURAL_FLOWER_WORDS.has(w)) plural = true;
    if (L.SINGLE_WORDS.has(w)) { singleWord = true; mark(i); matched++; }
    if (L.BOUQUET_WORDS.has(w)) { bouquetWord = true; mark(i); matched++; }
    if (L.PETAL_WORDS.has(w) || L.LEAF_WORDS.has(w) || L.STEM_WORDS.has(w) || L.CENTRE_WORDS.has(w) || L.EDGE_WORDS.has(w)) mark(i);
  });

  // 3. Colours.
  const petalColours: string[] = [];
  t.forEach((w, i) => {
    const base = L.COLORS[w];
    if (base === undefined) return;
    const prev = at(i - 1);
    const mod = L.COLOR_MODIFIERS.has(prev) && !used[i - 1] ? prev : undefined;
    const hex = L.shade(base, mod, w);
    mark(i);
    if (mod) mark(i - 1);
    matched++;
    let role: 'petal' | 'leaf' | 'centre' | 'secondary' = 'petal';
    if (w === 'green') role = 'leaf';
    else {
      for (let k = i + 1; k <= i + 2 && k < n; k++) {
        const nx = at(k);
        if (L.LEAF_WORDS.has(nx)) { role = 'leaf'; break; }
        if (L.CENTRE_WORDS.has(nx)) { role = 'centre'; break; }
        if (L.EDGE_WORDS.has(nx)) { role = 'secondary'; break; }
        if (L.PETAL_WORDS.has(nx) || L.ROSE_WORDS.has(nx) || L.LILY_WORDS.has(nx) || L.GENERIC_FLOWER_WORDS.has(nx)) break;
      }
    }
    if (role === 'leaf') fp.colorLeaf = hex;
    else if (role === 'centre') fp.colorCentre = hex;
    else if (role === 'secondary') fp.colorSecondary = hex;
    else petalColours.push(hex);
  });
  if (petalColours[0] !== undefined) fp.colorPrimary = petalColours[0];
  if (petalColours[1] !== undefined && petalColours[1] !== petalColours[0]) fp.colorSecondary = petalColours[1];
  if (petalColours.length > 2) warnings.push('Only two petal colours are supported; the others were ignored.');

  // 4. Traits.
  const strengthAt = (i: number) => {
    const p = at(i - 1);
    return {
      strong: L.INTENSIFIERS.has(p),
      weak: L.WEAKENERS.has(p),
      half: p === 'half',
      full: L.FULLERS.has(p) || p === 'wide',
    };
  };
  t.forEach((w, i) => {
    const s = strengthAt(i);
    const next = at(i + 1);
    const hit = () => { mark(i); matched++; };
    if (L.TIGHT_WORDS.has(w)) {
      hit();
      if (L.BOUQUET_WORDS.has(next)) bp.spread = 0.1;
      else fp.openness = s.strong ? 0.05 : 0.2;
    } else if (L.CLOSED_WORDS.has(w)) {
      hit();
      fp.openness = s.strong ? 0.05 : 0.1;
    } else if (L.OPEN_WORDS.has(w)) {
      hit();
      if (at(i - 1) === 'wide') mark(i - 1);
      fp.openness = s.full || s.strong ? 1 : s.half ? 0.5 : s.weak ? 0.4 : 0.85;
    } else if (L.TALL_WORDS.has(w)) {
      hit();
      fp.stemHeight = s.strong ? 3.8 : s.weak ? 2.6 : 3.2;
    } else if (L.SHORT_WORDS.has(w)) {
      hit();
      fp.stemHeight = s.strong ? 1.1 : s.weak ? 1.7 : 1.4;
    } else if (L.CURVED_WORDS.has(w)) {
      hit();
      fp.stemBend = s.strong ? 0.95 : s.weak ? 0.4 : 0.7;
    } else if (L.STRAIGHT_WORDS.has(w)) {
      hit();
      fp.stemBend = 0;
    } else if (L.CURLY_WORDS.has(w)) {
      hit();
      fp.petalCurl = s.strong ? 1.95 : s.weak ? 1.3 : 1.6;
    } else if (L.FLAT_WORDS.has(w)) {
      hit();
      fp.petalCurl = 0.2;
    } else if (L.DENSE_WORDS.has(w)) {
      hit();
      fp.pointDensity = s.strong ? 14 : 11;
      if (L.LEAF_WORDS.has(next)) fp.leafCount = Math.max(fp.leafCount ?? 0, 6);
    } else if (L.SPARSE_WORDS.has(w)) {
      hit();
      fp.pointDensity = s.strong ? 2 : 3;
    } else if ((w === 'high' || w === 'low') && (next === 'detail' || next === 'density')) {
      hit();
      mark(i + 1);
      fp.pointDensity = w === 'high' ? 11 : 3;
    } else if (L.BIG_WORDS.has(w)) {
      hit();
      if (L.BOUQUET_WORDS.has(next)) bouquetSize = 'big';
      else fp.size = w === 'huge' || w === 'giant' || s.strong ? 1.9 : 1.5;
    } else if (L.SMALL_WORDS.has(w)) {
      hit();
      if (L.BOUQUET_WORDS.has(next)) bouquetSize = 'small';
      else fp.size = w === 'tiny' || w === 'mini' || w === 'miniature' || s.strong ? 0.55 : 0.7;
    } else if (L.LUSH_WORDS.has(w)) {
      hit();
      fp.leafCount = 6;
    } else if (L.LEAFLESS_WORDS.has(w)) {
      hit();
      fp.leafCount = 0;
    } else if ((w === 'no' || w === 'without') && (L.LEAF_WORDS.has(next) || L.LEAF_WORDS.has(at(i + 2)))) {
      hit();
      fp.leafCount = 0;
    } else if (L.PACKED_WORDS.has(w)) {
      hit();
      fp.petalCount = 32;
    } else if (w === 'wide' && !L.OPEN_WORDS.has(next)) {
      hit();
      bp.spread = 0.85;
    } else if (L.WIDE_SPREAD_WORDS.has(w)) {
      hit();
      bp.spread = 0.85;
    } else if (L.COMPACT_WORDS.has(w)) {
      hit();
      bp.spread = 0.15;
    } else if (L.STAGGER_WORDS.has(w)) {
      hit();
      bp.heightVariation = 0.8;
    } else if ((w === 'varied' || w === 'varying') && L.COLOUR_NOUNS.has(next)) {
      hit();
      mark(i + 1);
      bp.colorVariation = 0.8;
    } else if (w === 'varied' || w === 'varying') {
      hit();
      bp.heightVariation = 0.8;
    } else if (L.MIXED_WORDS.has(w)) {
      hit();
      bp.colorVariation = 0.9;
    } else if (L.UNIFORM_WORDS.has(w)) {
      hit();
      bp.colorVariation = 0;
    }
  });

  // 5. Render mode words become ParseResult.renderStyle.
  const modes: RenderMode[] = [];
  t.forEach((w, i) => {
    const m = L.RENDER_WORDS[w];
    if (m === undefined) return;
    mark(i);
    if (!modes.includes(m)) modes.push(m);
  });
  if (modes.length > 0) {
    matched++;
    if (modes.length > 1) {
      warnings.push(`Several render modes were mentioned (${modes.join(', ')}); using ${modes[0]}.`);
    }
  }

  // 6. Unknown words.
  const unknown = Array.from(new Set(t.filter((w, i) => !used[i] && !L.STOPWORDS.has(w))));
  if (unknown.length > 0) {
    const shown = unknown.slice(0, 8).join(', ');
    warnings.push(`Not understood (ignored): ${shown}${unknown.length > 8 ? ', ...' : ''}.`);
  }

  // Compose the request.
  const wantsBouquet =
    bouquetWord || (count !== undefined && count > 1) || (count === undefined && plural && !singleWord);
  const base = d.bouquet();
  const baseFlower = kind ? d.flower(kind) : wantsBouquet ? base.template : d.flower('rose');
  const flower = clampFlower({ ...baseFlower, ...fp, kind: kind ?? baseFlower.kind });

  let request: GenerationRequest;
  if (wantsBouquet) {
    const wanted = count ?? (bouquetSize === 'big' ? 15 : bouquetSize === 'small' ? 3 : base.count);
    request = {
      type: 'bouquet',
      bouquet: {
        ...base,
        template: flower,
        count: limited('Flower count', wanted, PARAM_RANGES.bouquetCount),
        spread: snap(bp.spread ?? base.spread, PARAM_RANGES.spread),
        heightVariation: snap(bp.heightVariation ?? base.heightVariation, PARAM_RANGES.heightVariation),
        colorVariation: snap(bp.colorVariation ?? base.colorVariation, PARAM_RANGES.colorVariation),
      },
    };
  } else {
    request = { type: 'flower', flower };
    if (bp.spread !== undefined || bp.heightVariation !== undefined || bp.colorVariation !== undefined) {
      warnings.push('Bouquet settings (spread, height or colour variation) were ignored for a single flower.');
    }
  }

  const confidence =
    matched === 0 ? 0.1 : Math.round((0.4 + (0.6 * matched) / (matched + unknown.length)) * 100) / 100;
  const result: ParseResult = { request, warnings, confidence };
  if (modes[0] !== undefined) result.renderStyle = { mode: modes[0] };
  return result;
}

/** Never throws. */
export function parsePrompt(text: string, defaults: InterpreterDefaults): ParseResult {
  try {
    return parseInner(text, defaults);
  } catch {
    return fallback(defaults, 'The prompt could not be read: using the default rose.');
  }
}
