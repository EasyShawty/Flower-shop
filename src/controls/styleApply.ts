/**
 * Apply a style patch to the renderer. The state only changes if the renderer accepts the patch;
 * a refusal (e.g. NOT_IMPLEMENTED for ascii) is returned, not thrown, so the current mode is kept.
 */
import type { RenderStyle, StudioRenderer } from '../contracts/types';

export type StyleApplyResult =
  | { ok: true; style: RenderStyle }
  | { ok: false; error: unknown };

export function applyStyleToRenderer(
  renderer: Pick<StudioRenderer, 'setStyle' | 'getStyle'>,
  patch: Partial<RenderStyle>,
): StyleApplyResult {
  try {
    renderer.setStyle(patch);
    return { ok: true, style: { ...renderer.getStyle() } };
  } catch (error) {
    return { ok: false, error };
  }
}
