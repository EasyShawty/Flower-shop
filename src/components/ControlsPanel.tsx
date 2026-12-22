/**
 * Controls panel (ART 4): header (reset, collapse), prompt, examples, subject switch, randomize,
 * bouquet, flower (with colour presets), estimate, render and export.
 * Everything goes through the StudioController (setRequest / updateStyle / resetCamera / reportError).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  BouquetParams,
  FlowerParams,
  GenerationRequest,
  GeometryEngine,
  PromptInterpreter,
} from '../contracts/types';
import { REQUEST_TYPE_OPTIONS, SEED_MAX, UNDO_TOAST_MS } from '../controls/constants';
import { BouquetPanel } from '../controls/BouquetPanel';
import { ExamplesGallery } from '../controls/ExamplesGallery';
import { ExportPanel } from '../controls/ExportPanel';
import { FlowerPanel } from '../controls/FlowerPanel';
import { lilySupported } from '../controls/lily';
import { PointEstimate } from '../controls/PointEstimate';
import { PromptBar } from '../controls/PromptBar';
import { RenderPanel } from '../controls/RenderPanel';
import { ShareLink } from '../controls/ShareLink';
import { UploadCard } from '../controls/UploadCard';
import { ButtonField, RadioGroup } from '../controls/fields';
import { applyPreset, isMixed, setMixed, type ColourPreset } from '../controls/presets';
import { createRng, randomizeRequest } from '../controls/randomize';
import { makeResetPlan, type StudioSnapshot } from '../controls/reset';
import type { StudioController } from './useStudioState';

type RequestType = 'flower' | 'bouquet';

export function ControlsPanel(props: {
  studio: StudioController;
  geometry: Pick<
    GeometryEngine,
    'defaultFlowerParams' | 'defaultBouquetParams' | 'estimatePointCount' | 'validate'
  >;
  interpreter: PromptInterpreter;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}) {
  const { studio, geometry, interpreter, collapsed = false, onToggleCollapse } = props;
  const { request, setRequest } = studio;

  const lilyEnabled = useMemo(() => lilySupported(geometry), [geometry]);

  const flower = request.type === 'flower' ? request.flower : request.bouquet.template;
  const seed = request.type === 'flower' ? request.flower.seed : request.bouquet.seed;

  const editFlower = (fn: (f: FlowerParams) => FlowerParams) =>
    setRequest((prev) =>
      prev.type === 'flower'
        ? { type: 'flower', flower: fn(prev.flower) }
        : { type: 'bouquet', bouquet: { ...prev.bouquet, template: fn(prev.bouquet.template) } },
    );

  const editBouquet = (patch: Partial<BouquetParams>) =>
    setRequest((prev) =>
      prev.type === 'bouquet' ? { type: 'bouquet', bouquet: { ...prev.bouquet, ...patch } } : prev,
    );

  // In bouquet mode the seed is written to both the bouquet and its template flower.
  const setSeed = (next: number) =>
    setRequest((prev) =>
      prev.type === 'flower'
        ? { type: 'flower', flower: { ...prev.flower, seed: next } }
        : {
            type: 'bouquet',
            bouquet: { ...prev.bouquet, seed: next, template: { ...prev.bouquet.template, seed: next } },
          },
    );

  const switchType = (type: RequestType) =>
    setRequest((prev) => {
      if (type === prev.type) return prev;
      if (prev.type === 'flower') {
        return {
          type: 'bouquet',
          bouquet: (() => {
            const d = geometry.defaultBouquetParams();
            return { ...d, seed: prev.flower.seed, template: { ...prev.flower, pointDensity: d.template.pointDensity } };
          })(),
        };
      }
      return { type: 'flower', flower: prev.bouquet.template };
    });

  const randomize = () => {
    const rngSeed = Math.floor(Math.random() * 2 ** 32); // the only Math.random: seeds the logic's rng
    setRequest((prev) => randomizeRequest(prev, createRng(rngSeed)));
  };

  // Reset to defaults, with a 5 s undo toast.
  const [undo, setUndo] = useState<StudioSnapshot | null>(null);
  const resetRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!undo) return;
    const id = window.setTimeout(() => setUndo(null), UNDO_TOAST_MS);
    return () => window.clearTimeout(id);
  }, [undo]);

  const reset = () => {
    const plan = makeResetPlan({ request, style: studio.style }, geometry);
    setRequest(plan.next.request);
    studio.updateStyle(plan.next.style);
    setUndo(plan.undo);
  };
  const doUndo = () => {
    if (!undo) return;
    setRequest(undo.request);
    studio.updateStyle(undo.style);
    setUndo(null);
    resetRef.current?.focus();
  };

  const applyRequest = (r: GenerationRequest) => setRequest(r);

  return (
    <div className="ctl-root">
      <div className="ctl-header">
        <h2>Controls</h2>
        <div className="ctl-header-actions">
          <button ref={resetRef} type="button" className="ctl-btn ctl-hide-collapsed" onClick={reset}>
            Reset to defaults
          </button>
          {onToggleCollapse && (
            <button
              type="button"
              className="ctl-btn ctl-iconbtn ctl-collapse"
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'Expand controls' : 'Collapse controls'}
              title={collapsed ? 'Expand controls' : 'Collapse controls'}
              onClick={onToggleCollapse}
            >
              <span aria-hidden="true">{collapsed ? '‹' : '›'}</span>
            </button>
          )}
        </div>
      </div>

      {undo && (
        <div className="studio-toast" role="status">
          <span>Settings reset to defaults.</span>
          <button type="button" className="ctl-btn" onClick={doUndo}>
            Undo
          </button>
        </div>
      )}

      <div className="ctl-body">
        <PromptBar
          interpreter={interpreter}
          estimatePointCount={(r: GenerationRequest) => geometry.estimatePointCount(r)}
          onApply={applyRequest}
          onApplyStyle={studio.updateStyle}
        />
        <ExamplesGallery geometry={geometry} onApply={applyRequest} onApplyStyle={studio.updateStyle} />

        <div style={{ marginTop: 16 }}>
          <RadioGroup<RequestType>
            legend="Generate"
            value={request.type}
            options={REQUEST_TYPE_OPTIONS}
            onChange={switchType}
          />
          <ButtonField label="Randomize" onClick={randomize} />
        </div>

        {request.type === 'bouquet' && <BouquetPanel bouquet={request.bouquet} onChange={editBouquet} />}
        <FlowerPanel
          flower={flower}
          seed={seed}
          edit={editFlower}
          lilyEnabled={lilyEnabled}
          onKind={(kind) =>
            editFlower((f) =>
              f.kind === kind ? f : { ...geometry.defaultFlowerParams(kind), seed: f.seed, pointDensity: f.pointDensity },
            )
          }
          onSeed={setSeed}
          onRandomiseSeed={() => setSeed(Math.floor(Math.random() * (SEED_MAX + 1)))}
          onPreset={(p: ColourPreset) => editFlower((f) => applyPreset(f, p))}
          mixed={
            request.type === 'bouquet'
              ? {
                  pressed: isMixed(request.bouquet),
                  onToggle: () => editBouquet(setMixed(request.bouquet, !isMixed(request.bouquet))),
                }
              : undefined
          }
        />
        <PointEstimate count={studio.estimatedPoints} />
        <RenderPanel
          style={studio.style}
          updateStyle={studio.updateStyle}
          resetCamera={studio.resetCamera}
          stats={studio.stats}
          renderer={studio.renderer}
          reportError={studio.reportError}
        />
        <ExportPanel renderer={studio.renderer} reportError={studio.reportError} />
        <ShareLink request={studio.request} style={studio.style} />
        <UploadCard />
      </div>
    </div>
  );
}
