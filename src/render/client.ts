// Main-thread side of the bake worker: one request at a time; newer requests replace older ones.
import type { BakeRequest, BakeResult } from './bake';

type Listener = (fraction: number, label: string) => void;

export class BakeClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, { resolve: (r: BakeResult) => void; reject: (e: Error) => void; progress: Listener }>();

  constructor() {
    this.worker = new Worker(new URL('./bake.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => {
      const msg = e.data as { id: number; progress?: number; label?: string; result?: BakeResult; error?: string };
      const p = this.pending.get(msg.id);
      if (!p) return;
      if (msg.progress !== undefined) p.progress(msg.progress, msg.label ?? '');
      else if (msg.error) { this.pending.delete(msg.id); p.reject(new Error(`Art bake failed: ${msg.error}`)); }
      else if (msg.result) { this.pending.delete(msg.id); p.resolve(msg.result); }
    };
    this.worker.onerror = (e) => {
      for (const p of this.pending.values()) p.reject(new Error(`Art worker error: ${e.message}`));
      this.pending.clear();
    };
  }

  bake(req: BakeRequest, progress: Listener): Promise<BakeResult> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, progress });
      this.worker.postMessage({ id, req });
    });
  }
}
