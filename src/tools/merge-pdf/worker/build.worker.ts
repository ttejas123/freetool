/* Builds the merged PDF off the main thread, so the page stays responsive on big files. */
import { buildPdf } from '../engine/build';
import type { BuildJob, BuildSource, BuildStats } from '../engine/types';
import { canvasCodec } from './codec';

export type ToBuild =
  | { id: number; job: BuildJob }
  /** Live preview: files are sent once (`add`) and kept here; `ids` names the ones this job uses. */
  | { id: number; preview: true; job: BuildJob; add: BuildSource[]; ids: string[] };
export type FromBuild =
  | { type: 'ready' }
  | { type: 'progress'; id: number; stage: string; done: number; total: number }
  | { type: 'done'; id: number; bytes: Uint8Array; stats: BuildStats; compressed: boolean }
  | { type: 'error'; id: number; message: string };

const ctx = self as unknown as { postMessage: (m: FromBuild, t?: Transferable[]) => void; onmessage: ((e: MessageEvent<ToBuild>) => void) | null };

/** Files a preview worker already has. */
const kept = new Map<string, BuildSource>();

ctx.onmessage = async (e) => {
  const m = e.data;
  const { id } = m;
  if ('preview' in m) {
    for (const s of m.add) kept.set(s.id, s);
    for (const k of kept.keys()) if (!m.ids.includes(k)) kept.delete(k);
    try {
      const sources = m.ids.map((k) => kept.get(k)).filter((s): s is BuildSource => !!s);
      const r = await buildPdf({ ...m.job, sources }, null);
      ctx.postMessage({ type: 'done', id, bytes: r.bytes, stats: r.stats, compressed: false }, [r.bytes.buffer]);
    } catch (err) {
      ctx.postMessage({ type: 'error', id, message: err instanceof Error ? err.message : String(err) });
    }
    return;
  }
  const { job } = m;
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
