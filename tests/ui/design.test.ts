import { describe, expect, it } from 'vitest';
import { createFakeRenderer } from '../../src/components/dev/mocks';
import { STUDIO_CSS } from '../../src/components/studioStyles';
import { applyStyleToRenderer } from '../../src/controls/styleApply';

const css = STUDIO_CSS.replace(/\/\*[\s\S]*?\*\//g, '');

describe('words mode is not refused by the UI or the mocks', () => {
  it('a renderer that supports words accepts the mode and the word settings', () => {
    const r = createFakeRenderer();
    const mode = applyStyleToRenderer(r, { mode: 'words' });
    expect(mode.ok && mode.style.mode).toBe('words');
    const words = applyStyleToRenderer(r, { words: ['sun', 'moon'], wordSize: 0.1, wordDensity: 0.05 });
    expect(words.ok && words.style.words).toEqual(['sun', 'moon']);
  });
  it('a renderer that does not support it yet keeps the current mode', () => {
    const r = createFakeRenderer({ refuseModes: ['words'] });
    expect(applyStyleToRenderer(r, { mode: 'words' }).ok).toBe(false);
    expect(r.getStyle().mode).toBe('points');
  });
});

describe('full-screen stage with a slim overlay panel (CSS text)', () => {
  it('the viewer fills the window and the panel floats over it', () => {
    expect(css).toMatch(/\.studio-viewer \{ position: absolute; inset: 0; \}/);
    expect(css).toMatch(/--panel-w: 272px/);
    expect(css).toMatch(/\.studio-panel \{\s*position: absolute;/);
    expect(css).toMatch(/backdrop-filter: blur\(/);
  });
  it('on a phone the stage shrinks above the open drawer, by the drawer height', () => {
    expect(css).toMatch(/\.studio-root\.is-drawer-open \.studio-viewer \{ bottom: 54vh; bottom: 54dvh; \}/);
    expect(css).toMatch(/max-height: 54vh; max-height: 54dvh;/);
  });
});

describe('the typeface follows the render mode (CSS text)', () => {
  it.each([['points', 'Quicksand'], ['ascii', 'Sono'], ['words', 'Gaegu']])('%s uses %s', (mode, font) => {
    expect(css).toMatch(new RegExp(`\\.studio-root\\[data-mode="${mode}"\\] \\{ --font: "${font}"`));
  });
});
