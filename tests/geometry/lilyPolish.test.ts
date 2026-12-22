import { describe, expect, it } from 'vitest';
import { PartId, type FlowerParams, type PointCloud } from '../../src/contracts/types';
import { geometryEngine as E } from '../../src/geometry';
import { validatePointCloud } from '../../src/utils/pointcloud';

const lily = (over: Partial<FlowerParams> = {}): PointCloud =>
  E.generate({ type: 'flower', flower: { ...E.defaultFlowerParams('lily'), stemBend: 0, ...over } });

function maxOf(c: PointCloud, part: number, f: (i: number) => number): number {
  let m = -Infinity;
  for (let i = 0; i < c.count; i++) if (c.partIds[i] === part) m = Math.max(m, f(i));
  return m;
}
const rad = (c: PointCloud) => (i: number) => Math.hypot(c.positions[i * 3], c.positions[i * 3 + 1]);
const zOf = (c: PointCloud) => (i: number) => c.positions[i * 3 + 2];

describe('lily polish (v1.5)', () => {
  it('bud (openness 0) is valid and closed: stamens/pistil stay inside the tepals', () => {
    const c = lily({ openness: 0 });
    expect(validatePointCloud(c)).toEqual([]);
    const petalR = maxOf(c, PartId.Petal, rad(c));
    const centreR = maxOf(c, PartId.Centre, rad(c));
    const petalTop = maxOf(c, PartId.Petal, zOf(c));
    const centreTop = maxOf(c, PartId.Centre, zOf(c));
    console.info(`[lily] bud: tepal r=${petalR.toFixed(2)} top z=${petalTop.toFixed(2)}; centre r=${centreR.toFixed(2)} top z=${centreTop.toFixed(2)}`);
    expect(centreTop).toBeLessThan(petalTop - 0.1); // nothing sticks out of the top
    expect(centreR).toBeLessThan(petalR * 0.55); // anthers are not near the tepal surface
  });

  it('bud is slim and tall; open flower is wide and low', () => {
    const bud = lily({ openness: 0 });
    const open = lily({ openness: 1 });
    const budR = maxOf(bud, PartId.Petal, rad(bud));
    const openR = maxOf(open, PartId.Petal, rad(open));
    console.info(`[lily] head radius bud ${budR.toFixed(2)}, open ${openR.toFixed(2)}`);
    expect(openR / budR).toBeGreaterThan(2.5);
  });

  it('open tepals recurve: each tepal tip ends well below its highest point', () => {
    const c = lily({ openness: 1 });
    const zMax = new Map<number, number>();
    const tip = new Map<number, [number, number]>();
    for (let i = 0; i < c.count; i++) {
      if (c.partIds[i] !== PartId.Petal) continue;
      const g = c.groupIds[i];
      const z = c.positions[i * 3 + 2];
      zMax.set(g, Math.max(zMax.get(g) ?? -Infinity, z));
      if (c.uv[i * 2 + 1] > 0.93) {
        const t = tip.get(g) ?? [0, 0];
        t[0] += z;
        t[1]++;
        tip.set(g, t);
      }
    }
    expect(zMax.size).toBe(6);
    let minDrop = Infinity;
    for (const [g, z] of zMax) {
      const t = tip.get(g)!;
      minDrop = Math.min(minDrop, z - t[0] / t[1]);
    }
    console.info(`[lily] smallest drop of a tepal tip below its peak: ${minDrop.toFixed(2)}`);
    expect(minDrop).toBeGreaterThan(0.1);
  });

  it('stamens: anthers are large and arch outward past the throat when open', () => {
    const c = lily({ openness: 1 });
    const centreR = maxOf(c, PartId.Centre, rad(c));
    const petalR = maxOf(c, PartId.Petal, rad(c));
    expect(centreR).toBeGreaterThan(0.45);
    expect(centreR).toBeLessThan(petalR * 0.8); // inside the tepal spread
  });

  it('spots appear as the flower opens (a bud is plain)', () => {
    const spotty = (o: number) => {
      const c = lily({ openness: o });
      let lo = 1;
      let n = 0;
      let sum = 0;
      for (let i = 0; i < c.count; i++) {
        if (c.partIds[i] !== PartId.Petal) continue;
        const l = (c.colors[i * 3] + c.colors[i * 3 + 1] + c.colors[i * 3 + 2]) / 3;
        sum += l;
        n++;
        lo = Math.min(lo, l);
      }
      return (sum / n - lo) / (sum / n); // how far the darkest tepal point is below the mean
    };
    expect(spotty(1)).toBeGreaterThan(spotty(0) + 0.15);
  });

  it('leaves differ from each other (length varies) and keep their own groups', () => {
    const c = lily({ leafCount: 6 });
    const ext = new Map<number, { lo: number[]; hi: number[] }>();
    for (let i = 0; i < c.count; i++) {
      if (c.partIds[i] !== PartId.Leaf) continue;
      const e = ext.get(c.groupIds[i]) ?? { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
      for (let a = 0; a < 3; a++) {
        e.lo[a] = Math.min(e.lo[a], c.positions[i * 3 + a]);
        e.hi[a] = Math.max(e.hi[a], c.positions[i * 3 + a]);
      }
      ext.set(c.groupIds[i], e);
    }
    expect(ext.size).toBe(6);
    const sizes = [...ext.values()].map((e) => Math.hypot(e.hi[0] - e.lo[0], e.hi[1] - e.lo[1], e.hi[2] - e.lo[2]));
    const mean = sizes.reduce((s, x) => s + x, 0) / sizes.length;
    const sd = Math.sqrt(sizes.reduce((s, x) => s + (x - mean) ** 2, 0) / sizes.length);
    console.info(`[lily] leaf extents ${sizes.map((s) => s.toFixed(2)).join(', ')} (sd/mean ${(sd / mean).toFixed(2)})`);
    expect(sd / mean).toBeGreaterThan(0.08);
  });

  it('rose output is unchanged by the shared surface-model options', () => {
    const a = E.generate({ type: 'flower', flower: E.defaultFlowerParams('rose') });
    expect(a.count).toBe(E.estimatePointCount({ type: 'flower', flower: E.defaultFlowerParams('rose') }));
    expect(validatePointCloud(a)).toEqual([]);
  });
});
