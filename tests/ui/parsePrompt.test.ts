import { describe, expect, it } from 'vitest';
import { fitDensityToBudget, parsePrompt, ruleBasedInterpreter } from '../../src/ai';
import { BUILT_IN_DEFAULTS as defaultsForTests } from '../../src/ai/defaults';
import {
  LIMITS,
  PARAM_RANGES,
  type FlowerParams,
  type GenerationRequest,
  type ParseResult,
  type ValidationIssue,
} from '../../src/contracts/types';

// Small stand-in for geometry.validate (only the compiler's App.tsx may import the real engine).
// Errors for impossible values; warnings (not errors) for out-of-range values, like the contract.
const FLOWER_KEYS = [
  'petalCount', 'petalCurl', 'openness', 'size', 'stemHeight', 'stemBend', 'leafCount', 'pointDensity',
] as const;

function stubValidate(r: GenerationRequest): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const check = (path: string, v: unknown, range?: { min: number; max: number }) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      issues.push({ path, message: 'not a finite number', severity: 'error' });
    } else if (range && (v < range.min || v > range.max)) {
      issues.push({ path, message: 'out of range', severity: 'warning' });
    }
  };
  const flower = (f: FlowerParams, p: string) => {
    check(`${p}.seed`, f.seed);
    for (const k of FLOWER_KEYS) check(`${p}.${k}`, f[k], PARAM_RANGES[k]);
  };
  if (r.type === 'flower') flower(r.flower, 'flower');
  else {
    const b = r.bouquet;
    check('bouquet.count', b.count, PARAM_RANGES.bouquetCount);
    check('bouquet.spread', b.spread, PARAM_RANGES.spread);
    check('bouquet.heightVariation', b.heightVariation, PARAM_RANGES.heightVariation);
    check('bouquet.colorVariation', b.colorVariation, PARAM_RANGES.colorVariation);
    flower(b.template, 'bouquet.template');
  }
  return issues;
}

const HEX = /^#[0-9a-f]{6}$/;
const parse = (text: string): ParseResult => parsePrompt(text, defaultsForTests);

function flowerOf(r: ParseResult): FlowerParams {
  return r.request.type === 'flower' ? r.request.flower : r.request.bouquet.template;
}
function hue(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
};

function expectValid(r: ParseResult) {
  expect(stubValidate(r.request).filter((i) => i.severity === 'error')).toEqual([]);
  // stricter than validate(): nothing may need clamping
  expect(stubValidate(r.request)).toEqual([]);
  const f = flowerOf(r);
  for (const k of FLOWER_KEYS) {
    const range = PARAM_RANGES[k];
    expect(f[k]).toBeGreaterThanOrEqual(range.min);
    expect(f[k]).toBeLessThanOrEqual(range.max);
  }
  for (const c of [f.colorPrimary, f.colorLeaf, f.colorCentre]) expect(c).toMatch(HEX);
  if (f.colorSecondary !== undefined) expect(f.colorSecondary).toMatch(HEX);
  expect(r.confidence).toBeGreaterThanOrEqual(0);
  expect(r.confidence).toBeLessThanOrEqual(1);
  expect(Array.isArray(r.warnings)).toBe(true);
}

describe('example prompt', () => {
  const text = 'Create a bouquet of seven pink roses with curved stems, detailed leaves and tightly packed petals.';

  it('gives the expected bouquet', async () => {
    const r = await ruleBasedInterpreter.interpret(text);
    expect(r.request.type).toBe('bouquet');
    if (r.request.type !== 'bouquet') return;
    const b = r.request.bouquet;
    expect(b.count).toBe(7);
    expect(b.template.kind).toBe('rose');
    expect(b.template.colorPrimary).toMatch(HEX);
    const h = hue(b.template.colorPrimary);
    expect(h).toBeGreaterThan(300);
    expect(h).toBeLessThan(350);
    expect(b.template.stemBend).toBeGreaterThan(0.3);
    expect(b.template.leafCount).toBeGreaterThanOrEqual(4);
    expect(b.template.openness).toBeLessThan(0.5);
    expect(r.warnings).toEqual([]);
    expect(r.confidence).toBeGreaterThan(0.5);
    expectValid(r);
  });
});

describe('numbers', () => {
  it.each([
    ['12 red roses', 12],
    ['three white roses', 3],
    ['a bouquet of twenty-five roses', 25],
    ['a dozen roses', 12],
    ['half a dozen yellow roses', 6],
    ['two dozen roses', 24],
    ['a couple of roses', 2],
  ])('%s -> bouquet of %i', (text, count) => {
    const r = parse(text);
    expect(r.request.type).toBe('bouquet');
    if (r.request.type === 'bouquet') expect(r.request.bouquet.count).toBe(Math.min(count, LIMITS.maxBouquetFlowers));
    expectValid(r);
  });

  it('clamps big counts and says so', () => {
    const r = parse('forty roses');
    expect(r.request.type === 'bouquet' && r.request.bouquet.count).toBe(LIMITS.maxBouquetFlowers);
    expect(r.warnings.join(' ')).toMatch(/limited to 25/i);
    expectValid(r);
  });

  it('numbers for petals and leaves', () => {
    const f = flowerOf(parse('a rose with 30 petals and five leaves'));
    expect(f.petalCount).toBe(30);
    expect(f.leafCount).toBe(5);
    expect(flowerOf(parse('a rose with 99 petals')).petalCount).toBe(PARAM_RANGES.petalCount.max);
  });

  it('single flower vs bouquet', () => {
    expect(parse('a rose').request.type).toBe('flower');
    expect(parse('one rose').request.type).toBe('flower');
    expect(parse('a single yellow rose').request.type).toBe('flower');
    expect(parse('a bouquet').request.type).toBe('bouquet');
    expect(parse('pink roses').request.type).toBe('bouquet');
  });

  it('a number with nothing to count is reported', () => {
    const r = parse('a rose 5');
    expect(r.warnings.join(' ')).toMatch(/Ignored "5"/);
    expect(r.request.type).toBe('flower');
  });
});

describe('empty input', () => {
  it.each(['', '   ', '\n\t'])('returns the default rose for %j', (text) => {
    const r = parse(text);
    expect(r.confidence).toBe(0);
    expect(r.request.type).toBe('flower');
    expect(flowerOf(r).kind).toBe('rose');
    expect(flowerOf(r)).toEqual(defaultsForTests.flower('rose'));
    expect(r.warnings.length).toBeGreaterThan(0);
    expectValid(r);
  });
});

describe('unknown words', () => {
  it('lists them as warnings and still produces a valid request', () => {
    const r = parse('a pink rose with frobnicate and zxqv');
    expect(r.warnings.join(' ')).toMatch(/frobnicate/);
    expect(r.warnings.join(' ')).toMatch(/zxqv/);
    expect(flowerOf(r).colorPrimary).toMatch(HEX);
    expect(r.confidence).toBeLessThan(parse('a pink rose').confidence);
    expectValid(r);
  });
  it('text with nothing recognised gives the default rose and low confidence', () => {
    const r = parse('qwerty asdf');
    expect(r.confidence).toBeLessThanOrEqual(0.1);
    expect(r.warnings.join(' ')).toMatch(/qwerty/);
    expectValid(r);
  });
  it('unsupported flowers are reported, not guessed', () => {
    expect(parse('three peonies').warnings.join(' ')).toMatch(/peonies/);
  });
});

describe('kind, colours and traits', () => {
  it('lily and lilies still produce a lily request', () => {
    expect(flowerOf(parse('a white lily')).kind).toBe('lily');
    const r = parse('five orange lilies');
    expect(r.request.type).toBe('bouquet');
    expect(flowerOf(r).kind).toBe('lily');
    expectValid(r);
  });

  it('colour names map to distinct valid colours', () => {
    const names = ['red', 'pink', 'white', 'yellow', 'orange', 'purple', 'blue', 'lavender', 'peach', 'burgundy'];
    const hexes = names.map((c) => flowerOf(parse(`a ${c} rose`)).colorPrimary);
    hexes.forEach((h) => expect(h).toMatch(HEX));
    expect(new Set(hexes).size).toBe(names.length);
  });

  it('shades change lightness', () => {
    const red = flowerOf(parse('red rose')).colorPrimary;
    expect(lum(flowerOf(parse('dark red rose')).colorPrimary)).toBeLessThan(lum(red));
    const pink = flowerOf(parse('pink rose')).colorPrimary;
    expect(lum(flowerOf(parse('light pink rose')).colorPrimary)).toBeGreaterThan(lum(pink));
  });

  it('colours for leaves, centres and a second petal colour', () => {
    const f = flowerOf(parse('red and white roses with dark green leaves and yellow centres'));
    expect(f.colorPrimary).toBe(flowerOf(parse('red rose')).colorPrimary);
    expect(f.colorSecondary).toBe(flowerOf(parse('white rose')).colorPrimary);
    expect(f.colorLeaf).not.toBe(parse('rose').request.type === 'flower' ? defaultsForTests.flower('rose').colorLeaf : '');
    expect(f.colorCentre).toBe(flowerOf(parse('yellow rose')).colorPrimary);
  });

  it('tight/closed/bud vs open/blooming', () => {
    for (const w of ['tight', 'closed', 'bud']) expect(flowerOf(parse(`a ${w} rose`)).openness).toBeLessThan(0.5);
    for (const w of ['open', 'blooming']) expect(flowerOf(parse(`a ${w} rose`)).openness).toBeGreaterThan(0.7);
    expect(flowerOf(parse('a fully open rose')).openness).toBe(1);
    expect(flowerOf(parse('a half open rose')).openness).toBe(0.5);
  });

  it('tall/short stems, curved/straight', () => {
    expect(flowerOf(parse('tall rose')).stemHeight).toBeGreaterThan(3);
    expect(flowerOf(parse('short rose')).stemHeight).toBeLessThan(1.6);
    expect(flowerOf(parse('rose with curved stem')).stemBend).toBeGreaterThan(0.3);
    expect(flowerOf(parse('rose with bent stems')).stemBend).toBeGreaterThan(0.3);
    expect(flowerOf(parse('rose with straight stem')).stemBend).toBe(0);
  });

  it('dense/detailed vs sparse point density', () => {
    const dense = flowerOf(parse('a dense rose')).pointDensity;
    const sparse = flowerOf(parse('a sparse rose')).pointDensity;
    expect(dense).toBeGreaterThan(flowerOf(parse('a rose')).pointDensity);
    expect(sparse).toBeLessThan(flowerOf(parse('a rose')).pointDensity);
    expect(flowerOf(parse('a very dense rose')).pointDensity).toBeGreaterThan(dense);
  });

  it('bouquet words: wide, tight, staggered, mixed', () => {
    const b = (t: string) => {
      const r = parse(t).request;
      if (r.type !== 'bouquet') throw new Error('expected bouquet');
      return r.bouquet;
    };
    expect(b('a wide bouquet of roses').spread).toBeGreaterThan(0.7);
    expect(b('a tight bouquet of roses').spread).toBeLessThan(0.2);
    expect(b('a bouquet of staggered roses').heightVariation).toBeGreaterThan(0.7);
    expect(b('a bouquet of mixed roses').colorVariation).toBeGreaterThan(0.7);
    expect(b('a big bouquet').count).toBeGreaterThan(7);
  });

  it('render words become renderStyle (and are not reported as unknown)', () => {
    expect(parse('a rose in ascii').renderStyle).toEqual({ mode: 'ascii' });
    expect(parse('a bouquet as words').renderStyle).toEqual({ mode: 'words' });
    expect(parse('three roses as particles').renderStyle).toEqual({ mode: 'points' });
    for (const w of ['ascii', 'words', 'particles']) {
      const r = parse(`a rose as ${w}`);
      expect(r.warnings).toEqual([]);
      expectValid(r);
    }
  });

  it('no render word means no renderStyle; several modes use the first and warn', () => {
    expect(parse('a pink rose').renderStyle).toBeUndefined();
    const r = parse('a rose in ascii or words');
    expect(r.renderStyle).toEqual({ mode: 'ascii' });
    expect(r.warnings.join(' ')).toMatch(/Several render modes/);
  });
});

describe('safety', () => {
  it('never throws and always validates, including odd input', async () => {
    const odd = [
      'ROSE!!!', '🌹🌹🌹', 'rosé', '0 roses', '-3 roses', '9999 roses', '1e9 roses', 'NaN', 'undefined', 'null',
      'x'.repeat(5000), 'rose '.repeat(500), '<script>alert(1)</script>', 'rose lily', 'very very very tall',
      'no leaves', 'without leaves', 'zero leaves', 'infinity petals', '3.5 roses', 'a'.repeat(100000),
      'tight bouquet open bud closed blooming', 'half dozen lilies', 'वो गुलाब',
    ];
    let seed = 12345;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const vocab = ['rose', 'lily', 'bouquet', 'pink', 'red', 'three', '12', 'tall', 'tight', 'open', 'dense', 'sparse',
      'curved', 'straight', 'leaves', 'petals', 'with', 'and', 'ascii', 'words', 'very', 'dark', 'light', 'no', 'big', 'xyz'];
    for (let i = 0; i < 300; i++) {
      odd.push(Array.from({ length: 1 + Math.floor(rnd() * 12) }, () => vocab[Math.floor(rnd() * vocab.length)]).join(' '));
    }
    for (const text of odd) {
      const r = await ruleBasedInterpreter.interpret(text);
      expectValid(r);
    }
    expect(odd.length).toBeGreaterThan(300);
  });

  it('is deterministic and does not mutate shared defaults', () => {
    const before = JSON.stringify(defaultsForTests.bouquet());
    const a = parse('seven pink roses');
    const b = parse('seven pink roses');
    expect(a).toEqual(b);
    expect(JSON.stringify(defaultsForTests.bouquet())).toBe(before);
  });

  it('rejects when already aborted', async () => {
    const ctl = new AbortController();
    ctl.abort();
    await expect(ruleBasedInterpreter.interpret('rose', ctl.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('fitDensityToBudget', () => {
  // stand-in estimate: grows with density^2 and flower count
  const estimate = (r: GenerationRequest) =>
    r.type === 'flower'
      ? r.flower.pointDensity ** 2 * 1000
      : r.bouquet.count * r.bouquet.template.pointDensity ** 2 * 1000;

  it('lowers density for big bouquets and says so', () => {
    const r = parse('twenty dense roses');
    const fitted = fitDensityToBudget(r.request, estimate);
    expect(estimate(fitted.request)).toBeLessThanOrEqual(LIMITS.defaultTargetPoints);
    expect(fitted.warnings.join(' ')).toMatch(/Point density lowered/);
    expect(stubValidate(fitted.request)).toEqual([]);
  });
  it('leaves small scenes alone', () => {
    const r = parse('a rose');
    const fitted = fitDensityToBudget(r.request, estimate);
    expect(fitted.request).toEqual(r.request);
    expect(fitted.warnings).toEqual([]);
  });
  it('does not throw if the estimate throws', () => {
    const r = parse('a rose');
    expect(fitDensityToBudget(r.request, () => { throw new Error('boom'); }).request).toEqual(r.request);
  });
});
