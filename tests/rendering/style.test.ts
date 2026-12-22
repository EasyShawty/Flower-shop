import { describe, expect, it } from 'vitest';
import { DEFAULT_RENDER_STYLE, type RenderStyle } from '../../src/contracts/types';
import { StudioError } from '../../src/contracts/types';
import { IMPLEMENTED_MODES, STYLE_LIMITS, assertModeSupported, clampStyle, hexToRgb01 } from '../../src/rendering/style';

const base = DEFAULT_RENDER_STYLE as RenderStyle;

describe('clampStyle', () => {
  it('clamps instead of throwing (acceptance test 9)', () => {
    const s = clampStyle({ pointSize: -5, lighting: 99 }, base);
    expect(s.pointSize).toBe(STYLE_LIMITS.pointSize.min);
    expect(s.lighting).toBe(1);
  });
  it('ignores NaN and wrong types, keeps the base value', () => {
    const s = clampStyle({ pointSize: NaN, depthFade: 'x' as never, background: 'red', mode: 'nope' as never }, base);
    expect(s.pointSize).toBe(base.pointSize);
    expect(s.depthFade).toBe(base.depthFade);
    expect(s.background).toBe(base.background);
    expect(s.mode).toBe(base.mode);
  });
  it('clamps infinities to the bounds', () => {
    expect(clampStyle({ pointSize: Infinity }, base).pointSize).toBe(STYLE_LIMITS.pointSize.max);
    expect(clampStyle({ depthFade: -Infinity }, base).depthFade).toBe(0);
  });
  it('normalises colours and filters words', () => {
    const s = clampStyle({ background: '#ABCDEF', words: ['  hi ', '', 3 as never, 'x'.repeat(100)] }, base);
    expect(s.background).toBe('#abcdef');
    expect(s.words[0]).toBe('hi');
    expect(s.words.length).toBe(2);
    expect(s.words[1].length).toBe(STYLE_LIMITS.maxWordLength);
    expect(clampStyle({ words: [] }, base).words).toEqual(base.words);
  });
  it('does not mutate the base and merges partially', () => {
    const before = JSON.stringify(base);
    const s = clampStyle({ autoRotate: false }, base);
    expect(JSON.stringify(base)).toBe(before);
    expect(s.autoRotate).toBe(false);
    expect(s.pointSize).toBe(base.pointSize);
  });
});

describe('hexToRgb01', () => {
  it('parses and falls back', () => {
    expect(hexToRgb01('#ff0080')).toEqual([1, 0, 128 / 255]);
    expect(hexToRgb01('nope')).toEqual([0, 0, 0]);
  });
});

describe('assertModeSupported', () => {
  const codeOf = (fn: () => void) => { try { fn(); return 'none'; } catch (e) { return e instanceof StudioError ? e.code : 'other'; } };
  it("throws NOT_IMPLEMENTED for 'words' only", () => {
    expect(codeOf(() => assertModeSupported({ mode: 'words' }))).toBe('NOT_IMPLEMENTED');
    expect(codeOf(() => assertModeSupported({ mode: 'ascii' }))).toBe('none');
    expect(codeOf(() => assertModeSupported({ mode: 'points' }))).toBe('none');
    expect(IMPLEMENTED_MODES).toEqual(['points', 'ascii']);
  });
  it('ignores patches without a valid mode (garbage is clamped elsewhere, not thrown)', () => {
    expect(codeOf(() => assertModeSupported(undefined))).toBe('none');
    expect(codeOf(() => assertModeSupported({ pointSize: 1 }))).toBe('none');
    expect(codeOf(() => assertModeSupported({ mode: 'nope' as never }))).toBe('none');
  });
  it('rejects the whole patch: callers check first, so the stored mode and other fields stay unchanged', () => {
    let style = { ...base } as RenderStyle;
    const patch = { mode: 'words', pointSize: 0.1 } as const;
    try { assertModeSupported(patch); style = clampStyle(patch, style); } catch { /* expected */ }
    expect(style.mode).toBe('points');
    expect(style.pointSize).toBe(base.pointSize);
  });
});
