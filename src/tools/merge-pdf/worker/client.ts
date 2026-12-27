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

/*
 * Live preview: one worker that stays up and keeps the files it was sent, so each edit only sends
 * the settings. Files are copied (not handed over), because the page keeps its own.
 */
let pv: { worker: Worker; sent: Set<string>; ok: boolean } | null = null;
let pvId = 0;
/** Set when the preview worker could not start: previews then run on the main thread. */
let pvBroken = false;
const waiting = new Map<number, { resolve: (b: Built) => void; reject: (e: Error) => void }>();

const previewWorker = () => {
  if (pv) return pv;
  if (pvBroken) return null;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./build.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  const state = { worker, sent: new Set<string>(), ok: false };
  worker.onmessage = (e: MessageEvent<FromBuild>) => {
    const m = e.data;
    if (m.type === 'ready') state.ok = true;
    else if (m.type === 'done' || m.type === 'error') {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.type === 'done') w?.resolve({ bytes: m.bytes, stats: m.stats, compressed: false });
      else w?.reject(new Error(m.message));
    }
  };
  worker.onerror = (e) => {
    e.preventDefault();
    if (!state.ok) pvBroken = true;
    stopPreview();
  };
  pv = state;
  return state;
};

/** Frees the preview worker and the files it kept. */
export const stopPreview = () => {
  pv?.worker.terminate();
  pv = null;
  for (const w of waiting.values()) w.reject(new Error('The preview stopped.'));
  waiting.clear();
};

/** Builds the preview pages of `job` (which must have `preview` set). */
export const runPreview = async (job: BuildJob): Promise<Built> => {
  const w = previewWorker();
  if (!w) {
    const { buildPdf } = await import('../engine/build');
    return { ...(await buildPdf(job, null)), compressed: false };
  }
  // files of encrypted PDFs gain pages as they are drawn, so they are always sent again
  const add = job.sources.filter((s) => !w.sent.has(s.id) || (s.raster && s.raster.length)).map((s) => ({ ...s, bytes: s.bytes.slice(), raster: s.raster?.map((r) => ({ ...r, jpeg: r.jpeg.slice() })) }));
  for (const s of add) w.sent.add(s.id);
  const ids = job.sources.map((s) => s.id);
  for (const k of [...w.sent]) if (!ids.includes(k)) w.sent.delete(k);
  const id = ++pvId;
  return new Promise<Built>((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    w.worker.postMessage({ id, preview: true, job: { ...job, sources: [], font: job.font?.slice() ?? null }, add, ids });
  });
};

/** True when the preview worker already holds this file (its bytes need not be read again). */
export const previewHas = (id: string) => !!pv && pv.sent.has(id);
