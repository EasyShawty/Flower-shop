import { describe, expect, it } from 'vitest';
import { createFakeRenderer } from '../../src/components/dev/mocks';
import { autoQualityLabel } from '../../src/controls/quality';
import {
  canRestore,
  INITIAL_POPUP,
  POPUP_LINGER_MS,
  popupDelay,
  popupPosition,
  popupReduce,
  type PopupEvent,
  type PopupState,
} from '../../src/controls/popup';
import { runRendererAction } from '../../src/controls/quiet';
import { StudioError, type PetalHover } from '../../src/contracts/types';

const hover = (groupId = 7, x = 100, y = 80): PetalHover => ({ groupId, flowerId: 0, x, y });
const run = (events: Array<[PopupEvent, number]>, start: PopupState = INITIAL_POPUP) =>
  events.reduce((s, [e, t]) => popupReduce(s, e, t), start);

describe('popup timing (injected clock)', () => {
  it('shows on hover and stays 1.5 s after the hover ends', () => {
    let s = run([[{ type: 'hover', hover: hover() }, 0]]);
    expect(s.shown?.groupId).toBe(7);
    s = popupReduce(s, { type: 'hover', hover: null }, 1000);
    expect(s.shown).not.toBeNull();
    expect(popupDelay(s, 1000)).toBe(POPUP_LINGER_MS);
    expect(popupReduce(s, { type: 'tick' }, 1000 + POPUP_LINGER_MS - 1).shown).not.toBeNull();
    expect(popupReduce(s, { type: 'tick' }, 1000 + POPUP_LINGER_MS).shown).toBeNull();
  });

  it('a new hover during the linger cancels the hide and replaces the petal', () => {
    let s = run([[{ type: 'hover', hover: hover(1) }, 0], [{ type: 'hover', hover: null }, 100]]);
    s = popupReduce(s, { type: 'hover', hover: hover(2) }, 900);
    expect(s.shown?.groupId).toBe(2);
    expect(popupDelay(s, 900)).toBeNull();
    expect(popupReduce(s, { type: 'tick' }, 5000).shown?.groupId).toBe(2);
  });

  it('stays while the pointer is over the popup, then hides 1.5 s after it leaves', () => {
    let s = run([[{ type: 'hover', hover: hover() }, 0], [{ type: 'hover', hover: null }, 100], [{ type: 'enter' }, 600]]);
    expect(popupDelay(s, 600)).toBeNull();
    expect(popupReduce(s, { type: 'tick' }, 9999).shown).not.toBeNull();
    s = popupReduce(s, { type: 'leave' }, 10_000);
    expect(popupReduce(s, { type: 'tick' }, 11_499).shown).not.toBeNull();
    expect(popupReduce(s, { type: 'tick' }, 11_500).shown).toBeNull();
  });

  it('null with nothing shown, or while over the popup, changes nothing; dismiss clears', () => {
    expect(popupReduce(INITIAL_POPUP, { type: 'hover', hover: null }, 5)).toBe(INITIAL_POPUP);
    const over = run([[{ type: 'hover', hover: hover() }, 0], [{ type: 'enter' }, 1]]);
    expect(popupReduce(over, { type: 'hover', hover: null }, 2)).toBe(over);
    expect(popupReduce(over, { type: 'dismiss' }, 3)).toEqual(INITIAL_POPUP);
  });

  it('popup position follows the pointer and stays inside the container', () => {
    expect(popupPosition({ x: 100, y: 80 }, { width: 800, height: 600 })).toEqual({ left: 114, top: 94 });
    const edge = popupPosition({ x: 790, y: 595 }, { width: 800, height: 600 });
    expect(edge.left + 120).toBeLessThanOrEqual(800);
    expect(edge.top + 44).toBeLessThanOrEqual(600);
    expect(popupPosition({ x: -50, y: -50 }, { width: 800, height: 600 }).left).toBeGreaterThanOrEqual(0);
  });
});

describe('hover -> pluck -> restore with the fake renderer', () => {
  it('a hover event reaches the subscriber and clicking calls pluckPart(groupId)', () => {
    const r = createFakeRenderer({ implemented: true });
    let state = INITIAL_POPUP;
    const unsub = r.onPetalHover((h) => { state = popupReduce(state, { type: 'hover', hover: h }, 0); });
    r.emitHover(hover(12));
    expect(state.shown?.groupId).toBe(12);
    const out = runRendererAction(() => r.pluckPart(state.shown!.groupId), 'not yet');
    expect(out).toEqual({ ok: true });
    expect(r.log).toContain('pluckPart:12');
    expect(r.pluckedGroups.has(12)).toBe(true);
    unsub();
    r.emitHover(hover(99));
    expect(state.shown?.groupId).toBe(12); // unsubscribed: no further events
  });

  it('restore button visibility follows stats.plucked', () => {
    const r = createFakeRenderer();
    const seen: Array<boolean> = [];
    r.onStats((s) => seen.push(canRestore(s)));
    r.emitStats();
    r.pluckPart(3);
    r.emitStats();
    r.restorePlucked();
    r.emitStats();
    expect(seen).toEqual([false, true, false]);
    expect(r.log).toContain('restorePlucked');
    expect(canRestore(null)).toBe(false);
    expect(canRestore({})).toBe(false);
    expect(canRestore({ plucked: 0 })).toBe(false);
    expect(canRestore({ plucked: 2 })).toBe(true);
  });

  it('with the current stubs (NOT_IMPLEMENTED) the failure is a quiet message, not a crash', () => {
    const r = createFakeRenderer({ implemented: false });
    const pluck = runRendererAction(() => r.pluckPart(1), 'Plucking is not available yet.');
    expect(pluck).toEqual({ ok: false, quiet: true, message: 'Plucking is not available yet.' });
    const replay = runRendererAction(() => r.playAssembly(), 'Replay is not available yet.');
    expect(replay).toMatchObject({ ok: false, quiet: true });
  });

  it('other errors are not hidden', () => {
    const boom = new StudioError('INVALID_PARAM', 'bad group');
    const out = runRendererAction(() => { throw boom; }, 'x');
    expect(out).toEqual({ ok: false, quiet: false, error: boom });
    expect(runRendererAction(() => { throw new Error('plain'); }, 'x')).toMatchObject({ ok: false, quiet: false });
  });

  it('replay calls playAssembly when implemented', () => {
    const r = createFakeRenderer();
    expect(runRendererAction(() => r.playAssembly(), 'x')).toEqual({ ok: true });
    expect(r.log).toEqual(['playAssembly']);
  });
});

describe('quality label', () => {
  it('shows the level in use next to Auto', () => {
    expect(autoQualityLabel('auto', { quality: 'high' })).toBe('Auto (using High)');
    expect(autoQualityLabel('auto', {})).toBe('Auto');
    expect(autoQualityLabel('auto', null)).toBe('Auto');
    expect(autoQualityLabel('low', { quality: 'high' })).toBe('Auto');
  });
});
