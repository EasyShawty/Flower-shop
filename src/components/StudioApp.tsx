/**
 * StudioApp shell (ART 4).
 * Viewer on the left (renderer mounts into the container div), controls panel on
 * the right (290 px); at <= 640 px the panel becomes a bottom drawer.
 * DOM order follows the visual order, so Tab goes corner buttons, messages, then the panel.
 * Uses only what is in `deps`.
 */
import { useEffect, useRef, useState } from 'react';
import { HelpCard } from '../controls/HelpCard';
import { getSafeStorage, rememberHelpDismissed, shouldShowHelp } from '../controls/help';
import { escAction, uiKeyAction } from '../controls/keys';
import { NOTICE_MS } from '../controls/constants';
import { canRestore, runRendererAction } from '../controls/quiet';
import { parseShareHash } from '../controls/shareLink';
import type { StudioDeps } from '../contracts/types';
import { ControlsPanel } from './ControlsPanel';
import { STUDIO_CSS } from './studioStyles';
import { flowerCount, maxFlowers, withFlowerCount } from '../controls/flowerCount';
import { useStudioState, type StudioInitial } from './useStudioState';

export function StudioApp(props: { deps: StudioDeps }) {
  // A share link (#s=...) in the address decides the first flower and render settings.
  const [initial] = useState<StudioInitial | undefined>(() => {
    if (typeof window === 'undefined') return undefined;
    const g = props.deps.geometry;
    const shared = parseShareHash(window.location.hash, {
      flower: (kind) => g.defaultFlowerParams(kind),
      bouquet: () => g.defaultBouquetParams(),
    });
    return shared ? { request: shared.request, style: shared.style } : undefined;
  });
  const studio = useStudioState(props.deps, initial);
  const [notice, setNotice] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [uiHidden, setUiHidden] = useState(false);
  // First visit: show the help card. If storage fails it simply shows every visit.
  const [helpOpen, setHelpOpen] = useState(() => shouldShowHelp(getSafeStorage()));
  const { stats, busy, error } = studio;

  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const helpButtonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const drawerTouched = useRef(false);

  const closeHelp = () => {
    rememberHelpDismissed(getSafeStorage());
    setHelpOpen(false);
    helpButtonRef.current?.focus();
  };

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(id);
  }, [notice]);

  // Plucking itself (press and pull) is the renderer's job; the UI only offers to put petals back.
  const restorePetals = () => {
    const r = studio.renderer;
    if (!r) return;
    const out = runRendererAction(() => r.restorePlucked(), 'Restoring petals is not available yet.');
    if (out.ok) return;
    if (out.quiet) setNotice(out.message);
    else studio.reportError(out.error);
  };

  // Drawer focus: opening moves focus into the panel, closing returns it to the toggle.
  useEffect(() => {
    if (!drawerTouched.current) return;
    if (drawerOpen) panelRef.current?.focus();
    else toggleRef.current?.focus();
  }, [drawerOpen]);

  // H hides all UI (any key brings it back). Esc closes the help card, then the drawer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!uiHidden && e.key === 'Escape') {
        const act = escAction({ helpOpen, drawerOpen });
        if (act === 'help') closeHelp();
        else if (act === 'drawer') {
          drawerTouched.current = true;
          setDrawerOpen(false);
        }
        return;
      }
      const action = uiKeyAction(uiHidden, {
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        target: e.target as HTMLElement | null,
      });
      if (action === 'hide') {
        e.preventDefault();
        setUiHidden(true);
      } else if (action === 'show') {
        setUiHidden(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // closeHelp only uses refs and stable setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uiHidden, helpOpen, drawerOpen]);

  return (
    <div
      data-mode={studio.style.mode}
      className={`studio-root${uiHidden ? ' is-ui-hidden' : ''}${collapsed ? ' is-panel-collapsed' : ''}${
        drawerOpen ? ' is-drawer-open' : ''
      }`}
    >
      <style>{STUDIO_CSS}</style>

      <main className="studio-viewer">
        {/* No React children here: the renderer appends its own canvas. */}
        <div
          ref={studio.containerRef}
          className="studio-canvas"
          role="region"
          aria-label="Flower viewer"
        />

        <div className="studio-hud">
          {stats
            ? `${Math.round(stats.fps)} fps · ${
                stats.pointsDrawn !== undefined
                  ? `${stats.pointsDrawn.toLocaleString()} of ${stats.pointCount.toLocaleString()}`
                  : stats.pointCount.toLocaleString()
              } points`
            : '– fps · – points'}
        </div>

        {busy && (
          <div className="studio-busy" role="status">
            Generating…
          </div>
        )}

        <div className="studio-corner">
          <button
            ref={helpButtonRef}
            type="button"
            className="ctl-btn studio-help-btn"
            aria-label="Show help"
            aria-haspopup="dialog"
            aria-expanded={helpOpen}
            title="Help"
            onClick={() => setHelpOpen(true)}
          >
            <span aria-hidden="true">?</span>
          </button>
          <button
            ref={toggleRef}
            type="button"
            className="studio-drawer-toggle"
            aria-expanded={drawerOpen}
            aria-controls="studio-panel"
            onClick={() => {
              drawerTouched.current = true;
              setDrawerOpen((open) => !open);
            }}
          >
            {drawerOpen ? 'Hide controls' : 'Controls'}
          </button>
        </div>

        {error && (
          <div className="studio-error" role="alert">
            <span className="studio-error-text">
              <span className="studio-error-code">{error.code}</span>
              {error.text}
            </span>
            <button type="button" aria-label="Dismiss message" onClick={studio.dismissError}>
              <span aria-hidden="true">×</span>
            </button>
          </div>
        )}

        <div className="studio-count" role="group" aria-label="Number of flowers">
          <button
            type="button"
            className="ctl-btn"
            aria-label="Remove a flower"
            disabled={flowerCount(studio.request) <= 1}
            onClick={() =>
              studio.setRequest((r) =>
                withFlowerCount(r, Math.min(flowerCount(r), maxFlowers(r, studio.style.mode)) - 1, props.deps.geometry),
              )
            }
          >
            −
          </button>
          <span aria-live="polite">
            🌸 {Math.min(flowerCount(studio.request), maxFlowers(studio.request, studio.style.mode))}
          </span>
          <button
            type="button"
            className="ctl-btn"
            aria-label="Add a flower"
            disabled={flowerCount(studio.request) >= maxFlowers(studio.request, studio.style.mode)}
            onClick={() => studio.setRequest((r) => withFlowerCount(r, flowerCount(r) + 1, props.deps.geometry))}
          >
            +
          </button>
        </div>

        {canRestore(stats) && (
          <button type="button" className="ctl-btn studio-restore" onClick={restorePetals}>
            Restore petals
          </button>
        )}

        {notice && (
          <div className="studio-notice" role="status">
            {notice}
          </div>
        )}

        {helpOpen && <HelpCard onClose={closeHelp} />}

        <button
          type="button"
          className="studio-show-ui"
          aria-label="Show interface (or press any key)"
          title="Show interface (or press any key)"
          onClick={() => setUiHidden(false)}
        >
          <span aria-hidden="true">UI</span>
        </button>
      </main>

      <aside
        id="studio-panel"
        ref={panelRef}
        tabIndex={-1}
        className={`studio-panel${drawerOpen ? ' is-open' : ''}${collapsed ? ' is-collapsed' : ''}`}
        aria-label="Controls"
      >
        <ControlsPanel
          studio={studio}
          geometry={props.deps.geometry}
          interpreter={props.deps.interpreter}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((c) => !c)}
        />
      </aside>
    </div>
  );
}
