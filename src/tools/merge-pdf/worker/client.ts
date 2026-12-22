/*
 * Runs a build in a fresh worker (so Cancel can stop it at once and its memory is freed), or on
 * the main thread when workers are not available.
 */
import type { BuildJob, BuildStats } from '../engine/types';
import type { FromBuild } from './build.worker';

export class Cancelled extends Error {
  constructor() {
    super('Cancelled');
  }
}

export interface Built {
  bytes: Uint8Array;
  stats: BuildStats;
  /** False when this browser could not recompress images. */
  compressed: boolean;
}

export const runBuild = (job: BuildJob, onProgress: (stage: string, done: number, total: number) => void, signal?: AbortSignal): Promise<Built> => {
  const transfer = [...job.sources.flatMap((s) => [s.bytes.buffer as ArrayBuffer, ...(s.raster ?? []).map((r) => r.jpeg.buffer as ArrayBuffer)]), ...(job.font ? [job.font.buffer as ArrayBuffer] : [])];
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('./build.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
  }
  if (!worker) return mainThread(job, onProgress, signal);
  const w = worker;
  return new Promise<Built>((resolve, reject) => {
    let started = false;
    const stop = () => {
      w.terminate();
      reject(new Cancelled());
    };
    if (signal?.aborted) return stop();
    signal?.addEventListener('abort', stop, { once: true });
    w.onmessage = (e: MessageEvent<FromBuild>) => {
      const m = e.data;
      if (m.type === 'ready') {
        started = true;
        w.postMessage({ id: 1, job }, transfer);
      } else if (m.type === 'progress') onProgress(m.stage, m.done, m.total);
      else {
        signal?.removeEventListener('abort', stop);
        w.terminate();
        if (m.type === 'done') resolve({ bytes: m.bytes, stats: m.stats, compressed: m.compressed });
        else reject(new Error(m.message));
      }
    };
    w.onerror = (e) => {
      signal?.removeEventListener('abort', stop);
      w.terminate();
      e.preventDefault();
      // a worker that cannot start (old browser, blocked) falls back to the main thread; the files
      // are still here because they are only handed over once it says it is ready
      if (!started) mainThread(job, onProgress, signal).then(resolve, reject);
      else reject(new Error(e.message || 'The PDF could not be built.'));
    };
  });
};

const mainThread = async (job: BuildJob, onProgress: (stage: string, done: number, total: number) => void, signal?: AbortSignal): Promise<Built> => {
  const [{ buildPdf }, { canvasCodec }] = await Promise.all([import('../engine/build'), import('./codec')]);
  const codec = canvasCodec();
  const r = await buildPdf(job, codec, (stage, done, total) => {
    if (signal?.aborted) throw new Cancelled();
    onProgress(stage, done, total);
  });
  return { ...r, compressed: !!codec };
};
