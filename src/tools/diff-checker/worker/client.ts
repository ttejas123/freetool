/*
 * The page's side of the comparison worker. A job that runs past its time limit, or that the person
 * stops, ends the worker (the only way to stop running code) and a fresh one starts for the next
 * job. Without workers the same jobs run on the page.
 */
import type { OpArgs, OpName, OpResult } from '@/lib/compare/ops';

export class JobStopped extends Error {
  constructor(public reason: 'cancelled' | 'timeout') {
    super(reason === 'timeout' ? 'This took too long and was stopped. Try smaller files, or turn off some options.' : 'Stopped.');
  }
}

export class JobError extends Error {
  constructor(
    message: string,
    public line?: number,
    public column?: number,
    public side?: string,
  ) {
    super(message);
  }
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };

let worker: Worker | null = null;
let ready: Promise<Worker | null> | null = null;
let mainThread = false;
let nextId = 1;
const pending = new Map<number, Pending>();

const reset = () => {
  worker?.terminate();
  worker = null;
  ready = null;
};

const start = (): Promise<Worker | null> => {
  if (mainThread || typeof Worker === 'undefined') return Promise.resolve(null);
  ready ??= new Promise<Worker | null>((resolve) => {
    let w: Worker;
    try {
      w = new Worker(new URL('./compare.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      mainThread = true;
      resolve(null);
      return;
    }
    let started = false;
    w.onmessage = (e: MessageEvent) => {
      const m = e.data as { ready?: true; id: number; ok: boolean; result?: unknown; error?: string; line?: number; column?: number; side?: string };
      if (m.ready) {
        started = true;
        worker = w;
        resolve(w);
        return;
      }
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      clearTimeout(p.timer);
      if (m.ok) p.resolve(m.result);
      else p.reject(new JobError(m.error ?? 'Failed', m.line, m.column, m.side));
    };
    w.onerror = (e) => {
      e.preventDefault();
      if (!started) {
        mainThread = true;
        ready = null;
        resolve(null);
        return;
      }
      const err = new JobError('The files were too large to compare in this tab.');
      for (const p of pending.values()) {
        clearTimeout(p.timer);
        p.reject(err);
      }
      pending.clear();
      reset();
    };
  });
  return ready;
};

/** Stops every running job. */
export const stopAll = (reason: 'cancelled' | 'timeout' = 'cancelled') => {
  const err = new JobStopped(reason);
  for (const p of pending.values()) {
    clearTimeout(p.timer);
    p.reject(err);
  }
  pending.clear();
  reset();
};

export interface RunOptions {
  /** Milliseconds before the job is stopped (default 60 s). */
  timeout?: number;
  signal?: AbortSignal;
  /** Buffers to hand over instead of copying (they become unusable on the page). */
  transfer?: Transferable[];
}

export const run = async <K extends OpName>(op: K, args: OpArgs<K>, o: RunOptions = {}): Promise<OpResult<K>> => {
  const w = await start();
  if (!w) {
    const { OPS } = await import('@/lib/compare/ops');
    try {
      return (await (OPS[op] as (...a: unknown[]) => unknown)(...(args as unknown[]))) as OpResult<K>;
    } catch (e) {
      const err = e as Error & { line?: number; column?: number; side?: string };
      throw new JobError(err.message, err.line, err.column, err.side);
    }
  }
  if (o.signal?.aborted) throw new JobStopped('cancelled');
  const id = nextId++;
  return new Promise<OpResult<K>>((resolve, reject) => {
    const timer = setTimeout(() => stopAll('timeout'), o.timeout ?? 60_000);
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
    o.signal?.addEventListener('abort', () => {
      if (pending.has(id)) stopAll('cancelled');
    });
    w.postMessage({ id, op, args }, o.transfer ?? []);
  });
};
