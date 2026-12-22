/* Builds the merged PDF off the main thread, so the page stays responsive on big files. */
import { buildPdf } from '../engine/build';
import type { BuildJob, BuildStats } from '../engine/types';
import { canvasCodec } from './codec';

export type ToBuild = { id: number; job: BuildJob };
export type FromBuild =
  | { type: 'ready' }
  | { type: 'progress'; id: number; stage: string; done: number; total: number }
  | { type: 'done'; id: number; bytes: Uint8Array; stats: BuildStats; compressed: boolean }
  | { type: 'error'; id: number; message: string };

const ctx = self as unknown as { postMessage: (m: FromBuild, t?: Transferable[]) => void; onmessage: ((e: MessageEvent<ToBuild>) => void) | null };

ctx.onmessage = async (e) => {
  const { id, job } = e.data;
  try {
    const codec = canvasCodec();
    const r = await buildPdf(job, codec, (stage, done, total) => ctx.postMessage({ type: 'progress', id, stage, done, total }));
    ctx.postMessage({ type: 'done', id, bytes: r.bytes, stats: r.stats, compressed: !!codec }, [r.bytes.buffer]);
  } catch (err) {
    ctx.postMessage({ type: 'error', id, message: err instanceof Error ? err.message : String(err) });
  }
};

// tells the page the worker started, so the files are only handed over to a worker that runs
ctx.postMessage({ type: 'ready' });
