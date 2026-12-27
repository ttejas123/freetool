/*
 * The page's side of the data worker. Requests are answered in order; a stuck one can be
 * cancelled, which stops the worker. The page then opens its files again from the copies it keeps
 * (see useDatasets). Without workers, the same Workspace runs on the page.
 */
import type { FromWorker, Reply, Request, ToWorker } from './protocol';

export class Cancelled extends Error {
  constructor() {
    super('Stopped');
  }
}

export class WorkError extends Error {
  constructor(
    message: string,
    public limit = false,
  ) {
    super(message);
  }
}

type Pending = { resolve: (r: Reply) => void; reject: (e: Error) => void };

let worker: Worker | null = null;
let ready: Promise<Worker | null> | null = null;
let local: Promise<import('./workspace').Workspace> | null = null;
let mainThread = false;
let localQueue: Promise<void> = Promise.resolve();
let nextId = 1;
const pending = new Map<number, Pending>();
/** Bumped when the worker is stopped, so the page knows to reopen its files. */
let generation = 0;
export const workerGeneration = () => generation;

const start = (): Promise<Worker | null> => {
  if (mainThread) return Promise.resolve(null);
  ready ??= new Promise<Worker | null>((resolve) => {
    let w: Worker;
    try {
      w = new Worker(new URL('./data.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      mainThread = true;
      resolve(null);
      return;
    }
    let started = false;
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if ('ready' in m) {
        started = true;
        worker = w;
        resolve(w);
        return;
      }
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.ok) p.resolve(m.reply);
      else p.reject(new WorkError(m.error, m.limit));
    };
    w.onerror = (e) => {
      e.preventDefault();
      if (!started) {
        mainThread = true;
        ready = null;
        resolve(null);
        return;
      }
      // usually out of memory
      const err = new WorkError('The file was too large to work on in this tab. Try a smaller file, fewer columns, or Parquet with fewer rows.', true);
      for (const p of pending.values()) p.reject(err);
      pending.clear();
      stop(false);
    };
  });
  return ready;
};

const stop = (cancel: boolean) => {
  worker?.terminate();
  worker = null;
  ready = null;
  generation++;
  if (cancel) {
    for (const p of pending.values()) p.reject(new Cancelled());
    pending.clear();
  }
};

/** Stops whatever is running. Open files must be opened again. */
export const cancelAll = () => stop(true);

export const request = async <T extends Reply['type']>(req: Request): Promise<Extract<Reply, { type: T }>> => {
  const w = await start();
  if (!w) {
    local ??= import('./workspace').then((m) => new m.Workspace());
    const s = await local;
    const run = localQueue.then(async () => {
      try {
        return (await s.handle(req)) as Extract<Reply, { type: T }>;
      } catch (err) {
        const { errorText } = await import('./workspace');
        const t = errorText(err);
        throw new WorkError(t.error, t.limit);
      }
    });
    localQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve: resolve as (r: Reply) => void, reject });
    w.postMessage({ ...req, id } as ToWorker);
  });
};
