import { describe, expect, it } from 'vitest';
import { STUDIO_CSS } from '../../src/components/studioStyles';

/** Text of ALL @media blocks whose header starts with `header` (brace matched), joined. */
function mediaBlock(css: string, header: string): string {
  const parts: string[] = [];
  let from = 0;
  for (;;) {
    const start = css.indexOf(header, from);
    if (start < 0) break;
    const open = css.indexOf('{', start);
    let depth = 0;
    let end = css.length;
    for (let i = open; i < css.length; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}' && --depth === 0) { end = i; break; }
    }
    parts.push(css.slice(open + 1, end));
    from = end;
  }
  return parts.join('\n');
}
/** Declarations of the rule whose selector list contains `selector` inside `css`. */
function rulesFor(css: string, selector: string): string {
  const out: string[] = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = (m[1] ?? '').split(',').map((x) => x.trim());
    if (sels.includes(selector)) out.push(m[2] ?? '');
  }
  return out.join(' ');
}

const TOUCH = mediaBlock(STUDIO_CSS, '@media (pointer: coarse), (max-width: 640px)');

describe('touch targets (CSS text; jsdom has no layout engine)', () => {
  it('has a phone/touch block', () => {
    expect(TOUCH.length).toBeGreaterThan(100);
  });
  it.each([
    '.studio-root .ctl-btn', '.studio-root .ctl-swatch', '.studio-root .studio-drawer-toggle',
    '.studio-root .ctl-field select', '.studio-root .ctl-field input[type="text"]', '.studio-root .ctl-seg span',
    '.studio-root .ctl-check', '.studio-root .studio-error button', '.studio-root .studio-show-ui', '.studio-root .ctl-iconbtn',
  ])('%s is at least 44 px tall', (sel) => {
    expect(rulesFor(TOUCH, sel)).toMatch(/min-height:\s*44px/);
  });
  it('icon-only buttons and swatches are at least 44 px wide', () => {
    for (const sel of ['.studio-root .ctl-swatch', '.studio-root .studio-help-btn', '.studio-root .studio-drawer-toggle', '.studio-root .studio-show-ui']) {
      expect(rulesFor(TOUCH, sel)).toMatch(/(min-)?width:\s*44px/);
    }
    expect(rulesFor(TOUCH, '.studio-root .ctl-swatch')).toMatch(/height:\s*44px/);
  });
  it('sliders get a 44 px touch band and inputs use 16 px text (no iOS zoom on focus)', () => {
    expect(rulesFor(TOUCH, '.studio-root .ctl-field input[type="range"]')).toMatch(/height:\s*44px/);
    expect(TOUCH).toMatch(/font-size:\s*16px/);
  });
});

describe('no horizontal scroll at 390 and 768 px (CSS text)', () => {
  const PHONE = mediaBlock(STUDIO_CSS, '@media (max-width: 640px)');
  it('root and panel clip horizontal overflow; long text wraps', () => {
    expect(rulesFor(STUDIO_CSS, '.studio-root')).toMatch(/overflow:\s*hidden/);
    expect(rulesFor(STUDIO_CSS, '.studio-panel')).toMatch(/overflow-x:\s*hidden/);
    expect(rulesFor(STUDIO_CSS, '.studio-panel')).toMatch(/overflow-wrap:\s*anywhere/);
  });
  it('on a phone the panel is a full-width drawer, not a 290 px column', () => {
    const panel = rulesFor(PHONE, '.studio-panel');
    expect(panel).toMatch(/position:\s*fixed/);
    expect(panel).toMatch(/left:\s*0/);
    expect(panel).toMatch(/right:\s*0/);
    expect(panel).toMatch(/width:\s*auto/);
    expect(panel).toMatch(/visibility:\s*hidden/);
  });
  it('no fixed min-width wider than a phone', () => {
    for (const m of STUDIO_CSS.matchAll(/(?<!\()min-width:\s*(\d+)px\s*;/g)) expect(Number(m[1])).toBeLessThanOrEqual(390);
  });
  it('at 768 px the desktop layout applies: the drawer rules stop at 640 px and the panel is a slim overlay', () => {
    expect(STUDIO_CSS).toMatch(/@media \(max-width: 640px\)/);
    expect(rulesFor(STUDIO_CSS, '.studio-panel')).toMatch(/width:\s*var\(--panel-w\)/);
  });
  it('HUD is kept clear of the corner buttons and the busy pill moves below it on phones', () => {
    expect(rulesFor(STUDIO_CSS, '.studio-hud')).toMatch(/max-width:\s*calc\(100% - \d+px\)/);
    expect(rulesFor(PHONE, '.studio-hud')).toMatch(/max-width:\s*calc\(100% - 190px\)/);
    expect(rulesFor(PHONE, '.studio-busy')).toMatch(/top:\s*46px/);
    expect(rulesFor(PHONE, '.studio-busy')).toMatch(/transform:\s*none/);
  });
});

describe('focus and motion', () => {
  it('has a visible focus ring and never removes outlines', () => {
    expect(STUDIO_CSS).toMatch(/:focus-visible\s*\{\s*outline:\s*2px solid/);
    expect(STUDIO_CSS).not.toMatch(/outline:\s*(none|0)\b/);
    expect(STUDIO_CSS).toMatch(/\.ctl-seg input:focus-visible \+ span/);
  });
  it('every animation and transition has a prefers-reduced-motion override', () => {
    const reduced = mediaBlock(STUDIO_CSS, '@media (prefers-reduced-motion: reduce)');
    if (/animation:/.test(STUDIO_CSS.replace(/@media \(prefers-reduced-motion[\s\S]*$/, ''))) expect(reduced).toMatch(/animation:\s*none/);
    expect(reduced).toMatch(/transition:\s*none/);
    expect(reduced).toMatch(/\.studio-popup/);
    expect(reduced).toMatch(/\.studio-panel/);
  });
});
