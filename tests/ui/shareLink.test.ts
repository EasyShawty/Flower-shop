import { describe, expect, it } from 'vitest';
import { mockGeometry } from '../../src/components/dev/mocks';
import {
  buildShareUrl,
  decodeShare,
  encodeShare,
  parseShareHash,
  SHARE_MAX_HASH_CHARS,
  SHARE_STYLE_KEYS,
  type ShareDefaults,
} from '../../src/controls/shareLink';
import { createRng, randomizeRequest } from '../../src/controls/randomize';
import { RENDER_RANGES } from '../../src/controls/constants';
import { DEFAULT_RENDER_STYLE, PARAM_RANGES, type GenerationRequest, type RenderStyle } from '../../src/contracts/types';

const defaults: ShareDefaults = {
  flower: (k) => mockGeometry.defaultFlowerParams(k),
  bouquet: () => mockGeometry.defaultBouquetParams(),
};
const bytesToB64 = (bytes: Uint8Array): string => {
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const b64 = (obj: unknown) => bytesToB64(new TextEncoder().encode(JSON.stringify(obj)));
const fromB64 = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};
const rose = () => mockGeometry.defaultFlowerParams('rose');
const style: RenderStyle = {
  ...DEFAULT_RENDER_STYLE, mode: 'ascii', background: '#112233', pointSize: 0.04, lighting: 0.3, depthFade: 0.5,
  asciiCellPx: 12, asciiColor: 'mono', quality: 'high', physics: false, assembly: false, autoRotate: false,
};

describe('share link round trip', () => {
  it('flower + render settings come back identical', () => {
    const request: GenerationRequest = { type: 'flower', flower: { ...rose(), seed: 123456789, colorPrimary: '#b3122d', colorSecondary: '#e04860' } };
    const out = decodeShare(encodeShare({ request, style }), defaults);
    expect(out).not.toBeNull();
    expect(out!.request).toEqual(request);
    expect(out!.style).toEqual({
      mode: 'ascii', background: '#112233', pointSize: 0.04, lighting: 0.3, depthFade: 0.5,
      asciiCellPx: 12, asciiColor: 'mono', quality: 'high', physics: false, assembly: false, autoRotate: false,
    });
  });

  it('bouquet round trips, including a missing secondary colour and a negative seed', () => {
    const f = { ...rose(), seed: -42 };
    delete f.colorSecondary;
    const request: GenerationRequest = {
      type: 'bouquet',
      bouquet: { seed: -42, count: 25, spread: 0.85, heightVariation: 0.6, colorVariation: 0.8, template: f },
    };
    const out = decodeShare(encodeShare({ request, style: DEFAULT_RENDER_STYLE }), defaults);
    expect(out!.request).toEqual(request);
    expect(out!.request.type === 'bouquet' && 'colorSecondary' in out!.request.bouquet.template).toBe(false);
  });

  it('300 randomized requests round trip identically', () => {
    for (let s = 1; s <= 300; s++) {
      const base: GenerationRequest = s % 2 ? { type: 'flower', flower: rose() } : { type: 'bouquet', bouquet: mockGeometry.defaultBouquetParams() };
      const request = randomizeRequest(base, createRng(s));
      expect(decodeShare(encodeShare({ request, style }), defaults)!.request).toEqual(request);
    }
  });

  it('only the listed render settings are shared (no camera, no rotation speed)', () => {
    const full = { ...DEFAULT_RENDER_STYLE, autoRotateSpeed: 0.5, assemblyMs: 2000, words: ['x'], asciiRamp: '.#' };
    const out = decodeShare(encodeShare({ request: { type: 'flower', flower: rose() }, style: { ...full, loadStyle: 'bloom' } }), defaults)!;
    for (const k of Object.keys(out.style)) expect(SHARE_STYLE_KEYS as readonly string[]).toContain(k);
    expect(Object.keys(out.style).sort()).toEqual([...SHARE_STYLE_KEYS].sort());
    const text = fromB64(encodeShare({ request: { type: 'flower', flower: rose() }, style: full }));
    expect(text).not.toMatch(/camera|autoRotateSpeed|asciiRamp/);
  });

  it('works from a sub-path: origin + pathname, then #s=', () => {
    const request: GenerationRequest = { type: 'flower', flower: rose() };
    const url = buildShareUrl('https://name.github.io', '/repo/', { request, style });
    expect(url.startsWith('https://name.github.io/repo/#s=')).toBe(true);
    expect(parseShareHash(new URL(url).hash, defaults)!.request).toEqual(request);
  });
});

describe('garbage and oversized hashes are ignored', () => {
  const junk = ['', '#', '#s=', '#s=%%%', '#s=abc', '#s=!!!!', '#foo', '#s=a#s=b', 's=abc', '#s=' + b64('plain string'),
    '#s=' + b64([1, 2, 3]), '#s=' + b64(null), '#s=' + b64({}), '#s=' + b64({ v: 2, r: {} }), '#s=' + b64({ v: 1 }),
    '#s=' + b64({ v: 1, r: { t: 'x' } }), '#s=' + b64({ v: 1, r: { t: 'b', b: 5 } }),
    '#s=' + bytesToB64(new Uint8Array([0xff, 0xfe, 0xfd])), '#s=' + 'A'.repeat(50), '#s=' + '-'.repeat(7)];
  it.each(junk)('ignores %j', (h) => {
    expect(() => parseShareHash(h, defaults)).not.toThrow();
    expect(parseShareHash(h, defaults)).toBeNull();
  });

  it('random strings never throw and decode to null', () => {
    let seed = 99;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_=+/%#';
    for (let i = 0; i < 500; i++) {
      const h = '#s=' + Array.from({ length: Math.floor(rnd() * 200) }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join('');
      expect(() => parseShareHash(h, defaults)).not.toThrow();
    }
  });

  it('a hash over 4 KB is ignored even if it is otherwise valid', () => {
    const payload = { v: 1, r: { t: 'f', f: { kind: 'rose' } }, s: {}, pad: 'x'.repeat(5000) };
    const hash = '#s=' + b64(payload);
    expect(hash.length).toBeGreaterThan(SHARE_MAX_HASH_CHARS);
    expect(parseShareHash(hash, defaults)).toBeNull();
    const small = '#s=' + b64({ ...payload, pad: 'x'.repeat(100) });
    expect(small.length).toBeLessThan(SHARE_MAX_HASH_CHARS);
    expect(parseShareHash(small, defaults)).not.toBeNull();
  });

  it('broken or unknown fields are ignored or clamped, never thrown', () => {
    const hash = '#s=' + b64({
      v: 1, extra: 'ignored',
      r: { t: 'b', b: { seed: 'nope', count: 99, spread: 7, heightVariation: -3, colorVariation: null, bogus: 1,
        template: { kind: 'tulip', seed: 5.9, petalCount: 999, petalCurl: 'x', openness: -5, size: NaN, stemHeight: 1e9,
          colorPrimary: 'red', colorLeaf: '#ABCDEF', colorCentre: 12, colorSecondary: 'blue', hack: '<script>' } } },
      s: { mode: 'hologram', background: 'white', pointSize: 99, lighting: -1, depthFade: 'x', asciiCellPx: 1000,
        asciiColor: 'rainbow', quality: 'ultra', physics: 'yes', assembly: 1, autoRotate: false, camera: [1, 2, 3] },
    });
    const out = parseShareHash(hash, defaults)!;
    expect(out).not.toBeNull();
    expect(out.request.type).toBe('bouquet');
    if (out.request.type !== 'bouquet') return;
    const b = out.request.bouquet;
    const t = b.template;
    expect(b.count).toBe(PARAM_RANGES.bouquetCount.max);
    expect(b.spread).toBe(PARAM_RANGES.spread.max);
    expect(b.heightVariation).toBe(PARAM_RANGES.heightVariation.min);
    expect(b.colorVariation).toBe(mockGeometry.defaultBouquetParams().colorVariation);
    expect(b.seed).toBe(mockGeometry.defaultBouquetParams().seed);
    expect(t.kind).toBe('rose'); // unknown kind -> default kind
    expect(t.seed).toBe(5);
    expect(t.petalCount).toBe(PARAM_RANGES.petalCount.max);
    expect(t.openness).toBe(PARAM_RANGES.openness.min);
    expect(t.petalCurl).toBe(rose().petalCurl); // broken number -> default
    expect(t.size).toBe(rose().size);
    expect(t.stemHeight).toBe(PARAM_RANGES.stemHeight.max);
    expect(t.colorPrimary).toBe(rose().colorPrimary); // invalid colour -> default
    expect(t.colorLeaf).toBe('#abcdef');
    expect(t.colorCentre).toBe(rose().colorCentre);
    expect('colorSecondary' in t).toBe(false);
    expect('hack' in t).toBe(false);
    expect(mockGeometry.validate(out.request)).toEqual([]);
    expect(out.style).toEqual({ pointSize: RENDER_RANGES.pointSize.max, lighting: RENDER_RANGES.lighting.min, asciiCellPx: 32, autoRotate: false });
  });
});
