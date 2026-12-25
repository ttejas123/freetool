/*
 * The page's side of the compression workers: a small pool. Each worker runs one job at a time.
 * Stopping a job ends its worker (the only way to stop running code) and a fresh one starts for
 * the next job, so other jobs keep running. Without workers the same jobs run on the page.
 */
import type { OpArgs, OpName, OpResult } from '@/lib/pack/ops';
import { PackLimitError } from '@/lib/pack/limits';

export class JobStopped extends Error {
  constructor(public reason: 'cancelled' | 'timeout') {
    super(reason === 'timeout' ? 'This took too long and was stopped. Try a smaller input or a lower level.' : 'Stopped.');
  }
}

export class JobError extends Error {
  constructor(
    message: string,
    public limit = false,
  ) {
    super(message);
  }
}

export interface RunOptions {
  /** Milliseconds before the job is stopped (default 120 s). */
  timeout?: number;
  signal?: AbortSignal;
  /** Buffers to hand over instead of copying (they become unusable on the page). */
  transfer?: Transferable[];
  onProgress?: (done: number, total: number, label: string) => void;
}

type Slot = { w: Worker | null; busy: boolean; ready: Promise<Worker | null> | null };

let mainThread = false;
let nextId = 1;

const spawn = (slot: Slot): Promise<Worker | null> => {
  if (mainThread || typeof Worker === 'undefined') return Promise.resolve(null);
  slot.ready ??= new Promise<Worker | null>((resolve) => {
    let w: Worker;
    try {
      w = new Worker(new URL('./pack.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      mainThread = true;
      resolve(null);
      return;
    }
    const first = (e: MessageEvent) => {
      if ((e.data as { ready?: boolean }).ready) {
        w.removeEventListener('message', first);
        w.removeEventListener('error', fail);
        slot.w = w;
        resolve(w);
      }
    };
    const fail = (e: Event) => {
      e.preventDefault();
      mainThread = true;
      slot.ready = null;
      w.terminate();
      resolve(null);
    };
    w.addEventListener('message', first);
    w.addEventListener('error', fail);
  });
  return slot.ready;
};

const kill = (slot: Slot) => {
  slot.w?.terminate();
  slot.w = null;
  slot.ready = null;
  slot.busy = false;
};

export class PackPool {
  private slots: Slot[];
  private queue: (() => void)[] = [];
  constructor(size = 1) {
    this.slots = Array.from({ length: Math.max(1, size) }, () => ({ w: null, busy: false, ready: null }));
  }

  private acquire(): Promise<Slot> {
    const free = this.slots.find((s) => !s.busy);
    if (free) {
      free.busy = true;
      return Promise.resolve(free);
    }
    return new Promise((res) =>
      this.queue.push(() => {
        const s = this.slots.find((x) => !x.busy)!;
        s.busy = true;
        res(s);
      }),
    );
  }

  private release(slot: Slot) {
    slot.busy = false;
    this.queue.shift()?.();
  }

  async run<K extends OpName>(op: K, args: OpArgs<K>, o: RunOptions = {}): Promise<OpResult<K>> {
    if (o.signal?.aborted) throw new JobStopped('cancelled');
    const slot = await this.acquire();
    try {
      if (o.signal?.aborted) throw new JobStopped('cancelled');
      const w = await spawn(slot);
      if (!w) return await this.local(op, args, o);
      return await new Promise<OpResult<K>>((resolve, reject) => {
        const id = nextId++;
        const done = () => {
          clearTimeout(timer);
          w.removeEventListener('message', onMsg);
          w.removeEventListener('error', onErr);
          o.signal?.removeEventListener('abort', onAbort);
        };
        const stop = (why: 'cancelled' | 'timeout') => {
          done();
          kill(slot);
          reject(new JobStopped(why));
        };
        const onAbort = () => stop('cancelled');
        const timer = setTimeout(() => stop('timeout'), o.timeout ?? 120_000);
        const onMsg = (e: MessageEvent) => {
          const m = e.data as { id: number; ok?: boolean; result?: unknown; error?: string; limit?: boolean; progress?: [number, number, string] };
          if (m.id !== id) return;
          if (m.progress) return o.onProgress?.(...m.progress);
          done();
          if (m.ok) resolve(m.result as OpResult<K>);
          else reject(new JobError(m.error ?? 'Failed', m.limit));
        };
        const onErr = (e: Event) => {
          e.preventDefault();
          done();
          kill(slot);
          reject(new JobError('The browser ran out of memory for this job. Try a smaller input.'));
        };
        w.addEventListener('message', onMsg);
        w.addEventListener('error', onErr);
        o.signal?.addEventListener('abort', onAbort);
        w.postMessage({ id, op, args, progress: !!o.onProgress }, o.transfer ?? []);
      });
    } finally {
      this.release(slot);
    }
  }

  private async local<K extends OpName>(op: K, args: OpArgs<K>, o: RunOptions): Promise<OpResult<K>> {
    const { OPS } = await import('@/lib/pack/ops');
    try {
      const a = o.onProgress ? [...(args as unknown[]), o.onProgress] : (args as unknown[]);
      return (await (OPS[op] as (...x: unknown[]) => unknown)(...a)) as OpResult<K>;
    } catch (e) {
      throw new JobError((e as Error).message, e instanceof PackLimitError);
    }
  }

  /** Ends every worker (running jobs fail with "Stopped"). */
  stopAll() {
    this.slots.forEach(kill);
  }

  get size() {
    return this.slots.length;
  }
}

/** The shared single-worker pool for one-off jobs. */
let shared: PackPool | null = null;
export const pool = () => (shared ??= new PackPool(1));
export const run = <K extends OpName>(op: K, args: OpArgs<K>, o?: RunOptions) => pool().run(op, args, o);
