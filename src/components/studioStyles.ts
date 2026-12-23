/**
 * CSS for the studio, injected by StudioApp in a <style> element.
 * The flower fills the screen; the controls float over it as a slim glass panel.
 * Accents follow the current petal colour (--petal, set by ControlsPanel).
 */
export const STUDIO_CSS = `
.studio-root {
  --ink: #fff0f6; --muted: #cdbfd6; --line: rgba(243, 234, 240, 0.12); --soft: rgba(243, 234, 240, 0.06);
  --glass: rgba(46, 34, 58, 0.74); --solid: #2c2239; --leaf: #7ccfa9; --ring: #ffd1de;
  --font: "Quicksand", "Nunito", ui-rounded, system-ui, sans-serif;
  --panel-w: 272px;
  position: relative; width: 100%; height: 100vh; height: 100dvh; overflow: hidden;
  background: #080910; color: var(--ink);
  font: 500 13px/1.5 var(--font);
}
/* The typeface follows the render mode: round dots, soft typewriter, handwriting. */
.studio-root[data-mode="points"] { --font: "Quicksand", "Nunito", ui-rounded, system-ui, sans-serif; }
.studio-root[data-mode="ascii"] { --font: "Sono", ui-monospace, "Cascadia Mono", Consolas, monospace; }
.studio-root[data-mode="words"] { --font: "Gaegu", "Comic Sans MS", "Chalkboard SE", cursive; font-size: 15px; font-weight: 700; }
.studio-root *, .studio-root *::before, .studio-root *::after { box-sizing: border-box; }
.studio-root :focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.studio-viewer { position: absolute; inset: 0; }
.studio-canvas { position: absolute; inset: 0; }

/* ---- over the canvas ---- */
.studio-hud {
  position: absolute; top: 14px; left: 14px; z-index: 2; max-width: calc(100% - 200px);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none;
  padding: 3px 10px; border-radius: 999px; background: rgba(8, 9, 16, 0.55); color: var(--muted);
  font-size: 11px; font-variant-numeric: tabular-nums;
}
.studio-busy {
  position: absolute; top: 14px; left: 50%; transform: translateX(-50%); z-index: 2;
  padding: 4px 14px; border-radius: 999px; background: var(--glass); color: var(--ink);
}
.studio-corner {
  position: absolute; top: 12px; right: calc(var(--panel-w) + 24px); z-index: 3;
  display: flex; align-items: center; gap: 8px;
}
.studio-root.is-panel-collapsed .studio-corner { right: 72px; }
.studio-help-btn { min-width: 34px; border-radius: 50%; font-family: var(--font); font-size: 16px; background: var(--glass); }
.studio-drawer-toggle {
  display: none; min-height: 36px; padding: 0 16px; border-radius: 999px;
  border: 1px solid var(--line); background: var(--glass); color: inherit; font: inherit; cursor: pointer;
}
.studio-share { width: auto; margin: 0; min-height: 36px; background: var(--glass); }
.studio-share-manual {
  position: absolute; top: calc(100% + 8px); right: 0; display: flex; gap: 6px; width: min(300px, 80vw);
}
.studio-share-manual input { flex: 1; min-width: 0; }
.studio-error {
  position: absolute; left: 14px; bottom: 14px; z-index: 5; max-width: min(520px, calc(100% - var(--panel-w) - 52px));
  display: flex; align-items: flex-start; gap: 8px; padding: 8px 12px; border-radius: 12px;
  background: #3a1620; border: 1px solid #8a2f45; color: #ffd7df;
}
.studio-error-text { flex: 1 1 auto; overflow-wrap: anywhere; }
.studio-error-code { font-weight: 600; margin-right: 6px; }
.studio-error button {
  flex: 0 0 auto; min-width: 28px; min-height: 28px; border: 0; border-radius: 8px;
  background: transparent; color: inherit; font-size: 18px; line-height: 1; cursor: pointer;
}
.studio-error button:hover { background: rgba(255, 255, 255, 0.12); }
@keyframes studio-pop-in { from { opacity: 0; } to { opacity: 1; } }
.studio-restore { position: absolute; right: calc(var(--panel-w) + 24px); bottom: 14px; z-index: 3; }
.studio-root.is-panel-collapsed .studio-restore { right: 14px; }
.studio-count {
  position: absolute; left: 14px; bottom: 14px; z-index: 3; display: flex; align-items: center; gap: 10px;
  padding: 5px; border-radius: 999px; background: var(--glass);
}
.studio-count .ctl-btn { min-width: 38px; min-height: 38px; border-radius: 999px; font-size: 1.2rem; }
.studio-notice {
  position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); z-index: 3; max-width: 90%;
  padding: 5px 14px; border-radius: 999px; background: var(--glass); color: var(--muted); text-align: center;
}
.studio-help {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 10;
  width: min(360px, calc(100% - 24px)); max-height: calc(100% - 24px); overflow: auto;
  padding: 20px; border: 1px solid var(--line); border-radius: 18px; background: var(--solid);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55);
}
.studio-help h2 { margin: 0 0 10px; font: 700 20px/1.2 var(--font); }
.studio-help ol { margin: 0 0 16px; padding-left: 20px; }
.studio-help li { margin: 0 0 8px; }

/* ---- the panel ---- */
.studio-panel {
  position: absolute; top: 12px; right: 12px; z-index: 4;
  width: var(--panel-w); max-height: calc(100% - 24px);
  overflow-y: auto; overflow-x: hidden; overflow-wrap: anywhere; overscroll-behavior: contain;
  padding: 14px 16px; border-radius: 28px; border: 1px solid var(--line);
  background: var(--glass); -webkit-backdrop-filter: blur(18px) saturate(1.2); backdrop-filter: blur(18px) saturate(1.2);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.35); scrollbar-width: thin; scrollbar-color: var(--line) transparent;
}
.studio-root .studio-panel:focus-visible { outline-color: transparent; }
.ctl-root {
  --accent: var(--petal, #f08ba6);
  --accent: color-mix(in srgb, var(--petal, #f08ba6) 68%, #ffffff);
}
.ctl-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 14px; }
.studio-panel .ctl-header h2 { margin: 0; font: 700 21px/1.2 var(--font); }
.ctl-section { margin: 18px 0 0; }
.studio-panel h3 { margin: 0 0 8px; font: 700 15px/1.3 var(--font); color: var(--muted); }
.ctl-body > .ctl-section:first-child { margin-top: 0; }
.ctl-body > .ctl-btn { display: block; width: 100%; margin-top: 6px; }
.ctl-field { margin: 0 0 12px; }
.ctl-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ctl-row output, .ctl-estimate strong { font-variant-numeric: tabular-nums; color: var(--muted); }
.ctl-hint { margin-top: 3px; color: var(--muted); font-size: 12px; }
.ctl-warn { margin: 8px 0 0; color: #ffc98a; }
.ctl-estimate { margin-top: 14px; padding: 8px 12px; border-radius: 12px; background: var(--soft); }

/* buttons */
.ctl-btn {
  min-height: 34px; padding: 0 14px; border: 1px solid var(--line); border-radius: 999px;
  background: var(--soft); color: inherit; font: inherit; cursor: pointer;
}
.ctl-btn:hover { border-color: var(--accent, var(--ring)); }
.ctl-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.ctl-iconbtn { min-width: 34px; padding: 0 8px; font-size: 17px; line-height: 1; }
.ctl-quiet { background: transparent; color: var(--muted); }
/* examples: one swipeable row, so the main controls fit without scrolling */
.ctl-strip {
  display: flex; gap: 6px; overflow-x: auto; scroll-snap-type: x proximity;
  margin: 0 -16px; padding: 4px 16px 6px; scroll-padding: 0 16px; scrollbar-width: thin; scrollbar-color: var(--line) transparent;
}
.ctl-strip .ctl-btn { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; white-space: nowrap; scroll-snap-align: start; font-size: 12px; }
.ctl-dot { flex: 0 0 auto; width: 10px; height: 10px; border-radius: 50%; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.3); }

/* segmented choices */
.ctl-group { margin: 0 0 8px; padding: 0; border: 0; min-width: 0; }
.ctl-group legend { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.ctl-seg { display: flex; gap: 2px; padding: 3px; border-radius: 999px; background: var(--soft); }
.ctl-seg label { position: relative; flex: 1 1 0; }
.ctl-seg input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
.ctl-seg span { display: block; padding: 6px 4px; text-align: center; border-radius: 999px; color: var(--muted); cursor: pointer; }
.ctl-seg input:checked + span { background: var(--accent, #f08ba6); color: #17121c; font-weight: 600; }
.ctl-seg input:focus-visible + span { outline: 2px solid var(--ring); outline-offset: 2px; }
.ctl-seg input:disabled + span { opacity: 0.4; cursor: not-allowed; }

/* colour swatches */
.ctl-swatches { display: grid; grid-template-columns: repeat(6, 30px); justify-content: space-between; gap: 10px 4px; margin: 0 0 8px; }
.ctl-swatch {
  width: 30px; height: 30px; padding: 0; border: 0; border-radius: 50%; cursor: pointer;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.25);
  color: #fff; font-size: 13px; line-height: 1; text-shadow: 0 0 3px #000;
  display: inline-flex; align-items: center; justify-content: center;
}
.ctl-swatch.is-selected { box-shadow: 0 0 0 2px #17121c, 0 0 0 4px var(--ink); }
.ctl-mixed[aria-pressed="true"] { border-color: var(--leaf); color: var(--leaf); }

/* sliders */
.ctl-field input[type="range"] {
  display: block; width: 100%; height: 24px; margin: 0; background: transparent;
  -webkit-appearance: none; appearance: none; cursor: pointer;
}
.ctl-field input[type="range"]::-webkit-slider-runnable-track {
  height: 4px; border-radius: 4px;
  background: linear-gradient(to right, var(--accent, #f08ba6) var(--fill, 0%), var(--line) var(--fill, 0%));
}
.ctl-field input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none; width: 14px; height: 14px; margin-top: -5px; border: 0; border-radius: 50%;
  background: var(--ink); box-shadow: 0 1px 6px rgba(0, 0, 0, 0.5);
}
.ctl-field input[type="range"]::-moz-range-track { height: 4px; border-radius: 4px; background: var(--line); }
.ctl-field input[type="range"]::-moz-range-progress { height: 4px; border-radius: 4px; background: var(--accent, #f08ba6); }
.ctl-field input[type="range"]::-moz-range-thumb { width: 14px; height: 14px; border: 0; border-radius: 50%; background: var(--ink); }
.ctl-field input[type="range"]:disabled { opacity: 0.4; cursor: not-allowed; }

/* other inputs */
.ctl-field input[type="color"] { width: 44px; height: 30px; padding: 0; border: 1px solid var(--line); border-radius: 8px; background: transparent; cursor: pointer; }
.ctl-field input[type="text"], .ctl-field select, .ctl-textarea, .ctl-words textarea, .studio-panel textarea {
  display: block; width: 100%; min-width: 0; min-height: 34px; margin-top: 4px; padding: 6px 10px;
  border: 1px solid var(--line); border-radius: 16px; background: rgba(20, 14, 28, 0.55); color: inherit; font: inherit;
}
.ctl-seed { margin-top: 4px; }
.ctl-seed input[type="text"] { flex: 1 1 auto; margin-top: 0; }
.ctl-check { display: flex; align-items: center; gap: 10px; }
.ctl-check input { width: 16px; height: 16px; accent-color: var(--leaf); }
.ctl-drop { padding: 10px; border: 1px dashed var(--line); border-radius: 12px; }
.ctl-drop.is-over { border-color: var(--leaf); }
.ctl-drop input[type="file"] { display: block; width: 100%; margin-top: 6px; color: inherit; font: inherit; }
.ctl-preview { margin: 8px 0 0; }
.ctl-preview img { display: block; max-width: 100%; max-height: 160px; border-radius: 10px; }

/* collapsed sections */
.ctl-folds { margin-top: 20px; }
.ctl-fold { border-top: 1px solid var(--line); }
.ctl-fold summary {
  display: flex; align-items: center; justify-content: space-between; min-height: 36px;
  list-style: none; cursor: pointer; font: 700 15px/1.3 var(--font);
}
.ctl-fold summary::-webkit-details-marker { display: none; }
.ctl-fold summary::after { content: "+"; color: var(--muted); font: 16px/1 system-ui, sans-serif; }
.ctl-fold[open] summary::after { content: "−"; }
.ctl-fold-body { padding: 4px 0 12px; }
.ctl-fold .ctl-section { margin: 0 0 14px; }
.ctl-fold .ctl-section > h3 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.ctl-footer { padding-top: 10px; border-top: 1px solid var(--line); }
.studio-toast {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  margin-top: 8px; padding: 8px 12px; border-radius: 12px; background: var(--solid); border: 1px solid var(--line);
}

/* one door to every detailed option */
.ctl-more { margin-top: 18px; border: 0; }
.ctl-more > summary { justify-content: center; gap: 8px; border: 1px solid var(--line); border-radius: 999px; background: var(--soft); }
.ctl-more > .ctl-fold-body > .ctl-fold:first-child { border-top: 0; }

/* "UI" button shown while everything is hidden */
.studio-show-ui {
  display: none; position: absolute; top: 12px; right: 12px; z-index: 5; min-width: 34px; min-height: 34px; padding: 0 8px;
  border-radius: 999px; border: 1px solid var(--line); background: var(--glass); color: var(--muted); cursor: pointer; opacity: 0.55;
}
.studio-show-ui:hover, .studio-show-ui:focus-visible { opacity: 1; }
.studio-root.is-ui-hidden .studio-show-ui { display: inline-flex; align-items: center; justify-content: center; }
.studio-root.is-ui-hidden .studio-panel,
.studio-root.is-ui-hidden .studio-hud,
.studio-root.is-ui-hidden .studio-busy,
.studio-root.is-ui-hidden .studio-error,
.studio-root.is-ui-hidden .studio-corner,
.studio-root.is-ui-hidden .studio-help,
.studio-root.is-ui-hidden .studio-count,
.studio-root.is-ui-hidden .studio-restore,
.studio-root.is-ui-hidden .studio-notice { display: none !important; }

@media (min-width: 641px) {
  .studio-panel.is-collapsed { width: 48px; padding: 6px; border-radius: 999px; overflow: hidden; }
  .studio-panel.is-collapsed .ctl-body,
  .studio-panel.is-collapsed .ctl-header h2 { display: none; }
  .studio-panel.is-collapsed .ctl-header { justify-content: center; margin: 0; }
}

@media (max-width: 640px) {
  .ctl-collapse { display: none; }
  .studio-root.is-drawer-open .studio-viewer { bottom: 54vh; bottom: 54dvh; }
  .studio-root.is-drawer-open.is-ui-hidden .studio-viewer { bottom: 0; }
  .studio-drawer-toggle { display: inline-flex; align-items: center; }
  .studio-corner, .studio-root.is-panel-collapsed .studio-corner { right: 12px; }
  .studio-restore, .studio-root.is-panel-collapsed .studio-restore { right: 12px; }
  .studio-error { left: 10px; right: 10px; max-width: none; }
  /* the three corner buttons need the whole top row on phones */
  .studio-hud { top: 64px; max-width: calc(100% - 28px); }
  .studio-busy { top: 92px; left: 14px; transform: none; }
  .studio-panel {
    position: fixed; top: auto; left: 0; right: 0; bottom: 0; width: auto; max-height: 54vh; max-height: 54dvh;
    border-radius: 22px 22px 0 0; border-width: 1px 0 0;
    padding-bottom: calc(14px + env(safe-area-inset-bottom, 0px));
    visibility: hidden; transform: translateY(100%);
    transition: transform 0.22s ease, visibility 0s linear 0.22s;
  }
  .studio-panel.is-open { visibility: visible; transform: none; transition: transform 0.22s ease, visibility 0s; }
}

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
  .studio-root .ctl-fold summary,
  .studio-root .ctl-check { min-height: 44px; }
  .studio-root .ctl-iconbtn,
  .studio-root .studio-drawer-toggle,
  .studio-root .studio-show-ui,
  .studio-root .studio-help-btn,
  .studio-root .studio-error button,
  .studio-root .ctl-swatch { min-width: 44px; }
  .studio-root .ctl-swatches { grid-template-columns: repeat(6, 44px); }
  .studio-root .ctl-swatch { width: 44px; height: 44px; }
  .studio-root .studio-help-btn { height: 44px; }
  .studio-root .ctl-seg span { display: flex; align-items: center; justify-content: center; }
  .studio-root .ctl-field input[type="range"] { height: 44px; }
  .studio-root .ctl-check input { width: 24px; height: 24px; }
  .studio-root .ctl-check label { flex: 1 1 auto; display: flex; align-items: center; min-height: 44px; }
  .studio-root textarea, .studio-root input, .studio-root select { font-size: 16px; }
}

@media (prefers-reduced-motion: reduce) {
  .studio-panel, .studio-panel.is-open { transition: none; }
}
`;
