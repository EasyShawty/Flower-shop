import { describe, expect, it } from 'vitest';
import { createFakeRenderer } from '../../src/components/dev/mocks';
import { autoQualityLabel } from '../../src/controls/quality';
import { canRestore, runRendererAction } from '../../src/controls/quiet';
import { StudioError } from '../../src/contracts/types';

describe('restore petals with the fake renderer', () => {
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
