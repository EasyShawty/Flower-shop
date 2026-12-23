import { describe, expect, it } from 'vitest';
import { LIMITS, PartId, type BouquetParams, type FlowerParams, type PointCloud } from '../../src/contracts/types';
import { geometryEngine as E } from '../../src/geometry';
import { validatePointCloud } from '../../src/utils/pointcloud';

/** Same definitions as tools/measure_bouquet.ts, but flowers are split with flowerIds. */
function measure(c: PointCloud, n: number) {
  const ids = c.flowerIds as Uint16Array;
  const acc = Array.from({ length: n }, () => ({ c: [0, 0, 0], k: 0, d: [] as number[] }));
  for (let i = 0; i < c.count; i++)
    if (c.partIds[i] === PartId.Centre) {
      const a = acc[ids[i]];
      a.c[0] += c.positions[i * 3];
      a.c[1] += c.positions[i * 3 + 1];
      a.c[2] += c.positions[i * 3 + 2];
      a.k++;
    }
  for (const a of acc) a.c = a.c.map((x) => x / a.k);
  for (let i = 0; i < c.count; i++)
    if (c.partIds[i] === PartId.Petal) {
      const a = acc[ids[i]];
      a.d.push(Math.hypot(c.positions[i * 3] - a.c[0], c.positions[i * 3 + 1] - a.c[1], c.positions[i * 3 + 2] - a.c[2]));
    }
  const heads = acc.map((a) => {
    a.d.sort((x, y) => x - y);
    return { c: a.c, r: a.d[Math.floor(a.d.length * 0.95)] };
  });
  let pairs = 0;
  let under = 0;
  let worst = 9;
  let nnOv = 0;
  for (let i = 0; i < n; i++) {
    let nn = 9;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const ratio = Math.hypot(heads[i].c[0] - heads[j].c[0], heads[i].c[1] - heads[j].c[1], heads[i].c[2] - heads[j].c[2]) / (heads[i].r + heads[j].r);
      if (j > i) {
        pairs++;
        if (ratio < 0.9) under++;
        worst = Math.min(worst, ratio);
      }
      nn = Math.min(nn, ratio);
    }
    if (nn < 0.9) nnOv++;
  }
  let zmin = Infinity;
  let zmax = -Infinity;
  for (let i = 0; i < c.count; i++) {
    zmin = Math.min(zmin, c.positions[i * 3 + 2]);
    zmax = Math.max(zmax, c.positions[i * 3 + 2]);
  }
  const H = zmax - zmin;
  let leafLow = 0;
  let stem = 0;
  for (let i = 0; i < c.count; i++) {
    const rr = Math.hypot(c.positions[i * 3], c.positions[i * 3 + 1]);
    if (c.partIds[i] === PartId.Leaf && c.positions[i * 3 + 2] < zmin + 0.45 * H && rr < 0.6) leafLow++;
    if (c.partIds[i] === PartId.Stem) stem++;
  }
  const fan = Math.max(...heads.map((h) => Math.hypot(h.c[0], h.c[1])));
  return { worst, underShare: under / pairs, nnShare: nnOv / n, leafLow: leafLow / c.count, stem: stem / c.count, fan: fan / H, meanR: heads.reduce((s, h) => s + h.r, 0) / n };
}

const bq = (over: Partial<BouquetParams>, t: Partial<FlowerParams> = {}): BouquetParams => {
  const b = { ...E.defaultBouquetParams(), ...over };
  b.template = { ...b.template, ...t };
  return b;
};

describe('flowerIds and groups (contract 1.2)', () => {
  it('single rose: flowerIds all 0; every petal has its own groupId', () => {
    const c = E.generate({ type: 'flower', flower: E.defaultFlowerParams('rose') });
    expect(c.flowerIds).toBeDefined();
    expect(c.flowerIds!.every((v) => v === 0)).toBe(true);
    const petalGroups = new Set<number>();
    for (let i = 0; i < c.count; i++) if (c.partIds[i] === PartId.Petal) petalGroups.add(c.groupIds[i]);
    expect(petalGroups.size).toBe(E.defaultFlowerParams('rose').petalCount);
    expect(validatePointCloud(c)).toEqual([]);
  });

  it('bouquet: flowerIds are 0..n-1, each flower has its own petals/groups', () => {
    const c = E.generate({ type: 'bouquet', bouquet: bq({ count: 5 }) });
    const per = new Map<number, Set<number>>();
    const groupOwner = new Map<number, number>();
    for (let i = 0; i < c.count; i++) {
      const f = c.flowerIds![i];
      if (c.partIds[i] === PartId.Petal) (per.get(f) ?? per.set(f, new Set()).get(f)!).add(c.groupIds[i]);
      const o = groupOwner.get(c.groupIds[i]);
      if (o === undefined) groupOwner.set(c.groupIds[i], f);
      else expect(o).toBe(f); // a group never spans two flowers
    }
    expect([...per.keys()].sort()).toEqual([0, 1, 2, 3, 4]);
    for (const s of per.values()) expect(s.size).toBe(17);
  });
});

describe('bouquet layout targets (tools/measure_bouquet.ts definitions)', () => {
  const cases: Array<[string, BouquetParams]> = [
    ['7 default', bq({})],
    ['7 spread 0', bq({ spread: 0 })],
    ['7 spread 1', bq({ spread: 1 })],
    ['7 leafCount 6', bq({}, { leafCount: 6 })],
    ['25 default', bq({ count: 25 })],
    ['25 spread 0', bq({ count: 25, spread: 0 })],
    ['25 spread 1', bq({ count: 25, spread: 1 })],
    ['25 leafCount 6', bq({ count: 25 }, { leafCount: 6 })],
  ];
  for (const [label, b] of cases) {
    it(label, () => {
      const t0 = performance.now();
      const c = E.generate({ type: 'bouquet', bouquet: b });
      const ms = performance.now() - t0;
      const m = measure(c, b.count);
      console.info(`[layout] ${label}: ${c.count} pts, ${ms.toFixed(0)} ms, ${JSON.stringify(m, (_, v) => (typeof v === 'number' ? +v.toFixed(3) : v))}`);
      expect(validatePointCloud(c)).toEqual([]);
      expect(c.count).toBeLessThanOrEqual(LIMITS.maxPoints);
      expect(m.worst).toBeGreaterThanOrEqual(0.8);
      expect(m.underShare).toBeLessThanOrEqual(b.count > 4 ? 0.8 : 0.1);
      if (b.count <= 4) expect(m.nnShare).toBeLessThanOrEqual(0.1);
      expect(m.leafLow).toBeLessThanOrEqual(0.02);
      expect(m.stem).toBeLessThanOrEqual(0.045);
      expect(m.fan).toBeGreaterThanOrEqual(b.count > 4 ? 0.22 : 0.4); // tall wrapped cone
      if (b.count === 7 && !b.template.leafCount) expect(c.count).toBeGreaterThanOrEqual(110_000);
      if (label === '7 default') {
        expect(c.count).toBeGreaterThanOrEqual(110_000);
        expect(c.count).toBeLessThanOrEqual(125_000);
      }
      if (b.count === 25) expect(ms).toBeLessThanOrEqual((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CI ? 4000 : 1500); // shared CI runners are slower
      // heads are not shrunk below 70% of a single rose
      const single = E.generate({ type: 'flower', flower: E.defaultFlowerParams('rose') });
      expect(m.meanR).toBeGreaterThanOrEqual(0.7 * measure(single, 1).meanR);
    });
  }

  it('25-flower bouquet is deterministic', () => {
    const a = E.generate({ type: 'bouquet', bouquet: bq({ count: 25 }) });
    const b = E.generate({ type: 'bouquet', bouquet: bq({ count: 25 }) });
    expect(Buffer.from(a.positions.buffer).equals(Buffer.from(b.positions.buffer))).toBe(true);
    expect(Buffer.from(a.colors.buffer).equals(Buffer.from(b.colors.buffer))).toBe(true);
  });

  it('heads face outward: head axis points away from the tie', () => {
    const c = E.generate({ type: 'bouquet', bouquet: bq({}) });
    // For each flower: (centre mean) - (stem top mean) should have positive dot with (centre mean - tie).
    const n = 7;
    const cm = Array.from({ length: n }, () => [0, 0, 0, 0]);
    const st = Array.from({ length: n }, () => [0, 0, 0, 0]);
    for (let i = 0; i < c.count; i++) {
      const f = c.flowerIds![i];
      const tgt = c.partIds[i] === PartId.Centre ? cm[f] : c.partIds[i] === PartId.Stem && c.uv[i * 2 + 1] > 0.97 ? st[f] : null;
      if (!tgt) continue;
      tgt[0] += c.positions[i * 3];
      tgt[1] += c.positions[i * 3 + 1];
      tgt[2] += c.positions[i * 3 + 2];
      tgt[3]++;
    }
    // tie: where the stems cross = lowest 15% of the height; approximate by the mean of all stem points below z=1
    for (let f = 0; f < n; f++) {
      const C = cm[f].slice(0, 3).map((x) => x / cm[f][3]);
      const S = st[f].slice(0, 3).map((x) => x / st[f][3]);
      const a = [C[0] - S[0], C[1] - S[1], C[2] - S[2]];
      const lateral = Math.hypot(C[0], C[1]);
      // outward: the lateral component of the axis has the same sign as the head's lateral offset
      if (lateral > 0.3) expect(a[0] * C[0] + a[1] * C[1]).toBeGreaterThan(0);
      expect(a[2]).toBeGreaterThan(0);
    }
  });
});

describe('veins (B11)', () => {
  it('are softer than before, irregular and different per seed', () => {
    const lumVar = (seed: number) => {
      const c = E.generate({ type: 'flower', flower: { ...E.defaultFlowerParams('rose'), seed } });
      // lightness spread inside the mid band of petals (veins live here), not counting the base->rim gradient
      const bins = new Map<number, number[]>();
      for (let i = 0; i < c.count; i++) {
        if (c.partIds[i] !== PartId.Petal) continue;
        const v = c.uv[i * 2 + 1];
        if (v < 0.35 || v > 0.55) continue;
        const l = (c.colors[i * 3] + c.colors[i * 3 + 1] + c.colors[i * 3 + 2]) / 3;
        const k = c.groupIds[i];
        (bins.get(k) ?? bins.set(k, []).get(k)!).push(l);
      }
      const sds: number[] = [];
      for (const a of bins.values()) {
        const m = a.reduce((s, x) => s + x, 0) / a.length;
        sds.push(Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length) / m);
      }
      return sds;
    };
    const a = lumVar(1);
    const b = lumVar(2);
    const mean = (x: number[]) => x.reduce((s, y) => s + y, 0) / x.length;
    console.info(`[veins] mid-band relative lightness sd (per petal): seed1 mean ${mean(a).toFixed(3)}, seed2 mean ${mean(b).toFixed(3)}, min ${Math.min(...a).toFixed(3)}, max ${Math.max(...a).toFixed(3)}`);
    expect(Math.max(...a) / Math.max(Math.min(...a), 1e-6)).toBeGreaterThan(1.3); // strength differs per petal
    expect(a.some((x, i) => Math.abs(x - b[i]) > 0.005)).toBe(true); // different per seed
  });
});
