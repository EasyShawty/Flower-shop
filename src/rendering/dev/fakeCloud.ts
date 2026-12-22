/**
 * Test data for the renderer: a contract-valid procedural rose (petals, centre, sepals, stem, two leaves).
 * NOT the geometry engine (that is ART 2's job). It exists so ART 3 can work before geometry lands.
 *
 * Built independently from the documented reference (REFERENCE_MATERIAL.md, "Procedural rose generator").
 * See ASSUMPTIONS below. Deterministic: same options => identical arrays. No Math.random().
 *
 * ASSUMPTIONS (the original Python is only partly visible, so these are mine):
 *  A1. The flower frame is the identity: flower axis = world +Z, dome centre on the axis at HEAD_Z.
 *      (The reference's `flower_frame(axis, spin)` and `origin`/`frame` calculations are not visible.)
 *  A2. A petal is a patch of a spherical shell around the dome centre. The reference's
 *      `angle = GOLDEN*k + u*span` is the azimuth around the axis; `radius`/`height` come from the polar angle
 *      phi: radius = rho*sin(phi), height = rho*cos(phi).
 *  A3. The reference's `s` (linspace 0.25..1) is mapped to v in 0..1 (the contract's uv.v) across the petal's
 *      polar range [phiStart, phiEnd]. `u` in -1..1 is the same u as the reference.
 *  A4. Constants kept from the reference: petals = 17, GOLDEN = pi*(3 - sqrt 5), span = 1.35 - 0.50*q,
 *      q = k/(petals-1). `reach` (0.95 + 0.22 q) is used as a relative shell radius: rho = ROSE_SIZE*(0.42 + 0.58 q^0.85).
 *  A5. Normals point to the inner/upper face of the cup (toward the dome centre) for petals and sepals.
 *      Curl/ripple/jitter perturb positions only; normals stay analytic, so they are approximate there.
 *  A6. Spacing is not a parameter: the point budget (targetPoints) is split by surface area instead.
 */
import { LIMITS, PartId, type PointCloud } from '../../contracts/types';
import { allocPointCloud, mergePointClouds, transformPointCloud } from '../../utils/pointcloud';
import { hexToRgb01 } from '../style';

export interface FakeCloudOptions {
  seed?: number;
  /** Total points, approximately (default 100_000). Clamped to 1_000..LIMITS.maxPoints*0.95. */
  targetPoints?: number;
  /** 6..40, default 17 (the reference value). */
  petals?: number;
  /** 0..1, default 0.8. */
  openness?: number;
  /** 0..2, default 1. */
  curl?: number;
  /** 0..1, default 0.3. */
  stemBend?: number;
  colorPrimary?: string;
  colorLeaf?: string;
  colorCentre?: string;
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const ROSE_SIZE = 0.55;
const HEAD_Z = 1.9;
const STEM_TOP_Z = 1.55;
const TAU = Math.PI * 2;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lin = (i: number, n: number) => (n <= 1 ? 0 : i / (n - 1));

/** Grid size (along, across) with about `n` points; `aspect` = length along / length across. */
function gridDims(n: number, aspect: number, minDim = 4): [number, number] {
  const along = Math.max(minDim, Math.round(Math.sqrt(Math.max(1, n) * Math.max(0.1, aspect))));
  const across = Math.max(minDim, Math.round(n / along));
  return [along, across];
}

class Writer {
  i = 0;
  constructor(readonly c: PointCloud) {}
  add(
    p: readonly [number, number, number],
    n: readonly [number, number, number],
    t: readonly [number, number, number],
    rgb: readonly [number, number, number],
    u: number,
    v: number,
    part: number,
    group: number,
  ): void {
    const i = this.i++;
    const k = i * 3;
    const c = this.c;
    c.positions[k] = p[0]; c.positions[k + 1] = p[1]; c.positions[k + 2] = p[2];
    c.normals[k] = n[0]; c.normals[k + 1] = n[1]; c.normals[k + 2] = n[2];
    c.tangents[k] = t[0]; c.tangents[k + 1] = t[1]; c.tangents[k + 2] = t[2];
    c.colors[k] = clamp(rgb[0], 0, 1); c.colors[k + 1] = clamp(rgb[1], 0, 1); c.colors[k + 2] = clamp(rgb[2], 0, 1);
    c.uv[i * 2] = clamp(u, 0, 1);
    c.uv[i * 2 + 1] = clamp(v, 0, 1);
    c.partIds[i] = part;
    c.groupIds[i] = group;
  }
}

interface Part {
  count: number;
  emit: (w: Writer) => void;
}

export function makeFakeCloud(opts: FakeCloudOptions = {}): PointCloud {
  const rng = mulberry32(opts.seed ?? 1);
  const target = clamp(Math.round(opts.targetPoints ?? 100_000), 1_000, Math.floor(LIMITS.maxPoints * 0.95));
  const petals = clamp(Math.round(opts.petals ?? 17), 6, 40);
  const openness = clamp(opts.openness ?? 0.8, 0, 1);
  const curl = clamp(opts.curl ?? 1, 0, 2);
  const bend = clamp(opts.stemBend ?? 0.3, 0, 1);
  const petalRgb = hexToRgb01(opts.colorPrimary ?? '#ff5b91');
  const leafRgb = hexToRgb01(opts.colorLeaf ?? '#36aa75');
  const centreRgb = hexToRgb01(opts.colorCentre ?? '#ffd17c');

  const stemX = (t: number) => 0.2 * bend * t * t; // stem centre-line offset in x
  const headX = stemX(1);

  let group = 0;
  const parts: Part[] = [];

  // ---- Petals (80%) -------------------------------------------------------
  const budget = { petals: 0.8, centre: 0.02, sepals: 0.03, stem: 0.07, leaf: 0.04 };
  interface PetalPlan { k: number; q: number; rho: number; phiS: number; phiE: number; span: number; w: number }
  const plans: PetalPlan[] = [];
  for (let k = 0; k < petals; k++) {
    const q = petals === 1 ? 0 : k / (petals - 1);
    const rho = ROSE_SIZE * (0.42 + 0.58 * Math.pow(q, 0.85));
    const phiS = lerp(0.0, 0.75, q);
    const phiE = lerp(0.85, 1.25 + 0.85 * openness, q);
    const span = 1.35 - 0.5 * q;
    const sinMid = Math.max(0.2, Math.sin((phiS + phiE) / 2));
    plans.push({ k, q, rho, phiS, phiE, span, w: rho * rho * (phiE - phiS) * 2 * span * sinMid });
  }
  const wSum = plans.reduce((s, p) => s + p.w, 0);
  for (const p of plans) {
    const n = Math.max(40, Math.round((target * budget.petals * p.w) / wSum));
    const sinMid = Math.max(0.2, Math.sin((p.phiS + p.phiE) / 2));
    const [ns, nu] = gridDims(n, (p.phiE - p.phiS) / (2 * p.span * sinMid), 6);
    const toneJitter = 0.94 + rng() * 0.12;
    const g = group++;
    parts.push({
      count: ns * nu,
      emit: (w) => {
        for (let i = 0; i < ns; i++) {
          const v = lin(i, ns);
          const phi = p.phiS + (p.phiE - p.phiS) * v;
          const taper = 1 - 0.4 * Math.pow(v, 4);
          for (let j = 0; j < nu; j++) {
            const u = lin(j, nu) * 2 - 1;
            const a = GOLDEN * p.k + u * p.span * taper;
            const flare = 0.1 * curl * Math.pow(v, 3) * (0.4 + 0.6 * Math.abs(u));
            const ripple = 0.012 * Math.sin(5 * u + p.k) * v;
            const rho = p.rho * (1 + flare) + ripple + (rng() - 0.5) * 0.008;
            const sp = Math.sin(phi), cp = Math.cos(phi), ca = Math.cos(a), sa = Math.sin(a);
            const dir: [number, number, number] = [sp * ca, sp * sa, cp];
            const shade = (0.62 + 0.38 * Math.pow(v, 0.8)) * (0.8 + 0.2 * p.q) * toneJitter;
            const edge = 0.15 * Math.pow(Math.abs(u), 3) * v;
            const rgb: [number, number, number] = [
              petalRgb[0] * shade + (1 - petalRgb[0] * shade) * edge,
              petalRgb[1] * shade + (1 - petalRgb[1] * shade) * edge,
              petalRgb[2] * shade + (1 - petalRgb[2] * shade) * edge,
            ];
            w.add(
              [headX + rho * dir[0], rho * dir[1], HEAD_Z + rho * dir[2]],
              [-dir[0], -dir[1], -dir[2]],
              [-sa, ca, 0],
              rgb, (u + 1) / 2, v, PartId.Petal, g,
            );
          }
        }
      },
    });
  }

  // ---- Centre (2%): Fibonacci-disc cap ------------------------------------
  {
    const n = Math.max(50, Math.round(target * budget.centre));
    const g = group++;
    const rho = 0.2, phiMax = 0.7;
    parts.push({
      count: n,
      emit: (w) => {
        for (let i = 0; i < n; i++) {
          const phi = phiMax * Math.sqrt((i + 0.5) / n);
          const a = i * GOLDEN;
          const sp = Math.sin(phi), cp = Math.cos(phi), ca = Math.cos(a), sa = Math.sin(a);
          const dir: [number, number, number] = [sp * ca, sp * sa, cp];
          const tone = 0.9 + rng() * 0.1;
          w.add(
            [headX + rho * dir[0], rho * dir[1], HEAD_Z + 0.02 + rho * dir[2]],
            dir, [-sa, ca, 0],
            [centreRgb[0] * tone, centreRgb[1] * tone, centreRgb[2] * tone],
            (((a / TAU) % 1) + 1) % 1, phi / phiMax, PartId.Centre, g,
          );
        }
      },
    });
  }

  // ---- Sepals (3%): five pointed patches under the head --------------------
  for (let j = 0; j < 5; j++) {
    const n = Math.max(30, Math.round((target * budget.sepals) / 5));
    const [ns, nu] = gridDims(n, 2.5, 4);
    const g = group++;
    const a0 = (j * TAU) / 5 + 0.3;
    const rho = ROSE_SIZE * 0.9;
    parts.push({
      count: ns * nu,
      emit: (w) => {
        for (let i = 0; i < ns; i++) {
          const v = lin(i, ns);
          const phi = lerp(1.65, 2.55, v);
          const half = 0.03 + 0.22 * Math.sin(Math.PI * Math.min(1, v * 1.15)) * (1 - 0.6 * v);
          for (let m = 0; m < nu; m++) {
            const u = lin(m, nu) * 2 - 1;
            const a = a0 + u * half;
            const sp = Math.sin(phi), cp = Math.cos(phi), ca = Math.cos(a), sa = Math.sin(a);
            const shade = 0.7 + 0.3 * v;
            w.add(
              [headX + rho * sp * ca, rho * sp * sa, HEAD_Z + rho * cp],
              [-sp * ca, -sp * sa, -cp], [-sa, ca, 0],
              [leafRgb[0] * shade, leafRgb[1] * shade, leafRgb[2] * shade],
              (u + 1) / 2, v, PartId.Sepal, g,
            );
          }
        }
      },
    });
  }

  // ---- Stem (7%): tube along a gentle curve --------------------------------
  {
    const around = 12;
    const rings = Math.max(8, Math.round((target * budget.stem) / around));
    const g = group++;
    parts.push({
      count: rings * around,
      emit: (w) => {
        for (let i = 0; i < rings; i++) {
          const t = lin(i, rings);
          const r = 0.04 * (1 - 0.3 * t);
          for (let j = 0; j < around; j++) {
            const th = ((j + 0.5 * (i % 2)) / around) * TAU + (rng() - 0.5) * 0.05;
            const c = Math.cos(th), s = Math.sin(th);
            const shade = 0.7 + 0.3 * t;
            w.add(
              [stemX(t) + r * c, r * s, STEM_TOP_Z * t],
              [c, s, 0], [-s, c, 0],
              [leafRgb[0] * shade * 0.9, leafRgb[1] * shade * 0.9, leafRgb[2] * shade * 0.9],
              (((th / TAU) % 1) + 1) % 1, t, PartId.Stem, g,
            );
          }
        }
      },
    });
  }

  // ---- Two leaves (4% each) ------------------------------------------------
  const leaves = [
    { t0: 0.3, az: 0.5 },
    { t0: 0.55, az: 0.5 + Math.PI * 0.85 },
  ];
  for (const leaf of leaves) {
    const n = Math.max(60, Math.round(target * budget.leaf));
    const [ns, nu] = gridDims(n, 3.5, 6);
    const g = group++;
    const L = 0.62, wMax = 0.17;
    const Dx = Math.cos(leaf.az), Dy = Math.sin(leaf.az);
    const Px = -Dy, Py = Dx; // horizontal perpendicular (Z x D)
    const bx = stemX(leaf.t0), bz = STEM_TOP_Z * leaf.t0;
    parts.push({
      count: ns * nu,
      emit: (w) => {
        for (let i = 0; i < ns; i++) {
          const v = lin(i, ns);
          const s = 0.02 + 0.96 * v; // avoid the zero-width ends where the normal is undefined
          const width = wMax * Math.sin(Math.PI * s) * (1 - 0.25 * s);
          const dWidth = wMax * (Math.PI * Math.cos(Math.PI * s) * (1 - 0.25 * s) - 0.25 * Math.sin(Math.PI * s));
          const h = 0.18 * s - 0.28 * s * s;
          const dh = 0.18 - 0.56 * s;
          for (let j = 0; j < nu; j++) {
            const u = lin(j, nu) * 2 - 1;
            const cupK = 0.06 * (width / wMax);
            const z = bz + h - cupK * u * u;
            // Partial derivatives of P(s,u) = B + D*(0.03+s*L) + Pd*u*width(s) + Z*(h(s) - cupK(s)*u^2)
            const psx = Dx * L + Px * u * dWidth, psy = Dy * L + Py * u * dWidth;
            const psz = dh - 0.06 * (dWidth / wMax) * u * u;
            const pux = Px * width, puy = Py * width, puz = -2 * cupK * u;
            let nx = psy * puz - psz * puy;
            let ny = psz * pux - psx * puz;
            let nz = psx * puy - psy * pux;
            if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
            const nl = Math.hypot(nx, ny, nz) || 1;
            const tl = Math.hypot(pux, puy, puz) || 1;
            const shade = 0.7 + 0.3 * v;
            w.add(
              [bx + Dx * (0.03 + s * L) + Px * u * width, Dy * (0.03 + s * L) + Py * u * width, z],
              [nx / nl, ny / nl, nz / nl],
              [pux / tl, puy / tl, puz / tl],
              [leafRgb[0] * shade, leafRgb[1] * shade, leafRgb[2] * shade],
              (u + 1) / 2, v, PartId.Leaf, g,
            );
          }
        }
      },
    });
  }

  const total = parts.reduce((s, p) => s + p.count, 0);
  const cloud = allocPointCloud(total);
  const writer = new Writer(cloud);
  for (const p of parts) p.emit(writer);
  if (writer.i !== total) throw new Error(`fakeCloud: planned ${total} points but wrote ${writer.i}`);
  return cloud;
}

// ---------------------------------------------------------------------------
// Multi-flower test cloud (contract 1.2: carries flowerIds)
// ---------------------------------------------------------------------------

export interface FakeBouquetOptions {
  /** 1..25 flowers. */
  flowers?: number;
  /** Total points over all flowers (default 363_000 for 7 roses; clamped to 395_000). */
  totalPoints?: number;
  seed?: number;
}

/**
 * Roses on a golden-angle disc, each yawed, scaled 0.85..1.15 and leaning outward, merged with unique groupIds and
 * flowerIds 0..n-1. Deterministic. Overlaps like a real bouquet because the heads are close together.
 */
export function makeFakeBouquet(opts: FakeBouquetOptions = {}): PointCloud {
  const n = clamp(Math.round(opts.flowers ?? 7), 1, 25);
  const total = clamp(Math.round(opts.totalPoints ?? 363_000), 1000 * n, 395_000);
  const seed = opts.seed ?? 1;
  const rng = mulberry32(seed * 7919 + 13);
  const parts: PointCloud[] = [];
  for (let i = 0; i < n; i++) {
    const c = makeFakeCloud({ seed: seed * 1000 + i, targetPoints: Math.floor(total / n), stemBend: 0.1 + 0.4 * rng() });
    c.flowerIds = new Uint16Array(c.count); // all 0; mergePointClouds shifts them to be unique
    const a = i * GOLDEN;
    const r = i === 0 ? 0 : 0.28 * Math.sqrt(i);
    const yaw = rng() * TAU;
    const scale = 0.85 + 0.3 * rng();
    const tilt = n === 1 ? 0 : 0.35 * Math.min(1, r / 1.2);
    // R = Rz(a + pi/2) * Rx(tilt) * Rz(yaw), uniform scale, then translate to (r cos a, r sin a, 0).
    const lean = a + Math.PI / 2;
    const cz = Math.cos(yaw), sz = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt), cl = Math.cos(lean), sl = Math.sin(lean);
    const m3 = [
      // columns of Rx(tilt)*Rz(yaw)
      [cz, ct * sz, st * sz],
      [-sz, ct * cz, st * cz],
      [0, -st, ct],
    ];
    const cols = m3.map(([x, y, z]) => [cl * x - sl * y, sl * x + cl * y, z]); // apply Rz(lean)
    const m = [
      cols[0][0] * scale, cols[0][1] * scale, cols[0][2] * scale, 0,
      cols[1][0] * scale, cols[1][1] * scale, cols[1][2] * scale, 0,
      cols[2][0] * scale, cols[2][1] * scale, cols[2][2] * scale, 0,
      r * Math.cos(a), r * Math.sin(a), 0, 1,
    ];
    parts.push(transformPointCloud(c, m));
  }
  return mergePointClouds(parts);
}
