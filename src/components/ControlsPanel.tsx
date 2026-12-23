/**
 * Controls panel (ART 4). Shown first: examples, flower type, colour, render mode.
 * Everything else is behind "More options"; reset (with undo) sits at the bottom.
 * Everything goes through the StudioController (setRequest / updateStyle / resetCamera / reportError).
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type {
  BouquetParams,
  FlowerParams,
  GenerationRequest,
  GeometryEngine,
  PromptInterpreter,
} from '../contracts/types';
import { LIMITS } from '../contracts/types';
import { REQUEST_TYPE_OPTIONS, SEED_MAX, UNDO_TOAST_MS } from '../controls/constants';
import { editTemplate, withCount } from '../controls/mix';
import { maxFlowers } from '../controls/flowerCount';
import { BouquetPanel, MixPanel, WrapPanel } from '../controls/BouquetPanel';
import { ExamplesGallery } from '../controls/ExamplesGallery';
import { ExportPanel } from '../controls/ExportPanel';
import {
  FlowerColourControls,
  FlowerShapeControls,
  FlowerTypeControl,
} from '../controls/FlowerPanel';
import { LILY_VARIETIES } from '../controls/presets';
import { PresetSwatches } from '../controls/PresetSwatches';
import { lilySupported } from '../controls/lily';
import { PointEstimate } from '../controls/PointEstimate';
import { PromptBar } from '../controls/PromptBar';
import { RenderModeControl, RenderPanel } from '../controls/RenderPanel';
import { ShareLink } from '../controls/SharePanel';
import { ButtonField, Fold, RadioGroup, Section } from '../controls/fields';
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
        : { type: 'bouquet', bouquet: editTemplate(prev.bouquet, fn(prev.bouquet.template)) },
    );

  const editBouquet = (patch: Partial<BouquetParams>) =>
    setRequest((prev) =>
      prev.type === 'bouquet'
        ? {
            type: 'bouquet',
            bouquet: { ...(patch.count === undefined ? { ...prev.bouquet, ...patch } : withCount(prev.bouquet, patch.count)) },
          }
        : prev,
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

  const overBudget = studio.estimatedPoints > LIMITS.defaultTargetPoints;

  return (
    // --petal tints the panel's accents with the current flower colour.
    <div className="ctl-root" style={{ '--petal': flower.colorPrimary } as CSSProperties}>
      <div className="ctl-header">
        <h2>🌸 Flower studio</h2>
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

      <div className="ctl-body">
        <ExamplesGallery geometry={geometry} onApply={applyRequest} onApplyStyle={studio.updateStyle} />
        <ButtonField label="Surprise me ✨" onClick={randomize} />

        <Section title="Pick a flower">
          <FlowerTypeControl
            flower={flower}
            lilyEnabled={lilyEnabled}
            onKind={(kind) =>
              editFlower((f) =>
                f.kind === kind ? f : { ...geometry.defaultFlowerParams(kind), seed: f.seed, pointDensity: f.pointDensity },
              )
            }
          />
          <RadioGroup<RequestType>
            legend="Arrangement"
            value={request.type}
            options={REQUEST_TYPE_OPTIONS}
            onChange={switchType}
          />
        </Section>

        {request.type === 'bouquet' && (
          <MixPanel
            bouquet={request.bouquet}
            max={maxFlowers(studio.style.mode)}
            onChange={(bouquet) => setRequest({ type: 'bouquet', bouquet })}
          />
        )}

        {flower.kind === 'lily' && (
          <Section title="Lily variety">
            <div role="group" aria-label="Lily varieties" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {LILY_VARIETIES.map(({ label, ...colours }) => (
                <button
                  key={label}
                  type="button"
                  className="ctl-btn"
                  aria-pressed={flower.colorPrimary === colours.colorPrimary && flower.colorSecondary === colours.colorSecondary}
                  onClick={() => editFlower((f) => ({ ...f, ...colours }))}
                >
                  {label}
                </button>
              ))}
            </div>
          </Section>
        )}

        <Section title="Pick a colour">
          <PresetSwatches
            flower={flower}
            onPick={(p: ColourPreset) => editFlower((f) => applyPreset(f, p))}
            mixed={
              request.type === 'bouquet'
                ? {
                    pressed: isMixed(request.bouquet),
                    onToggle: () => editBouquet(setMixed(request.bouquet, !isMixed(request.bouquet))),
                  }
                : undefined
            }
          />
        </Section>

        <Section title="Drawn with">
          <RenderModeControl style={studio.style} updateStyle={studio.updateStyle} />
        </Section>

        {request.type === 'bouquet' && request.bouquet.count > 4 && studio.style.mode !== 'words' && (
          <WrapPanel bouquet={request.bouquet} onChange={editBouquet} />
        )}

        {overBudget && <PointEstimate count={studio.estimatedPoints} />}

        <div className="ctl-folds ctl-more-wrap">
          <details className="ctl-fold ctl-more">
            <summary>More options</summary>
            <div className="ctl-fold-body">
                    <Fold title="Describe it in words">
              <PromptBar
                interpreter={interpreter}
                estimatePointCount={(r: GenerationRequest) => geometry.estimatePointCount(r)}
                onApply={applyRequest}
                onApplyStyle={studio.updateStyle}
              />
            </Fold>
            <Fold title="Shape">
              <FlowerShapeControls
                flower={flower}
                seed={seed}
                edit={editFlower}
                onSeed={setSeed}
                onRandomiseSeed={() => setSeed(Math.floor(Math.random() * (SEED_MAX + 1)))}
              />
              <PointEstimate count={studio.estimatedPoints} />
            </Fold>
            {request.type === 'bouquet' && (
              <Fold title="Bouquet">
                <BouquetPanel bouquet={request.bouquet} onChange={editBouquet} />
              </Fold>
            )}
            <Fold title="Custom colours">
              <FlowerColourControls flower={flower} edit={editFlower} />
            </Fold>
            <Fold title="Look and motion">
              <RenderPanel
                style={studio.style}
                updateStyle={studio.updateStyle}
                resetCamera={studio.resetCamera}
                stats={studio.stats}
                renderer={studio.renderer}
                reportError={studio.reportError}
              />
            </Fold>
            <Fold title="Save and share">
              <ExportPanel renderer={studio.renderer} reportError={studio.reportError} />
              <ShareLink request={studio.request} style={studio.style} />
            </Fold>
            </div>
          </details>
        </div>

        <div className="ctl-footer">
          <button ref={resetRef} type="button" className="ctl-btn ctl-quiet" onClick={reset}>
            Reset to defaults
          </button>
          {undo && (
            <div className="studio-toast" role="status">
              <span>Settings reset to defaults.</span>
              <button type="button" className="ctl-btn" onClick={doUndo}>
                Undo
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
