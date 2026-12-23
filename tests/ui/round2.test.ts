import { describe, expect, it } from 'vitest';
import { DEFAULT_RENDER_STYLE, type GenerationRequest } from '../../src/contracts/types';
import { mockGeometry } from '../../src/components/dev/mocks';
import { WRAP_STYLES } from '../../src/controls/BouquetPanel';
import { decodeShare, encodeShare } from '../../src/controls/shareLink';
import { limitForMode, parseSentence } from '../../src/controls/words';

const bouquet: GenerationRequest = {
  type: 'bouquet',
  bouquet: { ...mockGeometry.defaultBouquetParams(), count: 7, wrap: 'none', wrapColor: '#112233', ribbonColor: '#445566' },
};
const defaults = { flower: mockGeometry.defaultFlowerParams, bouquet: mockGeometry.defaultBouquetParams };

describe('round 2', () => {
  it('wrap, loading style and sentence survive a share link', () => {
    const style = { ...DEFAULT_RENDER_STYLE, loadStyle: 'swirl' as const, words: ['i', 'love', 'you'] };
    const out = decodeShare(encodeShare({ request: bouquet, style }), defaults)!;
    expect(out.request).toMatchObject({ bouquet: { wrap: 'none', wrapColor: '#112233', ribbonColor: '#445566' } });
    expect(out.style).toMatchObject({ loadStyle: 'swirl', words: ['i', 'love', 'you'] });
  });
  it('words mode draws at most 2 flowers without changing the request', () => {
    expect(limitForMode(bouquet, 'words')).toMatchObject({ bouquet: { count: 2 } });
    expect(limitForMode(bouquet, 'points')).toBe(bouquet);
  });
  it('a sentence splits at spaces in order', () => {
    expect(parseSentence('  you are   my sunshine ').words).toEqual(['you', 'are', 'my', 'sunshine']);
  });
});

describe('one-tap wrap styles', () => {
  it('all three survive a share link', () => {
    for (const { wrapColor, ribbonColor } of WRAP_STYLES) {
      const request: GenerationRequest = { type: 'bouquet', bouquet: { ...mockGeometry.defaultBouquetParams(), count: 5, wrap: 'paper', wrapColor, ribbonColor } };
      const out = decodeShare(encodeShare({ request, style: DEFAULT_RENDER_STYLE }), defaults)!;
      expect(out.request).toMatchObject({ bouquet: { wrap: 'paper', wrapColor, ribbonColor } });
    }
  });
});
