import { describe, expect, it } from 'vitest';
import type { GenerationRequest } from '../../src/contracts/types';
import { geometryEngine as E } from '../../src/geometry';
import { handleGenerate, transferList } from '../../src/workers/generateHandler';
import { createGenerateClient } from '../../src/workers/generateClient';

const req: GenerationRequest = { type: 'flower', flower: E.defaultFlowerParams('rose') };

describe('generate worker handler', () => {
  it('returns the same cloud as the engine, with ids echoed', () => {
    const r = handleGenerate({ id: 7, request: req });
    expect(r.id).toBe(7);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const direct = E.generate(req);
    expect(r.cloud.count).toBe(direct.count);
    expect(Array.from(r.cloud.positions.slice(0, 90))).toEqual(Array.from(direct.positions.slice(0, 90)));
  });

  it('turns an invalid request into a plain error object (no throw)', () => {
    const r = handleGenerate({ id: 1, request: { type: 'nope' } as unknown as GenerationRequest });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('INVALID_PARAM');
    expect(typeof r.error.message).toBe('string');
  });

  it('transfer list holds every owned buffer, including flowerIds', () => {
    const r = handleGenerate({ id: 2, request: req });
    if (!r.ok) throw new Error('expected ok');
    const t = transferList(r.cloud);
    expect(t.length).toBe(8);
    expect(new Set(t).size).toBe(8);
  });

  it('client is null where Web Workers do not exist (node)', () => {
    expect(createGenerateClient()).toBeNull();
  });
});
