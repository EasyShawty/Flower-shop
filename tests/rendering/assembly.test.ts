import { describe, expect, it } from 'vitest';
import { ASM, assemblyDelays, assemblyFade, assemblyOffset, hash24 } from '../../src/rendering/assembly';
import { AsciiRasterizer } from '../../src/rendering/ascii';
import { computeFlowerPhysics } from '../../src/rendering/physics';
import { makeFakeBouquet } from '../../src/rendering/dev/fakeCloud';

const P = { radius: 2 };
const len = (o: { x: number; y: number; z: number }) => Math.hypot(o.x, o.y, o.z);

describe('assemblyOffset', () => {
  it('starts close by (never a far scatter) and ends exactly in place', () => {
    for (let i = 0; i < 2000; i++) {
      const o = assemblyOffset(i, 0.3, 0, P);
      expect(len(o)).toBeGreaterThanOrEqual(ASM.minDrift * P.radius - 1e-9);
      expect(len(o)).toBeLessThanOrEqual(ASM.maxDrift * P.radius + 1e-9);
      const f = assemblyOffset(i, 0.7, 1, P);
      expect([f.x, f.y, f.z, f.local]).toEqual([0, 0, 0, 1]);
      expect(assemblyOffset(i, 0.7, 0.9999999, P).local).toBeGreaterThan(0.999);
    }
  });
  it('is deterministic, monotone and smooth', () => {
    for (let i = 0; i < 300; i++) {
      expect(assemblyOffset(i, 0.2, 0.37, P)).toEqual(assemblyOffset(i, 0.2, 0.37, P));
      let prev = Infinity;
      for (let p = 0; p <= 1.0001; p += 0.01) {
        const d = len(assemblyOffset(i, 0.2, p, P));
        expect(d).toBeLessThanOrEqual(prev + 1e-9);
        if (prev !== Infinity) expect(prev - d).toBeLessThan(ASM.maxDrift * P.radius * 0.12);
        prev = d;
      }
    }
    expect(assemblyFade(0)).toBe(0); expect(assemblyFade(1)).toBe(1); expect(assemblyFade(0.4)).toBeCloseTo(0.5, 9);
    const h = hash24(5, 1); expect(h).toBeGreaterThanOrEqual(0); expect(h).toBeLessThan(1);
  });
});

describe('order: stem, then leaves, then petals from the centre out', () => {
  const cloud = makeFakeBouquet({ flowers: 3, totalPoints: 30_000 });
  const slots = Float32Array.from(cloud.flowerIds!);
  const heads = computeFlowerPhysics(cloud.positions, cloud.partIds, slots, cloud.count);
  const d = assemblyDelays(cloud.positions, cloud.partIds, slots, cloud.count, heads);
  const mean = (test: (i: number) => boolean) => { let s = 0, n = 0; for (let i = 0; i < cloud.count; i++) if (test(i)) { s += d[i]; n++; } return s / n; };
  it('orders the parts and keeps every delay small enough to land by the end', () => {
    for (const v of d) { expect(v).toBeGreaterThanOrEqual(0); expect(v + ASM.flight).toBeLessThanOrEqual(1 + 1e-6); }
    const stem = mean((i) => cloud.partIds[i] === 1), leaf = mean((i) => cloud.partIds[i] === 2), petal = mean((i) => cloud.partIds[i] === 0);
    expect(stem).toBeLessThan(leaf);
    expect(leaf).toBeLessThan(petal);
    const radius = (i: number) => { const h = heads[slots[i]]; return Math.hypot(cloud.positions[i * 3] - h.headX, cloud.positions[i * 3 + 1] - h.headY, cloud.positions[i * 3 + 2] - h.headZ) / h.headRadius; };
    const inner = mean((i) => cloud.partIds[i] === 0 && radius(i) < 0.6), outer = mean((i) => cloud.partIds[i] === 0 && radius(i) > 1);
    expect(inner).toBeLessThan(outer);
    console.log(`ASSEMBLY mean start: stem ${stem.toFixed(2)}, leaf ${leaf.toFixed(2)}, inner petals ${inner.toFixed(2)}, outer petals ${outer.toFixed(2)} (of the duration)`);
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
      assembly: progress === null ? undefined : { progress, params: { radius: 1 }, all: true, delays: new Float32Array(400).map((_, i) => (i % 2) * 0.4) } };
  };
  it('at progress 1 the grid equals the un-animated grid; points that have not started are invisible', () => {
    const plain = new AsciiRasterizer().run(mk(null));
    const done = new AsciiRasterizer().run(mk(1));
    expect(Array.from(done.weight)).toEqual(Array.from(plain.weight));
    const total = (g: { weight: Float32Array }) => g.weight.reduce((x, y) => x + y, 0);
    const early = new AsciiRasterizer().run(mk(0.05));
    const later = new AsciiRasterizer().run(mk(0.35));
    expect(total(early)).toBeGreaterThan(0);
    expect(total(early)).toBeLessThan(total(later));
    expect(total(later)).toBeLessThan(total(plain));
  });
});

describe('load styles', () => {
  it('always puts the paper wrap last', () => {
    const head = { headX: 0, headY: 0, headZ: 1, headRadius: 0.2, pivotZ: 0, height: 1 };
    for (const style of ['parts', 'rise', 'swirl', 'bloom'] as const) {
      const d = assemblyDelays([0, 0, 0.5, 0.1, 0, 1], [5, 0], [0, 0], 2, [head], style);
      expect(d[0]).toBeGreaterThan(d[1]);
    }
  });
});
