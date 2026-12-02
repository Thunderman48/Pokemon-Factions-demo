// Web Worker: bakes art off the main thread so the page never freezes.
import { bake, transferables, type BakeRequest } from './bake';

self.onmessage = (e: MessageEvent<{ id: number; req: BakeRequest }>) => {
  const { id, req } = e.data;
  try {
    const result = bake(req, (fraction, label) => (self as unknown as Worker).postMessage({ id, progress: fraction, label }));
    (self as unknown as Worker).postMessage({ id, result }, transferables(result));
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err) });
  }
};
