import { describe, expect, it } from 'vitest';
import { PartId, type FlowerKind } from '../../src/contracts/types';
import { geometryEngine as E } from '../../src/geometry';

/** Mean hue (degrees), share of washed-out points (bright but greyish) and mean value of the petals. */
function petals(kind: FlowerKind, colorPrimary?: string) {
  const f = E.defaultFlowerParams(kind);
  const c = E.generate({ type: 'flower', flower: { ...f, colorPrimary: colorPrimary ?? f.colorPrimary } });
  let n = 0;
  let washed = 0;
  let value = 0;
  let sat = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < c.count; i++) {
    if (c.partIds[i] !== PartId.Petal) continue;
    const [r, g, b] = [c.colors[i * 3], c.colors[i * 3 + 1], c.colors[i * 3 + 2]];
    const M = Math.max(r, g, b);
    const d = M - Math.min(r, g, b);
    const S = M ? d / M : 0;
    n++;
    value += M;
    sat += S;
    if (S < 0.35 && M > 0.75) washed++;
    if (d > 0) {
      const h = M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4;
      x += Math.cos((h * Math.PI) / 3) * S;
      y += Math.sin((h * Math.PI) / 3) * S;
    }
  }
  return { washed: washed / n, value: value / n, sat: sat / n, hue: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360 };
}
const hueDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

describe('colour (v1.6)', () => {
  it('default rose and lily petals are rich, never washed out', () => {
    for (const kind of ['rose', 'lily'] as const) {
      const m = petals(kind);
      expect(m.washed).toBeLessThan(0.02);
      expect(m.sat).toBeGreaterThan(0.6);
    }
  });

  it("the user's colour stays recognisable (hue within 15 degrees)", () => {
    for (const [hex, hue] of [
      ['#c8143c', 347],
      ['#ffcc00', 48],
      ['#7a3cf0', 261],
      ['#ff5b91', 340],
    ] as const) {
      for (const kind of ['rose', 'lily'] as const) expect(hueDiff(petals(kind, hex).hue, hue)).toBeLessThan(15);
    }
  });

  it('white stays white and light; no colour is invented', () => {
    const m = petals('rose', '#f6f1ea');
    expect(m.sat).toBeLessThan(0.12);
    expect(m.value).toBeGreaterThan(0.75);
  });

  it('foliage uses several greens', () => {
    const c = E.generate({ type: 'flower', flower: E.defaultFlowerParams('rose') });
    const hues: number[] = [];
    for (let i = 0; i < c.count; i++) {
      if (c.partIds[i] !== PartId.Leaf && c.partIds[i] !== PartId.Stem) continue;
      const [r, g, b] = [c.colors[i * 3], c.colors[i * 3 + 1], c.colors[i * 3 + 2]];
      const M = Math.max(r, g, b);
      const d = M - Math.min(r, g, b);
      if (d > 0.02 && M === g) hues.push(60 * ((b - r) / d + 2));
    }
    hues.sort((a, b) => a - b);
    expect(hues[Math.floor(hues.length * 0.95)] - hues[Math.floor(hues.length * 0.05)]).toBeGreaterThan(30);
  });
});
