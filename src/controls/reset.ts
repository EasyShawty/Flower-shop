/** "Reset to defaults" with undo. The camera is never touched. */
import {
  DEFAULT_RENDER_STYLE,
  type GenerationRequest,
  type GeometryEngine,
  type RenderStyle,
} from '../contracts/types';

export interface StudioSnapshot {
  request: GenerationRequest;
  style: RenderStyle;
}

type Defaults = Pick<GeometryEngine, 'defaultFlowerParams' | 'defaultBouquetParams'>;

/**
 * Engine defaults for the current kind of request (single flower keeps its kind; a bouquet gets the
 * engine's default bouquet) and DEFAULT_RENDER_STYLE. `undo` is the state before the reset.
 */
export function makeResetPlan(
  current: StudioSnapshot,
  g: Defaults,
): { next: StudioSnapshot; undo: StudioSnapshot } {
  const request: GenerationRequest =
    current.request.type === 'flower'
      ? { type: 'flower', flower: g.defaultFlowerParams(current.request.flower.kind) }
      : { type: 'bouquet', bouquet: g.defaultBouquetParams() };
  return {
    next: { request, style: { ...DEFAULT_RENDER_STYLE, loadStyle: 'parts' } },
    undo: { request: current.request, style: { ...current.style } },
  };
}
