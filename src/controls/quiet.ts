/**
 * Renderer actions that may not exist yet (playAssembly, pluckPart): NOT_IMPLEMENTED becomes a
 * quiet message; any other error is passed on to the normal message area.
 */
import { StudioError } from '../contracts/types';

export type ActionOutcome =
  | { ok: true }
  | { ok: false; quiet: true; message: string }
  | { ok: false; quiet: false; error: unknown };

export function runRendererAction(action: () => void, unavailableMessage: string): ActionOutcome {
  try {
    action();
    return { ok: true };
  } catch (error) {
    if (error instanceof StudioError && error.code === 'NOT_IMPLEMENTED') {
      return { ok: false, quiet: true, message: unavailableMessage };
    }
    return { ok: false, quiet: false, error };
  }
}

/** The "Restore petals" button shows only while petals are plucked. */
export const canRestore = (stats: { plucked?: number; ribbonOff?: boolean } | null | undefined): boolean =>
  (stats?.plucked ?? 0) > 0 || stats?.ribbonOff === true;
