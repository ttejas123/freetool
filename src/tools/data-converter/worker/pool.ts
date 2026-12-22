/*
 * Quick mode's batch: a few extra data workers that each take the next file, run read → Clean →
 * steps → write, and send back the bytes. Two at a time, or one on devices that report 4 GB of
 * memory or less. Stop ends them all. Without workers, files go one by one through the page's
 * own worker client.
 */
import type { Reply, Request, ToWorker, FromWorker } from './protocol';
import { Cancelled, WorkError, request } from './client';

export const poolSize = () => {
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return mem !== undefined && mem <= 4 ? 1 : 2;
};

type Convert = Extract<Request, { type: 'convert' }>;
type Converted = Extract<Reply, { type: 'converted' }>;

export interface BatchJob {
  key: string;
  /** Sent to a pool worker. */
  req?: Convert;
  /** Or run here instead (files with edits or joins, which live in the page's worker). */
  run?: () => Promise<Converted>;
}

/** Runs the jobs, at most `size` at a time. onDone gets each result or error as it finishes. */
export const runBatch = async (jobs: BatchJob[], size: number, onStart: (key: string) => void, onDone: (key: string, r: { ok: true; reply: Converted } | { ok: false; error: string; limit?: boolean }) => void, signal: AbortSignal): Promise<void> => {
  const queue = [...jobs];
  const workers = new Set<Worker>();
  const stopAll = () => {
    for (const w of workers) w.terminate();
    workers.clear();
  };
  signal.addEventListener('abort', stopAll, { once: true });

  const spawn = (): Promise<Worker | null> =>
    new Promise((resolve) => {
      let w: Worker;
      try {
        w = new Worker(new URL('./data.worker.ts', import.meta.url), { type: 'module' });
      } catch {
        resolve(null);
        return;
      }
      const t = setTimeout(() => {
        w.terminate();
        resolve(null);
      }, 20_000);
      w.onmessage = (e: MessageEvent<FromWorker>) => {
        if ('ready' in e.data) {
          clearTimeout(t);
          workers.add(w);
          resolve(w);
        }
      };
      w.onerror = (e) => {
        e.preventDefault();
        clearTimeout(t);
        resolve(null);
      };
    });

  const runOn = (w: Worker, job: BatchJob) =>
    new Promise<Converted>((resolve, reject) => {
      const id = 1;
      w.onmessage = (e: MessageEvent<FromWorker>) => {
        const m = e.data;
        if ('ready' in m || m.id !== id) return;
        if (m.ok) resolve(m.reply as Converted);
        else reject(new WorkError(m.error, m.limit));
      };
      w.onerror = (e) => {
        e.preventDefault();
        reject(new WorkError('The file was too large to convert in this tab.', true));
      };
      signal.addEventListener('abort', () => reject(new Cancelled()), { once: true });
      w.postMessage({ ...job.req, id } as ToWorker);
    });

  const lane = async () => {
    let w = queue.some((j) => j.req) ? await spawn() : null;
    while (queue.length && !signal.aborted) {
      const job = queue.shift()!;
      onStart(job.key);
      try {
        // no worker: the page's own worker (or the page) does it
        const reply = job.run ? await job.run() : w ? await runOn(w, job) : await request<'converted'>(job.req!);
        onDone(job.key, { ok: true, reply });
      } catch (err) {
        if (err instanceof Cancelled || signal.aborted) return;
        onDone(job.key, { ok: false, error: err instanceof Error ? err.message : 'Could not convert.', limit: err instanceof WorkError && err.limit });
        // a worker that ran out of memory is replaced
        if (w && err instanceof WorkError && err.limit) {
          w.terminate();
          workers.delete(w);
          w = await spawn();
        }
      }
    }
    if (w) {
      w.terminate();
      workers.delete(w);
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.max(1, Math.min(size, jobs.length)) }, lane));
  } finally {
    signal.removeEventListener('abort', stopAll);
    stopAll();
  }
};
