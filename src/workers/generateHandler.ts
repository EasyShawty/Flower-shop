/**
 * Pure part of the generate worker: request in, plain result out. Kept separate from the worker
 * file so it can be unit-tested in node (the worker file touches `self`).
 */
import { StudioError, type GenerationRequest, type PointCloud } from '../contracts/types';
import { geometryEngine } from '../geometry';

export interface GenerateJob {
  id: number;
  request: GenerationRequest;
}
export type GenerateResult =
  | { id: number; ok: true; cloud: PointCloud }
  | { id: number; ok: false; error: { code: string; message: string; details?: unknown } };

export function handleGenerate(job: GenerateJob): GenerateResult {
  try {
    return { id: job.id, ok: true, cloud: geometryEngine.generate(job.request) };
  } catch (e) {
    if (e instanceof StudioError) return { id: job.id, ok: false, error: { code: e.code, message: e.message, details: e.details } };
    return { id: job.id, ok: false, error: { code: 'INTERNAL', message: e instanceof Error ? e.message : String(e) } };
  }
}

/** Buffers that can be handed over to the page without copying (only arrays that own their buffer). */
export function transferList(cloud: PointCloud): ArrayBuffer[] {
  const arrays: ArrayBufferView[] = [cloud.positions, cloud.normals, cloud.tangents, cloud.colors, cloud.uv, cloud.partIds, cloud.groupIds];
  if (cloud.flowerIds) arrays.push(cloud.flowerIds);
  const out: ArrayBuffer[] = [];
  for (const a of arrays) if (a.byteOffset === 0 && a.byteLength === a.buffer.byteLength) out.push(a.buffer as ArrayBuffer);
  return out;
}
