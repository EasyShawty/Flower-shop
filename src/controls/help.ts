/** First-visit help card: tips and the "seen" flag (storage may be missing or throw: then show it every visit). */

export const HELP_STORAGE_KEY = 'flowerStudio.helpDismissed';

export const HELP_TIPS: readonly string[] = [
  'Drag to orbit the flower.',
  'Scroll to zoom.',
  'Sweep the mouse across the flowers to make them sway.',
  'Hover a petal till the hand shows, then press and pull to pluck.',
  'Press H to hide the panel; any key brings it back.',
];

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** window.localStorage, or null if it is not available (even reading the property can throw). */
export function getSafeStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function shouldShowHelp(storage: StorageLike | null): boolean {
  try {
    return !storage || storage.getItem(HELP_STORAGE_KEY) !== '1';
  } catch {
    return true;
  }
}

/** Returns false if it could not be remembered (the card then shows again next visit). */
export function rememberHelpDismissed(storage: StorageLike | null): boolean {
  try {
    if (!storage) return false;
    storage.setItem(HELP_STORAGE_KEY, '1');
    return true;
  } catch {
    return false;
  }
}
