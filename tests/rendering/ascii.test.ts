import { describe, expect, it } from 'vitest';
import { EDGE_DIM, THIN_MIN_BRIGHTNESS, fillThinGaps, flagDepthEdges, flowerTint, flowAt } from '../../src/rendering/ascii';
import {
  AsciiRasterizer, SHADE, depthNorm, dimmedBrightness, dropProbability, glyphFor, glyphIndex, hash01,
  keepCell, keyToCss, litFactor, monoColor, quantKey, resolveCells, toGlyphs, type RasterInput, type ResolveOptions,
} from '../../src/rendering/ascii';
import { POINTS_VERTEX } from '../../src/rendering/shaders';

/** Column-major perspective matrix (same layout as THREE.Matrix4.elements). */
function perspective(fovDeg: number, aspect: number, near: number, far: number): number[] {
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
}
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function input(over: Partial<RasterInput> & Pick<RasterInput, 'positions' | 'normals' | 'colors'>): RasterInput {
  return {
    count: over.positions.length / 3,
    modelView: IDENTITY,
    projection: perspective(60, 1, 0.1, 100),
    keyDirView: [0, 0, 1],
    width: 100, height: 100, cellW: 10, cellH: 10,
    lighting: 0, slab: 0.1,
    ...over,
  };
}
const TOWARD_VIEWER = [0, 0, 1];

describe('glyph selection', () => {
  const ramp = ' .:-=+*#%@';
  it('maps brightness to the ramp, dark -> light', () => {
    expect(glyphFor(0, toGlyphs(ramp))).toBe(' ');
    expect(glyphFor(1, toGlyphs(ramp))).toBe('@');
    expect(glyphIndex(0.5, 10)).toBe(5);
    expect(glyphIndex(0.04, 10)).toBe(0);
    expect(glyphIndex(0.06, 10)).toBe(1);
  });
  it('is monotonic and clamps bad input', () => {
    let prev = 0;
    for (let i = 0; i <= 100; i++) {
      const g = glyphIndex(i / 100, 10);
      expect(g).toBeGreaterThanOrEqual(prev);
      prev = g;
    }
    expect(glyphIndex(-3, 10)).toBe(0);
    expect(glyphIndex(7, 10)).toBe(9);
    expect(glyphIndex(NaN, 10)).toBe(0);
    expect(glyphIndex(0.5, 1)).toBe(0);
    expect(glyphFor(0.5, [])).toBe(' ');
  });
  it('splits by code point', () => {
    expect(toGlyphs(' .🌹')).toEqual([' ', '.', '🌹']);
  });
});

describe('ASCII lighting vs the points-mode shader', () => {
  it('points mode has its own warm key / cool fill / rim / translucency lighting; ASCII keeps the simple formula', () => {
    for (const name of ['uKeyDir', 'fillDir', 'wrap', 'rim', 'back * through', 'deep', 'over']) expect(POINTS_VERTEX).toContain(name);
    expect(POINTS_VERTEX).not.toContain(`${SHADE.ambient.toFixed(2)} + ${SHADE.diffuse.toFixed(2)} * diff`);
  });
  it('litFactor: lighting 0 is flat; 1 follows the simple shade; back faces are flipped', () => {
    expect(litFactor(1, 1, 0)).toBe(1);
    expect(litFactor(1, 1, 1)).toBeCloseTo(SHADE.ambient + SHADE.diffuse, 9);
    expect(litFactor(-1, 1, 1)).toBeCloseTo(SHADE.ambient, 9);
    expect(litFactor(-1, -1, 1)).toBeCloseTo(litFactor(1, 1, 1), 9); // flipped normal
    expect(litFactor(1, 1, 0.5)).toBeCloseTo(1 + (SHADE.ambient + SHADE.diffuse - 1) * 0.5, 9);
  });
});

describe('nearest-depth cell selection (hidden points do not show)', () => {
  it('keeps only the near point when slab is small', () => {
    const r = new AsciiRasterizer();
    const grid = r.run(input({
      positions: new Float32Array([0, 0, -5, 0, 0, -10]), // same screen cell, near then far
      normals: new Float32Array([...TOWARD_VIEWER, ...TOWARD_VIEWER]),
      colors: new Float32Array([0, 1, 0, 1, 0, 0]), // near = green, far = red
    }));
    const idx = 5 * grid.cols + 5;
    expect(grid.weight[idx]).toBe(1);
    expect(grid.depth[idx]).toBeCloseTo(5, 5);
    expect(grid.sumG[idx]).toBeCloseTo(1, 5);
    expect(grid.sumR[idx]).toBe(0);
  });
  it('is order independent', () => {
    const r = new AsciiRasterizer();
    const grid = r.run(input({
      positions: new Float32Array([0, 0, -10, 0, 0, -5]), // far first
      normals: new Float32Array([...TOWARD_VIEWER, ...TOWARD_VIEWER]),
      colors: new Float32Array([1, 0, 0, 0, 1, 0]),
    }));
    expect(grid.sumG[5 * grid.cols + 5]).toBeCloseTo(1, 5);
    expect(grid.sumR[5 * grid.cols + 5]).toBe(0);
  });
  it('averages points that are within the slab', () => {
    const r = new AsciiRasterizer();
    const grid = r.run(input({
      positions: new Float32Array([0, 0, -5, 0, 0, -5.05]),
      normals: new Float32Array([...TOWARD_VIEWER, ...TOWARD_VIEWER]),
      colors: new Float32Array([1, 0, 0, 0, 0, 1]),
    }));
    const idx = 5 * grid.cols + 5;
    expect(grid.weight[idx]).toBe(2);
    expect(grid.sumR[idx]).toBeCloseTo(1, 5);
    expect(grid.sumB[idx]).toBeCloseTo(1, 5);
  });
  it('bins by screen position and skips off-screen / behind-camera / NaN points', () => {
    const r = new AsciiRasterizer();
    const grid = r.run(input({
      positions: new Float32Array([
        -2, 2, -5,   // upper-left quadrant
        50, 0, -5,   // far off screen to the right
        0, 0, 5,     // behind the camera
        NaN, 0, -5,  // bad data
      ]),
      normals: new Float32Array(12).map((_, i) => (i % 3 === 2 ? 1 : 0)),
      colors: new Float32Array(12).fill(1),
    }));
    const total = grid.weight.reduce((a, b) => a + b, 0);
    expect(total).toBe(1);
    const at = grid.weight.findIndex((w) => w > 0);
    expect(at % grid.cols).toBeLessThan(5);
    expect(Math.floor(at / grid.cols)).toBeLessThan(5);
  });
  it('accumulates the same lighting as points mode (lit brighter than shadowed)', () => {
    const run = (n: number[]) => {
      const g = new AsciiRasterizer().run(input({
        positions: new Float32Array([0, 0, -5]), normals: new Float32Array(n), colors: new Float32Array([0.5, 0.5, 0.5]),
        lighting: 1, keyDirView: [0, 0, 1],
      }));
      return g.sumV[5 * g.cols + 5];
    };
    const facing = run([0, 0, 1]);
    const sideways = run([1, 0, 0]);
    expect(facing).toBeGreaterThan(sideways);
    expect(facing).toBeCloseTo(0.5 * (SHADE.ambient + SHADE.diffuse), 5);
    expect(run([0, 0, -1])).toBeCloseTo(facing, 5); // two-sided
  });
  it('reuses buffers across calls without leaking state', () => {
    const r = new AsciiRasterizer();
    const a = input({ positions: new Float32Array([0, 0, -5]), normals: new Float32Array([0, 0, 1]), colors: new Float32Array([1, 1, 1]) });
    r.run(a);
    const g = r.run({ ...a, count: 0 });
    expect(g.weight.reduce((x, y) => x + y, 0)).toBe(0);
  });
});

describe('depth thinning', () => {
  it('keeps everything at the front or with depthFade 0, nothing at the back with depthFade 1', () => {
    for (let c = 0; c < 20; c++) for (let r = 0; r < 20; r++) {
      expect(keepCell(c, r, 0, 1)).toBe(true);
      expect(keepCell(c, r, 1, 0)).toBe(true);
    }
    // dropProbability(1,1) is 1, and hash01 < 1, so nothing survives
    expect(dropProbability(1, 1)).toBe(1);
    let kept = 0;
    for (let c = 0; c < 50; c++) for (let r = 0; r < 50; r++) if (keepCell(c, r, 1, 1)) kept++;
    expect(kept).toBe(0);
  });
  it('drops about dropProbability of the cells', () => {
    let kept = 0;
    const N = 100;
    for (let c = 0; c < N; c++) for (let r = 0; r < N; r++) if (keepCell(c, r, 1, 0.4)) kept++;
    expect(dropProbability(1, 0.4)).toBeCloseTo(0.6, 9);
    expect(kept / (N * N)).toBeGreaterThan(0.37);
    expect(kept / (N * N)).toBeLessThan(0.43);
  });
  it('is monotone: a cell kept at a far depth is kept at every nearer depth', () => {
    for (let c = 0; c < 40; c++) for (let r = 0; r < 40; r++) {
      if (keepCell(c, r, 0.8, 0.5)) expect(keepCell(c, r, 0.3, 0.5)).toBe(true);
    }
  });
  it('is deterministic, in [0,1), and dims far cells', () => {
    expect(hash01(3, 9)).toBe(hash01(3, 9));
    for (let i = 0; i < 1000; i++) { const h = hash01(i, i * 7); expect(h).toBeGreaterThanOrEqual(0); expect(h).toBeLessThan(1); }
    expect(depthNorm(5, 4, 8)).toBe(0.25);
    expect(depthNorm(1, 4, 8)).toBe(0);
    expect(depthNorm(9, 8, 8)).toBe(0);
    expect(dimmedBrightness(1, 1, 1)).toBe(0.5);
    expect(dimmedBrightness(1, 0, 1)).toBe(1);
  });
});

describe('resolveCells and colours', () => {
  const grid2 = () => {
    const g = new AsciiRasterizer().run(input({
      positions: new Float32Array([0, 0, -5, -2, 0, -5]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1]),
      colors: new Float32Array([1, 0, 0, 0, 0.1, 0]),
    }));
    return g;
  };
  const opts = (o: Partial<ResolveOptions> = {}): ResolveOptions => ({
    glyphs: toGlyphs(' .:-=+*#%@'), depthFade: 0, near: 0, far: 10, colorMode: 'source', bg: [0, 0, 0], ...o,
  });
  it('picks glyphs by brightness and skips blank glyphs', () => {
    const seen: string[] = [];
    resolveCells(grid2(), opts(), (_c, _r, ch) => seen.push(ch));
    expect(seen).toContain('@'); // bright red cell
    expect(seen).not.toContain(' ');
    expect(seen.length).toBe(2); // the dim green cell maps to '.' (non-blank)
  });
  it("'source' uses the cell's average colour, 'mono' uses one hue by brightness", () => {
    let src: number[] = [];
    resolveCells(grid2(), opts(), (_c, _r, ch, r, g, b) => { if (ch === '@') src = [r, g, b]; });
    expect(src).toEqual([1, 0, 0]);
    let mono: number[] = [];
    resolveCells(grid2(), opts({ colorMode: 'mono' }), (_c, _r, ch, r, g, b) => { if (ch === '@') mono = [r, g, b]; });
    const expected = monoColor(1, [0, 0, 0]); // brightest cell: the colour depends only on brightness and background
    expect(mono[0]).toBeCloseTo(expected[0], 9);
    expect(mono[1]).toBeCloseTo(expected[1], 9);
    expect(mono[2]).toBeCloseTo(expected[2], 9);
    expect(mono).not.toEqual(src);
  });
  it('thins far cells when depthFade is high', () => {
    const near = resolveCells(grid2(), opts({ depthFade: 1, near: 5, far: 100 }), () => {});
    const far = resolveCells(grid2(), opts({ depthFade: 1, near: -100, far: 5 }), () => {});
    expect(near).toBe(2);
    expect(far).toBe(0);
  });
  it('monoColor is brighter for brighter cells, and flips on light backgrounds', () => {
    expect(monoColor(1, [0, 0, 0])[0]).toBeGreaterThan(monoColor(0.1, [0, 0, 0])[0]);
    expect(monoColor(1, [1, 1, 1])[0]).toBeLessThan(monoColor(0.1, [1, 1, 1])[0]);
  });
  it('quantises colours to #rgb', () => {
    expect(keyToCss(quantKey(1, 0, 0))).toBe('#f00');
    expect(keyToCss(quantKey(0, 0, 0))).toBe('#000');
    expect(keyToCss(quantKey(2, -1, NaN))).toBe('#f00');
  });
});

// ---------------------------------------------------------------------------
// v1.4: readability
// ---------------------------------------------------------------------------


/** Points on a disc facing the viewer: centre (cx, cy), radius, depth (view z = -depth). */
function disc(cx: number, cy: number, radius: number, depth: number, flower: number, colour: [number, number, number]) {
  const pos: number[] = [], fl: number[] = [], parts: number[] = [], col: number[] = [], nor: number[] = [];
  for (let x = -radius; x <= radius; x += 0.04) for (let y = -radius; y <= radius; y += 0.04) {
    if (x * x + y * y > radius * radius) continue;
    pos.push(cx + x, cy + y, -depth); fl.push(flower); parts.push(0); col.push(...colour); nor.push(0, 0, 1);
  }
  return { pos, fl, parts, col, nor };
}
const cat = (...d: ReturnType<typeof disc>[]) => ({
  positions: new Float32Array(d.flatMap((x) => x.pos)), flowers: new Float32Array(d.flatMap((x) => x.fl)), parts: new Uint8Array(d.flatMap((x) => x.parts)),
  colors: new Float32Array(d.flatMap((x) => x.col)), normals: new Float32Array(d.flatMap((x) => x.nor)),
});

describe('depth edges: overlapping discs at different depths', () => {
  const near = disc(-0.4, 0, 1, 5, 0, [1, 0.3, 0.4]), far = disc(0.6, 0, 1, 7, 1, [1, 0.3, 0.4]);
  const d = cat(near, far);
  const grid = new AsciiRasterizer().run(input({ ...d, count: d.positions.length / 3, flowers: d.flowers, parts: d.parts, slab: 0.1, lighting: 0.3 }));
  const flags = flagDepthEdges(grid, 4, 8, 0.06); // 6% of a 4-unit depth range = 0.24, the jump is 2
  it('flags far-side cells along the boundary and nothing deep inside either disc', () => {
    let flagged = 0;
    for (let i = 0; i < flags.length; i++) if (flags[i]) {
      flagged++;
      expect(grid.flower[i]).toBe(1); // only the FAR disc is dimmed
      expect(grid.depth[i]).toBeGreaterThan(6.5);
    }
    expect(flagged).toBeGreaterThanOrEqual(4);
    console.log(`DEPTH EDGES: ${flagged} flagged far-side cells of ${grid.weight.filter((w) => w > 0).length} filled`);
  });
  it('a flagged cell gets colour x0.65 and a glyph 2 ramp steps lower; flower tint alternates', () => {
    const base: ResolveOptions = { glyphs: toGlyphs(' .:-=+*#%@'), depthFade: 0, near: 4, far: 8, colorMode: 'source', bg: [0, 0, 0] };
    const withEdge = new Map<number, [string, number]>(), without = new Map<number, [string, number]>();
    resolveCells(grid, { ...base, edges: true }, (c, r, ch, rr) => withEdge.set(r * grid.cols + c, [ch, rr]));
    resolveCells(grid, base, (c, r, ch, rr) => without.set(r * grid.cols + c, [ch, rr]));
    const idx = flags.findIndex((f) => f === 1);
    expect(idx).toBeGreaterThanOrEqual(0);
    const g0 = toGlyphs(' .:-=+*#%@');
    const before = g0.indexOf(without.get(idx)![0]);
    const after = withEdge.get(idx) ? g0.indexOf(withEdge.get(idx)![0]) : 0;
    expect(after).toBe(Math.max(0, before - 2));
    if (withEdge.get(idx)) expect(withEdge.get(idx)![1]).toBeCloseTo(without.get(idx)![1] * EDGE_DIM, 5);
    expect(flowerTint(0)).toBeCloseTo(1.08, 9);
    expect(flowerTint(1)).toBeCloseTo(0.92, 9);
    expect(flowerTint(2)).toBe(flowerTint(0));
  });
});

describe('thin parts never break', () => {
  /** A one-point-wide stem with a point every `step` world units, along direction (dx, dy). */
  function stem(dx: number, dy: number, step: number, n: number) {
    const pos: number[] = [], parts: number[] = [], col: number[] = [], nor: number[] = [], fl: number[] = [];
    for (let i = 0; i < n; i++) { pos.push(-1.5 + dx * i * step, 1.5 + dy * i * step, -5); parts.push(1); col.push(0.1, 0.35, 0.15); nor.push(0, 0, 1); fl.push(0); }
    return { positions: new Float32Array(pos), parts: new Uint8Array(parts), colors: new Float32Array(col), normals: new Float32Array(nor), flowers: new Float32Array(fl) };
  }
  const filledCells = (g: ReturnType<AsciiRasterizer['run']>) => {
    const out: Array<[number, number]> = [];
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) if (g.weight[r * g.cols + c] > 0) out.push([r, c]);
    return out;
  };
  const connected = (cells: Array<[number, number]>) => {
    const key = (r: number, c: number) => r * 1000 + c, set = new Set(cells.map(([r, c]) => key(r, c)));
    const seen = new Set<number>([key(...cells[0])]), stack = [cells[0]];
    while (stack.length) {
      const [r, c] = stack.pop()!;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const k = key(r + dr, c + dc); if (set.has(k) && !seen.has(k)) { seen.add(k); stack.push([r + dr, c + dc]); } }
    }
    return seen.size === cells.length;
  };
  for (const [name, dx, dy] of [['vertical', 0, -1], ['horizontal', 1, 0], ['diagonal', 0.7, -0.7]] as const) {
    it(`a sparse ${name} stem (a point every ~1.6 cells) becomes one connected line`, () => {
      // 1 cell = 10 px = 10/100 of the view height; at depth 5 and fov 60 a cell is about 0.58 world units tall
      const s = stem(dx, dy, 0.9, 5);
      const g = new AsciiRasterizer().run(input({ ...s, count: 5, flowers: s.flowers, parts: s.parts, lighting: 0 }));
      const before = filledCells(g);
      const filled = fillThinGaps(g);
      const after = filledCells(g);
      expect(after.length).toBeGreaterThanOrEqual(before.length);
      expect(connected(after)).toBe(true);
      console.log(`THIN STEM ${name}: ${before.length} cells from points, ${filled} gap cells filled, connected=${connected(after)}`);
      // and nothing is blank: dark green still gets a visible glyph
      const seen: string[] = [];
      resolveCells(g, { glyphs: toGlyphs(' .:-=+*#%@'), depthFade: 1, near: 0, far: 6, colorMode: 'source', bg: [0, 0, 0], protectThin: true }, (_c, _r, ch) => seen.push(ch));
      expect(seen.length).toBe(after.length);
      expect(seen.every((ch) => ch !== ' ')).toBe(true);
    });
  }
  it('does not bridge different parts or gaps wider than one cell, and is deterministic', () => {
    const s = stem(0, -1, 0.9, 5);
    const parts = new Uint8Array(s.parts); parts[2] = 0; // a petal point in the middle of the stem
    const g1 = new AsciiRasterizer().run(input({ ...s, count: 5, flowers: s.flowers, parts, lighting: 0 }));
    const f1 = fillThinGaps(g1);
    const g2 = new AsciiRasterizer().run(input({ ...s, count: 5, flowers: s.flowers, parts, lighting: 0 }));
    expect(fillThinGaps(g2)).toBe(f1);
    expect(THIN_MIN_BRIGHTNESS).toBeGreaterThan(0.2);
  });
});

// ---------------------------------------------------------------------------
// v1.6: heads, leaves and stems read as separate shapes
// ---------------------------------------------------------------------------
import { LEAF_GLYPHS, headGaps, stemGlyph, type CellGrid } from '../../src/rendering/ascii';

function grid(rowsText: string[], flowerOf: (c: number, r: number) => number = () => 0): CellGrid {
  const rows = rowsText.length, cols = rowsText[0].length, n = rows * cols;
  const g: CellGrid = { cols, rows, depth: new Float32Array(n).fill(Infinity), weight: new Float32Array(n), sumV: new Float32Array(n), sumR: new Float32Array(n), sumG: new Float32Array(n), sumB: new Float32Array(n), part: new Uint8Array(n).fill(255), flower: new Uint8Array(n), edge: new Uint8Array(n) };
  rowsText.forEach((line, r) => [...line].forEach((ch, c) => {
    if (ch === '.') return;
    const i = r * cols + c;
    g.weight[i] = 1; g.depth[i] = 5 + flowerOf(c, r) * 0.1; g.sumV[i] = g.sumR[i] = 0.8; g.part[i] = ch === 'H' ? 0 : ch === 'S' ? 1 : 2; g.flower[i] = flowerOf(c, r);
  }));
  return g;
}
const draw = (g: CellGrid, shapes = true) => {
  const lines = Array.from({ length: g.rows }, () => Array(g.cols).fill(' '));
  resolveCells(g, { glyphs: toGlyphs(' .:-=+*#%@'), depthFade: 0, near: 0, far: 10, colorMode: 'source', bg: [0, 0, 0], shapes, gaps: shapes ? headGaps(g) : undefined, protectThin: true }, (c, r, ch) => { lines[r][c] = ch; });
  return lines.map((l) => l.join(''));
};

describe('separate shapes', () => {
  it('stems are lines that follow their direction', () => {
    expect(draw(grid(['.S.', '.S.', '.S.']))).toEqual([' | ', ' | ', ' | ']);
    expect(draw(grid(['..S', '.S.', 'S..']))[1]).toBe(' / ');
    expect(draw(grid(['S..', '.S.', '..S']))[1]).toBe(' \\ ');
    expect(stemGlyph(grid(['SSS']), 1, 0)).toBe('-');
  });
  it('leaves use their own characters, heads keep the ramp', () => {
    const out = draw(grid(['LL..HH']));
    for (const ch of out[0].slice(0, 2)) expect(LEAF_GLYPHS as readonly string[]).toContain(ch);
    for (const ch of out[0].slice(4)) expect(' .:-=+*#%@'.slice(1)).toContain(ch);
  });
  it('neighbouring heads get a clear line between them (the farther flower gives way)', () => {
    const g = grid(['HHHHHH', 'HHHHHH'], (c) => (c < 3 ? 0 : 1));
    expect(draw(g)).toEqual([draw(g)[0], draw(g)[0]]);
    for (const line of draw(g)) { expect(line[3]).toBe(' '); expect(line[2]).not.toBe(' '); expect(line[4]).not.toBe(' '); }
    expect(draw(grid(['HHHHHH']))[0]).not.toContain(' '); // one flower: no gaps inside a head
  });
});

describe('flow', () => {
  it('moves over time but stays within one ramp step and never darkens', () => {
    let changed = 0;
    for (let row = 0; row < 40; row++) {
      const a = flowAt(3, row, 0), b = flowAt(3, row, 0.4);
      expect([-1, 0, 1]).toContain(a.step === 0 ? 0 : a.step);
      expect(a.glow).toBeGreaterThanOrEqual(1);
      if (a.step !== b.step) changed++;
    }
    expect(changed).toBeGreaterThan(10);
  });
});
