/** Plain CSS for the studio shell, injected by StudioApp in a <style> element. */
export const STUDIO_CSS = `
.studio-root {
  display: flex;
  width: 100%;
  height: 100vh;
  height: 100dvh;
  background: #080910;
  color: #e6e8f0;
  font: 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  overflow: hidden;
}
.studio-root *, .studio-root *::before, .studio-root *::after { box-sizing: border-box; }
.studio-root :focus-visible { outline: 2px solid #7aa2ff; outline-offset: 2px; }

.studio-viewer { position: relative; flex: 1 1 auto; min-width: 0; min-height: 0; }
.studio-canvas { position: absolute; inset: 0; }

.studio-hud {
  position: absolute; top: 10px; left: 10px; z-index: 2;
  padding: 4px 8px; border-radius: 6px;
  background: rgba(8, 9, 16, 0.7); color: #aab0c4;
  font-variant-numeric: tabular-nums; pointer-events: none;
}
.studio-busy {
  position: absolute; top: 10px; left: 50%; transform: translateX(-50%); z-index: 2;
  padding: 4px 12px; border-radius: 999px;
  background: rgba(122, 162, 255, 0.2); color: #cfdcff;
}
.studio-error {
  position: absolute; left: 10px; right: 10px; bottom: 10px; z-index: 2;
  display: flex; align-items: flex-start; gap: 8px;
  max-width: 560px; padding: 8px 10px; border-radius: 8px;
  background: #3a1620; border: 1px solid #8a2f45; color: #ffd7df;
}
.studio-error-text { flex: 1 1 auto; }
.studio-error-code { font-weight: 600; margin-right: 6px; }
.studio-error button {
  flex: 0 0 auto; min-width: 28px; min-height: 28px;
  border: 0; border-radius: 6px; background: transparent; color: inherit;
  font-size: 18px; line-height: 1; cursor: pointer;
}
.studio-error button:hover { background: rgba(255, 255, 255, 0.12); }

.studio-panel {
  flex: 0 0 290px; width: 290px; overflow-y: auto;
  padding: 14px; background: #11131c; border-left: 1px solid #23263a;
}
.studio-panel h2 { margin: 0 0 8px; font-size: 14px; font-weight: 600; }
.studio-placeholder { margin: 0; color: #8d93a8; }

.studio-corner { position: absolute; top: 10px; right: 10px; z-index: 3; display: flex; align-items: center; gap: 8px; }
.studio-help-btn { min-width: 32px; padding: 0 8px; border-radius: 50%; font-weight: 600; }
.studio-drawer-toggle {
  display: none; min-height: 36px; padding: 0 14px; border-radius: 8px;
  border: 1px solid #2c3050; background: #171a28; color: inherit; cursor: pointer;
}

.studio-panel h3 { margin: 0 0 8px; font-size: 12px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: #aab0c4; }
.ctl-section { margin: 16px 0 0; padding-top: 12px; border-top: 1px solid #23263a; }
.ctl-field { margin: 0 0 10px; }
.ctl-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ctl-row output, .ctl-estimate strong { font-variant-numeric: tabular-nums; color: #aab0c4; }
.ctl-field input[type="range"] { display: block; width: 100%; margin: 4px 0 0; accent-color: #7aa2ff; }
.ctl-field input[type="color"] { width: 44px; height: 28px; padding: 0; border: 1px solid #2c3050; border-radius: 6px; background: transparent; cursor: pointer; }
.ctl-field input[type="text"] {
  flex: 1 1 auto; min-width: 0; min-height: 32px; padding: 0 8px;
  border: 1px solid #2c3050; border-radius: 6px; background: #0b0c14; color: inherit; font: inherit;
}
.ctl-field input:disabled + .ctl-hint, .ctl-field input:disabled { opacity: 0.55; }
.ctl-check { display: flex; align-items: center; gap: 8px; }
.ctl-check input { width: 16px; height: 16px; accent-color: #7aa2ff; }
.ctl-hint { margin-top: 2px; color: #8d93a8; font-size: 12px; }
.ctl-seed { margin-top: 4px; }
.ctl-btn {
  min-height: 32px; padding: 0 12px; border: 1px solid #2c3050; border-radius: 6px;
  background: #171a28; color: inherit; font: inherit; cursor: pointer;
}
.ctl-btn:hover { background: #1f2336; }
.ctl-group { margin: 0 0 10px; padding: 0; border: 0; min-width: 0; }
.ctl-group legend { padding: 0; margin-bottom: 4px; color: #aab0c4; }
.ctl-seg { display: flex; gap: 4px; }
.ctl-seg label { position: relative; flex: 1 1 0; }
.ctl-seg input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
.ctl-seg span {
  display: block; padding: 6px 4px; text-align: center; border: 1px solid #2c3050;
  border-radius: 6px; background: #171a28; cursor: pointer;
}
.ctl-seg input:checked + span { background: #2a3a6e; border-color: #7aa2ff; color: #fff; }
.ctl-seg input:focus-visible + span { outline: 2px solid #7aa2ff; outline-offset: 2px; }
.ctl-estimate { margin-top: 14px; padding: 8px 10px; border-radius: 8px; background: #171a28; }
.ctl-warn { margin: 6px 0 0; color: #ffc98a; }

@media (max-width: 640px) {
  .studio-drawer-toggle { display: inline-flex; align-items: center; }
  .studio-panel {
    position: fixed; left: 0; right: 0; bottom: 0; z-index: 4;
    width: auto; flex: none; max-height: 65vh; max-height: 65dvh;
    border-left: 0; border-top: 1px solid #23263a;
    border-radius: 14px 14px 0 0;
    visibility: hidden; transform: translateY(100%);
    transition: transform 0.2s ease, visibility 0s linear 0.2s;
  }
  .studio-panel.is-open {
    visibility: visible; transform: none;
    transition: transform 0.2s ease, visibility 0s;
  }
}
.ctl-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.ctl-header h2 { margin: 0; }
.ctl-header-actions { display: flex; align-items: center; gap: 6px; }
.ctl-iconbtn { min-width: 32px; padding: 0 8px; font-size: 16px; line-height: 1; }
.ctl-swatches { display: flex; flex-wrap: wrap; gap: 8px; margin: 4px 0 8px; }
.ctl-swatch {
  width: 26px; height: 26px; padding: 0; border-radius: 50%; cursor: pointer;
  border: 2px solid transparent; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.3);
  color: #fff; font-size: 13px; line-height: 1; text-shadow: 0 0 3px #000;
  display: inline-flex; align-items: center; justify-content: center;
}
.ctl-swatch.is-selected { border-color: #fff; box-shadow: 0 0 0 2px #7aa2ff; }
.ctl-mixed[aria-pressed="true"] { background: #2a3a6e; border-color: #7aa2ff; }
.ctl-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.ctl-field select {
  display: block; width: 100%; min-height: 32px; margin-top: 4px; padding: 0 8px;
  border: 1px solid #2c3050; border-radius: 6px; background: #0b0c14; color: inherit; font: inherit;
}
.studio-toast {
  position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); z-index: 20;
  display: flex; align-items: center; gap: 10px; padding: 8px 12px;
  border: 1px solid #2c3050; border-radius: 10px; background: #171a28; color: #e6e8f0;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.4);
}
.studio-show-ui {
  display: none; position: absolute; top: 10px; right: 10px; z-index: 5;
  min-width: 32px; min-height: 32px; padding: 0 8px; border-radius: 8px;
  border: 1px solid #2c3050; background: rgba(23, 26, 40, 0.6); color: #aab0c4;
  cursor: pointer; opacity: 0.55;
}
.studio-show-ui:hover, .studio-show-ui:focus-visible { opacity: 1; }
.studio-root.is-ui-hidden .studio-show-ui { display: inline-flex; align-items: center; justify-content: center; }
.studio-root.is-ui-hidden .studio-panel,
.studio-root.is-ui-hidden .studio-hud,
.studio-root.is-ui-hidden .studio-busy,
.studio-root.is-ui-hidden .studio-error,
.studio-root.is-ui-hidden .studio-corner,
.studio-root.is-ui-hidden .studio-help { display: none !important; }

.studio-popup {
  position: absolute; z-index: 6; padding: 4px; border-radius: 10px;
  background: rgba(23, 26, 40, 0.92); border: 1px solid #7aa2ff; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
  animation: studio-pop-in 0.12s ease-out;
}
@keyframes studio-pop-in { from { opacity: 0; } to { opacity: 1; } }
.studio-restore { position: absolute; right: 10px; bottom: 10px; z-index: 3; }
.studio-notice {
  position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); z-index: 3;
  max-width: 90%; padding: 5px 12px; border-radius: 999px;
  background: rgba(23, 26, 40, 0.85); color: #aab0c4; text-align: center;
}
.ctl-drop { padding: 8px; border: 1px dashed #2c3050; border-radius: 8px; }
.ctl-drop.is-over { border-color: #7aa2ff; background: rgba(122, 162, 255, 0.08); }
.ctl-drop input[type="file"] { display: block; width: 100%; margin-top: 6px; color: inherit; font: inherit; }
.ctl-preview { margin: 8px 0 0; }
.ctl-preview img { display: block; max-width: 100%; max-height: 160px; border-radius: 6px; }
.ctl-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.studio-root.is-ui-hidden .studio-restore,
.studio-root.is-ui-hidden .studio-popup,
.studio-root.is-ui-hidden .studio-notice { display: none !important; }
.studio-help {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 10;
  width: min(360px, calc(100% - 24px)); max-height: calc(100% - 24px); overflow: auto;
  padding: 16px; border: 1px solid #2c3050; border-radius: 12px; background: #171a28;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);
}
.studio-help h2 { margin: 0 0 8px; font-size: 15px; }
.studio-help ol { margin: 0 0 12px; padding-left: 20px; }
.studio-help li { margin: 0 0 6px; }
.ctl-textarea {
  display: block; width: 100%; min-height: 60px; margin-top: 4px; padding: 8px;
  border: 1px solid #2c3050; border-radius: 6px; background: #0b0c14; color: inherit; font: inherit; resize: vertical;
}
.ctl-seg input:disabled + span { opacity: 0.45; cursor: not-allowed; }
.studio-panel { overflow-x: hidden; overflow-wrap: anywhere; overscroll-behavior: contain; }
.studio-hud { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: calc(100% - 200px); }
.studio-toast { max-width: calc(100vw - 24px); flex-wrap: wrap; }

/* Touch targets: at least 44 px on phones and on any touch screen. */
@media (pointer: coarse), (max-width: 640px) {
  .studio-root .ctl-btn,
  .studio-root .ctl-iconbtn,
  .studio-root .studio-drawer-toggle,
  .studio-root .studio-show-ui,
  .studio-root .studio-error button,
  .studio-root .ctl-swatch,
  .studio-root .ctl-field select,
  .studio-root .ctl-field input[type="text"],
  .studio-root .ctl-field input[type="color"],
  .studio-root .ctl-seg span,
  .studio-root .ctl-check { min-height: 44px; }
  .studio-root .ctl-iconbtn,
  .studio-root .studio-drawer-toggle,
  .studio-root .studio-show-ui,
  .studio-root .studio-help-btn,
  .studio-root .studio-error button,
  .studio-root .ctl-swatch { min-width: 44px; }
  .studio-root .ctl-swatch { width: 44px; height: 44px; }
  .studio-root .studio-help-btn { height: 44px; }
  .studio-root .ctl-seg span { display: flex; align-items: center; justify-content: center; }
  .studio-root .ctl-field input[type="range"] { height: 44px; }
  .studio-root .ctl-check input { width: 24px; height: 24px; }
  .studio-root .ctl-check label { flex: 1 1 auto; display: flex; align-items: center; min-height: 44px; }
  .studio-root textarea, .studio-root input, .studio-root select { font-size: 16px; }
}

@media (prefers-reduced-motion: reduce) { .studio-popup { animation: none; } }

@media (min-width: 641px) {
  .studio-panel.is-collapsed { flex-basis: 48px; width: 48px; padding: 8px 6px; overflow: hidden; }
  .studio-panel.is-collapsed .ctl-body,
  .studio-panel.is-collapsed .ctl-header h2,
  .studio-panel.is-collapsed .ctl-hide-collapsed { display: none; }
  .studio-panel.is-collapsed .ctl-header { justify-content: center; }
}
@media (max-width: 640px) {
  .ctl-collapse { display: none; }
  .studio-hud { font-size: 11px; max-width: calc(100% - 190px); }
  .studio-busy { top: 46px; left: 10px; transform: none; }
  .studio-panel { padding-bottom: calc(14px + env(safe-area-inset-bottom, 0px)); }
}

@media (prefers-reduced-motion: reduce) {
  .studio-panel, .studio-panel.is-open { transition: none; }
}
`;
