/**
 * Page-side client for the generate worker. Returns null when Web Workers are not available.
 * Only the newest job matters: a new call while one is running terminates the old worker (the old
 * promise rejects with `superseded`) and starts a fresh one, so a slider drag never queues stale work.
 */
import { StudioError, type GenerationRequest, type PointCloud } from '../contracts/types';
import type { GenerateResult } from './generateHandler';

export const SUPERSEDED = 'superseded';
export const WORKER_FAILED = 'worker-failed';

export function createGenerateClient(): ((request: GenerationRequest) => Promise<PointCloud>) | null {
  if (typeof Worker === 'undefined') return null;
  let worker: Worker | null = null;
  let nextId = 1;
  const pending = new Map<number, { resolve: (c: PointCloud) => void; reject: (e: unknown) => void }>();

  const failAll = (reason: string): void => {
    for (const p of pending.values()) p.reject(new StudioError('INTERNAL', reason));
    pending.clear();
  };

  const start = (): Worker => {
    const w = new Worker(new URL('./generate.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<GenerateResult>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data.cloud);
      else p.reject(new StudioError(e.data.error.code as StudioError['code'], e.data.error.message, e.data.error.details));
    };
    w.onerror = () => {
      failAll(WORKER_FAILED);
      w.terminate();
      if (worker === w) worker = null;
    };
    return w;
  };

  return (request) =>
    new Promise<PointCloud>((resolve, reject) => {
      try {
        if (worker && pending.size > 0) {
          worker.terminate();
          worker = null;
          failAll(SUPERSEDED);
        }
        worker ??= start();
        const id = nextId++;
        pending.set(id, { resolve, reject });
        worker.postMessage({ id, request });
      } catch {
        reject(new StudioError('INTERNAL', WORKER_FAILED));
      }
    });
}
