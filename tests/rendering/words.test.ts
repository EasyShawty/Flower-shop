import { describe, expect, it } from 'vitest';
import { layoutWords } from '../../src/utils/wordLayout';
import { makeFakeBouquet } from '../../src/rendering/dev/fakeCloud';
import { WORDS, atlasCell, atlasLayout, instancesByGroup } from '../../src/rendering/words';
import { clampStyle } from '../../src/rendering/style';
import { DEFAULT_RENDER_STYLE, type RenderStyle } from '../../src/contracts/types';

describe('word selection (layoutWords, as the renderer calls it)', () => {
  const opts = { density: DEFAULT_RENDER_STYLE.wordDensity, words: 6, max: WORDS.max };
  const c7 = makeFakeBouquet({ flowers: 7, totalPoints: 363_000 });
  const c25 = makeFakeBouquet({ flowers: 25, totalPoints: 375_000 });
  it('is stable, capped at 8000 and cyclic', () => {
    const a = layoutWords(c7, opts), b = layoutWords(c7, opts);
    expect(Array.from(a.source)).toEqual(Array.from(b.source));
    expect(a.count).toBeLessThanOrEqual(8000);
    for (let k = 0; k < 40; k++) expect(a.wordIndex[k]).toBe(k % 6);
    expect(layoutWords(c7, { ...opts, density: 1 }).count).toBe(8000);
    const more = layoutWords(c7, { ...opts, density: 0.015 }), fewer = layoutWords(c7, { ...opts, density: 0.005 });
    expect(Array.from(more.source.slice(0, fewer.count))).toEqual(Array.from(fewer.source)); // raising density only adds
    const n25 = layoutWords(c25, opts).count;
    console.log(`WORD INSTANCES (density ${opts.density}): 7 flowers (${c7.count} pts) ${a.count}; 25 flowers (${c25.count} pts) ${n25}`);
    expect(n25).toBe(Math.min(8000, Math.round(opts.density * c25.count)));
  });
  it('groups instances by petal so a plucked petal can carry its words', () => {
    const a = layoutWords(c7, opts);
    const by = instancesByGroup(a.source, c7.groupIds, a.count);
    let total = 0;
    for (const [g, list] of by) { total += list.length; for (const k of list) expect(c7.groupIds[a.source[k]]).toBe(g); }
    expect(total).toBe(a.count);
  });
});

describe('atlas layout', () => {
  it('one 4:1 cell per word, no overlap, inside a texture of at most 2048 px', () => {
    for (const n of [1, 2, 6, 7, 33, 100, 255, 256]) {
      const l = atlasLayout(n);
      expect(l.cols * l.rows).toBeGreaterThanOrEqual(n);
      expect(l.width).toBeLessThanOrEqual(WORDS.maxTexture);
      expect(l.height).toBeLessThanOrEqual(WORDS.maxTexture);
      const seen = new Set<string>();
      for (let i = 0; i < n; i++) {
        const c = atlasCell(l, i);
        expect(c.x + l.cellW).toBeLessThanOrEqual(l.width);
        expect(c.y + l.cellH).toBeLessThanOrEqual(l.height);
        seen.add(`${c.x},${c.y}`);
      }
      expect(seen.size).toBe(n);
    }
    expect(atlasLayout(0).cols).toBe(1);
    expect(clampStyle({ words: new Array(999).fill('a') }, DEFAULT_RENDER_STYLE as RenderStyle).words.length).toBe(256);
  });
});
