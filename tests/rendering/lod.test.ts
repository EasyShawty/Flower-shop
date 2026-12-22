import { describe, expect, it } from 'vitest';
import { PartId } from '../../src/contracts/types';
import { validatePointCloud } from '../../src/utils/pointcloud';
import { makeFakeBouquet } from '../../src/rendering/dev/fakeCloud';
import { computeAmbientOcclusion } from '../../src/rendering/occlusion';
import { DEFAULT_VIEW_DIRECTION, computeBounds, frameDistance } from '../../src/rendering/framing';
import {
  KEEP_FLOOR, MAX_FLOWERS, RANK_BINS, buildRankHistogram, circleOverlapArea, computeFlowerBounds, computeKeepTargets,
  drawnPoints, effectiveSpriteSize, flowerSlot, pointRank, smoothKeep, spacingFromOccupancy, type FlowerView,
} from '../../src/rendering/lod';
import { QUALITY_PARAMS } from '../../src/rendering/quality';

describe('coverage floor', () => {
  it('a flat grid cloud: estimated spacing is close, and the sprite is never below the spacing', () => {
    const step = 0.02, pos: number[] = [], nor: number[] = [], tan: number[] = [];
    for (let x = -1; x <= 1 + 1e-9; x += step) for (let y = -1; y <= 1 + 1e-9; y += step) { pos.push(x, y, 0); nor.push(0, 0, 1); tan.push(1, 0, 0); }
    const count = pos.length / 3;
    const stats = { spacing: 0 };
    computeAmbientOcclusion({ count, positions: pos, normals: nor, tangents: tan }, undefined, stats);
    expect(stats.spacing).toBeGreaterThan(step * 0.8);
    expect(stats.spacing).toBeLessThan(step * 1.25);
    for (const keep of [1, 0.75, 0.5, KEEP_FLOOR]) {
      for (const pointSize of [0.0005, 0.005, 0.025]) {
        expect(effectiveSpriteSize(pointSize, stats.spacing, keep)).toBeGreaterThanOrEqual(stats.spacing);
        expect(effectiveSpriteSize(pointSize, stats.spacing, keep)).toBeGreaterThanOrEqual(1.15 * stats.spacing / Math.sqrt(keep) - 1e-12);
      }
    }
  });
  it('compensates for dropped points (bigger when keep is lower, at most 1.8x) and handles bad input', () => {
    expect(effectiveSpriteSize(0.02, 0, 1)).toBe(0.02);
    expect(effectiveSpriteSize(0.02, 0, 0.25)).toBeCloseTo(0.02 * 1.8, 9);
    expect(effectiveSpriteSize(0.02, 0, 0.5)).toBeGreaterThan(effectiveSpriteSize(0.02, 0, 0.9));
    expect(effectiveSpriteSize(0.02, 0, 0)).toBeCloseTo(0.036, 9); // keep clamps to the floor
    expect(spacingFromOccupancy(0, 1, 10)).toBe(0);
    expect(spacingFromOccupancy(100, 0.1, 100)).toBeCloseTo(0.1, 9);
  });
});

describe('rank and histogram', () => {
  it('is deterministic, in [0,1), and petal rim points rank lower', () => {
    expect(pointRank(5, 0, 0.5, 0.5)).toBe(pointRank(5, 0, 0.5, 0.5));
    let rimSum = 0, midSum = 0;
    const N = 5000;
    for (let i = 0; i < N; i++) {
      const a = pointRank(i, PartId.Petal, 0.01, 0.5), b = pointRank(i, PartId.Petal, 0.5, 0.5), c = pointRank(i, PartId.Leaf, 0.01, 0.5);
      expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThan(0.5);
      expect(b).toBeLessThan(1); expect(c).toBeLessThan(1);
      rimSum += a; midSum += b;
    }
    expect(rimSum / N).toBeLessThan(0.3);
    expect(midSum / N).toBeGreaterThan(0.45);
  });
  it('histogram: drawn count is monotonic in keep, equals the total at 1 and about keep*n for uniform ranks', () => {
    const n = 20000, ranks = new Float32Array(n), slots = new Float32Array(n);
    for (let i = 0; i < n; i++) { ranks[i] = pointRank(i, PartId.Stem, 0.5, 0.5); slots[i] = i % 2; }
    const h = buildRankHistogram(ranks, slots, n);
    const at = (a: number, b: number) => { const k = new Float32Array(MAX_FLOWERS).fill(1); k[0] = a; k[1] = b; return drawnPoints(h, k); };
    expect(at(1, 1)).toBe(n);
    let prev = -1;
    for (let k = 0; k <= 1.0001; k += 0.05) { const d = at(k, k); expect(d).toBeGreaterThanOrEqual(prev); prev = d; }
    expect(Math.abs(at(0.5, 0.5) / n - 0.5)).toBeLessThan(0.03);
    expect(RANK_BINS).toBe(64);
  });
});

describe('keep targets', () => {
  const uScale = 845; // 700 px tall buffer, 45 degree fov
  const flower = (x: number, depth: number, count = 15_000, radius = 1.2): FlowerView => ({ count, x, y: 0, depth, radius });

  it('is deterministic, within [floor, 1], and 1 for null/behind-camera entries', () => {
    const a = computeKeepTargets([flower(0, 5), null, flower(1, -2)], uScale, 1.5);
    expect(a).toEqual(computeKeepTargets([flower(0, 5), null, flower(1, -2)], uScale, 1.5));
    expect(a[1]).toBe(1); expect(a[2]).toBe(1);
    for (const k of computeKeepTargets([flower(0, 2, 1e7), flower(0, 90, 1e7)], uScale, 1.5)) {
      expect(k).toBeGreaterThanOrEqual(KEEP_FLOOR); expect(k).toBeLessThanOrEqual(1);
    }
  });
  it('is monotonic: the nearer (bigger on screen) the flower, the more points it keeps', () => {
    let prev = 2;
    for (const depth of [2, 3, 4, 6, 9, 14, 25, 60]) {
      const k = computeKeepTargets([flower(0, depth, 100_000)], uScale, 1.5)[0];
      expect(k).toBeLessThanOrEqual(prev + 1e-12);
      prev = k;
    }
  });
  it('respects the 25% floor for a tiny distant flower and keeps a close isolated one in full', () => {
    expect(computeKeepTargets([flower(0, 500, 100_000)], uScale, 1.5)[0]).toBe(KEEP_FLOOR);
    expect(computeKeepTargets([flower(0, 2, 5_000)], uScale, 1.5)[0]).toBe(1);
  });
  it('overlap lowers the keep of the farther flower only', () => {
    const alone = computeKeepTargets([flower(0, 8, 40_000)], uScale, 1.5)[0];
    const [near, far] = computeKeepTargets([flower(0.1, 6, 40_000), flower(0, 8, 40_000)], uScale, 1.5);
    const [near0] = computeKeepTargets([flower(0.1, 6, 40_000)], uScale, 1.5);
    expect(far).toBeLessThan(alone);
    expect(near).toBeCloseTo(near0, 12);
  });
  it('quality levels order the target points per pixel', () => {
    const k = (p: number) => computeKeepTargets([flower(0, 8, 60_000)], uScale, p)[0];
    expect(k(QUALITY_PARAMS.low.targetPpp)).toBeLessThanOrEqual(k(QUALITY_PARAMS.high.targetPpp));
    expect(k(QUALITY_PARAMS.high.targetPpp)).toBeLessThanOrEqual(k(QUALITY_PARAMS.max.targetPpp));
  });
  it('circle overlap and smoothing basics', () => {
    expect(circleOverlapArea(10, 1, 1)).toBe(0);
    expect(circleOverlapArea(0, 1, 2)).toBeCloseTo(Math.PI, 9);
    expect(circleOverlapArea(1, 1, 1)).toBeGreaterThan(0);
    expect(smoothKeep(1, 0.5, 0)).toBe(1);
    expect(smoothKeep(1, 0.5, 1e6)).toBe(0.5);
    expect(smoothKeep(1, 0.5, 60)).toBeLessThan(1);
    expect(flowerSlot(99)).toBe(MAX_FLOWERS - 1);
    expect(flowerSlot(-3)).toBe(0);
  });
});

describe('25-flower fake bouquet at the default camera', () => {
  const cloud = makeFakeBouquet({ flowers: 25, totalPoints: 375_000 });
  it('is a valid cloud with flowerIds 0..24', () => {
    expect(validatePointCloud(cloud)).toEqual([]);
    expect(new Set(cloud.flowerIds).size).toBe(25);
    expect(cloud.count).toBeGreaterThan(360_000);
  });
  it('reduces detail where flowers overlap (printed numbers are the real result)', () => {
    const slots = Float32Array.from(cloud.flowerIds!);
    const bounds = computeFlowerBounds(cloud.positions, slots, cloud.count);
    const ranks = new Float32Array(cloud.count);
    for (let i = 0; i < cloud.count; i++) ranks[i] = pointRank(i, cloud.partIds[i], cloud.uv[i * 2], cloud.uv[i * 2 + 1]);
    const hist = buildRankHistogram(ranks, slots, cloud.count);

    // Default camera: frame the bounding sphere exactly as the renderer does (45 deg fov, 1000x700 css px, dpr 1).
    const b = computeBounds(cloud.positions, cloud.count);
    const d = frameDistance(b.radius, (45 * Math.PI) / 180, 1000 / 700);
    const P = b.center.map((c, i) => c + DEFAULT_VIEW_DIRECTION[i] * d);
    const f = b.center.map((c, i) => c - P[i]); const fl = Math.hypot(f[0], f[1], f[2]);
    const fw = f.map((v) => v / fl);
    const rt = [fw[1] * 1 - fw[2] * 0, fw[2] * 0 - fw[0] * 1, 0]; // forward x up(0,0,1)
    const rl = Math.hypot(rt[0], rt[1]); const right = [rt[0] / rl, rt[1] / rl, 0];
    const up = [right[1] * fw[2] - right[2] * fw[1], right[2] * fw[0] - right[0] * fw[2], right[0] * fw[1] - right[1] * fw[0]];
    const uScale = 700 / (2 * Math.tan((45 * Math.PI) / 360));
    const views: FlowerView[] = bounds.filter((x) => x.count > 0).map((x) => {
      const v = [x.cx - P[0], x.cy - P[1], x.cz - P[2]];
      return { count: x.count, x: v[0] * right[0] + v[1] * right[1] + v[2] * right[2], y: v[0] * up[0] + v[1] * up[1] + v[2] * up[2], depth: v[0] * fw[0] + v[1] * fw[1] + v[2] * fw[2], radius: x.radius };
    });
    const out: string[] = [];
    for (const level of ['low', 'medium', 'high', 'max'] as const) {
      const keeps = new Float32Array(MAX_FLOWERS).fill(1);
      computeKeepTargets(views, uScale, QUALITY_PARAMS[level].targetPpp).forEach((k, i) => { keeps[i] = k; });
      const drawn = drawnPoints(hist, keeps);
      out.push(`${level}: pointsDrawn ${drawn} of ${cloud.count} (${(100 * (1 - drawn / cloud.count)).toFixed(1)}% fewer)`);
      if (level === 'high') expect(drawn).toBeLessThan(cloud.count * 0.75); // at least 25% fewer
    }
    console.log('LOD_25_FLOWERS default camera, 1000x700 css px, dpr 1:\n' + out.join('\n'));
  });
});

// ---------------------------------------------------------------------------
// v1.4: stippling (pinholes) at quality 'high'
// ---------------------------------------------------------------------------
import { computeRanks, spacingFactor } from '../../src/rendering/lod';
import { fitView } from '../../src/rendering/framing';

describe('stratified ranks and coverage', () => {
  it('spacing factor rises as points are dropped and stays above the old 1.15 (v1.3)', () => {
    expect(spacingFactor(1)).toBeCloseTo(1.7, 9);
    expect(spacingFactor(KEEP_FLOOR)).toBeCloseTo(2.1, 9);
    expect(spacingFactor(0.6)).toBeGreaterThan(spacingFactor(0.9));
  });
  it('stratified ranks are deterministic, in [0,1) and thin every neighbourhood evenly', () => {
    const step = 0.02, pos: number[] = [], uv: number[] = [];
    for (let x = 0; x < 100; x++) for (let y = 0; y < 100; y++) { pos.push(x * step, y * step, 0); uv.push(0.5, 0.5); }
    const n = pos.length / 3, parts = new Uint8Array(n).fill(2);
    const a = computeRanks(pos, parts, uv, n, step), b = computeRanks(pos, parts, uv, n, step);
    expect(Buffer.from(a.buffer).equals(Buffer.from(b.buffer))).toBe(true);
    for (const r of a) { expect(r).toBeGreaterThanOrEqual(0); expect(r).toBeLessThan(1); }
    // keep 40%: count kept per 10x10 block; stratified ranks keep it tight, hashed ranks scatter more
    const spread = (ranks: Float32Array) => {
      const counts: number[] = [];
      for (let bx = 0; bx < 10; bx++) for (let by = 0; by < 10; by++) {
        let kept = 0;
        for (let x = 0; x < 10; x++) for (let y = 0; y < 10; y++) if (ranks[(bx * 10 + x) * 100 + by * 10 + y] <= 0.4) kept++;
        counts.push(kept);
      }
      const mean = counts.reduce((p, q) => p + q, 0) / counts.length;
      return Math.sqrt(counts.reduce((p, q) => p + (q - mean) ** 2, 0) / counts.length);
    };
    const hashed = new Float32Array(n);
    for (let i = 0; i < n; i++) hashed[i] = pointRank(i, 2, 0.5, 0.5);
    const sStrat = spread(a), sHash = spread(hashed);
    console.log(`STRATIFIED RANKS: std-dev of kept points per 10x10 block at keep 0.4: stratified ${sStrat.toFixed(2)} vs hashed ${sHash.toFixed(2)}`);
    expect(sStrat).toBeLessThan(sHash);
    expect(computeRanks(pos, parts, uv, n, 0)[5]).toBeCloseTo(pointRank(5, 2, 0.5, 0.5), 6); // no spacing -> falls back
  });

  it('25-flower bouquet at high: pinholes with the v1.3 rule vs the new rule (real numbers)', () => {
    const cloud = makeFakeBouquet({ flowers: 25, totalPoints: 375_000 });
    const n = cloud.count, W = 1000, H = 700, fov = (45 * Math.PI) / 180;
    const slots = Float32Array.from(cloud.flowerIds!);
    const stats = { spacing: 0 };
    computeAmbientOcclusion({ count: n, positions: cloud.positions, normals: cloud.normals, tangents: cloud.tangents }, undefined, stats);
    const bounds = computeFlowerBounds(cloud.positions, slots, n);
    const fit = fitView(cloud.positions, n, DEFAULT_VIEW_DIRECTION, fov, W / H)!;
    const dir = DEFAULT_VIEW_DIRECTION, c = fit.center, d = fit.distance;
    const rt = [-dir[1] * -1 * 0 + dir[1], -dir[0], 0]; // forward = -dir; right = forward x up
    const rl = Math.hypot(rt[0], rt[1]); const right = [(-dir[1] * -1) / rl * 0 + (dir[1]) / rl, -dir[0] / rl, 0];
    const fw = [-dir[0], -dir[1], -dir[2]];
    const up = [right[1] * fw[2] - right[2] * fw[1], right[2] * fw[0] - right[0] * fw[2], right[0] * fw[1] - right[1] * fw[0]];
    const uScale = H / (2 * Math.tan(fov / 2));
    const views: FlowerView[] = bounds.filter((b) => b.count > 0).map((b) => {
      const v = [b.cx - c[0], b.cy - c[1], b.cz - c[2]];
      return { count: b.count, x: v[0] * right[0] + v[1] * right[1], y: v[0] * up[0] + v[1] * up[1] + v[2] * up[2], depth: d - (v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2]), radius: b.radius };
    });
    const keeps = new Float32Array(MAX_FLOWERS).fill(1);
    computeKeepTargets(views, uScale, QUALITY_PARAMS.high.targetPpp).forEach((k, i) => { keeps[i] = k; });

    const measure = (ranks: Float32Array, size: (keep: number) => number) => {
      const depthBuf = new Float32Array(W * H).fill(Infinity);
      for (let i = 0; i < n; i++) {
        const k = keeps[slots[i]];
        if (ranks[i] > k) continue;
        const x = cloud.positions[i * 3] - c[0], y = cloud.positions[i * 3 + 1] - c[1], z = cloud.positions[i * 3 + 2] - c[2];
        const depth = d - (x * dir[0] + y * dir[1] + z * dir[2]);
        const sx = W / 2 + ((x * right[0] + y * right[1]) / depth) * uScale, sy = H / 2 - ((x * up[0] + y * up[1] + z * up[2]) / depth) * uScale;
        const rad = Math.max(0.5, (size(k) * uScale) / depth / 2);
        for (let py = Math.max(0, Math.floor(sy - rad)); py <= Math.min(H - 1, Math.ceil(sy + rad)); py++) {
          for (let px = Math.max(0, Math.floor(sx - rad)); px <= Math.min(W - 1, Math.ceil(sx + rad)); px++) {
            if ((px + 0.5 - sx) ** 2 + (py + 0.5 - sy) ** 2 <= rad * rad && depth < depthBuf[py * W + px]) depthBuf[py * W + px] = depth;
          }
        }
      }
      let drawn = 0, pinholes = 0;
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const v = depthBuf[y * W + x];
        if (v !== Infinity) drawn++;
        let nearer = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const o = depthBuf[(y + dy) * W + x + dx];
          if (o !== Infinity && o < v - 0.03) nearer++;
        }
        if (nearer >= 6) pinholes++; // see-through: at least 6 of 8 neighbours are clearly in front
      }
      return { pinholes, drawn, rate: pinholes / Math.max(1, drawn) };
    };
    const pointSize = 0.025, sp = stats.spacing;
    const oldSize = (k: number) => Math.max(pointSize * Math.min(1.8, 1 / Math.sqrt(k)), (1.15 * sp) / Math.sqrt(k));
    const newSize = (k: number) => effectiveSpriteSize(pointSize, sp, k);
    const hashed = new Float32Array(n);
    for (let i = 0; i < n; i++) hashed[i] = pointRank(i, cloud.partIds[i], cloud.uv[i * 2], cloud.uv[i * 2 + 1]);
    const strat = computeRanks(cloud.positions, cloud.partIds, cloud.uv, n, sp);
    const before = measure(hashed, oldSize), after = measure(strat, newSize);
    const meanKeep = keeps.reduce((p, q) => p + q, 0) / views.length;
    console.log(`PINHOLES (25 flowers, high, 1000x700, spacing ${sp.toFixed(4)}, mean keep ${meanKeep.toFixed(2)}): v1.3 rule ${before.pinholes} pinhole px (${(100 * before.rate).toFixed(2)}% of ${before.drawn} drawn) -> new rule ${after.pinholes} (${(100 * after.rate).toFixed(2)}% of ${after.drawn} drawn)`);
    expect(after.rate).toBeLessThan(before.rate * 0.6);
  });
});
