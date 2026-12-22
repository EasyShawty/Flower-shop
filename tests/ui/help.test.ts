import { describe, expect, it } from 'vitest';
import {
  getSafeStorage,
  HELP_STORAGE_KEY,
  HELP_TIPS,
  rememberHelpDismissed,
  shouldShowHelp,
  type StorageLike,
} from '../../src/controls/help';

const memory = (): StorageLike & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
};
const throwing: StorageLike = {
  getItem: () => { throw new Error('SecurityError'); },
  setItem: () => { throw new Error('QuotaExceededError'); },
};

describe('help card', () => {
  it('has five short tips covering the controls', () => {
    expect(HELP_TIPS).toHaveLength(5);
    for (const t of HELP_TIPS) expect(t.length).toBeLessThan(70);
    const all = HELP_TIPS.join(' ').toLowerCase();
    for (const w of ['orbit', 'zoom', 'sweep', 'petal', 'press h']) expect(all).toContain(w);
  });

  it('shows on the first visit, then not again once "Got it" is remembered', () => {
    const st = memory();
    expect(shouldShowHelp(st)).toBe(true);
    expect(rememberHelpDismissed(st)).toBe(true);
    expect(st.data.get(HELP_STORAGE_KEY)).toBe('1');
    expect(shouldShowHelp(st)).toBe(false);
  });

  it('falls back to showing it every visit when storage is missing or throws', () => {
    expect(shouldShowHelp(null)).toBe(true);
    expect(shouldShowHelp(throwing)).toBe(true);
    expect(rememberHelpDismissed(null)).toBe(false);
    expect(rememberHelpDismissed(throwing)).toBe(false);
    expect(() => rememberHelpDismissed(throwing)).not.toThrow();
  });

  it('a different stored value does not count as dismissed', () => {
    const st = memory();
    st.setItem(HELP_STORAGE_KEY, '0');
    expect(shouldShowHelp(st)).toBe(true);
  });

  it('getSafeStorage never throws (no window in Node gives null)', () => {
    expect(() => getSafeStorage()).not.toThrow();
    expect(getSafeStorage()).toBeNull();
  });
});
