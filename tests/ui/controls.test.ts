import { describe, expect, it } from 'vitest';
import { applyParseResult, parsePrompt } from '../../src/ai';
import { BUILT_IN_DEFAULTS } from '../../src/ai/defaults';
import { mockGeometry, mockGeometryNoLily } from '../../src/components/dev/mocks';
import { EXPORT_FILENAME, EXPORT_SIZES, RANDOM_BOUQUET_COUNT } from '../../src/controls/constants';
import { buildExportOptions } from '../../src/controls/exportSettings';
import { availableExamples, EXAMPLES } from '../../src/controls/examples';
import { uiKeyAction, type KeyLike } from '../../src/controls/keys';
import {
  applyPreset,
  COLOUR_PRESETS,
  isMixed,
  isPresetSelected,
  MIXED_VARIATION,
  setMixed,
} from '../../src/controls/presets';
import { createRng, randomizeRequest } from '../../src/controls/randomize';
import { makeResetPlan } from '../../src/controls/reset';
import { applyStyleToRenderer } from '../../src/controls/styleApply';
import {
  DEFAULT_RENDER_STYLE,
  LIMITS,
  PARAM_RANGES,
  StudioError,
  type FlowerParams,
  type GenerationRequest,
  type RenderStyle,
  type StudioRenderer,
} from '../../src/contracts/types';

// --- a DOM-free fake renderer (refuses ascii/words like the mock renderer does) ---
function fakeRenderer(refuse: string[] = ['ascii', 'words']) {
  let style: RenderStyle = { ...DEFAULT_RENDER_STYLE };
  const calls: Array<Partial<RenderStyle>> = [];
  const r: Pick<StudioRenderer, 'setStyle' | 'getStyle'> = {
    setStyle(patch) {
      calls.push(patch);
      if (patch.mode && refuse.includes(patch.mode)) {
        throw new StudioError('NOT_IMPLEMENTED', `"${patch.mode}" mode is not implemented`);
      }
      style = { ...style, ...patch };
    },
    getStyle: () => style,
  };
  return { r, calls };
}

const rose = () => mockGeometry.defaultFlowerParams('rose');
const flowerReq = (): GenerationRequest => ({ type: 'flower', flower: rose() });
const bouquetReq = (): GenerationRequest => ({ type: 'bouquet', bouquet: mockGeometry.defaultBouquetParams() });
const templateOf = (r: GenerationRequest): FlowerParams => (r.type === 'flower' ? r.flower : r.bouquet.template);

describe('renderStyle from prompts', () => {
  it('is applied through updateStyle together with the request', () => {
    const { r } = fakeRenderer([]);
    let style = { ...DEFAULT_RENDER_STYLE } as RenderStyle;
    let request: GenerationRequest | null = null;
    const warnings = applyParseResult(parsePrompt('a pink rose in ascii', BUILT_IN_DEFAULTS), {
      setRequest: (q) => { request = q; },
      updateStyle: (p) => { const res = applyStyleToRenderer(r, p); if (res.ok) style = res.style; },
      estimatePointCount: (q) => mockGeometry.estimatePointCount(q),
    });
    expect(request).not.toBeNull();
    expect(style.mode).toBe('ascii');
    expect(warnings).toEqual([]);
  });

  it('keeps the current mode and reports the error when the renderer refuses', () => {
    const { r } = fakeRenderer(['ascii']);
    let style = { ...DEFAULT_RENDER_STYLE } as RenderStyle;
    let error: unknown = null;
    let request: GenerationRequest | null = null;
    applyParseResult(parsePrompt('a rose in ascii', BUILT_IN_DEFAULTS), {
      setRequest: (q) => { request = q; },
      updateStyle: (p) => {
        const res = applyStyleToRenderer(r, p);
        if (res.ok) style = res.style; else error = res.error;
      },
      estimatePointCount: (q) => mockGeometry.estimatePointCount(q),
    });
    expect(request).not.toBeNull(); // the flower is still generated
    expect(style.mode).toBe('points'); // current mode kept
    expect(error).toBeInstanceOf(StudioError);
    expect((error as StudioError).code).toBe('NOT_IMPLEMENTED');
  });

  it('does not touch the style when the prompt has no render word', () => {
    let called = 0;
    applyParseResult(parsePrompt('a pink rose', BUILT_IN_DEFAULTS), {
      setRequest: () => {},
      updateStyle: () => { called++; },
      estimatePointCount: (q) => mockGeometry.estimatePointCount(q),
    });
    expect(called).toBe(0);
  });

  it('applyStyleToRenderer returns the renderer style on success', () => {
    const { r } = fakeRenderer([]);
    const res = applyStyleToRenderer(r, { pointSize: 0.05 });
    expect(res.ok && res.style.pointSize).toBe(0.05);
  });
});

describe('reset to defaults', () => {
  it('flower: engine default for its kind, DEFAULT_RENDER_STYLE, undo keeps the old state', () => {
    const edited: GenerationRequest = { type: 'flower', flower: { ...rose(), seed: 999, openness: 0.1 } };
    const style = { ...DEFAULT_RENDER_STYLE, background: '#ffffff', pointSize: 0.09, autoRotate: false };
    const plan = makeResetPlan({ request: edited, style }, mockGeometry);
    expect(plan.next.request).toEqual({ type: 'flower', flower: mockGeometry.defaultFlowerParams('rose') });
    expect(plan.next.style).toEqual({ ...DEFAULT_RENDER_STYLE, loadStyle: 'parts' });
    expect(plan.undo.request).toEqual(edited);
    expect(plan.undo.style).toEqual(style);
  });

  it('bouquet: engine default bouquet; lily keeps its kind', () => {
    const b: GenerationRequest = { type: 'bouquet', bouquet: { ...mockGeometry.defaultBouquetParams(), count: 25 } };
    expect(makeResetPlan({ request: b, style: { ...DEFAULT_RENDER_STYLE } }, mockGeometry).next.request)
      .toEqual({ type: 'bouquet', bouquet: mockGeometry.defaultBouquetParams() });
    const lily: GenerationRequest = { type: 'flower', flower: mockGeometry.defaultFlowerParams('lily') };
    const plan = makeResetPlan({ request: lily, style: { ...DEFAULT_RENDER_STYLE } }, mockGeometry);
    expect(templateOf(plan.next.request).kind).toBe('lily');
  });

  it('has no camera part (camera is unchanged)', () => {
    const plan = makeResetPlan({ request: flowerReq(), style: { ...DEFAULT_RENDER_STYLE } }, mockGeometry);
    expect(Object.keys(plan).sort()).toEqual(['next', 'undo']);
    expect(Object.keys(plan.next).sort()).toEqual(['request', 'style']);
  });
});

describe('colour presets', () => {
  const SPEC: Array<[string, string, string]> = [
    ['Classic red', '#b3122d', '#e04860'], ['Blush pink', '#f4a6b8', '#fbd3dc'],
    ['Hot pink', '#e8458b', '#f58bb7'], ['Peach', '#f7b08a', '#fbd2b8'],
    ['Coral', '#ee6a50', '#f7a08e'], ['Sunshine', '#f2cc3b', '#f8e48a'],
    ['Ivory', '#f6f1ea', '#e9dcc8'], ['Lavender', '#b79bdc', '#d8c8ee'],
    ['Orange', '#f08a24', '#f7b768'], ['Plum', '#5b2a86', '#8c5cb8'],
    ['Sky blue', '#4a78d6', '#8fb0ec'],
  ];
  it('has exactly the 11 specified pairs, in order', () => {
    expect(COLOUR_PRESETS.map((p) => [p.label, p.primary, p.secondary])).toEqual(SPEC);
  });
  it('a click sets primary and secondary together and marks the swatch selected', () => {
    for (const p of COLOUR_PRESETS) {
      const f = applyPreset(rose(), p);
      expect(f.colorPrimary).toBe(p.primary);
      expect(f.colorSecondary).toBe(p.secondary);
      expect(isPresetSelected(f, p)).toBe(true);
      expect(COLOUR_PRESETS.filter((q) => isPresetSelected(f, q))).toHaveLength(1);
    }
    expect(isPresetSelected({ ...rose(), colorPrimary: '#123456' }, COLOUR_PRESETS[0]!)).toBe(false);
  });
  it('Mixed sets colorVariation to 0.8', () => {
    const b = mockGeometry.defaultBouquetParams();
    expect(MIXED_VARIATION).toBe(0.8);
    expect(setMixed(b, true).colorVariation).toBe(0.8);
    expect(isMixed(setMixed(b, true))).toBe(true);
    expect(isMixed(setMixed(b, false))).toBe(false);
  });
});

describe('randomize', () => {
  it('is deterministic for the same rng seed and differs between seeds', () => {
    const a = randomizeRequest(bouquetReq(), createRng(42));
    expect(randomizeRequest(bouquetReq(), createRng(42))).toEqual(a);
    expect(randomizeRequest(bouquetReq(), createRng(43))).not.toEqual(a);
    expect(randomizeRequest(flowerReq(), createRng(7))).toEqual(randomizeRequest(flowerReq(), createRng(7)));
  });

  it('stays inside PARAM_RANGES, is valid, keeps density/size/mode-related fields, count 3 to 12', () => {
    for (let s = 1; s <= 400; s++) {
      for (const base of [flowerReq(), bouquetReq()]) {
        const r = randomizeRequest(base, createRng(s));
        expect(mockGeometry.validate(r)).toEqual([]); // no errors and no clamp warnings
        const f = templateOf(r);
        const b = templateOf(base);
        for (const k of ['petalCount', 'petalCurl', 'openness', 'stemBend', 'leafCount'] as const) {
          expect(f[k]).toBeGreaterThanOrEqual(PARAM_RANGES[k].min);
          expect(f[k]).toBeLessThanOrEqual(PARAM_RANGES[k].max);
        }
        expect(f.pointDensity).toBe(b.pointDensity);
        expect(f.size).toBe(b.size);
        expect(f.stemHeight).toBe(b.stemHeight);
        expect(COLOUR_PRESETS.some((p) => isPresetSelected(f, p))).toBe(true);
        if (r.type === 'bouquet') {
          expect(r.bouquet.count).toBeGreaterThanOrEqual(RANDOM_BOUQUET_COUNT.min);
          expect(r.bouquet.count).toBeLessThanOrEqual(RANDOM_BOUQUET_COUNT.max);
          expect(r.bouquet.seed).toBe(f.seed);
        }
      }
    }
  });

  it('actually changes the settings (seed and at least some values)', () => {
    const r = randomizeRequest(flowerReq(), createRng(5));
    expect(templateOf(r).seed).not.toBe(rose().seed);
    expect(r).not.toEqual(flowerReq());
  });
});

describe('examples', () => {
  it('has the six rose examples when lilies are not supported', () => {
    const list = availableExamples(mockGeometryNoLily);
    expect(list.map((e) => e.label)).toEqual([
      'Classic red rose', 'Blush bouquet (7)', 'Big mixed bouquet (25)', 'Tight bud', 'Open pink rose', 'Sunset bouquet',
    ]);
    for (const e of list) expect(templateOf(e.build(mockGeometryNoLily)).kind).toBe('rose');
  });
  it('adds White lilies (5) and Pink lily when lilies are supported', () => {
    const list = availableExamples(mockGeometry);
    expect(list).toHaveLength(8);
    expect(list.slice(6).map((e) => e.label)).toEqual(['White lilies (5)', 'Pink lily']);
    const white = EXAMPLES.find((e) => e.id === 'white-lilies')!.build(mockGeometry);
    expect(white.type === 'bouquet' && white.bouquet.count).toBe(5);
    expect(templateOf(white).kind).toBe('lily');
    expect(templateOf(EXAMPLES.find((e) => e.id === 'pink-lily')!.build(mockGeometry)).kind).toBe('lily');
  });
  it('every example is valid against geometry.validate (no errors, no clamping) and within the point limit', () => {
    for (const e of EXAMPLES) {
      const r = e.build(mockGeometry);
      expect(mockGeometry.validate(r)).toEqual([]);
      expect(['points', 'ascii', 'words']).toContain(e.mode);
      expect(mockGeometry.generate(r).count).toBeLessThanOrEqual(LIMITS.maxPoints);
    }
  });
  it('bouquet counts and the mixed example match their labels', () => {
    const by = (label: string) => EXAMPLES.find((e) => e.label === label)!.build(mockGeometry);
    const blush = by('Blush bouquet (7)');
    const big = by('Big mixed bouquet (25)');
    expect(blush.type === 'bouquet' && blush.bouquet.count).toBe(7);
    expect(big.type === 'bouquet' && big.bouquet.count).toBe(25);
    expect(big.type === 'bouquet' && big.bouquet.colorVariation).toBe(0.8);
    expect(templateOf(by('Tight bud')).openness).toBeLessThan(0.2);
    expect(templateOf(by('Open pink rose')).openness).toBe(1);
  });
});

describe('H key (hide all UI)', () => {
  const key = (k: string, over: Partial<KeyLike> = {}): KeyLike => ({
    key: k, ctrlKey: false, metaKey: false, altKey: false, target: { tagName: 'BODY' }, ...over,
  });
  it('H hides, any key shows', () => {
    expect(uiKeyAction(false, key('h'))).toBe('hide');
    expect(uiKeyAction(false, key('H'))).toBe('hide');
    expect(uiKeyAction(true, key('x'))).toBe('show');
    expect(uiKeyAction(true, key('h'))).toBe('show');
    expect(uiKeyAction(true, key('Escape'))).toBe('show');
  });
  it('ignores other keys, shortcuts and typing in text fields', () => {
    expect(uiKeyAction(false, key('x'))).toBe('none');
    expect(uiKeyAction(false, key('h', { ctrlKey: true }))).toBe('none');
    expect(uiKeyAction(false, key('h', { metaKey: true }))).toBe('none');
    expect(uiKeyAction(false, key('h', { target: { tagName: 'TEXTAREA' } }))).toBe('none');
    expect(uiKeyAction(false, key('h', { target: { tagName: 'INPUT', type: 'text' } }))).toBe('none');
    expect(uiKeyAction(false, key('h', { target: { tagName: 'SELECT' } }))).toBe('none');
    expect(uiKeyAction(false, key('h', { target: { tagName: 'DIV', isContentEditable: true } }))).toBe('none');
  });
  it('still works when a slider, checkbox or button has focus', () => {
    expect(uiKeyAction(false, key('h', { target: { tagName: 'INPUT', type: 'range' } }))).toBe('hide');
    expect(uiKeyAction(false, key('h', { target: { tagName: 'BUTTON' } }))).toBe('hide');
  });
});

describe('export options', () => {
  it('current size sends no width/height; fixed sizes send both; transparent is optional', () => {
    expect(buildExportOptions('current', false)).toEqual({});
    expect(buildExportOptions('current', true)).toEqual({ transparent: true });
    expect(buildExportOptions('hd', false)).toEqual({ width: 1920, height: 1080 });
    expect(buildExportOptions('uhd', true)).toEqual({ width: 3840, height: 2160, transparent: true });
    expect(EXPORT_SIZES.map((s) => s.id)).toEqual(['current', 'hd', 'uhd']);
    expect(EXPORT_FILENAME).toBe('flower-studio.png');
  });
});
