/** Bouquets of 2-4 flowers look held in a hand: stems pass each other without meeting. */
import { describe, expect, it } from 'vitest';
import { geometryEngine as E } from '../../src/geometry';
import { layoutBouquet } from '../../src/geometry/bouquet';
import { validatePointCloud } from '../../src/utils/pointcloud';

describe('hand-held bouquets of 2-4', () => {
  for (const kind of ['rose', 'lily'] as const) {
    it(`${kind}: stems never touch, one flower type, valid`, () => {
      let closest = Infinity;
      for (const count of [2, 3, 4])
        for (const spread of [0, 0.5, 1])
          for (let seed = 1; seed <= 8; seed++) {
            const b = { ...E.defaultBouquetParams(), count, spread, seed, heightVariation: seed % 2 };
            b.template = { ...E.defaultFlowerParams(kind), pointDensity: 3 };
            const L = layoutBouquet(b);
            expect(L.flowers.every((f) => f.kind === kind)).toBe(true);
            // stem axes, from the cut end to the stem top
            const stems = L.poses.map((q, i) => {
              const len = L.flowers[i].stemHeight * L.flowers[i].size;
              return Array.from({ length: 121 }, (_, k) => q.base.map((v, a) => v + (q.d[a] * len * k) / 120));
            });
            for (let i = 0; i < count; i++)
              for (let j = i + 1; j < count; j++)
                for (const p of stems[i]) for (const q of stems[j]) closest = Math.min(closest, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
            if (seed === 1) expect(validatePointCloud(E.generate({ type: 'bouquet', bouquet: b }))).toEqual([]);
          }
      console.info(`[hand-held ${kind}] closest stem axes ${closest.toFixed(3)}`);
      expect(closest).toBeGreaterThan(0.08); // stem diameter is about 0.06
    });
  }
});
