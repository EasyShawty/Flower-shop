/**
 * ASCII mode (R2): pure functions, no three.js, no DOM, so `npm test` covers them in Node.
 *
 * Pipeline per frame (done on the CPU from the REAL 3D points, not from an image):
 *   1. AsciiRasterizer.run: project every point, bin it into a character cell, light it with the same
 *      formula as the points-mode vertex shader, keep the nearest depth per cell, then average only the
 *      points inside a depth slab behind that nearest depth (so hidden points never show).
 *   2. resolveCells: per cell pick a glyph from the ramp by brightness, thin far cells by depth, choose a colour.
 *
 * Cell shape: height = style.asciiCellPx, width = height * CELL_ASPECT (a typical monospace glyph is ~0.6 as wide as tall).
 */

/** Must match the constants in shaders.ts (a unit test checks the shader text). */
export const SHADE = { ambient: 0.45, diffuse: 0.75, rim: 0.2, rimPower: 3 } as const;
export const CELL_ASPECT = 0.6;

import { ASM, assemblyFade, assemblyOffsetInto, type AssemblyParams } from './assembly';
import { brushOffset, type BrushField } from './physics';

export type Rgb = readonly [number, number, number];

const clamp01 = (v: number): number => (v >= 1 ? 1 : v > 0 ? v : 0); // NaN -> 0

// ---------------------------------------------------------------------------
// Lighting (same maths as POINTS_VERTEX)
// ---------------------------------------------------------------------------

/**
 * Lighting multiplier for albedo. `ndotl` = dot(normal, toLight), `ndotv` = dot(normal, toViewer), both in view space.
 * Two-sided: a normal facing away from the viewer is flipped (which negates both dot products).
 */
export function litFactor(ndotl: number, ndotv: number, lighting: number): number {
  if (ndotv < 0) {
    ndotv = -ndotv;
    ndotl = -ndotl;
  }
  const diff = Math.max(ndotl, 0);
  const rim = Math.pow(1 - Math.max(ndotv, 0), SHADE.rimPower);
  const shade = SHADE.ambient + SHADE.diffuse * diff + SHADE.rim * rim;
  return 1 + (shade - 1) * clamp01(lighting); // mix(1, shade, lighting)
}

// ---------------------------------------------------------------------------
// Glyph selection, thinning, colour
// ---------------------------------------------------------------------------

/** Split a ramp into glyphs (by code point, so emoji/CJK ramps work). */
export function toGlyphs(ramp: string): string[] {
  return Array.from(ramp);
}

/** Index into a ramp of `n` glyphs for a brightness in 0..1 (dark -> light). Out-of-range and NaN are clamped. */
export function glyphIndex(brightness: number, n: number): number {
  if (n <= 1) return 0;
  return Math.min(n - 1, Math.floor(clamp01(brightness) * (n - 1) + 0.5));
}

export function glyphFor(brightness: number, glyphs: readonly string[]): string {
  return glyphs.length === 0 ? ' ' : glyphs[glyphIndex(brightness, glyphs.length)];
}

/** Deterministic hash of a cell coordinate to [0,1). */
export function hash01(x: number, y: number): number {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

/** 0 = at the near end of the cloud's depth range, 1 = at the far end. */
export function depthNorm(depth: number, near: number, far: number): number {
  return far > near ? clamp01((depth - near) / (far - near)) : 0;
}

/** Fraction of cells dropped at normalised depth `dn`: 0 at the front, up to 1.5*depthFade at the back. */
export function dropProbability(dn: number, depthFade: number): number {
  return clamp01(clamp01(dn) * clamp01(depthFade) * 1.5);
}

/**
 * Depth thinning. Cells are dropped by a fixed per-cell hash, so a cell kept at depth d is also kept at every
 * nearer depth (no flicker while rotating, and far areas simply look sparser).
 */
export function keepCell(col: number, row: number, dn: number, depthFade: number): boolean {
  return hash01(col, row) >= dropProbability(dn, depthFade);
}

/** Far cells are also a little dimmer so that they read as further away. */
export function dimmedBrightness(b: number, dn: number, depthFade: number): number {
  return clamp01(b) * (1 - 0.5 * clamp01(dn) * clamp01(depthFade));
}

/** 'mono': a light (or dark, on a light background) foreground blended from the background by brightness. */
export function monoColor(b: number, bg: Rgb): [number, number, number] {
  const luma = 0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2];
  const fg: Rgb = luma < 0.5 ? [0.93, 0.93, 0.97] : [0.05, 0.05, 0.08];
  const t = 0.35 + 0.65 * clamp01(b);
  return [bg[0] + (fg[0] - bg[0]) * t, bg[1] + (fg[1] - bg[1]) * t, bg[2] + (fg[2] - bg[2]) * t];
}

/** 4 bits per channel, so the canvas fillStyle changes rarely. */
export function quantKey(r: number, g: number, b: number): number {
  return (Math.round(clamp01(r) * 15) << 8) | (Math.round(clamp01(g) * 15) << 4) | Math.round(clamp01(b) * 15);
}
export function keyToCss(key: number): string {
  return '#' + key.toString(16).padStart(3, '0');
}

// ---------------------------------------------------------------------------
// Rasterising points into cells
// ---------------------------------------------------------------------------

export interface RasterInput {
  count: number;
  positions: ArrayLike<number>;
  normals: ArrayLike<number>;
  colors: ArrayLike<number>;
  /** Column-major 4x4 (THREE.Matrix4.elements): camera.matrixWorldInverse * object.matrixWorld. Rotation + translation only. */
  modelView: ArrayLike<number>;
  /** Column-major 4x4 perspective projection. */
  projection: ArrayLike<number>;
  /** Unit direction toward the key light, in VIEW space. */
  keyDirView: Rgb;
  /** Target size in the units you want cells in (CSS px on screen). */
  width: number;
  height: number;
  cellW: number;
  cellH: number;
  lighting: number;
  /** View-space depth behind the nearest point of a cell that still counts as the visible layer. */
  slab: number;
  /** Optional per-point flower slot and PartId (for tinting, thin-part rules and bending). */
  flowers?: ArrayLike<number>;
  parts?: ArrayLike<number>;
  /** Stem sway (same maths as the shader's bend). */
  bend?: { pivots: ArrayLike<number>; tilt: ArrayLike<number> };
  /** Optional brush touches (same maths as physics.brushOffset); `now` in seconds. */
  brush?: { field: BrushField; now: number };
  /** Optional per-point groupId, with groups marked 1 in `hiddenGroups` skipped (plucked petals) and `hiGroup` brightened. */
  groups?: ArrayLike<number>;
  hiddenGroups?: Uint8Array;
  hiGroup?: number;
  /** Assembly drift-in (same maths as the shader): `all` = every point (with per-point `delays`), else only flagged groups. */
  assembly?: { progress: number; params: AssemblyParams; all: boolean; delays?: ArrayLike<number>; groupFlags?: Uint8Array };
}

/** Extra points drawn together with the main ones (plucked petals, in model space, never assembled or hidden). */
export interface RasterExtra {
  count: number;
  positions: ArrayLike<number>;
  normals: ArrayLike<number>;
  colors: ArrayLike<number>;
  flowers?: ArrayLike<number>;
  parts?: ArrayLike<number>;
}

export interface CellGrid {
  cols: number;
  rows: number;
  /** Nearest view depth per cell (Infinity = empty). */
  depth: Float32Array;
  /** Number of visible-layer points accumulated per cell. */
  weight: Float32Array;
  /** Sums over the visible-layer points: brightness (max channel of lit colour) and lit r, g, b. */
  sumV: Float32Array;
  sumR: Float32Array;
  sumG: Float32Array;
  sumB: Float32Array;
  /** PartId of the nearest point per cell (255 = unknown / empty) and its flower slot. */
  part: Uint8Array;
  flower: Uint8Array;
  /** 1 = this cell is the far side of a depth jump (filled by flagDepthEdges). */
  edge: Uint8Array;
}

export class AsciiRasterizer {
  private cellIdx = new Int32Array(0);
  private depthP = new Float32Array(0);
  private vP = new Float32Array(0);
  private rP = new Float32Array(0);
  private gP = new Float32Array(0);
  private bP = new Float32Array(0);
  private grid: CellGrid = {
    cols: 0, rows: 0,
    depth: new Float32Array(0), weight: new Float32Array(0),
    sumV: new Float32Array(0), sumR: new Float32Array(0), sumG: new Float32Array(0), sumB: new Float32Array(0),
    part: new Uint8Array(0), flower: new Uint8Array(0), edge: new Uint8Array(0),
  };

  /** Returns a grid that is reused (overwritten) by the next call. */
  private asmTmp = [0, 0, 0, 1];

  run(inp: RasterInput, extra?: RasterExtra): CellGrid {
    const cols = Math.max(1, Math.ceil(inp.width / inp.cellW));
    const rows = Math.max(1, Math.ceil(inp.height / inp.cellH));
    const cells = cols * rows;
    const n = inp.count + (extra ? extra.count : 0);

    if (this.cellIdx.length < n) {
      this.cellIdx = new Int32Array(n);
      this.depthP = new Float32Array(n);
      this.vP = new Float32Array(n);
      this.rP = new Float32Array(n);
      this.gP = new Float32Array(n);
      this.bP = new Float32Array(n);
    }
    const g = this.grid;
    if (g.depth.length !== cells) {
      g.depth = new Float32Array(cells);
      g.weight = new Float32Array(cells);
      g.sumV = new Float32Array(cells);
      g.sumR = new Float32Array(cells);
      g.sumG = new Float32Array(cells);
      g.sumB = new Float32Array(cells);
      g.part = new Uint8Array(cells);
      g.flower = new Uint8Array(cells);
      g.edge = new Uint8Array(cells);
    }
    g.cols = cols;
    g.rows = rows;
    g.depth.fill(Infinity);
    g.weight.fill(0);
    g.sumV.fill(0);
    g.sumR.fill(0);
    g.sumG.fill(0);
    g.sumB.fill(0);
    g.part.fill(255);
    g.flower.fill(0);
    g.edge.fill(0);

    const m = inp.modelView, P = inp.projection;
    const [lx, ly, lz] = inp.keyDirView;
    const { width, height, cellW, cellH, lighting } = inp;
    const cellIdx = this.cellIdx, depthP = this.depthP;
    const brush = inp.brush && inp.brush.field.count > 0 ? inp.brush : null;
    const asm = inp.assembly && inp.assembly.progress < 1 ? inp.assembly : null;
    const hiGroup = inp.hiGroup ?? -1, hidden = inp.hiddenGroups, groupsIn = inp.groups;
    const tmp = this.asmTmp;

    // Pass 1: project, light, find the nearest depth per cell.
    const sources: Array<RasterInput | RasterExtra> = extra ? [inp, extra] : [inp];
    let base = 0;
    for (let si = 0; si < sources.length; si++) {
    const src = sources[si];
    const isMain = si === 0;
    const pos = src.positions, nor = src.normals, col = src.colors;
    const flowersIn = src.flowers, partsIn = src.parts;
    for (let li = 0; li < src.count; li++) {
      const i = base + li;
      const k = li * 3;
      cellIdx[i] = -1;
      const grp = isMain && groupsIn ? (groupsIn[li] as number) : -1;
      if (isMain && hidden && grp >= 0 && hidden[grp]) continue; // plucked: drawn through `extra` instead
      let px = pos[k], py = pos[k + 1], pz = pos[k + 2];
      let fade = 1;
      if (asm && isMain && (asm.all || (asm.groupFlags && grp >= 0 && asm.groupFlags[grp]))) {
        const delay = asm.all && asm.delays ? (asm.delays[li] as number) : 0;
        assemblyOffsetInto(tmp, li, delay, asm.all ? asm.progress : asm.progress * ASM.flight, asm.params);
        px += tmp[0]; py += tmp[1]; pz += tmp[2];
        fade = assemblyFade(tmp[3]);
        if (fade <= 0) continue; // not arrived yet: invisible
      }
      if (inp.bend && flowersIn && inp.parts?.[li] !== 5) { // the paper wrap stays still
        const f = flowersIn[li] as number, q = inp.bend.pivots;
        const h = Math.max(0, pz - q[f * 4 + 2]), w = h * h * q[f * 4 + 3];
        px += inp.bend.tilt[f * 2] * w; py += inp.bend.tilt[f * 2 + 1] * w;
      }
      let vx = m[0] * px + m[4] * py + m[8] * pz + m[12];
      let vy = m[1] * px + m[5] * py + m[9] * pz + m[13];
      const vz = m[2] * px + m[6] * py + m[10] * pz + m[14];
      const d = -vz;
      if (!(d > 1e-6)) continue; // behind the camera (also catches NaN)
      const cw = P[3] * vx + P[7] * vy + P[11] * vz + P[15];
      if (!(cw > 1e-6)) continue;
      let sx = ((P[0] * vx + P[4] * vy + P[8] * vz + P[12]) / cw * 0.5 + 0.5) * width;
      let sy = (1 - ((P[1] * vx + P[5] * vy + P[9] * vz + P[13]) / cw * 0.5 + 0.5)) * height;
      if (brush) {
        const [ox, oy] = brushOffset(brush.field, sx, sy, partsIn ? (partsIn[li] as number) : 0, grp < 0 ? 0 : grp, brush.now);
        if (ox !== 0 || oy !== 0) {
          vx += ox; vy += oy;
          sx = ((P[0] * vx + P[4] * vy + P[8] * vz + P[12]) / cw * 0.5 + 0.5) * width;
          sy = (1 - ((P[1] * vx + P[5] * vy + P[9] * vz + P[13]) / cw * 0.5 + 0.5)) * height;
        }
      }
      if (!(sx >= 0 && sx < width && sy >= 0 && sy < height)) continue;
      const c = Math.min(cols - 1, Math.floor(sx / cellW));
      const r = Math.min(rows - 1, Math.floor(sy / cellH));
      const idx = r * cols + c;

      // View-space normal (rotation only, so no inverse-transpose is needed).
      const nx = nor[k], ny = nor[k + 1], nz = nor[k + 2];
      const wx = m[0] * nx + m[4] * ny + m[8] * nz;
      const wy = m[1] * nx + m[5] * ny + m[9] * nz;
      const wz = m[2] * nx + m[6] * ny + m[10] * nz;
      const invLen = 1 / (Math.hypot(vx, vy, vz) || 1);
      const ndotv = -(vx * wx + vy * wy + vz * wz) * invLen;
      const ndotl = wx * lx + wy * ly + wz * lz;
      const f = litFactor(ndotl, ndotv, lighting);

      const hi = (grp >= 0 && grp === hiGroup ? 1.35 : 1) * fade;
      const lr = Math.min(1, col[k] * f * hi), lg = Math.min(1, col[k + 1] * f * hi), lb = Math.min(1, col[k + 2] * f * hi);
      cellIdx[i] = idx;
      depthP[i] = d;
      this.rP[i] = lr;
      this.gP[i] = lg;
      this.bP[i] = lb;
      this.vP[i] = Math.max(lr, lg, lb);
      if (d < g.depth[idx]) {
        g.depth[idx] = d;
        g.part[idx] = partsIn ? (partsIn[li] as number) : 255;
        g.flower[idx] = flowersIn ? (flowersIn[li] as number) : 0;
      }
    }
    base += src.count;
    }

    // Pass 2: accumulate only the visible layer of each cell.
    const slab = Math.max(0, inp.slab);
    for (let i = 0; i < n; i++) {
      const idx = cellIdx[i];
      if (idx < 0 || depthP[i] > g.depth[idx] + slab) continue;
      g.weight[idx] += 1;
      g.sumV[idx] += this.vP[i];
      g.sumR[idx] += this.rP[i];
      g.sumG[idx] += this.gP[i];
      g.sumB[idx] += this.bP[i];
    }
    return g;
  }
}

// ---------------------------------------------------------------------------
// Readability: depth edges and thin parts
// ---------------------------------------------------------------------------

export const PART_STEM = 1;
export const PART_LEAF = 2;
export const isThinPart = (part: number): boolean => part === PART_STEM || part === PART_LEAF;

/**
 * Marks cells on the FAR side of a depth jump: a filled neighbour (8-neighbourhood) is nearer by more than `frac` of the
 * scene depth range (far - near). Flags are written to grid.edge and returned. Depends only on the grid, so it is stable
 * from frame to frame.
 */
export function flagDepthEdges(grid: CellGrid, near: number, far: number, frac = 0.06): Uint8Array {
  const { cols, rows, depth, weight, edge } = grid;
  edge.fill(0);
  const thr = Math.max(0, frac * (far - near));
  if (!(thr > 0)) return edge;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (!(weight[i] > 0)) continue;
      const d = depth[i];
      let flagged = false;
      for (let dr = -1; dr <= 1 && !flagged; dr++) {
        const rr = r + dr;
        if (rr < 0 || rr >= rows) continue;
        for (let dc = -1; dc <= 1; dc++) {
          const cc = c + dc;
          if ((dr === 0 && dc === 0) || cc < 0 || cc >= cols) continue;
          const j = rr * cols + cc;
          if (weight[j] > 0 && d - depth[j] > thr) { flagged = true; break; }
        }
      }
      if (flagged) edge[i] = 1;
    }
  }
  return edge;
}

/**
 * Stems and leaves never break: an empty cell that sits between two filled cells of the same thin part (left/right,
 * up/down or either diagonal, i.e. a one-cell gap) is filled with their average. Reads the original grid and writes
 * afterwards, so the result does not depend on scan order. Returns the number of cells filled.
 */
export function fillThinGaps(grid: CellGrid): number {
  const { cols, rows, weight, part } = grid;
  const fills: number[] = []; // [target, a, b, ...]
  const pairs: ReadonlyArray<readonly [number, number]> = [[-1, 0], [0, -1], [-1, -1], [-1, 1]]; // (dr, dc); partner is the opposite
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (weight[i] > 0) continue;
      for (const [dr, dc] of pairs) {
        const r1 = r + dr, c1 = c + dc, r2 = r - dr, c2 = c - dc;
        if (r1 < 0 || r2 < 0 || r1 >= rows || r2 >= rows || c1 < 0 || c2 < 0 || c1 >= cols || c2 >= cols) continue;
        const a = r1 * cols + c1, b = r2 * cols + c2;
        if (weight[a] > 0 && weight[b] > 0 && part[a] === part[b] && isThinPart(part[a])) { fills.push(i, a, b); break; }
      }
    }
  }
  for (let k = 0; k < fills.length; k += 3) {
    const i = fills[k], a = fills[k + 1], b = fills[k + 2];
    const wa = grid.weight[a], wb = grid.weight[b];
    grid.weight[i] = 1;
    grid.depth[i] = Math.max(grid.depth[a], grid.depth[b]);
    grid.sumV[i] = (grid.sumV[a] / wa + grid.sumV[b] / wb) / 2;
    grid.sumR[i] = (grid.sumR[a] / wa + grid.sumR[b] / wb) / 2;
    grid.sumG[i] = (grid.sumG[a] / wa + grid.sumG[b] / wb) / 2;
    grid.sumB[i] = (grid.sumB[a] / wa + grid.sumB[b] / wb) / 2;
    grid.part[i] = grid.part[a];
    grid.flower[i] = grid.flower[a];
  }
  return fills.length / 3;
}

export const LEAF_GLYPHS = [':', 'v', 'v', 'V', 'W'] as const;
export const isHeadPart = (part: number): boolean => part === 0 || part === 3 || part === 4;

/** A stem cell is drawn as the line it belongs to: | - / or \, from its stem neighbours. */
export function stemGlyph(grid: CellGrid, col: number, row: number): string {
  const at = (dc: number, dr: number): number => {
    const c = col + dc, r = row + dr;
    if (c < 0 || r < 0 || c >= grid.cols || r >= grid.rows) return 0;
    const i = r * grid.cols + c;
    return grid.weight[i] > 0 && grid.part[i] === PART_STEM ? 1 : 0;
  };
  const vertical = at(0, -1) + at(0, 1), horizontal = at(-1, 0) + at(1, 0);
  const rising = at(1, -1) + at(-1, 1), falling = at(-1, -1) + at(1, 1);
  const best = Math.max(vertical, horizontal, rising, falling);
  if (best === 0 || best === vertical) return '|';
  if (best === rising) return '/';
  if (best === falling) return '\\';
  return '-';
}

function touchesHead(grid: CellGrid, col: number, row: number): boolean {
  for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const c = col + dc, r = row + dr;
    if (c < 0 || r < 0 || c >= grid.cols || r >= grid.rows) continue;
    const i = r * grid.cols + c;
    if (grid.weight[i] > 0 && isHeadPart(grid.part[i])) return true;
  }
  return false;
}

/**
 * Marks the cells to leave empty so neighbouring heads read as separate shapes: a head cell that touches (4-neighbour)
 * a head cell of ANOTHER flower which is nearer gives up its place (ties: the higher flower slot gives way).
 */
export function headGaps(grid: CellGrid): Uint8Array {
  const { cols, rows, weight, part, flower, depth } = grid;
  const out = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (!(weight[i] > 0) || !isHeadPart(part[i])) continue;
      for (const j of [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, r > 0 ? i - cols : -1, r < rows - 1 ? i + cols : -1]) {
        if (j < 0 || !(weight[j] > 0) || !isHeadPart(part[j]) || flower[j] === flower[i]) continue;
        if (depth[j] < depth[i] || (depth[j] === depth[i] && flower[j] < flower[i])) { out[i] = 1; break; }
      }
    }
  }
  return out;
}

export const EDGE_DIM = 0.65;
export const EDGE_STEPS = 2;
export const TINT = 0.08;
/** Lightness multiplier for a flower slot: +8% for even ids, -8% for odd ids, so touching neighbours differ. */
export const flowerTint = (slot: number): number => 1 + (slot & 1 ? -TINT : TINT);
/** Thin parts never fall below this brightness, so they always get a visible glyph. */
export const THIN_MIN_BRIGHTNESS = 0.3;

// ---------------------------------------------------------------------------
// Cells -> glyphs
// ---------------------------------------------------------------------------

export interface ResolveOptions {
  glyphs: readonly string[];
  depthFade: number;
  /** View distances that bound the cloud (used to normalise depth for thinning). */
  near: number;
  far: number;
  colorMode: 'mono' | 'source';
  bg: Rgb;
  /** Readability options (all off when omitted, which keeps the v1.1 behaviour). */
  /** Brightness is multiplied by (1 - depthContrast * normalisedDepth): nearer is brighter. */
  depthContrast?: number;
  /** Stretch brightness: b' = clamp((b - 0.1) / 0.8). */
  stretch?: boolean;
  /** Apply the +-8% per-flower tint (uses grid.flower). */
  tintFlowers?: boolean;
  /** Use grid.edge: far side of a depth jump gets colour x0.65 and a ramp 2 steps lower. */
  edges?: boolean;
  /** Thin parts (stem/leaf, from grid.part) skip depth thinning and always show a non-blank glyph. */
  protectThin?: boolean;
  /** Draw heads, leaves and stems with different characters: stems as lines, leaves from their own ramp. */
  shapes?: boolean;
  /** Cells to leave empty (from headGaps). */
  gaps?: Uint8Array;
  /** Time in seconds. When set, glyphs ripple along the ramp and a light pulse travels down the flower. */
  flow?: number;
  /** Flower heads skip depth thinning and never fall below HEAD_MIN_BRIGHTNESS, so the shape stays solid. */
  solidHeads?: boolean;
}

export const HEAD_MIN_BRIGHTNESS = 0.45;

/**
 * Data-stream motion for one cell: `step` shifts the ramp index by -1, 0 or +1, `glow` (>= 1) is a narrow bright band.
 * Only the look of a filled cell changes, never which cells are filled, so the silhouette holds still.
 */
export function flowAt(col: number, row: number, t: number): { step: number; glow: number } {
  const stream = hash01(col, 7);
  const step = Math.round(Math.sin(2 * Math.PI * (t * (0.9 + 0.6 * stream) - row * 0.13 + stream)));
  const band = Math.max(0, Math.sin(2 * Math.PI * (t * 0.55 - row * 0.055 - col * 0.012)));
  return { step, glow: 1 + 0.55 * Math.pow(band, 8) };
}

export type CellVisitor = (col: number, row: number, glyph: string, r: number, g: number, b: number) => void;

/** Calls `visit` for every cell that should show a visible glyph. Returns how many were visited. */
export function resolveCells(grid: CellGrid, o: ResolveOptions, visit: CellVisitor): number {
  let shown = 0;
  const { cols, rows } = grid;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const idx = row * cols + col;
      const w = grid.weight[idx];
      if (!(w > 0)) continue;
      const dn = depthNorm(grid.depth[idx], o.near, o.far);
      const thin = !!o.protectThin && isThinPart(grid.part[idx]);
      const head = !!o.solidHeads && isHeadPart(grid.part[idx]);
      if (!thin && !head && !keepCell(col, row, dn, o.depthFade)) continue;
      let b = grid.sumV[idx] / w;
      if (o.stretch) b = clamp01((b - 0.1) / 0.8);
      if (o.depthContrast) b *= 1 - o.depthContrast * dn;
      b = dimmedBrightness(b, dn, o.depthFade);
      let colourMul = 1;
      if (o.tintFlowers) {
        const t = flowerTint(grid.flower[idx]);
        b = clamp01(b * t);
        colourMul *= t;
      }
      const isEdge = !!o.edges && grid.edge[idx] === 1;
      if (isEdge) colourMul *= EDGE_DIM;
      if (thin) b = Math.max(b, THIN_MIN_BRIGHTNESS);
      if (head) b = Math.max(b, HEAD_MIN_BRIGHTNESS);
      const fl = o.flow === undefined ? null : flowAt(col, row, o.flow);
      let gi = glyphIndex(b, o.glyphs.length);
      if (isEdge) gi = Math.max(0, gi - EDGE_STEPS);
      if (thin && o.glyphs.length > 1) gi = Math.max(gi, 1);
      if (fl && o.glyphs.length > 2) gi = Math.max(1, Math.min(o.glyphs.length - 1, gi + fl.step));
      let glyph = o.glyphs.length === 0 ? ' ' : o.glyphs[gi];
      const part = grid.part[idx];
      if (o.shapes) {
        if (o.gaps && o.gaps[idx] === 1) continue; // a clear line between neighbouring heads
        if (part === PART_STEM) glyph = stemGlyph(grid, col, row);
        else if (part === PART_LEAF) glyph = LEAF_GLYPHS[Math.max(0, Math.min(LEAF_GLYPHS.length - 1, glyphIndex(b, LEAF_GLYPHS.length) + (fl ? fl.step : 0)))];
        if (isThinPart(part) && touchesHead(grid, col, row)) colourMul *= 0.55;
      }
      if (glyph.trim() === '') continue;
      let r: number, g: number, bl: number;
      if (o.colorMode === 'mono') {
        [r, g, bl] = monoColor(b, o.bg);
        r *= isEdge ? EDGE_DIM : 1; g *= isEdge ? EDGE_DIM : 1; bl *= isEdge ? EDGE_DIM : 1;
      } else {
        const fade = dn * clamp01(o.depthFade) * 0.5;
        r = ((grid.sumR[idx] / w) * (1 - fade) + o.bg[0] * fade) * colourMul;
        g = ((grid.sumG[idx] / w) * (1 - fade) + o.bg[1] * fade) * colourMul;
        bl = ((grid.sumB[idx] / w) * (1 - fade) + o.bg[2] * fade) * colourMul;
      }
      if (head && o.colorMode === 'source') {
        // lift dim petals toward full strength without changing their hue
        const top = Math.max(r, g, bl);
        if (top > 0 && top < 0.6) { const k = 0.6 / top; r *= k; g *= k; bl *= k; }
      }
      // outline the flower: cells on the edge of the shape are drawn brighter
      const edge = head && (col === 0 || row === 0 || col === grid.cols - 1 || row === grid.rows - 1 ||
        grid.part[idx - 1] === 255 || grid.part[idx + 1] === 255);
      if (edge) { r = clamp01(r * 1.35); g = clamp01(g * 1.35); bl = clamp01(bl * 1.35); }
      if (fl) { r = clamp01(r * fl.glow); g = clamp01(g * fl.glow); bl = clamp01(bl * fl.glow); }
      visit(col, row, glyph, r, g, bl);
      shown++;
    }
  }
  return shown;
}
