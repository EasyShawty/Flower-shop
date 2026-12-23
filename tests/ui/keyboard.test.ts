import { describe, expect, it } from 'vitest';
import { escAction, radioKeyTarget } from '../../src/controls/keys';
import { COLOUR_PRESETS } from '../../src/controls/presets';

describe('Esc closes the top layer first', () => {
  it('help card, then drawer', () => {
    expect(escAction({ helpOpen: true, drawerOpen: true })).toBe('help');
    expect(escAction({ helpOpen: false, drawerOpen: true })).toBe('drawer');
    expect(escAction({ helpOpen: false, drawerOpen: false })).toBe('none');
  });
});

describe('swatch radio group arrow keys', () => {
  const n = COLOUR_PRESETS.length;
  it('right/down go next, left/up go previous, both wrap', () => {
    expect(n).toBe(11);
    expect(radioKeyTarget('ArrowRight', 0, n)).toBe(1);
    expect(radioKeyTarget('ArrowDown', 4, n)).toBe(5);
    expect(radioKeyTarget('ArrowLeft', 5, n)).toBe(4);
    expect(radioKeyTarget('ArrowUp', 1, n)).toBe(0);
    expect(radioKeyTarget('ArrowRight', n - 1, n)).toBe(0);
    expect(radioKeyTarget('ArrowLeft', 0, n)).toBe(n - 1);
  });
  it('Home and End jump to the ends; other keys are ignored', () => {
    expect(radioKeyTarget('Home', 6, n)).toBe(0);
    expect(radioKeyTarget('End', 2, n)).toBe(n - 1);
    for (const k of ['a', 'Tab', 'Enter', ' ', 'Escape', 'PageDown']) expect(radioKeyTarget(k, 3, n)).toBeNull();
    expect(radioKeyTarget('ArrowRight', 0, 0)).toBeNull();
  });
  it('walking right through the whole group visits every swatch once', () => {
    const seen = new Set<number>();
    let i = 0;
    for (let k = 0; k < n; k++) { seen.add(i); i = radioKeyTarget('ArrowRight', i, n)!; }
    expect(seen.size).toBe(n);
    expect(i).toBe(0);
  });
});
