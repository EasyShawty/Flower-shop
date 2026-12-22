/**
 * Development fakes for GeometryEngine and CreateRenderer (ART 4).
 *
 * - mockGeometry returns a small, contract-valid sphere cloud per flower.
 * - mockCreateRenderer draws that cloud with a 2D canvas (no WebGL needed).
 *   It does NOT implement 'ascii' or 'words' mode: setStyle throws
 *   StudioError('NOT_IMPLEMENTED') for them, so the UI's error path can be tried.
 *
 * Nothing here imports from src/geometry or src/rendering.
 */
import {
  DEFAULT_RENDER_STYLE,
  LIMITS,
  PARAM_RANGES,
  PartId,
  StudioError,
  type BouquetParams,
  type CreateRenderer,
  type FlowerKind,
  type FlowerParams,
  type GenerationRequest,
  type GeometryEngine,
  type PetalHover,
  type PointCloud,
  type RenderMode,
  type RenderStats,
  type RenderStyle,
  type StudioRenderer,
  type ValidationIssue,
} from '../../contracts/types';

// ---------------------------------------------------------------------------
// Geometry mock
// ---------------------------------------------------------------------------

interface Range {
  readonly min: number;
  readonly max: number;
}

const clamp = (v: number, r: Range): number => Math.min(r.max, Math.max(r.min, v));

function checkNumber(
  path: string,
  value: unknown,
  range: Range | null,
  issues: ValidationIssue[],
): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    issues.push({ path, message: 'must be a finite number', severity: 'error' });
    return;
  }
  if (range && (value < range.min || value > range.max)) {
    issues.push({
      path,
      message: `outside ${range.min}..${range.max}; will be clamped`,
      severity: 'warning',
    });
  }
}

function checkFlower(f: FlowerParams, prefix: string, issues: ValidationIssue[]): void {
  checkNumber(`${prefix}.seed`, f.seed, null, issues);
  checkNumber(`${prefix}.petalCount`, f.petalCount, PARAM_RANGES.petalCount, issues);
  checkNumber(`${prefix}.petalCurl`, f.petalCurl, PARAM_RANGES.petalCurl, issues);
  checkNumber(`${prefix}.openness`, f.openness, PARAM_RANGES.openness, issues);
  checkNumber(`${prefix}.size`, f.size, PARAM_RANGES.size, issues);
  checkNumber(`${prefix}.stemHeight`, f.stemHeight, PARAM_RANGES.stemHeight, issues);
  checkNumber(`${prefix}.stemBend`, f.stemBend, PARAM_RANGES.stemBend, issues);
  checkNumber(`${prefix}.leafCount`, f.leafCount, PARAM_RANGES.leafCount, issues);
  checkNumber(`${prefix}.pointDensity`, f.pointDensity, PARAM_RANGES.pointDensity, issues);
}

function validateRequest(request: GenerationRequest): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (request.type === 'flower') {
    checkFlower(request.flower, 'flower', issues);
  } else if (request.type === 'bouquet') {
    const b = request.bouquet;
    checkNumber('bouquet.seed', b.seed, null, issues);
    checkNumber('bouquet.count', b.count, PARAM_RANGES.bouquetCount, issues);
    checkNumber('bouquet.spread', b.spread, PARAM_RANGES.spread, issues);
    checkNumber('bouquet.heightVariation', b.heightVariation, PARAM_RANGES.heightVariation, issues);
    checkNumber('bouquet.colorVariation', b.colorVariation, PARAM_RANGES.colorVariation, issues);
    checkFlower(b.template, 'bouquet.template', issues);
  } else {
    issues.push({ path: 'type', message: 'must be "flower" or "bouquet"', severity: 'error' });
  }
  return issues;
}

function parseHex(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m || !m[1]) return [0.9, 0.4, 0.6];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

interface PlacedFlower {
  density: number;
  size: number;
  headZ: number;
  x: number;
  y: number;
  color: [number, number, number];
}

function place(f: FlowerParams, x: number, y: number, heightFactor: number): PlacedFlower {
  const size = clamp(f.size, PARAM_RANGES.size);
  const stem = clamp(f.stemHeight, PARAM_RANGES.stemHeight);
  return {
    density: Math.round(clamp(f.pointDensity, PARAM_RANGES.pointDensity)),
    size,
    headZ: stem * size * heightFactor,
    x,
    y,
    color: parseHex(f.colorPrimary),
  };
}

function plan(request: GenerationRequest): { flowers: PlacedFlower[]; perFlower: number } {
  const flowers: PlacedFlower[] = [];
  if (request.type === 'flower') {
    flowers.push(place(request.flower, 0, 0, 1));
  } else {
    const b = request.bouquet;
    const count = Math.round(clamp(b.count, PARAM_RANGES.bouquetCount));
    const spread = clamp(b.spread, PARAM_RANGES.spread);
    const hv = clamp(b.heightVariation, PARAM_RANGES.heightVariation);
    for (let i = 0; i < count; i++) {
      const angle = i * 2.399963; // golden angle
      const r = spread * 0.9 * Math.sqrt(i / Math.max(count, 1));
      const hf = 1 - hv * 0.4 * ((i * 0.618) % 1);
      flowers.push(place(b.template, Math.cos(angle) * r, Math.sin(angle) * r, hf));
    }
  }
  const density = flowers.length > 0 ? (flowers[0] as PlacedFlower).density : 1;
  const perFlower = Math.min(
    Math.max(1, density * density * 20),
    Math.floor(LIMITS.maxPoints / Math.max(flowers.length, 1)),
  );
  return { flowers, perFlower };
}

function buildCloud(request: GenerationRequest): PointCloud {
  const { flowers, perFlower } = plan(request);
  const count = perFlower * flowers.length;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const tangents = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const partIds = new Uint8Array(count);
  const groupIds = new Uint16Array(count);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  let o = 0;
  flowers.forEach((fl, fi) => {
    const radius = 0.35 * fl.size;
    for (let k = 0; k < perFlower; k++, o++) {
      const ny = 1 - (2 * (k + 0.5)) / perFlower; // here "ny" is the Z component
      const ring = Math.sqrt(Math.max(1e-6, 1 - ny * ny));
      const phi = k * goldenAngle;
      const nx = Math.cos(phi) * ring;
      const nyy = Math.sin(phi) * ring;
      const nz = ny;
      positions[o * 3] = fl.x + nx * radius;
      positions[o * 3 + 1] = fl.y + nyy * radius;
      positions[o * 3 + 2] = fl.headZ + nz * radius;
      normals[o * 3] = nx;
      normals[o * 3 + 1] = nyy;
      normals[o * 3 + 2] = nz;
      // tangent = normalise(Z x normal) = (-ny, nx, 0) / ring: unit and perpendicular to the normal
      tangents[o * 3] = -nyy / ring;
      tangents[o * 3 + 1] = nx / ring;
      tangents[o * 3 + 2] = 0;
      colors[o * 3] = fl.color[0];
      colors[o * 3 + 1] = fl.color[1];
      colors[o * 3 + 2] = fl.color[2];
      uv[o * 2] = (((phi / (2 * Math.PI)) % 1) + 1) % 1;
      uv[o * 2 + 1] = (nz + 1) / 2;
      partIds[o] = PartId.Petal;
      groupIds[o] = fi;
    }
  });

  return { count, positions, normals, tangents, colors, uv, partIds, groupIds };
}

function defaultFlower(kind: FlowerKind): FlowerParams {
  return kind === 'rose'
    ? {
        kind: 'rose',
        seed: 1,
        petalCount: 24,
        petalCurl: 1,
        openness: 0.6,
        size: 1,
        stemHeight: 2,
        stemBend: 0.1,
        leafCount: 3,
        colorPrimary: '#d6336c',
        colorSecondary: '#f8a5c2',
        colorLeaf: '#2f7d32',
        colorCentre: '#f5c542',
        pointDensity: 7,
      }
    : {
        kind: 'lily',
        seed: 1,
        petalCount: 6,
        petalCurl: 1,
        openness: 0.9,
        size: 1,
        stemHeight: 2.5,
        stemBend: 0.15,
        leafCount: 4,
        colorPrimary: '#f4f1ea',
        colorSecondary: '#e07a5f',
        colorLeaf: '#3b7a3f',
        colorCentre: '#e9b44c',
        pointDensity: 7,
      };
}

function defaultBouquet(): BouquetParams {
  return {
    seed: 1,
    count: 7,
    template: defaultFlower('rose'),
    spread: 0.5,
    heightVariation: 0.3,
    colorVariation: 0.3,
  };
}

export const mockGeometry: GeometryEngine = {
  generate(request) {
    const issues = validateRequest(request);
    if (issues.some((i) => i.severity === 'error')) {
      throw new StudioError('INVALID_PARAM', 'Invalid generation request (mock).', issues);
    }
    return buildCloud(request);
  },
  estimatePointCount(request) {
    const { flowers, perFlower } = plan(request);
    return flowers.length * perFlower;
  },
  validate: validateRequest,
  defaultFlowerParams: defaultFlower,
  defaultBouquetParams: defaultBouquet,
};

// ---------------------------------------------------------------------------
// Renderer mock (2D canvas)
// ---------------------------------------------------------------------------

const MAX_DRAWN_POINTS = 8000;

export const mockCreateRenderer: CreateRenderer = (container, options) => {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new StudioError('WEBGL_UNAVAILABLE', 'Mock renderer could not get a 2D canvas context.');
  }
  canvas.style.cssText = 'display:block;width:100%;height:100%';
  container.appendChild(canvas);

  let style: RenderStyle = { ...DEFAULT_RENDER_STYLE };
  if (options?.initialStyle) {
    const m = options.initialStyle.mode;
    if (m === undefined || m === 'points') style = { ...style, ...options.initialStyle };
  }

  let disposed = false;
  let width = 1;
  let height = 1;
  let angle = 0;
  let cloud: PointCloud | null = null;
  let framed = false;
  let center: [number, number, number] = [0, 0, 0];
  let radius = 1;
  let drawStride = 1;
  let drawColors: string[] = [];
  const listeners = new Set<(s: RenderStats) => void>();

  function fit(): void {
    const r = container.getBoundingClientRect();
    width = Math.max(1, Math.floor(r.width));
    height = Math.max(1, Math.floor(r.height));
    canvas.width = width;
    canvas.height = height;
  }

  function frame(): void {
    if (!cloud) return;
    const c = cloud;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < c.count; i++) {
      const x = c.positions[i * 3] as number;
      const y = c.positions[i * 3 + 1] as number;
      const z = c.positions[i * 3 + 2] as number;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
    center = [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2];
    radius = Math.max(0.1, Math.max(maxX - minX, maxY - minY, maxZ - minZ) / 2);
    framed = true;
  }

  function draw(g: CanvasRenderingContext2D, w: number, h: number, transparent: boolean): void {
    g.clearRect(0, 0, w, h);
    if (!transparent) {
      g.fillStyle = style.background;
      g.fillRect(0, 0, w, h);
    }
    if (!cloud) return;
    const c = cloud;
    const scale = (0.42 * Math.min(w, h)) / radius;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const px = Math.max(1, style.pointSize * scale);
    for (let i = 0, d = 0; i < c.count; i += drawStride, d++) {
      const x = (c.positions[i * 3] as number) - center[0];
      const y = (c.positions[i * 3 + 1] as number) - center[1];
      const z = (c.positions[i * 3 + 2] as number) - center[2];
      const rx = x * cos - y * sin;
      const depth = x * sin + y * cos;
      g.globalAlpha = Math.max(0.15, 1 - style.depthFade * 0.5 * (1 + depth / radius));
      g.fillStyle = drawColors[d] ?? '#ffffff';
      g.fillRect(w / 2 + rx * scale, h / 2 - (z + depth * 0.35) * scale, px, px);
    }
    g.globalAlpha = 1;
  }

  fit();
  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
  observer?.observe(container);

  let frames = 0;
  let last = performance.now();
  let raf = requestAnimationFrame(function loop(now: number) {
    if (disposed) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (style.autoRotate) angle += style.autoRotateSpeed * dt;
    draw(ctx, width, height, false);
    frames++;
    raf = requestAnimationFrame(loop);
  });

  let statsAt = performance.now();
  const statsTimer = window.setInterval(() => {
    const now = performance.now();
    const fps = (frames * 1000) / Math.max(1, now - statsAt);
    frames = 0;
    statsAt = now;
    const stats: RenderStats = {
      fps: Math.round(fps),
      pointCount: cloud?.count ?? 0,
      drawCalls: 1,
      mode: style.mode,
    };
    listeners.forEach((cb) => cb(stats));
  }, 1000);

  const renderer: StudioRenderer = {
    setPointCloud(next) {
      if (disposed) return;
      if (next.count > LIMITS.maxPoints) {
        throw new StudioError(
          'POINT_LIMIT_EXCEEDED',
          `Point cloud has ${next.count} points; the limit is ${LIMITS.maxPoints}.`,
        );
      }
      cloud = next;
      drawStride = Math.max(1, Math.ceil(next.count / MAX_DRAWN_POINTS));
      drawColors = [];
      for (let i = 0; i < next.count; i += drawStride) {
        const r = Math.round((next.colors[i * 3] as number) * 255);
        const g = Math.round((next.colors[i * 3 + 1] as number) * 255);
        const b = Math.round((next.colors[i * 3 + 2] as number) * 255);
        drawColors.push(`rgb(${r},${g},${b})`);
      }
      if (!framed) frame();
    },
    setStyle(patch) {
      if (disposed) return;
      if (patch.mode === 'ascii' || patch.mode === 'words') {
        throw new StudioError(
          'NOT_IMPLEMENTED',
          `The mock renderer does not implement "${patch.mode}" mode.`,
        );
      }
      const next = { ...style, ...patch };
      next.lighting = Math.min(1, Math.max(0, next.lighting));
      next.depthFade = Math.min(1, Math.max(0, next.depthFade));
      next.pointSize = Math.min(0.2, Math.max(0.002, next.pointSize));
      style = next;
    },
    getStyle: () => style,
    resetCamera() {
      angle = 0;
      frame();
    },
    resize: fit,
    async exportImage(opts) {
      if (disposed) throw new StudioError('INTERNAL', 'Renderer is disposed.');
      const w = Math.max(1, Math.floor(opts?.width ?? width));
      const h = Math.max(1, Math.floor(opts?.height ?? height));
      const out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      const g = out.getContext('2d');
      if (!g) throw new StudioError('INTERNAL', 'Could not create an export canvas.');
      draw(g, w, h, opts?.transparent === true);
      return new Promise<Blob>((resolve, reject) => {
        out.toBlob(
          (blob) =>
            blob ? resolve(blob) : reject(new StudioError('INTERNAL', 'Could not encode PNG.')),
          'image/png',
        );
      });
    },
    onStats(callback) {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
    // Contract 1.2 methods. Like the real renderer's stubs for now: playAssembly and pluckPart
    // throw NOT_IMPLEMENTED, onPetalHover never fires. createFakeRenderer() below is the animated fake.
    playAssembly() {
      throw new StudioError('NOT_IMPLEMENTED', 'playAssembly is not implemented yet.');
    },
    pluckPart() {
      throw new StudioError('NOT_IMPLEMENTED', 'pluckPart is not implemented yet.');
    },
    restorePlucked() {},
    onPetalHover() {
      return () => {};
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      window.clearInterval(statsTimer);
      observer?.disconnect();
      listeners.clear();
      canvas.remove();
      cloud = null;
    },
  };

  return renderer;
};

// ---------------------------------------------------------------------------
// DOM-free fake renderer (for unit tests and the pluck / assembly UI)
// ---------------------------------------------------------------------------

export interface FakeRenderer extends StudioRenderer {
  /** Pretend the pointer rested on a petal (or left it with null). */
  emitHover(hover: PetalHover | null): void;
  /** Push stats to subscribers (plucked is filled in from the fake's own state). */
  emitStats(stats?: Partial<RenderStats>): void;
  readonly pluckedGroups: ReadonlySet<number>;
  /** Names of the contract-1.2 methods called, in order, e.g. "pluckPart:12". */
  readonly log: readonly string[];
}

/**
 * implemented=false behaves like the current real stubs (playAssembly and pluckPart throw
 * NOT_IMPLEMENTED); implemented=true pretends they work. 'ascii' and 'words' modes are refused
 * in both cases, like mockCreateRenderer.
 */
export function createFakeRenderer(
  options: { implemented?: boolean; refuseModes?: RenderMode[] } = {},
): FakeRenderer {
  const implemented = options.implemented ?? true;
  const refuseModes: RenderMode[] = options.refuseModes ?? ['ascii', 'words'];
  let style: RenderStyle = { ...DEFAULT_RENDER_STYLE };
  const plucked = new Set<number>();
  const log: string[] = [];
  const statsListeners = new Set<(s: RenderStats) => void>();
  const hoverListeners = new Set<(h: PetalHover | null) => void>();
  const notYet = (name: string): never => {
    throw new StudioError('NOT_IMPLEMENTED', `${name} is not implemented yet.`);
  };
  return {
    setPointCloud() {},
    setStyle(patch) {
      if (patch.mode && refuseModes.includes(patch.mode)) {
        throw new StudioError('NOT_IMPLEMENTED', `The fake renderer does not implement "${patch.mode}" mode.`);
      }
      style = { ...style, ...patch };
    },
    getStyle: () => style,
    resetCamera() {},
    resize() {},
    exportImage: async () => new Blob(['png'], { type: 'image/png' }),
    onStats(cb) {
      statsListeners.add(cb);
      return () => {
        statsListeners.delete(cb);
      };
    },
    playAssembly() {
      if (!implemented) notYet('playAssembly');
      log.push('playAssembly');
    },
    pluckPart(groupId) {
      if (!implemented) notYet('pluckPart');
      plucked.add(groupId);
      log.push(`pluckPart:${groupId}`);
    },
    restorePlucked() {
      plucked.clear();
      log.push('restorePlucked');
    },
    onPetalHover(cb) {
      hoverListeners.add(cb);
      return () => {
        hoverListeners.delete(cb);
      };
    },
    dispose() {
      statsListeners.clear();
      hoverListeners.clear();
    },
    emitHover(h) {
      hoverListeners.forEach((cb) => cb(h));
    },
    emitStats(extra = {}) {
      const s: RenderStats = { fps: 60, pointCount: 1000, drawCalls: 1, mode: style.mode, plucked: plucked.size, ...extra };
      statsListeners.forEach((cb) => cb(s));
    },
    pluckedGroups: plucked,
    log,
  };
}

/** The mock engine with the old "lily is not implemented" behaviour (for feature-detection tests). */
export const mockGeometryNoLily: GeometryEngine = {
  ...mockGeometry,
  validate(request) {
    const issues = mockGeometry.validate(request);
    const kind = request.type === 'flower' ? request.flower.kind : request.bouquet.template.kind;
    if (kind === 'lily') {
      issues.push({ path: 'flower.kind', message: "NOT_IMPLEMENTED: flower kind 'lily' is not implemented yet.", severity: 'warning' });
    }
    return issues;
  },
};
