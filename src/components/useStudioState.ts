/**
 * State and lifecycle for StudioApp (ART 4).
 *
 * Owns: the current GenerationRequest, the current RenderStyle, the renderer
 * (created in an effect, disposed in its cleanup, so it is StrictMode-safe),
 * debounced regeneration, the busy flag, the dismissible error message and stats.
 *
 * Uses only what is in `deps`. Never imports src/geometry or src/rendering.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import {
  DEFAULT_RENDER_STYLE,
  StudioError,
  type ErrorCode,
  type GenerationRequest,
  type PointCloud,
  type RenderStats,
  type RenderStyle,
  type StudioDeps,
  type StudioRenderer,
} from '../contracts/types';
import { applyStyleToRenderer } from '../controls/styleApply';
import { limitForMode } from '../controls/words';

/** Wait this long after the last change before regenerating. */
export const REGENERATE_DEBOUNCE_MS = 200;

export type MessageSource = 'generate' | 'renderer' | 'style';

export interface StudioMessage {
  code: ErrorCode;
  text: string;
  source: MessageSource;
}

export interface StudioController {
  /** Current generation settings (what the panels edit). */
  request: GenerationRequest;
  setRequest: Dispatch<SetStateAction<GenerationRequest>>;
  /** Render style as last accepted by the renderer. */
  style: RenderStyle;
  /** Applies a patch to the renderer first; the state only changes if the renderer accepts it. */
  updateStyle: (patch: Partial<RenderStyle>) => void;
  resetCamera: () => void;
  /** Estimated point count of `request` (cheap, updates immediately). */
  estimatedPoints: number;
  /** True while a regeneration is pending or running. */
  busy: boolean;
  error: StudioMessage | null;
  dismissError: () => void;
  /** Show any error (e.g. from Save PNG) in the same message area. */
  reportError: (e: unknown) => void;
  stats: RenderStats | null;
  /** The live renderer, or null before it is created / after it is disposed. */
  renderer: StudioRenderer | null;
  /** Attach to the viewer div. The renderer mounts its canvas inside it. */
  containerRef: RefObject<HTMLDivElement>;
}

function toMessage(e: unknown, source: MessageSource): StudioMessage {
  if (e instanceof StudioError) return { code: e.code, text: e.message, source };
  const text = e instanceof Error ? e.message : String(e);
  return { code: 'INTERNAL', text: `Unexpected error: ${text}`, source };
}

/** Starting state, e.g. read from a share link. The mode is applied after the renderer exists. */
export interface StudioInitial {
  request?: GenerationRequest;
  style?: Partial<RenderStyle>;
}

export function useStudioState(deps: StudioDeps, initial?: StudioInitial): StudioController {
  const { geometry, createRenderer } = deps;
  const initialRef = useRef(initial);

  const [request, setRequest] = useState<GenerationRequest>(
    () =>
      initial?.request ?? {
        type: 'flower',
        flower: geometry.defaultFlowerParams('rose'),
      },
  );
  const [style, setStyle] = useState<RenderStyle>({ ...DEFAULT_RENDER_STYLE, ...initial?.style, mode: 'points' });
  const [renderer, setRenderer] = useState<StudioRenderer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<StudioMessage | null>(null);
  const [stats, setStats] = useState<RenderStats | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const styleRef = useRef(style);
  styleRef.current = style;
  const generatedFor = useRef<StudioRenderer | null>(null);
  const framedTop = useRef<number | null>(null);

  // Renderer lifecycle: create in an effect, dispose in the cleanup.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let r: StudioRenderer | null = null;
    let unsubscribe: (() => void) | null = null;
    try {
      r = createRenderer(container, { initialStyle: styleRef.current });
      unsubscribe = r.onStats(setStats);
      const wantMode = initialRef.current?.style?.mode;
      if (wantMode && wantMode !== 'points') {
        const res = applyStyleToRenderer(r, { mode: wantMode });
        if (!res.ok) setError(toMessage(res.error, 'style')); // refused: the mode stays as it is
      }
      setRenderer(r);
      setStyle({ ...r.getStyle(), loadStyle: styleRef.current.loadStyle });
    } catch (e) {
      unsubscribe?.();
      r?.dispose();
      r = null;
      setError(toMessage(e, 'renderer'));
    }
    return () => {
      unsubscribe?.();
      r?.dispose();
      setRenderer(null);
      setStats(null);
    };
  }, [createRenderer]);

  // Words mode draws fewer flowers. Same object as `request` when nothing is cut.
  const shown = useMemo(() => limitForMode(request, style.mode), [request, style.mode]);

  // Debounced regeneration. The first cloud for a new renderer is not delayed.
  useEffect(() => {
    if (!renderer) return;
    const delay = generatedFor.current === renderer ? REGENERATE_DEBOUNCE_MS : 0;
    generatedFor.current = renderer;
    let cancelled = false;
    let paintTimer: number | undefined;
    const debounceTimer = window.setTimeout(() => {
      setBusy(true);
      // Let the busy state paint before the synchronous generate() call.
      paintTimer = window.setTimeout(() => {
        const job: Promise<PointCloud> = geometry.generateAsync
          ? geometry.generateAsync(shown)
          : new Promise<PointCloud>((resolve, reject) => {
              try {
                resolve(geometry.generate(shown));
              } catch (e) {
                reject(e);
              }
            });
        job
          .then((cloud) => {
            if (cancelled) return;
            renderer.setPointCloud(cloud);
            // Reframe the camera when the model height changes a lot (e.g. rose -> bouquet).
            let top = 0;
            const pos = cloud.positions;
            for (let i = 2; i < pos.length; i += 3) if (pos[i] > top) top = pos[i];
            const prevTop = framedTop.current;
            if (prevTop === null || Math.abs(top - prevTop) / Math.max(prevTop, 1e-6) > 0.2) {
              framedTop.current = top;
              if (prevTop !== null) renderer.resetCamera();
            }
            setError((prev) => (prev?.source === 'generate' ? null : prev));
          })
          .catch((e) => {
            if (!cancelled) setError(toMessage(e, 'generate'));
          })
          .finally(() => {
            if (!cancelled) setBusy(false);
          });
      }, 0);
    }, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(debounceTimer);
      window.clearTimeout(paintTimer);
    };
  }, [renderer, shown, geometry]);

  const estimatedPoints = useMemo(() => {
    try {
      return geometry.estimatePointCount(shown);
    } catch {
      return 0;
    }
  }, [geometry, shown]);

  const updateStyle = useCallback(
    (patch: Partial<RenderStyle>) => {
      if (!renderer) {
        setStyle((prev) => ({ ...prev, ...patch }));
        return;
      }
      const res = applyStyleToRenderer(renderer, patch);
      if (res.ok) {
        // The renderer may not keep loadStyle yet, so the UI holds on to it.
        setStyle((prev) => ({ ...res.style, loadStyle: patch.loadStyle ?? prev.loadStyle }));
        setError((prev) => (prev?.source === 'style' ? null : prev));
      } else {
        setError(toMessage(res.error, 'style'));
      }
    },
    [renderer],
  );

  const resetCamera = useCallback(() => {
    try {
      renderer?.resetCamera();
    } catch (e) {
      setError(toMessage(e, 'renderer'));
    }
  }, [renderer]);

  const dismissError = useCallback(() => setError(null), []);
  const reportError = useCallback((e: unknown) => setError(toMessage(e, 'renderer')), []);

  return {
    request,
    setRequest,
    style,
    updateStyle,
    resetCamera,
    estimatedPoints,
    busy,
    error,
    dismissError,
    reportError,
    stats,
    renderer,
    containerRef,
  };
}
