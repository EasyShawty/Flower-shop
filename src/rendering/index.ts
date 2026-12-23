/**
 * ART 3 — Rendering. M1: points mode.
 * Exports `createRenderer` (contract) plus `getDebugHandles` (test/dev helper, not part of the contract).
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  DEFAULT_RENDER_STYLE,
  LIMITS,
  StudioError,
  PLUCK_DWELL_MS,
  type CreateRenderer,
  type PetalHover,
  type ExportImageOptions,
  type PointCloud,
  type RenderStats,
  type RenderStyle,
  type RendererOptions,
  type StudioRenderer,
} from '../contracts/types';
import {
  MAX_FLOWERS, PLUCK_SLOT, buildRankHistogram, computeFlowerBounds, computeKeepTargets, computeRanks, drawnPoints,
  effectiveSpriteSize, flowerSlot, smoothKeep, type FlowerBounds, type FlowerView,
} from './lod';
import {
  QUALITY_PARAMS, initialQualityState, nextQuality, nextResolutionScale, quantizeScale,
  type QualityLevel, type QualityState, type ResState,
} from './quality';
import { computeAmbientOcclusion, subsampleCloud } from './occlusion';
import { assemblyDelays, type AssemblyParams } from './assembly';
import { layoutWords, wordFlow, type WordInstances } from '../utils/wordLayout';
import { WORDS, atlasCell, atlasLayout, instancesByGroup } from './words';
import {
  HoverTracker, PluckManager, applyPose, buildGroupIndex, groupIndices, petalPose, petalStats, pickPetal, PULL, makeHinge, pullAngle, springAngle, hingePose, blendFromHinge, type Hinge, restPose, settleRest,
  type GroupIndex, type PetalStats, type RestPose,
} from './pluck';
import {
  BRUSH, BrushField, SwayField, softBend, PointerTracker, brushStrength, computeFlowerPhysics, nextAutoRotate,
  type AutoRotateState, type FlowerPhysics,
} from './physics';
import { DEFAULT_BOUNDS, DEFAULT_VIEW_DIRECTION, computeBounds, fitView, frameDistance, type Bounds } from './framing';
import { POINTS_FRAGMENT, POINTS_VERTEX, WORDS_FRAGMENT, WORDS_VERTEX } from './shaders';
import { AsciiRasterizer, CELL_ASPECT, fillThinGaps, flagDepthEdges, headGaps, keyToCss, quantKey, resolveCells, toGlyphs } from './ascii';
import { assertModeSupported, clampStyle, hexToRgb01 } from './style';

export interface RendererDebugHandles {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  /** Dev/test only: brush a flower's head once (dir x, y in screen space, y up; strength 1 = fast swipe). */
  poke: (flower: number, dx: number, dy: number, strength?: number) => void;
  /** Dev/test only: whether any brush touch is still moving points. */
  physicsState: () => { awake: boolean; stamps: number };
  /** Dev/test only: number of word instances currently built. */
  wordCount: () => number;
  /** Dev/test only: assembly progress 0..1 (1 = finished or inactive) and the extra pluck draw's point count. */
  assemblyProgress: () => number;
  /** Dev/test only: the groupId of the petal nearest the screen point (CSS px) within radiusPx, or null. */
  pickPetalAt: (x: number, y: number, radiusPx?: number) => number | null;
}
const debugHandles = new WeakMap<StudioRenderer, RendererDebugHandles>();
/** Dev/test only: lets dev/rendering.ts read `gl.info.memory` and the camera. */
export function getDebugHandles(r: StudioRenderer): RendererDebugHandles | undefined {
  return debugHandles.get(r);
}

const FOV_DEG = 45;
const FOV_RAD = THREE.MathUtils.degToRad(FOV_DEG);
const MAX_EXPORT_PX = 8192;
/** ASCII mode projects at most this many points per frame (a hashed stride over larger clouds). */
const ASCII_MAX_POINTS = 150_000;
const FALLBACK_W = 300;
const FALLBACK_H = 150;
/** World-space direction toward the key light (upper front-right of the default view). */
const KEY_DIR = new THREE.Vector3(0.35, -0.55, 0.75).normalize();

/** Cute little hand: open while hovering a petal, pinching one while pulling. Falls back to grab / grabbing. */
const handCursor = (art: string, fallback: string): string =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">${art}</svg>`,
  )}") 7 9, ${fallback}`;
const PAW_OPEN = handCursor(
  '<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M19 15 Q18 7 11 4.5" stroke="#4a2b45" stroke-width="7.6"/><path d="M16 23 Q7 23 5 15" stroke="#4a2b45" stroke-width="7.6"/><circle cx="20" cy="20" r="8.4" fill="#fff7fb" stroke="#4a2b45" stroke-width="1.6"/><path d="M19 15 Q18 7 11 4.5" stroke="#fff7fb" stroke-width="4.6"/><path d="M16 23 Q7 23 5 15" stroke="#fff7fb" stroke-width="4.6"/></g><rect x="19" y="24.5" width="12" height="6" rx="3" transform="rotate(-42 25 27.5)" fill="#ff9fc0" stroke="#4a2b45" stroke-width="1.5"/><circle cx="17.5" cy="20.5" r="1.6" fill="#ffc2d8"/>',
  'grab',
);
const PAW_PINCH = handCursor(
  '<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M18 16 Q15 7 8.5 9" stroke="#4a2b45" stroke-width="7.6"/><path d="M16 22 Q8 20 7.5 12" stroke="#4a2b45" stroke-width="7.6"/><circle cx="20" cy="20" r="8.4" fill="#fff7fb" stroke="#4a2b45" stroke-width="1.6"/><path d="M18 16 Q15 7 8.5 9" stroke="#fff7fb" stroke-width="4.6"/><path d="M16 22 Q8 20 7.5 12" stroke="#fff7fb" stroke-width="4.6"/></g><rect x="19" y="24.5" width="12" height="6" rx="3" transform="rotate(-42 25 27.5)" fill="#ff9fc0" stroke="#4a2b45" stroke-width="1.5"/><circle cx="17.5" cy="20.5" r="1.6" fill="#ffc2d8"/><path d="M7.5 10 C1 10 0 4 2 1.5 C6 0.5 10 3 9.5 8 Z" fill="#ff6fa0" stroke="#4a2b45" stroke-width="1.4" stroke-linejoin="round"/>',
  'grabbing',
);

export const createRenderer: CreateRenderer = (container: HTMLElement, options: RendererOptions = {}): StudioRenderer => {
  assertModeSupported(options.initialStyle); // before any DOM/GL work: throws NOT_IMPLEMENTED for 'words'
  let style: RenderStyle = clampStyle(options.initialStyle, DEFAULT_RENDER_STYLE);

  // ---- WebGL context ------------------------------------------------------
  let gl: THREE.WebGLRenderer;
  try {
    gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (err) {
    throw new StudioError('WEBGL_UNAVAILABLE', 'WebGL could not be initialised in this browser.', err);
  }
  const canvas = gl.domElement;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  gl.setClearColor(style.background, 1);
  container.appendChild(canvas);

  const onContextLost = (e: Event) => e.preventDefault(); // lets three.js restore the context
  canvas.addEventListener('webglcontextlost', onContextLost);

  // ---- Scene, camera, controls (Z up) -------------------------------------
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV_DEG, FALLBACK_W / FALLBACK_H, 0.05, 200);
  camera.up.set(0, 0, 1); // must be set BEFORE OrbitControls is created
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;

  const SLOTS = MAX_FLOWERS + 1; // the last slot belongs to plucked petals: no bend, full detail
  const brush = new BrushField();
  const sway = new SwayField();
  let lastSway = 0;
  const clock0 = performance.now();
  const seconds = (ms: number) => (ms - clock0) / 1000;
  const uKeepArr = new Float32Array(SLOTS).fill(1);
  const uSizeArr = new Float32Array(SLOTS).fill(style.pointSize);
  const material = new THREE.ShaderMaterial({
    vertexShader: POINTS_VERTEX,
    fragmentShader: POINTS_FRAGMENT,
    uniforms: {
      uPivot: { value: Array.from({ length: SLOTS }, () => new THREE.Vector4()) },
      uTilt: { value: sway.tilt },
      uRibbonMove: { value: new THREE.Vector3() }, uRibbonGone: { value: 0 }, uUnwrap: { value: 0 },
      uTouch: { value: brush.touch },
      uTouchDir: { value: brush.dir },
      uTouchCount: { value: 0 },
      uTime: { value: 0 },
      uViewport: { value: new THREE.Vector2(1, 1) },
      uDots: { value: 0 },
      uSize: { value: uSizeArr },
      uKeep: { value: uKeepArr },
      uAsm: { value: 1 },
      uAsmAll: { value: 1 },
      uAsmRadius: { value: 1 },
      uHiGroup: { value: -1 },
      uScale: { value: 1 },
      uLighting: { value: style.lighting },
      uDepthFade: { value: style.depthFade },
      uNear: { value: 0 },
      uFar: { value: 10 },
      uBg: { value: new THREE.Vector3() },
      uKeyDir: { value: KEY_DIR.clone() },
    },
    depthTest: true,
    depthWrite: true,
    transparent: false,
  });

  let points: THREE.Points | null = null;
  let bounds: Bounds = { ...DEFAULT_BOUNDS };
  let framed = false;
  let disposed = false;
  let zeroSize = false;

  // ASCII mode state (overlay is created lazily on first use)
  let overlay: HTMLCanvasElement | null = null;
  let overlayCtx: CanvasRenderingContext2D | null = null;
  let containerPositionChanged = false;
  let containerPositionBefore = '';
  let cloudData: { count: number; positions: Float32Array; normals: Float32Array; colors: Float32Array; flowers?: Float32Array; parts?: Uint8Array; groups?: Float32Array; delays?: Float32Array } | null = null;

  // Pluck, hover and assembly (v1.5)
  const hiddenGroups = new Uint8Array(65536); // 1 = plucked (not in the main draw)
  const asmGroupFlags = new Uint8Array(65536); // 1 = restored petal currently assembling on its own
  let groupIdx: GroupIndex | null = null;
  const pluckMgr = new PluckManager(null);
  let src: { positions: Float32Array; normals: Float32Array; tangents: Float32Array; colors: Float32Array; uv: Float32Array; ao: Float32Array; groupIds: Float32Array; flowers: Float32Array } | null = null;
  let stateArr: Uint8Array | null = null;
  let stateAttr: THREE.BufferAttribute | null = null;
  let stemMinZ = new Float32Array(MAX_FLOWERS);
  interface PluckedRender {
  hinge?: { hinge: Hinge; angle: number; held: boolean; spring?: number }; groupId: number; idx: Uint32Array; stats: PetalStats; rest: RestPose; at: number; t0: number; done: boolean }
  let pluckedR: PluckedRender[] = [];
  let pluckBuf: { count: number; positions: Float32Array; normals: Float32Array; tangents: Float32Array; colors: Float32Array; flowers: Float32Array; parts: Uint8Array; groups: Float32Array } | null = null;
  let pluckObj: THREE.Points | null = null;
  let pluckAnimating = false;
  let hoverGroup = -1;
  const hoverListeners = new Set<(h: PetalHover | null) => void>();
  const hover = new HoverTracker();
  const asm = { active: false, startMs: 0, durationMs: 3000, all: true, params: { radius: 1 } as AssemblyParams };

  // Mouse physics + auto-rotate pause (v1.4)
  // Words mode (v1.6)
  let cloudRef: PointCloud | null = null;
  let cloudSerial = 0;
  let delaysArr: Float32Array | null = null;
  let wordsMat: THREE.ShaderMaterial | null = null;
  let wordsObj: THREE.Mesh | null = null;
  let atlasTex: THREE.CanvasTexture | null = null;
  let atlasKey = '';
  let wordsKey = '';
  let wordData: { inst: WordInstances; byGroup: Map<number, number[]>; pos: Float32Array; tan: Float32Array; nor: Float32Array; state: Float32Array; flow: Float32Array; flowBase: Float32Array } | null = null;
  let physicsInfo: FlowerPhysics[] | null = null;
  const tracker = new PointerTracker();
  let pointerDown = false;
  let autoRot: AutoRotateState = { factor: 1, sinceUpMs: 1e9 };
  const rasterizer = new AsciiRasterizer();
  const tmpMV = new THREE.Matrix4();
  const keyView = new THREE.Vector3();
  let glyphRamp = '';
  let glyphs: string[] = [];

  // Level of detail / quality / resolution drop (v1.3)
  const isSmallScreen = (): boolean => {
    if (typeof window === 'undefined') return false;
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const s = typeof screen !== 'undefined' ? Math.min(screen.width, screen.height) : 1000;
    return coarse || s < 700;
  };
  let qualityState: QualityState = initialQualityState(isSmallScreen());
  let resState: ResState = { scale: 1, sinceMoveMs: 1e9 };
  let renderScale = 1;
  let lodData: { bounds: FlowerBounds[]; hist: Uint32Array; spacing: number; keep: Float32Array } | null = null;
  let pointsDrawn = 0;
  const tmpV3 = new THREE.Vector3();
  const activeLevel = (): QualityLevel => (style.quality === 'auto' ? qualityState.level : style.quality);

  // ---- Size handling -------------------------------------------------------
  let viewW = FALLBACK_W;
  let viewH = FALLBACK_H;
  let pixelRatio = 0;
  const tmpV2 = new THREE.Vector2();

  const currentPixelRatio = () =>
    Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2, QUALITY_PARAMS[activeLevel()].dprCap);

  function applySize(w: number, h: number): void {
    const pr = currentPixelRatio();
    if (pr !== pixelRatio) {
      pixelRatio = pr;
      gl.setPixelRatio(pr * renderScale);
    }
    gl.setSize(w, h, false); // canvas CSS size is 100% of the container
    viewW = w;
    viewH = h;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    syncOverlaySize();
  }

  /** Resolution scale while the view moves (1 = full). Resizes the drawing buffer only; CSS size is unchanged. */
  function applyRenderScale(s: number): void {
    if (s === renderScale) return;
    renderScale = s;
    gl.setPixelRatio(pixelRatio * renderScale);
    gl.setSize(viewW, viewH, false);
  }

  /** Re-read the pixel ratio (the quality level may have changed its cap). */
  function refreshPixelRatio(): void {
    if (disposed || zeroSize) return;
    if (currentPixelRatio() !== pixelRatio) {
      applySize(viewW, viewH);
      redraw();
    }
  }

  function resize(): void {
    if (disposed) return;
    const w = Math.floor(container.clientWidth);
    const h = Math.floor(container.clientHeight);
    if (w < 1 || h < 1) {
      zeroSize = true; // keep last good size and aspect; the loop skips drawing
      return;
    }
    zeroSize = false;
    const changed = w !== viewW || h !== viewH || currentPixelRatio() !== pixelRatio;
    if (changed || pixelRatio === 0) {
      applySize(w, h);
      redraw();
    }
  }

  // ---- Camera framing ------------------------------------------------------
  function updateClipAndLimits(): void {
    const r = bounds.radius;
    camera.near = Math.max(0.01, r * 0.01);
    camera.far = r * 60;
    camera.updateProjectionMatrix();
    controls.minDistance = Math.max(0.3, r * 0.25);
    controls.maxDistance = r * 10;
  }

  function frameCamera(): void {
    // Tight fit on the real silhouette: ~70% of the shorter side. The object may be rotated about Z, so fit in model
    // space with the view direction rotated back, then rotate the centre forward again.
    const rz = points ? points.rotation.z : 0;
    const c = Math.cos(rz), sn = Math.sin(rz);
    const dir = DEFAULT_VIEW_DIRECTION;
    const dirModel: [number, number, number] = [c * dir[0] + sn * dir[1], -sn * dir[0] + c * dir[1], dir[2]];
    const fit = cloudData ? fitView(cloudData.positions, cloudData.count, dirModel, FOV_RAD, camera.aspect) : null;
    let cx: number, cy: number, cz: number, d: number;
    if (fit) {
      cx = c * fit.center[0] - sn * fit.center[1];
      cy = sn * fit.center[0] + c * fit.center[1];
      cz = fit.center[2];
      d = fit.distance;
    } else {
      d = frameDistance(bounds.radius, FOV_RAD, camera.aspect);
      [cx, cy, cz] = bounds.center;
    }
    controls.target.set(cx, cy, cz);
    camera.position.set(cx + dir[0] * d, cy + dir[1] * d, cz + dir[2] * d);
    updateClipAndLimits();
    controls.update();
  }

  // ---- Drawing -------------------------------------------------------------
  function updateUniforms(depthFadeOverride?: number): void {
    const u = material.uniforms;
    u.uLighting.value = style.lighting;
    u.uDepthFade.value = depthFadeOverride ?? style.depthFade;
    const [r, g, b] = hexToRgb01(style.background);
    (u.uBg.value as THREE.Vector3).set(r, g, b);
    (u.uViewport.value as THREE.Vector2).set(viewW, viewH);
    gl.getDrawingBufferSize(tmpV2);
    u.uScale.value = tmpV2.y / (2 * Math.tan(FOV_RAD / 2));
    const d = camera.position.distanceTo(controls.target);
    u.uNear.value = Math.max(0, d - bounds.radius);
    u.uFar.value = d + bounds.radius;
  }

  function renderNow(depthFadeOverride?: number): void {
    if (disposed || zeroSize) return;
    updateUniforms(depthFadeOverride);
    gl.render(scene, camera);
  }

  // ---- Level of detail (v1.3) ----------------------------------------------
  function writeLodUniforms(fullDetail: boolean): void {
    for (let i = 0; i < MAX_FLOWERS; i++) {
      const keep = fullDetail || !lodData ? 1 : lodData.keep[i];
      uKeepArr[i] = keep;
      uSizeArr[i] = effectiveSpriteSize(style.pointSize, lodData ? lodData.spacing : 0, keep);
    }
    uKeepArr[PLUCK_SLOT] = 1;
    uSizeArr[PLUCK_SLOT] = effectiveSpriteSize(style.pointSize, lodData ? lodData.spacing : 0, 1);
  }

  function updateLod(ms: number): void {
    if (!points || !points.visible || !lodData) {
      writeLodUniforms(true);
      return;
    }
    camera.updateMatrixWorld();
    points.updateMatrixWorld(true);
    tmpMV.multiplyMatrices(camera.matrixWorldInverse, points.matrixWorld);
    gl.getDrawingBufferSize(tmpV2);
    const uScale = tmpV2.y / (2 * Math.tan(FOV_RAD / 2));
    const views: Array<FlowerView | null> = lodData.bounds.map((b) => {
      if (b.count === 0) return null;
      tmpV3.set(b.cx, b.cy, b.cz).applyMatrix4(tmpMV);
      return { count: b.count, x: tmpV3.x, y: tmpV3.y, depth: -tmpV3.z, radius: b.radius };
    });
    const targets = computeKeepTargets(views, uScale, QUALITY_PARAMS[activeLevel()].targetPpp);
    for (let i = 0; i < MAX_FLOWERS; i++) lodData.keep[i] = smoothKeep(lodData.keep[i], targets[i], ms);
    writeLodUniforms(false);
    pointsDrawn = drawnPoints(lodData.hist, lodData.keep);
  }

  function stepResolution(ms: number, moving: boolean): void {
    const minScale = style.mode !== 'ascii' ? QUALITY_PARAMS[activeLevel()].minScale : 1;
    resState = nextResolutionScale(resState, moving, ms, minScale);
    applyRenderScale(style.mode !== 'ascii' ? quantizeScale(resState.scale) : 1);
  }

  // ---- Assembly, pluck and hover (v1.5) ---------------------------------------
  function writeAsmUniforms(progress: number): void {
    material.uniforms.uAsm.value = progress;
    material.uniforms.uAsmAll.value = asm.all ? 1 : 0;
    material.uniforms.uAsmRadius.value = asm.params.radius;
  }

  function uploadStateRange(first: number, last: number): void {
    if (!stateAttr) return;
    stateAttr.addUpdateRange(first, last - first + 1); // only these ranges go to the GPU (three clears them after upload)
    stateAttr.needsUpdate = true;
  }

  function setGroupState(g: number, value: number): void {
    if (!groupIdx || !stateArr) return;
    const idx = groupIndices(groupIdx, g);
    if (idx.length === 0) return;
    for (let j = 0; j < idx.length; j++) stateArr[idx[j]] = value;
    uploadStateRange(idx[0], idx[idx.length - 1]);
  }

  function startAssembly(all: boolean, durationMs: number): void {
    asm.active = true;
    asm.all = all;
    asm.durationMs = Math.max(50, durationMs);
    asm.startMs = performance.now();
    asm.params = { radius: Math.max(bounds.radius, 0.05) };
    writeAsmUniforms(0);
  }

  const asmProgress = (now: number): number => (asm.active ? Math.min(1, Math.max(0, (now - asm.startMs) / asm.durationMs)) : 1);

  function updateAssembly(now: number): void {
    if (!asm.active) return;
    const p = asmProgress(now);
    if (p < 1) { writeAsmUniforms(p); return; }
    asm.active = false;
    writeAsmUniforms(1);
    if (!asm.all) { // restored petals have landed: they become ordinary points again
      if (groupIdx && stateArr) {
        let lo = Infinity, hi = -1;
        for (let g = 0; g < 65536; g++) {
          if (!asmGroupFlags[g]) continue;
          asmGroupFlags[g] = 0;
          const idx = groupIndices(groupIdx, g);
          for (let j = 0; j < idx.length; j++) stateArr[idx[j]] = 0;
          if (idx.length) { lo = Math.min(lo, idx[0]); hi = Math.max(hi, idx[idx.length - 1]); }
        }
        if (hi >= 0) uploadStateRange(lo, hi);
        setWordState(null, 0);
      }
    }
  }

  function emitHover(h: PetalHover | null): void {
    for (const cb of [...hoverListeners]) {
      try { cb(h); } catch (e) { console.error('onPetalHover listener threw', e); }
    }
  }

  function clearHover(): void {
    const had = hover.reset() || hoverGroup >= 0;
    if (!grab) canvas.style.cursor = '';
    hoverGroup = -1;
    material.uniforms.uHiGroup.value = -1;
    if (had) emitHover(null);
  }

  /** One pass over the petal points, only when the pointer has rested for PLUCK_DWELL_MS. */
  function runPick(x: number, y: number, radiusPx = 8): number | null {
    if (!groupIdx || !src || !points || !points.visible) return null;
    camera.updateMatrixWorld();
    points.updateMatrixWorld(true);
    tmpMV.multiplyMatrices(camera.matrixWorldInverse, points.matrixWorld);
    return pickPetal({
      petalPoints: groupIdx.petalPoints, positions: src.positions, groups: src.groupIds, hidden: hiddenGroups,
      modelView: tmpMV.elements, projection: camera.projectionMatrix.elements, width: viewW, height: viewH,
      px: x, py: y, radiusPx,
    });
  }

  function rebuildPlucked(): void {
    if (pluckObj) {
      pluckObj.parent?.remove(pluckObj);
      pluckObj.geometry.dispose();
      pluckObj = null;
    }
    pluckBuf = null;
    if (pluckedR.length === 0 || !src || !points) { pluckAnimating = false; return; }
    let total = 0;
    for (const r of pluckedR) { r.at = total; total += r.idx.length; }
    const buf = {
      count: total, positions: new Float32Array(total * 3), normals: new Float32Array(total * 3), tangents: new Float32Array(total * 3),
      colors: new Float32Array(total * 3), flowers: new Float32Array(total).fill(PLUCK_SLOT), parts: new Uint8Array(total), groups: new Float32Array(total),
    };
    const uv = new Float32Array(total * 2), ao = new Float32Array(total * 2).fill(1);
    for (const r of pluckedR) {
      for (let j = 0; j < r.idx.length; j++) {
        const i = r.idx[j], o = r.at + j;
        buf.colors.set(src.colors.subarray(i * 3, i * 3 + 3), o * 3);
        uv[o * 2] = src.uv[i * 2]; uv[o * 2 + 1] = src.uv[i * 2 + 1];
        ao[o * 2] = src.ao[i * 2]; ao[o * 2 + 1] = src.ao[i * 2 + 1];
        buf.groups[o] = r.groupId;
      }
    }
    const geo = new THREE.BufferGeometry();
    const posA = new THREE.BufferAttribute(buf.positions, 3).setUsage(THREE.DynamicDrawUsage);
    const norA = new THREE.BufferAttribute(buf.normals, 3).setUsage(THREE.DynamicDrawUsage);
    const tanA = new THREE.BufferAttribute(buf.tangents, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posA);
    geo.setAttribute('aNormal', norA);
    geo.setAttribute('aTangent', tanA);
    geo.setAttribute('aColor', new THREE.BufferAttribute(buf.colors, 3));
    geo.setAttribute('aUv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('aPart', new THREE.BufferAttribute(buf.parts, 1));
    geo.setAttribute('aAO', new THREE.BufferAttribute(ao, 2));
    geo.setAttribute('aFlower', new THREE.BufferAttribute(buf.flowers, 1));
    geo.setAttribute('aGroup', new THREE.BufferAttribute(buf.groups, 1));
    geo.setAttribute('aRank', new THREE.BufferAttribute(new Float32Array(total), 1));
    geo.setAttribute('aState', new THREE.BufferAttribute(new Uint8Array(total), 1));
    geo.setAttribute('aDelay', new THREE.BufferAttribute(new Float32Array(total), 1));
    geo.setDrawRange(0, total);
    pluckObj = new THREE.Points(geo, material);
    pluckObj.frustumCulled = false;
    points.add(pluckObj); // child of the flower object: shares its auto-rotation
    pluckBuf = buf;
    pluckAnimating = true;
    updatePlucked(performance.now(), true);
  }

  /** Advances only the petals that are still falling; resting petals and idle frames cost nothing. */
  function updatePlucked(now: number, force = false): void {
    if (!pluckBuf || !src || !pluckObj || (!pluckAnimating && !force)) return;
    let any = false;
    for (const r of pluckedR) {
      if (r.done && !force) continue;
      const t = (now - r.t0) / 1000, h = r.hinge;
      let pose = h && h.held ? hingePose(r.stats, h.hinge, h.spring === undefined ? h.angle : springAngle(h.angle, (now - h.spring) / 1000))
        : petalPose(r.stats, r.rest, r.groupId, t);
      if (h && !h.held) pose = blendFromHinge(pose, r.stats, h.hinge, h.angle, t);
      applyPose(r.idx, r.stats, pose, src, pluckBuf, r.at);
      poseWords(r, pose);
      if (pose.done) r.done = true; else any = true;
    }
    const g = pluckObj.geometry;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aNormal') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aTangent') as THREE.BufferAttribute).needsUpdate = true;
    pluckAnimating = any;
    markWords();
  }

  // ---- Words mode (v1.6) ----------------------------------------------------
  function markWords(): void {
    if (!wordsObj) return;
    for (const name of ['iPos', 'iTan', 'iNor', 'iState', 'iFlow']) (wordsObj.geometry.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
  }

  function poseWords(r: PluckedRender, pose: ReturnType<typeof petalPose>): void {
    const list = wordData?.byGroup.get(r.groupId);
    if (!wordData || !list) return;
    const m = list.length;
    const dst = { positions: new Float32Array(m * 3), normals: new Float32Array(m * 3), tangents: new Float32Array(m * 3) };
    const base = { positions: wordData.inst.position, normals: wordData.inst.normal, tangents: wordData.inst.tangent };
    applyPose(list, r.stats, pose, base, dst, 0);
    for (const k of list) wordData.flow.set([0, 0, 0, 3], k * 4); // a petal in the hand carries still words
    for (let j = 0; j < m; j++) {
      const o = list[j] * 3;
      wordData.pos.set(dst.positions.subarray(j * 3, j * 3 + 3), o);
      wordData.nor.set(dst.normals.subarray(j * 3, j * 3 + 3), o);
      wordData.tan.set(dst.tangents.subarray(j * 3, j * 3 + 3), o);
    }
  }

  /** groups = null sets every word; otherwise the words of those groups also go back to their place on the flower. */
  function setWordState(groups: number[] | null, value: number): void {
    if (!wordData) return;
    if (!groups) { wordData.state.fill(value); wordData.flow.set(wordData.flowBase); }
    else {
      for (const g of groups) {
        for (const k of wordData.byGroup.get(g) ?? []) {
          wordData.flow.set(wordData.flowBase.subarray(k * 4, k * 4 + 4), k * 4);
          wordData.state[k] = value;
          wordData.pos.set(wordData.inst.position.subarray(k * 3, k * 3 + 3), k * 3);
          wordData.nor.set(wordData.inst.normal.subarray(k * 3, k * 3 + 3), k * 3);
          wordData.tan.set(wordData.inst.tangent.subarray(k * 3, k * 3 + 3), k * 3);
        }
      }
    }
    markWords();
  }

  function removeWords(): void {
    if (wordsObj) {
      wordsObj.parent?.remove(wordsObj);
      wordsObj.geometry.dispose();
      wordsObj = null;
    }
    wordData = null;
    wordsKey = '';
  }

  function buildAtlas(): void {
    const key = style.words.join('\u0001');
    if (key === atlasKey && atlasTex) return;
    const layout = atlasLayout(style.words.length);
    const cv = document.createElement('canvas');
    cv.width = layout.width;
    cv.height = layout.height;
    const ctx = cv.getContext('2d');
    if (!ctx) throw new StudioError('INTERNAL', 'A 2D canvas context is not available for words mode.');
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 46px ui-sans-serif, system-ui, Arial, sans-serif';
    style.words.slice(0, 256).forEach((word, i) => {
      const c = atlasCell(layout, i);
      ctx.fillText(word, c.x + layout.cellW / 2, c.y + layout.cellH / 2, layout.cellW - 8);
    });
    atlasTex?.dispose();
    atlasTex = new THREE.CanvasTexture(cv);
    atlasTex.flipY = false;
    atlasTex.anisotropy = 4;
    atlasKey = key;
    if (!wordsMat) {
      wordsMat = new THREE.ShaderMaterial({
        vertexShader: WORDS_VERTEX,
        fragmentShader: WORDS_FRAGMENT,
        // the lighting / brush / assembly uniforms are the SAME objects as the points material, so they stay in step
        uniforms: { ...material.uniforms, uAtlas: { value: atlasTex }, uGrid: { value: new THREE.Vector2() }, uWords: { value: 1 }, uWordSize: { value: style.wordSize } },
        side: THREE.DoubleSide,
      });
      if (wordsObj) wordsObj.material = wordsMat;
    }
    wordsMat.uniforms.uAtlas.value = atlasTex;
    (wordsMat.uniforms.uGrid.value as THREE.Vector2).set(layout.cols, layout.rows);
  }

  /** Build or refresh the word instances when words mode is active; only then is any work done. */
  function syncWords(): void {
    const on = style.mode === 'words';
    material.uniforms.uDots.value = 0;
    material.visible = !on; // words mode draws words only, no dots
    if (wordsObj) wordsObj.visible = on;
    if (!on || !cloudRef || !src || !points) return;
    buildAtlas();
    wordsMat!.uniforms.uWordSize.value = style.wordSize;
    wordsMat!.uniforms.uWords.value = Math.max(1, style.words.length);
    const key = `${cloudSerial}|${style.words.length}|${style.wordDensity}`;
    if (key === wordsKey && wordsObj) return;
    removeWords();
    const inst = layoutWords(cloudRef, { density: style.wordDensity, words: style.words.length, max: WORDS.max });
    const n = inst.count;
    const ao = new Float32Array(n * 2), part = new Float32Array(n), group = new Float32Array(n), word = new Float32Array(n);
    const index = new Float32Array(n), delay = new Float32Array(n), state = new Float32Array(n);
    const wordFlower = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const i = inst.source[k];
      ao[k * 2] = src.ao[i * 2]; ao[k * 2 + 1] = src.ao[i * 2 + 1];
      part[k] = cloudRef.partIds[i];
      group[k] = cloudRef.groupIds[i];
      word[k] = inst.wordIndex[k];
      index[k] = i;
      delay[k] = delaysArr ? delaysArr[i] : 0;
      wordFlower[k] = src.flowers[i];
    }
    const pos = inst.position.slice(), tan = inst.tangent.slice(), nor = inst.normal.slice();
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0]), 3));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    const add = (name: string, a: Float32Array, size: number) => geo.setAttribute(name, new THREE.InstancedBufferAttribute(a, size));
    add('iPos', pos, 3); add('iTan', tan, 3); add('iNor', nor, 3); add('iColor', inst.color, 3); add('iAO', ao, 2);
    add('iPart', part, 1); add('iGroup', group, 1); add('iWord', word, 1); add('iSize', inst.size, 1);
    const flowBase = wordFlow(cloudRef, inst.source), flow = flowBase.slice();
    add('iFlow', flow, 4);
    add('iIndex', index, 1); add('iDelay', delay, 1); add('iState', state, 1);
    geo.instanceCount = n;
    geo.setAttribute('iFlower', new THREE.InstancedBufferAttribute(wordFlower, 1));
    wordsObj = new THREE.Mesh(geo, wordsMat!);
    wordsObj.frustumCulled = false;
    wordsObj.visible = n > 0;
    points.add(wordsObj);
    wordData = { inst, byGroup: instancesByGroup(inst.source, cloudRef.groupIds, n), pos, tan, nor, state, flow, flowBase };
    wordsKey = key;
    if (pluckedR.length) updatePlucked(performance.now(), true);
  }

  function clearAllPlucked(): void {
    if (pluckMgr.count === 0 && pluckedR.length === 0) return;
    for (const r of pluckedR) hiddenGroups[r.groupId] = 0;
    pluckMgr.restoreAll();
    pluckedR = [];
    rebuildPlucked();
  }

  // ---- Mouse physics and pointer input (v1.4) -------------------------------
  const pointerPos = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const onPointerMove = (e: PointerEvent): void => {
    const [x, y] = pointerPos(e);
    if (grab) { if (e.pointerId === grab.id) moveGrab(x, y); return; }
    if (ribbon?.held) { if (e.pointerId === ribbon.id) pullRibbon(x, y); return; }
    if (e.buttons === 0 && overRibbon(x, y)) { clearHover(); canvas.style.cursor = PAW_OPEN; return; }
    if (canvas.style.cursor !== '' && hoverGroup < 0) canvas.style.cursor = '';
    if (press && Math.hypot(x - press.x, y - press.y) > PULL.slopPx) cancelPress(); // moved first: it is an orbit
    if (e.buttons !== 0) { tracker.leave(); clearHover(); return; } // dragging is orbit, never a poke
    tracker.move(x, y, e.timeStamp);
    if (!asm.active && hover.move(x, y, e.timeStamp)) clearHover();
  };
  // capture phase: runs before OrbitControls, so disabling it here stops the camera from turning
  const onPointerDown = (e: PointerEvent): void => {
    const [x, y] = pointerPos(e), id = e.pointerId, hovered = hoverGroup;
    pointerDown = true; tracker.leave(); cancelPress();
    if (!e.isPrimary || e.button !== 0) return;
    if (!ribbon && !asm.active && overRibbon(x, y)) {
      ribbon = { x, y, id, held: true, controlsWere: controls.enabled, t0: 0 };
      controls.enabled = false;
      canvas.setPointerCapture?.(id);
      canvas.style.cursor = PAW_PINCH;
      clearHover();
      return;
    }
    if (e.pointerType === 'touch') {
      press = { x, y, timer: window.setTimeout(() => {
        press = null;
        const g = runPick(x, y, 16);
        if (g !== null) startGrab(g, x, y, id);
      }, PULL.longPressMs) };
    } else if (hovered >= 0 && runPick(x, y) === hovered && startGrab(hovered, x, y, id)) return;
    clearHover();
  };
  const onPointerUp = (): void => { pointerDown = false; endGrab(); releaseRibbon(); };
  const onPointerLeave = (): void => { tracker.leave(); clearHover(); };
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerdown', onPointerDown, true);
  canvas.addEventListener('pointerleave', onPointerLeave);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);

  /** A fast pointer leaves short-lived touches; only the points under them rustle (see physics.brushOffset). */
  function stepBrush(nowMs: number): void {
    const t = seconds(nowMs);
    material.uniforms.uTime.value = t;
    if (!style.physics) brush.clear();
    else if (!asm.active && points && points.visible) {
      const vel = tracker.velocity(nowMs);
      const strength = brushStrength(vel.speed);
      if (strength > 0) {
        const uCss = viewH / (2 * Math.tan(FOV_RAD / 2));
        const radiusPx = (BRUSH.radiusWorld * uCss) / Math.max(1e-3, camera.position.distanceTo(controls.target));
        brush.add(tracker.x, tracker.y, Math.max(12, radiusPx), vel.vx, vel.vy, strength, t);
      }
    }
    brush.update(t);
    const dt = Math.max(0, t - lastSway);
    lastSway = t;
    const v = tracker.velocity(nowMs);
    const power = style.physics && !asm.active ? brushStrength(v.speed) : 0;
    if (power > 0 && points && physicsInfo) {
      const g = runPick(tracker.x, tracker.y);
      if (g !== null && groupIdx) {
        // screen direction -> model x, y
        const e = camera.matrixWorld.elements, c = Math.cos(points.rotation.z), n = Math.sin(points.rotation.z);
        const wx = (e[0] * v.vx - e[4] * v.vy) / v.speed, wy = (e[1] * v.vx - e[5] * v.vy) / v.speed;
        sway.kick(groupIdx.flower[g], (c * wx + n * wy) * power * 0.25, (c * wy - n * wx) * power * 0.25, physicsInfo);
      }
    }
    sway.step(dt);
    material.uniforms.uTouchCount.value = brush.count;
  }

  function restFor(groupId: number, flower: number, stats: ReturnType<typeof petalStats>) {
    const pi = physicsInfo ? physicsInfo[flower] : null;
    const lowest = Number.isFinite(stemMinZ[flower]) ? stemMinZ[flower] : pi ? pi.pivotZ : 0;
    hiddenGroups[groupId] = 1;
    setGroupState(groupId, 1);
    const pref = restPose(groupId, pi ? pi.pivotX : 0, pi ? pi.pivotY : 0, lowest, stats.centroid);
    const taken = pluckedR.map((r) => ({ x: r.rest.x, y: r.rest.y, r: r.stats.radius, top: (r.rest as { top?: number }).top }));
    for (const f of physicsInfo ?? []) if (f) taken.push({ x: f.pivotX, y: f.pivotY, r: 0.04, top: undefined }); // keep clear of stems
    return settleRest(pref, stats, taken);
  }

  // ---- Pull to pluck -----------------------------------------------------
  let grab: { r: PluckedRender; x: number; y: number; id: number; controlsWere: boolean } | null = null;
  let press: { x: number; y: number; timer: number } | null = null;
  const cancelPress = (): void => { if (press) clearTimeout(press.timer); press = null; };

  // ---- Ribbon: pull it off, it crumbles, then the paper unwraps ----------
  let ribbonPoints: number[] = [];
  let ribbon: { x: number; y: number; id: number; held: boolean; controlsWere: boolean; t0: number } | null = null;
  const ribbonMove = (): THREE.Vector3 => material.uniforms.uRibbonMove.value as THREE.Vector3;
  const pulledFrom = new THREE.Vector3();
  function overRibbon(x: number, y: number): boolean {
    if (!points || !src || material.uniforms.uRibbonGone.value > 0) return false;
    const v = new THREE.Vector3(), w = canvas.clientWidth, h = canvas.clientHeight;
    points.updateMatrixWorld();
    return ribbonPoints.some((i) => {
      v.fromArray(src!.positions, i * 3).applyMatrix4(points!.matrixWorld).project(camera);
      return Math.hypot((v.x + 1) * w / 2 - x, (1 - v.y) * h / 2 - y) < 10;
    });
  }
  function pullRibbon(x: number, y: number): void {
    if (!ribbon?.held || !points) return;
    const dx = x - ribbon.x, dy = y - ribbon.y, px = Math.hypot(dx, dy);
    const per = (2 * Math.tan(FOV_RAD / 2) * camera.position.distanceTo(controls.target)) / Math.max(1, canvas.clientHeight);
    const e = camera.matrixWorld.elements, c = Math.cos(points.rotation.z), n = Math.sin(points.rotation.z);
    const wx = (e[0] * dx - e[4] * dy) * per, wy = (e[1] * dx - e[5] * dy) * per;
    ribbonMove().set(c * wx + n * wy, c * wy - n * wx, (e[2] * dx - e[6] * dy) * per);
    if (px >= PULL.detachPx) { ribbon.t0 = performance.now(); pulledFrom.copy(ribbonMove()); releaseRibbon(true); }
  }
  function releaseRibbon(off = false): void {
    if (!ribbon?.held) return;
    ribbon.held = false;
    controls.enabled = ribbon.controlsWere;
    canvas.style.cursor = '';
    if (!off) { ribbon = null; ribbonMove().set(0, 0, 0); }
  }
  function stepRibbon(now: number): void {
    if (!ribbon || ribbon.held) return;
    const t = (now - ribbon.t0) / 1000;
    ribbonMove().copy(pulledFrom).multiplyScalar(1 + 2 * t * t);
    material.uniforms.uRibbonGone.value = Math.min(1.01, t / 0.9);
    material.uniforms.uUnwrap.value = Math.min(1, Math.max(0, (t - 0.9) / 1.4));
    pluckAnimating = true;
    if (t >= 2.3) ribbon = null;
  }
  function resetRibbon(): void {
    releaseRibbon();
    ribbon = null;
    ribbonMove().set(0, 0, 0);
    material.uniforms.uRibbonGone.value = 0;
    material.uniforms.uUnwrap.value = 0;
  }

  function startGrab(g: number, x: number, y: number, id: number): boolean {
    if (disposed || grab || asm.active || !groupIdx || !src || hiddenGroups[g]) return false;
    const idx = groupIndices(groupIdx, g), stats = petalStats(idx, src.positions, src.normals, src.tangents);
    const flower = groupIdx.flower[g], p = physicsInfo?.[flower];
    const head: [number, number, number] = p ? [p.headX, p.headY, p.headZ] : [0, 0, 0];
    const rest = restFor(g, flower, stats);
    const r: PluckedRender = { groupId: g, idx, stats, rest, at: 0, t0: performance.now(), done: false,
      hinge: { hinge: makeHinge(idx, src.positions, head, stats.centroid, stats.normal), angle: 0, held: true } };
    grab = { r, x, y, id, controlsWere: controls.enabled };
    controls.enabled = false;
    canvas.setPointerCapture?.(id);
    canvas.style.cursor = PAW_PINCH;
    sway.clear();
    hiddenGroups[g] = 1;
    setGroupState(g, 1);
    pluckedR.push(r);
    clearHover();
    rebuildPlucked();
    pluckAnimating = true;
    return true;
  }

  function moveGrab(x: number, y: number): void {
    const h = grab?.r.hinge;
    if (!grab || !h || !points || !src) return;
    const dx = x - grab.x, dy = y - grab.y, px = Math.hypot(dx, dy);
    if (px < 1) { h.angle = 0; pluckAnimating = true; return; }
    // screen drag (plus a little toward the camera) -> model direction
    const e = camera.matrixWorld.elements, c = Math.cos(points.rotation.z), n = Math.sin(points.rotation.z);
    const wx = (e[0] * dx - e[4] * dy) / px + 0.5 * e[8], wy = (e[1] * dx - e[5] * dy) / px + 0.5 * e[9];
    const wz = (e[2] * dx - e[6] * dy) / px + 0.5 * e[10];
    h.hinge = makeHinge(grab.r.idx, src.positions, [h.hinge.base[0], h.hinge.base[1], h.hinge.base[2]], grab.r.stats.centroid,
      [c * wx + n * wy, c * wy - n * wx, wz]);
    h.angle = pullAngle(px);
    pluckAnimating = true;
    if (px >= PULL.detachPx && pluckMgr.pluck(grab.r.groupId, performance.now()) === 'ok') {
      h.held = false;
      grab.r.t0 = performance.now();
      endGrab();
    }
  }

  function endGrab(): void {
    cancelPress();
    if (!grab) return;
    const h = grab.r.hinge;
    if (h && h.held) { h.spring = performance.now(); pluckAnimating = true; }
    controls.enabled = grab.controlsWere;
    canvas.style.cursor = '';
    grab = null;
  }

  /** Petals that have sprung back rejoin the flower. */
  function settleGrabs(now: number): void {
    const back = pluckedR.filter((r) => r.hinge?.held && r.hinge.spring !== undefined && now - r.hinge.spring >= PULL.springSec * 1000);
    for (const r of back) {
      pluckedR.splice(pluckedR.indexOf(r), 1);
      hiddenGroups[r.groupId] = 0;
      setGroupState(r.groupId, 0);
    }
    if (back.length) rebuildPlucked();
  }

  function doPluck(groupId: number): void {
    if (disposed) return;
    const res = pluckMgr.pluck(groupId, performance.now()); // throws INVALID_PARAM for unknown / non-petal groups
    if (res !== 'ok' || !groupIdx || !src) return; // already plucked (idempotent) or the 200 cap is reached
    const idx = groupIndices(groupIdx, groupId);
    const flower = groupIdx.flower[groupId];
    const stats = petalStats(idx, src.positions, src.normals, src.tangents);
    const rest = restFor(groupId, flower, stats);
    pluckedR.push({ groupId, idx, stats, rest, at: 0, t0: performance.now(), done: false });
    clearHover();
    rebuildPlucked();
  }

  const swayPivots = (): Float32Array => Float32Array.from((material.uniforms.uPivot.value as THREE.Vector4[]).flatMap((p) => [p.x, p.y, p.z, p.w]));

  function pokeFlower(flower: number, dx: number, dy: number, strength: number): void {
    const p = physicsInfo?.[flowerSlot(flower)];
    if (!style.physics || !p || !p.exists || !points) return;
    camera.updateMatrixWorld();
    points.updateMatrixWorld(true);
    tmpV3.set(p.headX, p.headY, p.headZ).applyMatrix4(points.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
    const depth = -tmpV3.z;
    if (!(depth > 1e-6)) return;
    const uCss = viewH / (2 * Math.tan(FOV_RAD / 2));
    brush.add(viewW / 2 + (tmpV3.x / depth) * uCss, viewH / 2 - (tmpV3.y / depth) * uCss,
      Math.max(12, (p.headRadius * uCss) / depth), dx, -dy, Math.min(1, Math.max(0, strength)), seconds(performance.now()));
    material.uniforms.uTouchCount.value = brush.count;
  }

  // ---- ASCII mode (R2) -----------------------------------------------------
  function syncOverlaySize(): void {
    if (!overlay) return;
    const w = Math.max(1, Math.round(viewW * pixelRatio));
    const h = Math.max(1, Math.round(viewH * pixelRatio));
    if (overlay.width !== w) overlay.width = w;
    if (overlay.height !== h) overlay.height = h;
  }

  function ensureOverlay(): boolean {
    if (overlay) return true;
    const el = document.createElement('canvas');
    const ctx = el.getContext('2d');
    if (!ctx) throw new StudioError('INTERNAL', 'A 2D canvas context is not available for ASCII mode.');
    el.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
    if (getComputedStyle(container).position === 'static') {
      containerPositionBefore = container.style.position;
      container.style.position = 'relative';
      containerPositionChanged = true;
    }
    container.insertBefore(el, canvas); // under any positioned siblings (HUDs), above the WebGL canvas
    overlay = el;
    overlayCtx = ctx;
    syncOverlaySize();
    return true;
  }

  /** Draw the current cloud as glyphs into `ctx`. `W`,`H` are the target size in the ctx's units. */
  function drawAscii(ctx: CanvasRenderingContext2D, W: number, H: number, cellScale: number, transparent: boolean, final = false): void {
    if (transparent) ctx.clearRect(0, 0, W, H);
    else {
      ctx.fillStyle = style.background;
      ctx.fillRect(0, 0, W, H);
    }
    const pts = points;
    if (!pts || !pts.visible || !cloudData) return;

    camera.updateMatrixWorld();
    pts.updateMatrixWorld(true);
    tmpMV.multiplyMatrices(camera.matrixWorldInverse, pts.matrixWorld);
    keyView.copy(KEY_DIR).transformDirection(camera.matrixWorldInverse);

    const cellH = Math.max(1, style.asciiCellPx * cellScale);
    const cellW = cellH * CELL_ASPECT;
    const d = camera.position.distanceTo(controls.target);
    const bg = hexToRgb01(style.background);

    const grid = rasterizer.run({
      count: cloudData.count,
      positions: cloudData.positions,
      normals: cloudData.normals,
      colors: cloudData.colors,
      modelView: tmpMV.elements,
      projection: camera.projectionMatrix.elements,
      keyDirView: [keyView.x, keyView.y, keyView.z],
      width: W,
      height: H,
      cellW,
      cellH,
      lighting: Math.min(1, style.lighting * 1.5 + 0.15), // stronger normal shading so petal layers read
      slab: bounds.radius * 0.06,
      flowers: cloudData.flowers,
      parts: cloudData.parts,
      bend: { pivots: swayPivots(), tilt: sway.tilt },
      brush: final ? undefined : { field: brush, now: seconds(performance.now()) },
      groups: cloudData.groups,
      hiddenGroups,
      hiGroup: final ? -1 : hoverGroup,
      assembly: !final && asm.active ? { progress: asmProgress(performance.now()), params: asm.params, all: asm.all, delays: cloudData.delays, groupFlags: asmGroupFlags } : undefined,
    }, pluckBuf ? { count: pluckBuf.count, positions: pluckBuf.positions, normals: pluckBuf.normals, colors: pluckBuf.colors, flowers: pluckBuf.flowers, parts: pluckBuf.parts } : undefined);
    const nearD = Math.max(0, d - bounds.radius), farD = d + bounds.radius;
    fillThinGaps(grid);
    flagDepthEdges(grid, nearD, farD);

    if (glyphRamp !== style.asciiRamp) {
      glyphRamp = style.asciiRamp;
      glyphs = toGlyphs(glyphRamp);
    }
    ctx.font = `${Math.max(1, Math.round(cellH * 0.9))}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let lastKey = -1;
    resolveCells(
      grid,
      {
        glyphs,
        depthFade: style.depthFade,
        near: Math.max(0, d - bounds.radius),
        far: d + bounds.radius,
        colorMode: style.asciiColor,
        bg,
        depthContrast: 0.35,
        stretch: true,
        tintFlowers: true,
        edges: true,
        protectThin: true,
        shapes: true,
        gaps: headGaps(grid),
        solidHeads: true,
        flow: seconds(performance.now()),
      },
      (col, row, glyph, r, g, b) => {
        const key = quantKey(r, g, b);
        if (key !== lastKey) {
          ctx.fillStyle = keyToCss(key);
          lastKey = key;
        }
        ctx.fillText(glyph, (col + 0.5) * cellW, (row + 0.5) * cellH);
      },
    );
  }

  function asciiFrame(): void {
    if (disposed || zeroSize || !overlay || !overlayCtx) return;
    overlayCtx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    drawAscii(overlayCtx, viewW, viewH, 1, false);
  }

  /** Draw one frame in whichever mode is active. */
  function redraw(): void {
    if (style.mode === 'ascii') asciiFrame();
    else renderNow();
  }

  function applyMode(): void {
    if (style.mode === 'ascii') {
      ensureOverlay();
      overlay!.style.display = 'block';
      syncWords();
      asciiFrame();
    } else {
      if (overlay) overlay.style.display = 'none';
      syncWords();
      renderNow();
    }
  }

  // ---- Stats + loop --------------------------------------------------------
  const listeners = new Set<(s: RenderStats) => void>();
  let frames = 0;
  let statsStart = performance.now();
  let last = statsStart;
  let raf = 0;

  const tick = (now: number): void => {
    if (disposed) return;
    raf = requestAnimationFrame(tick);
    const rawMs = now - last;
    const dt = Math.min(Math.max(rawMs / 1000, 0), 0.1);
    last = now;

    if (!zeroSize) {
      autoRot = nextAutoRotate(autoRot, pointerDown, dt * 1000); // paused while the pointer is down and for 2 s after
      if (style.autoRotate && points) points.rotation.z += style.autoRotateSpeed * dt * autoRot.factor;
      updateAssembly(now);
      updatePlucked(now);
      stepBrush(now);
      settleGrabs(now);
      stepRibbon(now);
      if (!asm.active && PLUCK_DWELL_MS >= 0 && hover.tick(now, PLUCK_DWELL_MS)) {
        const [hx, hy] = hover.position;
        const g = runPick(hx, hy);
        if (g !== null && groupIdx) {
          hover.setActive(true, hx, hy);
          hoverGroup = g;
          material.uniforms.uHiGroup.value = g;
          canvas.style.cursor = PAW_OPEN; // the plucking paw is the only hint: no popup
        }
      }
      const cameraMoved = controls.update();
      const rotating = style.autoRotate && style.autoRotateSpeed !== 0 && autoRot.factor > 0.01 && !!points && points.visible;
      const realMs = Math.min(Math.max(rawMs, 0), 2000); // real elapsed time: slow frames must not slow the clocks
      stepResolution(realMs, cameraMoved || rotating);
      if (style.mode !== 'ascii') updateLod(realMs);
      redraw();
      frames++;
      if (style.quality === 'auto' && rawMs > 0 && rawMs < 250) {
        const before = qualityState.level;
        qualityState = nextQuality(qualityState, rawMs);
        if (qualityState.level !== before) refreshPixelRatio();
      }
    }

    const elapsed = now - statsStart;
    if (elapsed >= 1000) {
      const stats: RenderStats = {
        fps: (frames * 1000) / elapsed,
        pointCount: points && points.visible ? (points.geometry.drawRange.count as number) : 0,
        drawCalls: style.mode === 'ascii' ? 0 : gl.info.render.calls, // ASCII uses a 2D canvas, no GL draw calls
        mode: style.mode,
        quality: activeLevel(),
        resolutionScale: renderScale,
        pointsDrawn: style.mode === 'words' ? (wordData ? wordData.inst.count : 0) : style.mode === 'points' ? pointsDrawn : cloudData ? cloudData.count : 0,
        plucked: pluckMgr.count,
        ribbonOff: material.uniforms.uRibbonGone.value > 0,
      };
      frames = 0;
      statsStart = now;
      for (const cb of [...listeners]) {
        try {
          cb(stats);
        } catch (e) {
          console.error('onStats listener threw', e);
        }
      }
    }
  };

  // ---- Public API ----------------------------------------------------------
  const api: StudioRenderer = {
    setPointCloud(cloud: PointCloud): void {
      if (disposed) throw new StudioError('INTERNAL', 'Renderer has been disposed.');
      if (!cloud || !Number.isInteger(cloud.count) || cloud.count < 0) {
        throw new StudioError('INVALID_PARAM', 'setPointCloud: cloud.count must be a non-negative integer.');
      }
      if (cloud.count > LIMITS.maxPoints) {
        throw new StudioError(
          'POINT_LIMIT_EXCEEDED',
          `Cloud has ${cloud.count} points (max ${LIMITS.maxPoints}).`,
          { count: cloud.count },
        );
      }
      const n = cloud.count;
      if (cloud.positions.length < n * 3 || cloud.normals.length < n * 3 || cloud.colors.length < n * 3) {
        throw new StudioError('INVALID_PARAM', 'setPointCloud: positions/normals/colors are shorter than 3*count.');
      }
      if (cloud.groupIds.length < n || (cloud.flowerIds && cloud.flowerIds.length < n)) {
        throw new StudioError('INVALID_PARAM', 'setPointCloud: groupIds/flowerIds are shorter than count.');
      }
      if (cloud.tangents.length < n * 3 || cloud.uv.length < n * 2 || cloud.partIds.length < n) {
        throw new StudioError('INVALID_PARAM', 'setPointCloud: tangents/uv/partIds are shorter than expected.');
      }

      // Per-cloud ambient occlusion (CPU, once): [front, back] per point.
      const aoStats = { spacing: 0 };
      const ao = computeAmbientOcclusion(
        { count: n, positions: cloud.positions, normals: cloud.normals, tangents: cloud.tangents },
        undefined,
        aoStats,
      );

      // Per-point LOD attributes: flower slot, group id, stable rank.
      const flowerSlots = new Float32Array(n);
      const groupIds = new Float32Array(n);
      const ranks = new Float32Array(n);
      const smz = new Float32Array(MAX_FLOWERS).fill(Infinity);
      for (let i = 0; i < n; i++) {
        flowerSlots[i] = flowerSlot(cloud.flowerIds ? cloud.flowerIds[i] : 0);
        groupIds[i] = cloud.groupIds[i];
        if (cloud.partIds[i] === 1 && cloud.positions[i * 3 + 2] < smz[flowerSlots[i]]) smz[flowerSlots[i]] = cloud.positions[i * 3 + 2];
      }
      ranks.set(computeRanks(cloud.positions, cloud.partIds, cloud.uv, n, aoStats.spacing)); // spatially stratified

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(cloud.positions, 3));
      geometry.setAttribute('aNormal', new THREE.BufferAttribute(cloud.normals, 3));
      geometry.setAttribute('aColor', new THREE.BufferAttribute(cloud.colors, 3));
      geometry.setAttribute('aTangent', new THREE.BufferAttribute(cloud.tangents, 3));
      geometry.setAttribute('aUv', new THREE.BufferAttribute(cloud.uv, 2));
      geometry.setAttribute('aPart', new THREE.BufferAttribute(cloud.partIds, 1)); // read as a float in the shader
      geometry.setAttribute('aAO', new THREE.BufferAttribute(ao, 2));
      geometry.setAttribute('aFlower', new THREE.BufferAttribute(flowerSlots, 1));
      resetRibbon();
      ribbonPoints = [];
      for (let i = 0; i < n; i++) if (cloud.partIds[i] === 5 && groupIds[i] > 0) ribbonPoints.push(i);
      geometry.setAttribute('aSoft', new THREE.BufferAttribute(softBend(cloud.positions, cloud.partIds, groupIds, flowerSlots, n), 4));
      geometry.setAttribute('aGroup', new THREE.BufferAttribute(groupIds, 1));
      physicsInfo = computeFlowerPhysics(cloud.positions, cloud.partIds, flowerSlots, n);
      sway.clear();
      physicsInfo.forEach((p, s) => (material.uniforms.uPivot.value as THREE.Vector4[])[s]?.set(p.pivotX, p.pivotY, p.pivotZ, 1 / p.height));
      const delays = assemblyDelays(cloud.positions, cloud.partIds, flowerSlots, n, physicsInfo, style.loadStyle);
      const newState = new Uint8Array(n);
      const newStateAttr = new THREE.BufferAttribute(newState, 1);
      geometry.setAttribute('aRank', new THREE.BufferAttribute(ranks, 1));
      geometry.setAttribute('aState', newStateAttr);
      geometry.setAttribute('aDelay', new THREE.BufferAttribute(delays, 1));
      geometry.setDrawRange(0, n);

      clearAllPlucked(); // plucked petals belong to the old cloud (also clears hover)
      clearHover();
      if (points) {
        const old = points.geometry;
        points.geometry = geometry;
        old.dispose();
      } else {
        points = new THREE.Points(geometry, material);
        points.frustumCulled = false; // the object rotates; culling gains nothing for one object
        scene.add(points);
      }
      points.visible = n > 0;
      lodData = {
        bounds: computeFlowerBounds(cloud.positions, flowerSlots, n),
        hist: buildRankHistogram(ranks, flowerSlots, n),
        spacing: aoStats.spacing,
        keep: new Float32Array(MAX_FLOWERS).fill(1),
      };
      pointsDrawn = n;
      stateArr = newState;
      stateAttr = newStateAttr;
      stemMinZ = smz;
      src = { positions: cloud.positions, normals: cloud.normals, tangents: cloud.tangents, colors: cloud.colors, uv: cloud.uv, ao, groupIds, flowers: flowerSlots };
      groupIdx = buildGroupIndex(cloud.groupIds, cloud.partIds, flowerSlots, n);
      pluckMgr.setIndex(groupIdx);
      hiddenGroups.fill(0);
      asmGroupFlags.fill(0);
      brush.clear();
      removeWords(); // rebuilt below if words mode is active
      cloudRef = cloud;
      cloudSerial++;
      delaysArr = delays;
      cloudData = subsampleCloud(
        { count: n, positions: cloud.positions, normals: cloud.normals, colors: cloud.colors, flowers: flowerSlots, parts: cloud.partIds, groups: groupIds, delays },
        ASCII_MAX_POINTS,
      );

      bounds = computeBounds(cloud.positions, n);
      updateClipAndLimits();
      if (!framed && n > 0) {
        frameCamera();
        framed = true;
      }
      asm.active = false;
      writeAsmUniforms(1);
      syncWords();
      if (style.assembly && n > 0) startAssembly(true, style.assemblyMs); // after the heavy work above, so the clock starts now
    },

    setStyle(patch: Partial<RenderStyle>): void {
      if (disposed) return;
      assertModeSupported(patch); // throws NOT_IMPLEMENTED for 'words'; nothing is applied
      const prevMode = style.mode;
      const prevQuality = style.quality;
      const prevLoad = style.loadStyle;
      const prevWords = `${style.words.join('\u0001')}|${style.wordDensity}|${style.wordSize}`;
      style = clampStyle(patch, style);
      gl.setClearColor(style.background, 1);
      if (style.mode !== prevMode) applyMode();
      else if (style.mode === 'words' && prevWords !== `${style.words.join('\u0001')}|${style.wordDensity}|${style.wordSize}`) syncWords();
      if (style.quality !== prevQuality) refreshPixelRatio();
      if (style.loadStyle !== prevLoad && cloudRef) this.setPointCloud(cloudRef); // new load order
    },

    getStyle(): Readonly<RenderStyle> {
      return Object.freeze({ ...style, words: [...style.words] });
    },

    resetCamera(): void {
      if (disposed) return;
      frameCamera();
    },

    resize,

    async exportImage(opts: ExportImageOptions = {}): Promise<Blob> {
      if (disposed) throw new StudioError('INTERNAL', 'Renderer has been disposed.');
      const clampPx = (v: number | undefined, fallback: number) => {
        const x = Math.round(typeof v === 'number' && Number.isFinite(v) ? v : fallback);
        return Math.min(MAX_EXPORT_PX, Math.max(1, x));
      };
      const w = clampPx(opts.width, canvas.width);
      const h = clampPx(opts.height, canvas.height);
      const transparent = opts.transparent === true;

      if (style.mode === 'ascii') {
        // ASCII export draws to its own offscreen 2D canvas, so no GL state is touched.
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        const ctx = cv.getContext('2d');
        if (!ctx) throw new StudioError('INTERNAL', 'A 2D canvas context is not available.');
        const prevAspect = camera.aspect;
        try {
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          drawAscii(ctx, w, h, h / viewH, transparent, true);
        } finally {
          camera.aspect = prevAspect;
          camera.updateProjectionMatrix();
        }
        const asciiBlob = await new Promise<Blob | null>((resolve) => cv.toBlob(resolve, 'image/png'));
        if (!asciiBlob) throw new StudioError('INTERNAL', 'Canvas could not be encoded as PNG.');
        return asciiBlob;
      }

      // Everything between here and toBlob() is synchronous, so the loop cannot interleave.
      let pending: Promise<Blob | null>;
      let restoreUniforms: () => void = () => {};
      const prevPixelRatio = pixelRatio;
      try {
        gl.setPixelRatio(1);
        gl.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        if (transparent) gl.setClearColor(style.background, 0);
        const wasZero = zeroSize;
        zeroSize = false;
        writeLodUniforms(true); // exports always use full detail
        const asmBefore = material.uniforms.uAsm.value as number, hiBefore = material.uniforms.uHiGroup.value as number;
        material.uniforms.uAsm.value = 1; // exports show the finished flower
        material.uniforms.uHiGroup.value = -1;
        material.uniforms.uTouchCount.value = 0;
        restoreUniforms = () => { material.uniforms.uAsm.value = asmBefore; material.uniforms.uHiGroup.value = hiBefore; material.uniforms.uTouchCount.value = brush.count; };
        renderNow(transparent ? 0 : undefined); // no fade-to-background on a transparent PNG
        zeroSize = wasZero;
        pending = new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      } finally {
        gl.setPixelRatio((prevPixelRatio || currentPixelRatio()) * renderScale);
        gl.setSize(viewW, viewH, false);
        camera.aspect = viewW / viewH;
        camera.updateProjectionMatrix();
        restoreUniforms();
        gl.setClearColor(style.background, 1);
        updateLod(0);
        renderNow(); // avoid a blank frame after the buffer resize
      }
      const blob = await pending;
      if (!blob) throw new StudioError('INTERNAL', 'Canvas could not be encoded as PNG.');
      return blob;
    },

    onStats(callback: (stats: RenderStats) => void): () => void {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },

    playAssembly(): void {
      if (disposed || !points || !points.visible) return;
      startAssembly(true, style.assemblyMs);
      clearHover();
    },

    pluckPart(groupId: number): void {
      doPluck(groupId);
    },

    restorePlucked(): void {
      if (disposed) return;
      resetRibbon();
      if (pluckedR.length === 0) return;
      let any = false;
      setWordState(pluckedR.map((r) => r.groupId), 2);
      for (const r of pluckedR) {
        hiddenGroups[r.groupId] = 0;
        asmGroupFlags[r.groupId] = 1;
        setGroupState(r.groupId, 2); // 2 = drawn again, assembling on its own
        any = true;
      }
      pluckMgr.restoreAll();
      pluckedR = [];
      rebuildPlucked();
      if (any) startAssembly(false, 350); // quick pop-back
    },

    onPetalHover(callback: (hover: PetalHover | null) => void): () => void {
      hoverListeners.add(callback);
      return () => { hoverListeners.delete(callback); };
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      resizeObserver?.disconnect();
      listeners.clear();
      canvas.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      if (points) {
        scene.remove(points);
        points.geometry.dispose();
        points = null;
      }
      if (overlay) {
        overlay.parentNode?.removeChild(overlay);
        overlay = null;
        overlayCtx = null;
      }
      if (containerPositionChanged) container.style.position = containerPositionBefore;
      removeWords();
      wordsMat?.dispose();
      wordsMat = null;
      atlasTex?.dispose();
      atlasTex = null;
      cloudRef = null;
      if (pluckObj) { pluckObj.parent?.remove(pluckObj); pluckObj.geometry.dispose(); pluckObj = null; }
      pluckBuf = null;
      pluckedR = [];
      hoverListeners.clear();
      src = null;
      groupIdx = null;
      cloudData = null;
      lodData = null;
      physicsInfo = null;
      endGrab();
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown, true);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      material.dispose();
      gl.dispose();
      gl.forceContextLoss();
      canvas.parentNode?.removeChild(canvas);
    },
  };

  // ---- Start ---------------------------------------------------------------
  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(container);
  }
  applySize(FALLBACK_W, FALLBACK_H); // sane defaults, then the real size (may be zero)
  resize();
  updateClipAndLimits();
  frameCamera(); // default framing so resetCamera() / first frame work before any cloud
  if (style.mode !== 'points') applyMode();
  raf = requestAnimationFrame(tick);

  debugHandles.set(api, {
    gl, scene, camera, controls,
    poke: (flower, dx, dy, strength = 1) => pokeFlower(flower, dx, dy, strength),
    wordCount: () => (wordData ? wordData.inst.count : 0),
    assemblyProgress: () => asmProgress(performance.now()),
    pickPetalAt: (x, y, radiusPx = 8) => {
      return runPick(x, y, radiusPx);
    },
    physicsState: () => ({ awake: brush.count > 0, stamps: brush.count }),
  });
  return api;
};
