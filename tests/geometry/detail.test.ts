import { describe, expect, it } from 'vitest';
import { PartId, type FlowerParams } from '../../src/contracts/types';
import { geometryEngine as E } from '../../src/geometry';
import { validatePointCloud } from '../../src/utils/pointcloud';

const rose = (over: Partial<FlowerParams> = {}) => ({
  type: 'flower' as const,
  flower: { ...E.defaultFlowerParams('rose'), ...over },
});

function meanColour(c: ReturnType<typeof E.generate>, part: number, vMin: number, vMax: number): [number, number, number] {
  const m: [number, number, number] = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < c.count; i++) {
    const v = c.uv[i * 2 + 1];
    if (c.partIds[i] !== part || v < vMin || v > vMax) continue;
    for (let a = 0; a < 3; a++) m[a] += c.colors[i * 3 + a];
    n++;
  }
  return [m[0] / n, m[1] / n, m[2] / n];
}

describe('realism detail', () => {
  it('default bouquet (7 roses) is <= 150,000 points', () => {
    const b = E.defaultBouquetParams();
    const n = E.estimatePointCount({ type: 'bouquet', bouquet: b });
    console.info(`[detail] default bouquet: count ${b.count}, density ${b.template.pointDensity}, ${n} points`);
    expect(b.count).toBe(7);
    expect(n).toBeLessThanOrEqual(150_000);
    expect(n).toBeGreaterThanOrEqual(100_000);
    expect(E.generate({ type: 'bouquet', bouquet: b }).count).toBe(n);
  });

  it('petal rim colour differs clearly from base colour (and is lighter)', () => {
    const c = E.generate(rose());
    const base = meanColour(c, PartId.Petal, 0, 0.15);
    const rim = meanColour(c, PartId.Petal, 0.9, 1);
    const dist = Math.hypot(rim[0] - base[0], rim[1] - base[1], rim[2] - base[2]);
    const lum = (x: number[]) => 0.2126 * x[0] + 0.7152 * x[1] + 0.0722 * x[2];
    console.info(`[detail] petal mean luminance base=${lum(base).toFixed(3)} rim=${lum(rim).toFixed(3)} rgb-distance=${dist.toFixed(3)}`);
    expect(dist).toBeGreaterThan(0.15);
    expect(lum(rim)).toBeGreaterThan(lum(base));
  });

  it('colorSecondary tints the rim', () => {
    const a = meanColour(E.generate(rose()), PartId.Petal, 0.92, 1);
    const b = meanColour(E.generate(rose({ colorSecondary: '#ffe08a' })), PartId.Petal, 0.92, 1);
    expect(b[1]).toBeGreaterThan(a[1] + 0.1); // yellow-ish secondary raises green at the rim
  });

  it('back-layer petal normals point opposite the front layer (thickness)', () => {
    const c = E.generate(rose({ pointDensity: 4 }));
    const cell = 0.03;
    const grid = new Map<string, number[]>();
    const key = (x: number, y: number, z: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    const petals: number[] = [];
    for (let i = 0; i < c.count; i++) {
      if (c.partIds[i] !== PartId.Petal) continue;
      petals.push(i);
      const k = key(c.positions[i * 3], c.positions[i * 3 + 1], c.positions[i * 3 + 2]);
      (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
    }
    let withOpposite = 0;
    let tested = 0;
    for (let q = 0; q < petals.length; q += 7) {
      const i = petals[q];
      const [x, y, z] = [c.positions[i * 3], c.positions[i * 3 + 1], c.positions[i * 3 + 2]];
      const cx = Math.floor(x / cell);
      const cy = Math.floor(y / cell);
      const cz = Math.floor(z / cell);
      let found = false;
      for (let dx = -1; dx <= 1 && !found; dx++)
        for (let dy = -1; dy <= 1 && !found; dy++)
          for (let dz = -1; dz <= 1 && !found; dz++) {
            for (const j of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
              if (j === i || c.groupIds[j] !== c.groupIds[i]) continue;
              const d = Math.hypot(c.positions[j * 3] - x, c.positions[j * 3 + 1] - y, c.positions[j * 3 + 2] - z);
              const dot = c.normals[i * 3] * c.normals[j * 3] + c.normals[i * 3 + 1] * c.normals[j * 3 + 1] + c.normals[i * 3 + 2] * c.normals[j * 3 + 2];
              if (d < 0.05 && dot < -0.5) {
                found = true;
                break;
              }
            }
          }
      tested++;
      if (found) withOpposite++;
    }
    console.info(`[detail] petal points with an opposite-normal neighbour (same petal, < 0.05): ${withOpposite}/${tested}`);
    expect(withOpposite / tested).toBeGreaterThan(0.8);
  });

  it('stem has thorns (valid, Stem part) and the budget is unchanged', () => {
    const c = E.generate(rose({ stemBend: 0 }));
    expect(validatePointCloud(c)).toEqual([]);
    expect(c.count).toBe(E.estimatePointCount(rose({ stemBend: 0 })));
    // thorn points stick out radially beyond the stem radius (0.052 at the base, less above)
    let out = 0;
    for (let i = 0; i < c.count; i++) {
      if (c.partIds[i] !== PartId.Stem) continue;
      const z = c.positions[i * 3 + 2];
      if (z > 0.15 && z < 1.3 && Math.hypot(c.positions[i * 3], c.positions[i * 3 + 1]) > 0.065) out++;
    }
    expect(out).toBeGreaterThan(30);
  });

  it('leaves have dark vein lines (lightness varies within a leaf)', () => {
    const c = E.generate(rose());
    let lo = 1;
    let hi = 0;
    for (let i = 0; i < c.count; i++) {
      if (c.partIds[i] !== PartId.Leaf || c.uv[i * 2 + 1] < 0.3) continue;
      const l = c.colors[i * 3] + c.colors[i * 3 + 1] + c.colors[i * 3 + 2];
      lo = Math.min(lo, l / 3);
      hi = Math.max(hi, l / 3);
    }
    expect(hi - lo).toBeGreaterThan(0.1);
  });

  it('every extreme still valid with detail on, default rose within budget', () => {
    const d = E.generate(rose());
    expect(d.count).toBeGreaterThanOrEqual(30_000);
    expect(d.count).toBeLessThanOrEqual(80_000);
    for (const over of [
      { petalCount: 6, leafCount: 0, pointDensity: 1, openness: 0 },
      { petalCount: 40, leafCount: 8, pointDensity: 3, openness: 1, petalCurl: 2, stemBend: 1 },
      { colorSecondary: '#ffe08a', seed: -7 },
    ]) {
      expect(validatePointCloud(E.generate(rose(over)))).toEqual([]);
    }
  });
});
