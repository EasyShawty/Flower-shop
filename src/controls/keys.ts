/** Keyboard rule for hiding the whole UI: H hides; any key brings it back. Pure, so it can be tested. */

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  target: { tagName?: string; type?: string; isContentEditable?: boolean } | null;
}

const TEXT_INPUT_TYPES = new Set(['', 'text', 'search', 'number', 'email', 'url', 'tel', 'password']);

export function isTypingTarget(t: KeyLike['target']): boolean {
  if (!t) return false;
  const tag = (t.tagName ?? '').toUpperCase();
  if (t.isContentEditable || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return tag === 'INPUT' && TEXT_INPUT_TYPES.has((t.type ?? '').toLowerCase());
}

export function uiKeyAction(hidden: boolean, e: KeyLike): 'hide' | 'show' | 'none' {
  if (hidden) return 'show';
  if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target)) {
    return 'hide';
  }
  return 'none';
}

/** Which layer Esc closes first: the help card, then the pluck popup, then the drawer. */
export function escAction(s: {
  helpOpen: boolean;
  popupShown: boolean;
  drawerOpen: boolean;
}): 'help' | 'popup' | 'drawer' | 'none' {
  if (s.helpOpen) return 'help';
  if (s.popupShown) return 'popup';
  if (s.drawerOpen) return 'drawer';
  return 'none';
}

/** Radio-group arrow keys: returns the index to move to (wrapping), or null for other keys. */
export function radioKeyTarget(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (index + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (index - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}
