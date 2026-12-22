/** Stamens and pistil must not pass through petals. Checked independently of the fitting code. */
import { describe, expect, it } from 'vitest';
import { geometryEngine as E } from '../../src/geometry';
import { fitCentre, lilyCentreTubes, lilyTepalSurfaces } from '../../src/geometry/lily';
import { cross, dot, sub, type Vec3 } from '../../src/geometry/math';
import { createRng } from '../../src/utils/rng';

/** Does segment p-q cross triangle abc? (Moller-Trumbore) */
function crosses(p: Vec3, q: Vec3, a: Vec3, b: Vec3, c: Vec3): boolean {
  const dir = sub(q, p);
  const e1 = sub(b, a);
  const e2 = sub(c, a);
  const h = cross(dir, e2);
  const det = dot(e1, h);
  if (Math.abs(det) < 1e-12) return false;
  const s = sub(p, a);
  const u = dot(s, h) / det;
  const k = cross(s, e1);
  const v = dot(dir, k) / det;
  const t = dot(e2, k) / det;
  return u >= 0 && v >= 0 && u + v <= 1 && t >= 0 && t <= 1;
}

function mesh(P: (s: number, u: number) => Vec3): Array<[Vec3, Vec3, Vec3, Vec3, Vec3]> {
  const NS = 48;
  const NU = 24;
  const out: Array<[Vec3, Vec3, Vec3, Vec3, Vec3]> = [];
  const add = (a: Vec3, b: Vec3, c: Vec3): void => {
    const lo = [0, 1, 2].map((k) => Math.min(a[k], b[k], c[k])) as Vec3;
    const hi = [0, 1, 2].map((k) => Math.max(a[k], b[k], c[k])) as Vec3;
    out.push([a, b, c, lo, hi]);
  };
  for (let i = 0; i < NS; i++)
    for (let j = 0; j < NU; j++) {
      const at = (x: number, y: number): Vec3 => P((i + x) / NS, ((j + y) / NU) * 2 - 1);
      add(at(0, 0), at(1, 0), at(1, 1));
      add(at(0, 0), at(1, 1), at(0, 1));
    }
  return out;
}

describe('lily stamens and pistil stay out of the petals', () => {
  for (const openness of [0, 0.25, 0.5, 0.75, 1]) {
    it(`openness ${openness}`, () => {
      const bad: string[] = [];
      for (const petalCurl of [0, 1, 2])
        for (let seed = 1; seed <= 5; seed++) {
          const p = { ...E.defaultFlowerParams('lily'), seed, openness, petalCurl };
          const tris = lilyTepalSurfaces(p).flatMap((s) => mesh(s.P));
          for (const tube of lilyCentreTubes(p, createRng(seed).fork('centre'), fitCentre(p))) {
            for (let i = 0; i < 60; i++) {
              const a = tube.pos(i / 60);
              const b = tube.pos((i + 1) / 60);
              const hit = tris.some(
                ([x, y, z, lo, hi]) => [0, 1, 2].every((k) => Math.max(a[k], b[k]) >= lo[k] && Math.min(a[k], b[k]) <= hi[k]) && crosses(a, b, x, y, z),
              );
              if (hit) {
                bad.push(`curl ${petalCurl} seed ${seed} group ${tube.group}`);
                break;
              }
            }
          }
        }
      expect(bad).toEqual([]);
    });
  }
});
