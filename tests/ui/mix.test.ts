import { describe, expect, it } from 'vitest';
import { DEFAULT_RENDER_STYLE, PartId, type BouquetParams, type GenerationRequest } from '../../src/contracts/types';
import { geometryEngine as g } from '../../src/geometry';
import { headInfo, layoutBouquet } from '../../src/geometry/bouquet';
import { decodeShare, encodeShare } from '../../src/controls/shareLink';
import { editTemplate, mixCounts, stepKind, withCount } from '../../src/controls/mix';
import { limitForMode } from '../../src/controls/words';

const bouquet = (over: Partial<BouquetParams> = {}): BouquetParams => ({ ...g.defaultBouquetParams(), ...over });
const mixed = bouquet({ count: 9, mix: { rose: 3, lily: 3, tulip: 3 } });
const request = (b: BouquetParams): GenerationRequest => ({ type: 'bouquet', bouquet: b });

describe('mixed bouquet', () => {
  it('draws each type with its own colours, and every flower has pluckable petals', () => {
    const l = layoutBouquet(mixed);
    expect(l.flowers.map((f) => f.kind).sort()).toEqual(['lily', 'lily', 'lily', 'rose', 'rose', 'rose', 'tulip', 'tulip', 'tulip']);
    const c = g.generate(request(mixed));
    expect(c.count).toBe(g.estimatePointCount(request(mixed)));
    const petals = new Set<number>();
    for (let i = 0; i < c.count; i++) if (c.partIds[i] === PartId.Petal) petals.add(c.flowerIds![i]!);
    expect(petals.size).toBe(9);
  });
  it('heads do not overlap', () => {
    for (const count of [3, 9, 25]) {
      const n = Math.ceil(count / 3);
      const l = layoutBouquet(bouquet({ count, mix: { rose: n, lily: n, tulip: n } }));
      const at = l.poses.map((p, i) => {
        const f = l.flowers[i]!;
        const up = (f.stemHeight + headInfo(f).centreZ) * f.size; // head centre sits above the stem top
        return p.d.map((d, k) => p.base[k]! + d * up);
      });
      for (let i = 0; i < count; i++) {
        for (let j = i + 1; j < count; j++) {
          const dist = Math.hypot(...at[i]!.map((v, k) => v - at[j]![k]!));
          expect(dist / (l.headR[i]! + l.headR[j]!)).toBeGreaterThan(0.75);
        }
      }
    }
  });
  it('keeps the mix through a share link, and words mode still draws 2', () => {
    const b = editTemplate(mixed, g.defaultFlowerParams('lily'));
    const out = decodeShare(encodeShare({ request: request(b), style: DEFAULT_RENDER_STYLE }), {
      flower: g.defaultFlowerParams,
      bouquet: g.defaultBouquetParams,
    })!;
    expect(out.request).toMatchObject({ bouquet: { mix: b.mix, looks: b.looks } });
    const words = limitForMode(request(b), 'words');
    expect(words.type === 'bouquet' && layoutBouquet(words.bouquet).flowers).toHaveLength(2);
  });
  it('counts: the + adds the current type, rows respect the maximum', () => {
    expect(mixCounts(withCount(mixed, 10))).toEqual({ rose: 4, lily: 3, tulip: 3 });
    expect(mixCounts(stepKind(bouquet(), 'tulip', 1, 25))).toEqual({ rose: 7, lily: 0, tulip: 1 });
    expect(stepKind(bouquet({ count: 25 }), 'lily', 1, 25).count).toBe(25);
    expect(stepKind(stepKind(bouquet(), 'lily', 1, 25), 'lily', -1, 25).mix).toBeUndefined();
  });
});
