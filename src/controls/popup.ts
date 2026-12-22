/**
 * Timing logic for the pluck popup (pure; the caller passes the clock).
 * The popup shows on a PetalHover, stays 1.5 s after the hover ends (null), and stays as long
 * as the pointer is over it, so the pointer can travel onto the button.
 */
import type { PetalHover, RenderStats } from '../contracts/types';

export const POPUP_LINGER_MS = 1500;

export interface PopupState {
  shown: PetalHover | null;
  /** Time (ms, caller's clock) when the popup should hide, or null. */
  hideAt: number | null;
  overPopup: boolean;
}

export const INITIAL_POPUP: PopupState = { shown: null, hideAt: null, overPopup: false };

export type PopupEvent =
  | { type: 'hover'; hover: PetalHover | null }
  | { type: 'enter' }
  | { type: 'leave' }
  | { type: 'tick' }
  | { type: 'dismiss' };

export function popupReduce(s: PopupState, e: PopupEvent, now: number): PopupState {
  switch (e.type) {
    case 'hover':
      if (e.hover) return { shown: e.hover, hideAt: null, overPopup: s.overPopup };
      if (!s.shown || s.overPopup) return s;
      return { ...s, hideAt: s.hideAt ?? now + POPUP_LINGER_MS };
    case 'enter':
      return { ...s, overPopup: true, hideAt: null };
    case 'leave':
      return { ...s, overPopup: false, hideAt: s.shown ? now + POPUP_LINGER_MS : null };
    case 'tick':
      return s.shown && s.hideAt !== null && !s.overPopup && now >= s.hideAt ? INITIAL_POPUP : s;
    case 'dismiss':
      return INITIAL_POPUP;
  }
}

/** Milliseconds until the next "tick" is needed, or null if no timer is needed. */
export function popupDelay(s: PopupState, now: number): number | null {
  return s.shown && s.hideAt !== null && !s.overPopup ? Math.max(0, s.hideAt - now) : null;
}

/** Keep the popup inside the container (container coordinates, popup size approximate). */
export function popupPosition(
  hover: Pick<PetalHover, 'x' | 'y'>,
  box: { width: number; height: number },
  popup = { width: 120, height: 44 },
  offset = 14,
): { left: number; top: number } {
  const left = Math.max(4, Math.min(hover.x + offset, box.width - popup.width - 4));
  const top = Math.max(4, Math.min(hover.y + offset, box.height - popup.height - 4));
  return { left, top };
}

/** The "Restore petals" button shows only while petals are plucked. */
export const canRestore = (stats: Pick<RenderStats, 'plucked'> | null | undefined): boolean =>
  (stats?.plucked ?? 0) > 0;
