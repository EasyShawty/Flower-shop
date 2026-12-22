/** Pluck popup state: subscribes to renderer.onPetalHover and drives the timing logic in popup.ts. */
import { useCallback, useEffect, useState } from 'react';
import type { StudioRenderer } from '../contracts/types';
import { NOTICE_MS } from '../controls/constants';
import {
  INITIAL_POPUP,
  popupDelay,
  popupReduce,
  type PopupEvent,
  type PopupState,
} from '../controls/popup';
import { runRendererAction } from '../controls/quiet';

export function usePetalPopup(renderer: StudioRenderer | null, reportError: (e: unknown) => void) {
  const [state, setState] = useState<PopupState>(INITIAL_POPUP);
  const [notice, setNotice] = useState<string | null>(null);

  const send = useCallback(
    (e: PopupEvent) => setState((s) => popupReduce(s, e, performance.now())),
    [],
  );

  useEffect(() => {
    if (!renderer) {
      setState(INITIAL_POPUP);
      return;
    }
    const unsubscribe = renderer.onPetalHover((hover) => send({ type: 'hover', hover }));
    return () => {
      unsubscribe();
      setState(INITIAL_POPUP);
    };
  }, [renderer, send]);

  // Hide timer (a few ms of slack so a slightly early timeout still hides it).
  useEffect(() => {
    const delay = popupDelay(state, performance.now());
    if (delay === null) return;
    const id = window.setTimeout(() => send({ type: 'tick' }), delay + 10);
    return () => window.clearTimeout(id);
  }, [state, send]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(id);
  }, [notice]);

  const pluck = useCallback(() => {
    const hover = state.shown;
    if (!renderer || !hover) return;
    const out = runRendererAction(
      () => renderer.pluckPart(hover.groupId),
      'Plucking petals is not available in this renderer yet.',
    );
    send({ type: 'dismiss' });
    if (!out.ok) {
      if (out.quiet) setNotice(out.message);
      else reportError(out.error);
    }
  }, [renderer, state.shown, send, reportError]);

  const restore = useCallback(() => {
    if (!renderer) return;
    const out = runRendererAction(() => renderer.restorePlucked(), 'Restoring petals is not available yet.');
    if (!out.ok) {
      if (out.quiet) setNotice(out.message);
      else reportError(out.error);
    }
  }, [renderer, reportError]);

  return {
    shown: state.shown,
    notice,
    pluck,
    restore,
    dismiss: useCallback(() => send({ type: 'dismiss' }), [send]),
    enter: useCallback(() => send({ type: 'enter' }), [send]),
    leave: useCallback(() => send({ type: 'leave' }), [send]),
  };
}
