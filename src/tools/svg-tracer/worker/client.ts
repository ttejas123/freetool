/*
 * Page side of the tracing worker. One job at a time: starting a new trace, or Cancel, stops the
 * running one by restarting the worker (a busy worker can't be interrupted any other way), and the
 * source image is sent again. Falls back to the main thread where workers aren't available.
 */
import type { Preprocess, Raster, SwatchInfo, TraceResult, TraceSettings } from '../core/types';
import type { Analysis } from '../core/analyze';
import type { FromWorker, ToWorker } from './protocol';
import { createRunner } from './run';

export class CancelledError extends Error {
  constructor() {
    super('Cancelled');
  }
}

export interface RunHandlers {
  onPrepared?: (r: Raster, palette: SwatchInfo[]) => void;
  onProgress?: (stage: string, done: number) => void;
}

interface Pending {
  id: number;
  resolve: (r: TraceResult) => void;
  reject: (e: Error) => void;
  handlers: RunHandlers;
}

export class TraceClient {
  private worker: Worker | null = null;
  private fallback: ReturnType<typeof createRunner> | null = null;
  private source: Raster | null = null;
  private pending: Pending | null = null;
  private nextId = 1;
  private onAnalysis: (a: Analysis) => void;

  constructor(onAnalysis: (a: Analysis) => void) {
    this.onAnalysis = onAnalysis;
    this.spawn();
  }

  private handle = (m: FromWorker) => {
    if (m.type === 'analysis') {
      this.onAnalysis(m.analysis);
      return;
    }
    const p = this.pending;
    if (!p || m.id !== p.id) return;
    if (m.type === 'prepared') p.handlers.onPrepared?.(m.raster, m.palette);
    else if (m.type === 'progress') p.handlers.onProgress?.(m.stage, m.done);
    else if (m.type === 'result') {
      this.pending = null;
      p.resolve(m.result);
    } else if (m.type === 'error') {
      this.pending = null;
      p.reject(new Error(m.message));
    }
  };

  private spawn() {
    if (typeof Worker === 'undefined') {
      this.fallback = createRunner((m) => this.handle(m));
      return;
    }
    try {
      this.worker = new Worker(new URL('./trace.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.handle(e.data);
      this.worker.onerror = (e) => {
        const p = this.pending;
        this.pending = null;
        p?.reject(new Error(e.message || 'The tracing worker stopped'));
      };
    } catch {
      this.worker = null;
      this.fallback = createRunner((m) => this.handle(m));
    }
  }

  private send(m: ToWorker) {
    if (this.worker) this.worker.postMessage(m);
    else if (this.fallback) {
      if (m.type === 'source') this.fallback.setSource(m.raster);
      else this.fallback.trace(m.id, m.pre, m.settings);
    }
  }

  /** Restart the worker, dropping whatever it was doing. */
  private restart() {
    if (!this.worker) return;
    this.worker.terminate();
    this.worker = null;
    this.spawn();
    if (this.source) this.send({ type: 'source', raster: this.source });
  }

  get busy() {
    return this.pending !== null;
  }

  setSource(r: Raster) {
    this.cancel();
    this.source = r;
    this.send({ type: 'source', raster: r });
  }

  run(pre: Preprocess, settings: TraceSettings, handlers: RunHandlers = {}): Promise<TraceResult> {
    if (this.pending) this.cancel();
    const id = this.nextId++;
    return new Promise<TraceResult>((resolve, reject) => {
      this.pending = { id, resolve, reject, handlers };
      if (this.fallback) {
        // let the page paint "Tracing…" first
        setTimeout(() => this.pending?.id === id && this.send({ type: 'trace', id, pre, settings }), 30);
      } else this.send({ type: 'trace', id, pre, settings });
    });
  }

  cancel() {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    this.restart();
    p.reject(new CancelledError());
  }

  dispose() {
    const p = this.pending;
    this.pending = null;
    p?.reject(new CancelledError());
    this.worker?.terminate();
    this.worker = null;
  }
}
