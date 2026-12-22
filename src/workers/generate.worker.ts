/** Web Worker entry: runs geometry generation off the main thread. */
import { handleGenerate, transferList, type GenerateJob } from './generateHandler';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<GenerateJob>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

ctx.onmessage = (e) => {
  const res = handleGenerate(e.data);
  ctx.postMessage(res, res.ok ? transferList(res.cloud) : []);
};
