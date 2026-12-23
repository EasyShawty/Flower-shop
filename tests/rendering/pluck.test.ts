import { describe, expect, it } from 'vitest';
import { PartId, StudioError } from '../../src/contracts/types';
import { makeFakeBouquet } from '../../src/rendering/dev/fakeCloud';
import { computeFlowerPhysics } from '../../src/rendering/physics';
import {
  HOVER, HoverTracker, PLUCK, PLUCK_TOTAL_SEC, PluckManager, applyPose, buildGroupIndex, groupIndices, petalPose, petalStats, pickPetal, restPose, settleRest, makeHinge, hingePose, pullAngle, springAngle, PULL,
} from '../../src/rendering/pluck';

const cloud = makeFakeBouquet({ flowers: 3, totalPoints: 60_000, seed: 2 });
const slots = Float32Array.from(cloud.flowerIds!);
const gi = buildGroupIndex(cloud.groupIds, cloud.partIds, slots, cloud.count);
const phys = computeFlowerPhysics(cloud.positions, cloud.partIds, slots, cloud.count);
const petalGroups: number[] = [];
for (let g = 0; g < 65536; g++) if (gi.part[g] === PartId.Petal) petalGroups.push(g);
const stemMinZ = (flower: number) => { let z = Infinity; for (let i = 0; i < cloud.count; i++) if (cloud.partIds[i] === 1 && slots[i] === flower && cloud.positions[i * 3 + 2] < z) z = cloud.positions[i * 3 + 2]; return z; };
const codeOf = (fn: () => void) => { try { fn(); return 'none'; } catch (e) { return e instanceof StudioError ? e.code : 'other'; } };

describe('group index', () => {
  it('lists every point of a group, with one part and one flower per group', () => {
    let total = 0;
    for (let g = 0; g < 65536; g++) total += groupIndices(gi, g).length;
    expect(total).toBe(cloud.count);
    const g = petalGroups[3];
    for (const i of groupIndices(gi, g)) { expect(cloud.groupIds[i]).toBe(g); expect(cloud.partIds[i]).toBe(PartId.Petal); }
    expect(gi.petalPoints.length).toBe(Array.from(cloud.partIds).filter((p) => p === 0).length);
  });
});

describe('PluckManager', () => {
  it('plucks petals, is idempotent, rejects unknown and non-petal groups, caps at 200, restores every petal', () => {
    const m = new PluckManager(gi);
    expect(m.pluck(petalGroups[0], 0)).toBe('ok');
    expect(m.pluck(petalGroups[0], 5)).toBe('already');
    expect(m.count).toBe(1);
    let stem = -1; for (let g = 0; g < 65536; g++) if (gi.part[g] === PartId.Stem) { stem = g; break; }
    expect(codeOf(() => m.pluck(stem, 0))).toBe('INVALID_PARAM');
    expect(codeOf(() => m.pluck(60000, 0))).toBe('INVALID_PARAM');
    expect(codeOf(() => m.pluck(-1, 0))).toBe('INVALID_PARAM');
    expect(codeOf(() => m.pluck(1.5, 0))).toBe('INVALID_PARAM');
    expect(codeOf(() => new PluckManager(null).pluck(1, 0))).toBe('INVALID_PARAM');
    for (const g of petalGroups) m.pluck(g, 0);
    expect(m.count).toBe(Math.min(PLUCK.maxPlucked, petalGroups.length));
    const restored = m.restoreAll();
    expect(restored.length).toBe(Math.min(PLUCK.maxPlucked, petalGroups.length));
    expect(new Set(restored).size).toBe(restored.length);
    expect(m.count).toBe(0);
    const small = new PluckManager(gi, 2);
    small.pluck(petalGroups[0], 0); small.pluck(petalGroups[1], 0);
    expect(small.pluck(petalGroups[2], 0)).toBe('full');
  });
});

describe('landing position', () => {
  it('the petal ends flat at (lowest stem z of ITS flower) + 0.01, 0.15-0.7 from that flower\'s stem base, deterministic', () => {
    const lines: string[] = [];
    for (const g of petalGroups.slice(0, 40)) {
      const flower = gi.flower[g];
      const idx = groupIndices(gi, g);
      const stats = petalStats(idx, cloud.positions, cloud.normals, cloud.tangents);
      const rest = restPose(g, phys[flower].pivotX, phys[flower].pivotY, stemMinZ(flower));
      const end = petalPose(stats, rest, g, PLUCK_TOTAL_SEC + 0.01);
      expect(end.done).toBe(true);
      expect(end.center[2]).toBeCloseTo(stemMinZ(flower) + 0.01, 6);
      const r = Math.hypot(end.center[0] - phys[flower].pivotX, end.center[1] - phys[flower].pivotY);
      expect(r).toBeGreaterThanOrEqual(PLUCK.minRadius - 1e-9);
      expect(r).toBeLessThanOrEqual(PLUCK.maxRadius + 1e-9);
      expect(restPose(g, phys[flower].pivotX, phys[flower].pivotY, stemMinZ(flower))).toEqual(rest);
      // lying flat: the mean normal of the transformed points points straight up
      const out = { positions: new Float32Array(idx.length * 3), normals: new Float32Array(idx.length * 3), tangents: new Float32Array(idx.length * 3) };
      applyPose(idx, stats, end, cloud, out, 0);
      let nz = 0, nx = 0, ny = 0, zs: number[] = [];
      for (let j = 0; j < idx.length; j++) { nx += out.normals[j * 3]; ny += out.normals[j * 3 + 1]; nz += out.normals[j * 3 + 2]; zs.push(out.positions[j * 3 + 2]); }
      const l = Math.hypot(nx, ny, nz);
      expect(nz / l).toBeGreaterThan(0.999);
      const spread = Math.max(...zs) - Math.min(...zs);
      if (g === petalGroups[0]) lines.push(`first petal: centroid z ${end.center[2].toFixed(3)} (stem end ${stemMinZ(flower).toFixed(3)}), distance from stem base ${r.toFixed(3)}, thickness of the lying petal ${spread.toFixed(3)}`);
    }
    console.log('PLUCK LANDING ' + lines.join(' | '));
  });
  it('the fall is continuous: starts at the original pose, ends at rest, stays finite', () => {
    const g = petalGroups[5], flower = gi.flower[g], idx = groupIndices(gi, g);
    const stats = petalStats(idx, cloud.positions, cloud.normals, cloud.tangents);
    const rest = restPose(g, phys[flower].pivotX, phys[flower].pivotY, stemMinZ(flower));
    const start = petalPose(stats, rest, g, 0);
    expect(Math.hypot(...start.center.map((v, i) => v - stats.centroid[i]))).toBeLessThan(1e-6);
    let prev = start.center;
    for (let t = 0; t <= PLUCK_TOTAL_SEC + 0.1; t += 1 / 60) {
      const p = petalPose(stats, rest, g, t);
      expect(p.center.every(Number.isFinite) && p.q.every(Number.isFinite)).toBe(true);
      expect(Math.hypot(...p.center.map((v, i) => v - prev[i]))).toBeLessThan(0.15); // no teleporting between frames
      prev = p.center;
    }
  });
});

describe('hover dwell', () => {
  it('fires once after 800 ms of rest, resets on a >4 px move, clears after a >6 px move', () => {
    const h = new HoverTracker();
    h.move(100, 100, 0);
    expect(h.tick(799, 800)).toBe(false);
    h.move(102, 101, 400); // jitter inside 4 px keeps the rest going
    expect(h.tick(801, 800)).toBe(true);
    expect(h.tick(900, 800)).toBe(false); // only once
    h.setActive(true);
    expect(h.move(103, 100, 1000)).toBe(false); // 3 px: still hovering
    expect(h.move(108, 100, 1100)).toBe(true); // 8 px from where the hover was shown: cleared
    expect(h.isActive).toBe(false);
    // a move of more than 4 px restarts the dwell timer
    h.move(300, 300, 2000);
    expect(h.tick(2700, 800)).toBe(false);
    h.move(310, 300, 2700);
    expect(h.tick(3400, 800)).toBe(false);
    expect(h.tick(3501, 800)).toBe(true);
    expect(h.reset()).toBe(false);
    expect(HOVER.restPx).toBe(4); expect(HOVER.clearPx).toBe(6);
  });
});

describe('pickPetal', () => {
  const f = 1 / Math.tan(Math.PI / 6);
  const proj = [f, 0, 0, 0, 0, f, 0, 0, 0, 0, -1.002, -1, 0, 0, -0.2, 0];
  const mv = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -6, 1];
  // two overlapping petals: group 7 in front (z = 0), group 9 behind (z = -1) at the same screen place
  const positions = new Float32Array([0, 0, 0, 0.02, 0, 0, 0, 0, -1, 0.02, 0, -1]);
  const groups = [7, 7, 9, 9];
  const base = { petalPoints: [0, 1, 2, 3], positions, groups, modelView: mv, projection: proj, width: 200, height: 200, px: 100, py: 100 };
  it('picks the nearest-depth petal within 8 px, nothing farther away, and skips plucked groups', () => {
    expect(pickPetal(base)).toBe(7);
    expect(pickPetal({ ...base, px: 100 + 7, py: 100 })).toBe(7); // ~7 px away is still within 8 px
    expect(pickPetal({ ...base, px: 130, py: 100 })).toBeNull();
    const hidden = new Uint8Array(65536); hidden[7] = 1;
    expect(pickPetal({ ...base, hidden })).toBe(9);
  });
  it('picks bent flowers where they really are', () => {
    const pivots = new Float32Array(26 * 4); pivots[3] = 1; // slot 0: pivot z 0, 1 / height 1
    const tilt = new Float32Array(26 * 2); tilt[0] = 0.4;
    const p = new Float32Array([0, 0, 1]); // head point 1 unit above the pivot moves 0.4 in x
    const args = { ...base, petalPoints: [0], positions: p, groups: [3], flowers: [0], bend: { pivots, tilt } };
    expect(pickPetal({ ...args, px: 100, py: 100 })).toBeNull();
    const sx = 100 + 100 * f * (0.4 / 5.08); // bent to x = 0.4, z = 0.92 (depth 5.08)
    expect(pickPetal({ ...args, px: sx, py: 100 })).toBe(3);
  });
});

describe('resting petals', () => {
  it('never clump or sink into each other and never go through the floor', () => {
    const floor = 0;
    const taken: { x: number; y: number; r: number; top: number }[] = [];
    for (const g of petalGroups.slice(0, 60)) {
      const idx = groupIndices(gi, g);
      const stats = petalStats(idx, cloud.positions, cloud.normals, cloud.tangents);
      const rest = settleRest(restPose(g, 0, 0, floor), stats, taken);
      for (const d of taken) expect(Math.hypot(rest.x - d.x, rest.y - d.y)).toBeGreaterThanOrEqual(0.6 * (rest.r + d.r));
      taken.push(rest);
      const out = { positions: new Float32Array(idx.length * 3), normals: new Float32Array(idx.length * 3), tangents: new Float32Array(idx.length * 3) };
      for (const t of [1.2, 1.25, PLUCK_TOTAL_SEC + 1]) {
        applyPose(idx, stats, petalPose(stats, rest, g, t), cloud, out, 0);
        for (let j = 0; j < idx.length; j++) expect(out.positions[j * 3 + 2]).toBeGreaterThan(floor - 1e-4);
      }
    }
  });
});

describe('pull to pluck', () => {
  it('bends rigidly about the base, resists, and springs back', () => {
    const idx = groupIndices(gi, petalGroups[0]);
    const stats = petalStats(idx, cloud.positions, cloud.normals, cloud.tangents);
    const h = makeHinge(idx, cloud.positions, [0, 0, 0], stats.centroid, [0, 0, 1]);
    const before = Math.hypot(...stats.centroid.map((v, k) => v - h.base[k]));
    const c = hingePose(stats, h, 0.6).center;
    expect(Math.hypot(...c.map((v, k) => v - h.base[k]))).toBeCloseTo(before, 6);
    expect(pullAngle(100) - pullAngle(50)).toBeLessThan(pullAngle(50) - pullAngle(0));
    expect(springAngle(0.5, PULL.springSec)).toBe(0);
  });
});
