import { describe, expect, it } from 'vitest';
import { WORD_LIMITS, WORD_RANGES } from '../../src/controls/constants';
import { formatWordList, parseWordList } from '../../src/controls/words';
import { clampStyle, STYLE_LIMITS } from '../../src/rendering/style'; // pure helper; read-only in the project
import { DEFAULT_RENDER_STYLE } from '../../src/contracts/types';

describe('word list parsing', () => {
  it('splits on commas and line breaks, trims and drops empties', () => {
    expect(parseWordList('rose, petal ,, bloom\n grow \r\n\n soft').words).toEqual(['rose', 'petal', 'bloom', 'grow', 'soft']);
    expect(parseWordList('  ,\n , ').words).toEqual([]);
    expect(parseWordList('').words).toEqual([]);
    expect(parseWordList('one two, three four').words).toEqual(['one two', 'three four']); // spaces stay inside a word
  });
  it('keeps at most 30 words and reports how many there were', () => {
    const text = Array.from({ length: 45 }, (_, i) => `w${i}`).join(', ');
    const r = parseWordList(text);
    expect(r.words).toHaveLength(WORD_LIMITS.maxWords);
    expect(WORD_LIMITS.maxWords).toBe(30);
    expect(r.total).toBe(45);
    expect(r.capped).toBe(true);
    expect(r.words[29]).toBe('w29');
    expect(parseWordList('a, b').capped).toBe(false);
  });
  it('cuts each word to 20 characters (by character, not by UTF-16 unit)', () => {
    expect(WORD_LIMITS.maxWordLength).toBe(20);
    const r = parseWordList(`${'x'.repeat(25)}, ok, ${'🌹'.repeat(21)}`);
    expect(r.words[0]).toHaveLength(20);
    expect(Array.from(r.words[2]!)).toHaveLength(20);
    expect(r.shortened).toBe(2);
    expect(parseWordList('x'.repeat(20)).shortened).toBe(0);
  });
  it('formats a list back into the editor', () => {
    expect(formatWordList(['a', 'b', 'c'])).toBe('a, b, c');
    expect(parseWordList(formatWordList(['a', 'b', 'c'])).words).toEqual(['a', 'b', 'c']);
  });
});

describe('words limits match the renderer', () => {
  it('slider ranges equal the renderer limits (src/rendering/style.ts)', () => {
    expect(WORD_RANGES.wordSize.min).toBe(STYLE_LIMITS.wordSize.min);
    expect(WORD_RANGES.wordSize.max).toBe(STYLE_LIMITS.wordSize.max);
    expect(WORD_RANGES.wordDensity.min).toBe(STYLE_LIMITS.wordDensity.min);
    expect(WORD_RANGES.wordDensity.max).toBe(STYLE_LIMITS.wordDensity.max);
  });
  it('the editor limits are inside what the renderer accepts, so nothing is cut twice', () => {
    expect(WORD_LIMITS.maxWords).toBeLessThanOrEqual(STYLE_LIMITS.maxWords);
    expect(WORD_LIMITS.maxWordLength).toBeLessThanOrEqual(STYLE_LIMITS.maxWordLength);
    const words = parseWordList(Array.from({ length: 40 }, (_, i) => `${'y'.repeat(25)}${i}`).join(',')).words;
    const out = clampStyle({ words }, DEFAULT_RENDER_STYLE);
    expect(out.words).toEqual(words);
  });
  it('slider values at both ends are accepted unchanged', () => {
    for (const wordSize of [WORD_RANGES.wordSize.min, WORD_RANGES.wordSize.max]) {
      expect(clampStyle({ wordSize }, DEFAULT_RENDER_STYLE).wordSize).toBe(wordSize);
    }
    for (const wordDensity of [WORD_RANGES.wordDensity.min, WORD_RANGES.wordDensity.max]) {
      expect(clampStyle({ wordDensity }, DEFAULT_RENDER_STYLE).wordDensity).toBe(wordDensity);
    }
  });
});
