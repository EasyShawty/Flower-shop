/**
 * Apply a ParseResult to the studio (ART 4). Pure apart from the callbacks it is given.
 * The request goes through the point budget check; renderStyle (if any) goes to updateStyle,
 * which keeps the current mode and shows the message if the renderer refuses it.
 */
import type { GenerationRequest, ParseResult, RenderStyle } from '../contracts/types';
import { fitDensityToBudget } from './budget';

export interface ApplyIO {
  setRequest: (request: GenerationRequest) => void;
  updateStyle: (patch: Partial<RenderStyle>) => void;
  estimatePointCount: (request: GenerationRequest) => number;
}

/** Returns the warnings to show (interpreter warnings plus budget notes). */
export function applyParseResult(result: ParseResult, io: ApplyIO): string[] {
  const fitted = fitDensityToBudget(result.request, io.estimatePointCount);
  io.setRequest(fitted.request);
  if (result.renderStyle) io.updateStyle(result.renderStyle);
  return [...result.warnings, ...fitted.warnings];
}
