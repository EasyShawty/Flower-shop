import { describe, expect, it } from 'vitest';
import { ASM, assemblyOffset, assemblyOffsetInto, assemblyShape, easeOutExpo, hash24, scrambleBucket } from '../../src/rendering/assembly';
import { AsciiRasterizer, resolveCells, toGlyphs } from '../../src/rendering/ascii';

const P = { radius: 2, zmin: 0, invHeight: 1 / 2.5 };
const len = (o: { x: number; y: number; z: number }) => Math.hypot(o.x, o.y, o.z);

describe('assemblyOffset', () => {
  it('progress 0 = scattered 0.5-2.5 x radius away; progress >= 1 = exactly final', () => {
    for (let i = 0; i < 2000; i++) {
      const o = assemblyOffset(i, (i % 25) / 10, 0, P);
      expect(len(o)).toBeGreaterThanOrEqual(0.5 * P.radius - 1e-9);
      expect(len(o)).toBeLessThanOrEqual(2.5 * P.radius + 1e-9);
      expect(o.local).toBe(0);
      const f = assemblyOffset(i, (i % 25) / 10, 1, P);
      expect([f.x, f.y, f.z, f.local]).toEqual([0, 0, 0, 1]);
      expect(assemblyOffset(i, 0, 7, P).local).toBe(1);
    }
  });
  it('is deterministic and monotone: the distance from the final place never grows with progress', () => {
    for (let i = 0; i < 500; i++) {
      const z = (i % 25) / 10;
      expect(assemblyOffset(i, z, 0.37, P)).toEqual(assemblyOffset(i, z, 0.37, P));
      let prev = Infinity;
      for (let p = 0; p <= 1.0001; p += 0.02) {
        const d = len(assemblyOffset(i, z, p, P));
        expect(d).toBeLessThanOrEqual(prev + 1e-9);
        prev = d;
      }
    }
  });
  it('every point has landed by progress 1 even with the maximum delay (top of the cloud, hash ~1)', () => {
    // delay <= 0.45 + 0.15 = 0.6 and a flight lasts 0.4, so local reaches 1 before progress 1
    expect(ASM.heightDelay + ASM.hashDelay + ASM.moveFrac).toBeCloseTo(1, 12);
    for (let i = 0; i < 5000; i++) expect(assemblyOffset(i, 99, 0.9999, P).local).toBeGreaterThanOrEqual(0.99);
  });
  it('staggers by height: stems (low z) start before petals (high z)', () => {
    const startsAt = (z: number) => { for (let p = 0; p <= 1; p += 0.002) if (assemblyOffset(5, z, p, P).local > 0) return p; return 1; };
    expect(startsAt(0.1)).toBeLessThan(startsAt(1.2));
    expect(startsAt(1.2)).toBeLessThan(startsAt(2.4));
  });
  it('shape: square blocks in flight, a snap pulse in the last 15%, a plain dot once landed', () => {
    expect(assemblyShape(0)).toEqual({ block: 1, pulse: 0 });
    expect(assemblyShape(0.5).block).toBe(1);
    expect(assemblyShape(1)).toEqual({ block: 0, pulse: 0 });
    expect(assemblyShape(0.925).pulse).toBeGreaterThan(0.99);
    expect(assemblyShape(0.84).pulse).toBe(0);
    expect(assemblyShape(0.99).block).toBeLessThan(0.05);
    expect(easeOutExpo(0)).toBe(0); expect(easeOutExpo(1)).toBe(1); expect(easeOutExpo(0.5)).toBeGreaterThan(0.9);
  });
  it('hash24 is in [0,1), deterministic and well spread; GLSL-compatible integer maths', () => {
    let sum = 0;
    for (let i = 0; i < 10000; i++) { const h = hash24(i, 3); expect(h).toBeGreaterThanOrEqual(0); expect(h).toBeLessThan(1); sum += h; }
    expect(sum / 10000).toBeGreaterThan(0.48); expect(sum / 10000).toBeLessThan(0.52);
    expect(hash24(5, 1)).toBe(hash24(5, 1));
    const o = [0, 0, 0, 0] as number[];
    assemblyOffsetInto(o, 12, 1, 0.3, P);
    expect(o[3]).toBe(assemblyOffset(12, 1, 0.3, P).local);
  });
});

describe('ASCII assembly', () => {
  const f = 1 / Math.tan(Math.PI / 6);
  const proj = [f, 0, 0, 0, 0, f, 0, 0, 0, 0, -1.002, -1, 0, 0, -0.2, 0];
  const mv = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -6, 1];
  const mk = (progress: number | null) => {
    const pos: number[] = [], nor: number[] = [], col: number[] = [];
    for (let i = 0; i < 400; i++) { pos.push(((i % 20) - 10) * 0.1, 0.3, Math.floor(i / 20) * 0.05); nor.push(0, 0, 1); col.push(1, 0.4, 0.5); }
    return { count: 400, positions: new Float32Array(pos), normals: new Float32Array(nor), colors: new Float32Array(col), modelView: mv, projection: proj,
      keyDirView: [0, 0, 1] as const, width: 200, height: 200, cellW: 6, cellH: 10, lighting: 0.5, slab: 0.1,
      assembly: progress === null ? undefined : { progress, params: { radius: 1, zmin: 0, invHeight: 1 }, all: true } };
  };
  it('at progress 1 the grid equals the un-animated grid; mid-flight points are scattered and flagged flying', () => {
    const plain = new AsciiRasterizer().run(mk(null));
    const done = new AsciiRasterizer().run(mk(1));
    expect(Array.from(done.weight)).toEqual(Array.from(plain.weight));
    const mid = new AsciiRasterizer().run(mk(0.3));
    expect(Array.from(mid.weight)).not.toEqual(Array.from(plain.weight));
    expect(mid.flying.some((v) => v === 1)).toBe(true);
    expect(done.flying.every((v) => v === 0)).toBe(true);
  });
  it('flying cells show a deterministic random ramp glyph that changes with the time bucket', () => {
    const g = new AsciiRasterizer().run(mk(0.3));
    const base = { glyphs: toGlyphs(' .:-=+*#%@'), depthFade: 0, near: 0, far: 10, colorMode: 'source' as const, bg: [0, 0, 0] as const };
    const seen = (bucket?: number) => { const m = new Map<number, string>(); resolveCells(g, { ...base, scrambleBucket: bucket }, (c, r, ch) => m.set(r * g.cols + c, ch)); return m; };
    expect(seen(3)).toEqual(seen(3));
    const a = seen(3), b = seen(4), plain = seen(undefined);
    let diff = 0; for (const [k, v] of a) if (b.get(k) !== v) diff++;
    expect(diff).toBeGreaterThan(0);
    expect(a.size).toBe(plain.size); // scrambling changes glyphs, never which cells are shown
    expect(scrambleBucket(0)).toBe(0); expect(scrambleBucket(160)).toBe(2);
  });
});
