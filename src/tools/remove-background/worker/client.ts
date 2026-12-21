/*
 * Page-side handles for the two workers. Promises per request; a newer request of the same kind
 * cancels the older one (CancelledError). The AI worker is restarted to stop a running model,
 * since inference itself can't be interrupted.
 */
import type { Raster } from '../core/types';
import type { CachedModel } from '../ai/fetchModel';
import type { BackendPref } from '../ai/session';
import type { AiJob, AiRequest, AiResponse, EngineJob, ExportKind, ExportOptions, MaskRequest, MaskResponse } from './protocol';
import type { Design } from '../core/design';
import type { Refine } from '../core/refine';

export class CancelledError extends Error {
  constructor() {
    super('cancelled');
  }
}

export class AiError extends Error {
  constructor(
    message: string,
    readonly kind: string,
  ) {
    super(message);
  }
}

export type AiProgress = Extract<AiResponse, { type: 'progress' }>;
export type AiResult = Extract<AiResponse, { type: 'result' }>;

const copyRaster = (r: Raster): Raster => ({ width: r.width, height: r.height, data: r.data.slice() });

export class AiClient {
  private worker: Worker | null = null;
  private image: Raster | null = null;
  private seq = 0;
  private pending: { id: number; resolve: (r: AiResult) => void; reject: (e: Error) => void; onProgress: (p: AiProgress) => void } | null = null;
  private stage: AiProgress['stage'] | null = null;
  private cacheWaiters: ((v: { models: CachedModel[]; webgpu: boolean }) => void)[] = [];
  private clearWaiters: (() => void)[] = [];

  private spawn() {
    const w = new Worker(new URL('./ai.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<AiResponse>) => this.onMessage(ev.data);
    w.onerror = (ev) => {
      ev.preventDefault();
      const p = this.pending;
      this.pending = null;
      p?.reject(new AiError('The AI worker stopped unexpectedly. This can happen when the device runs out of memory; try Fast quality or a smaller image.', 'memory'));
      this.restart();
    };
    if (this.image) w.postMessage({ type: 'image', raster: copyRaster(this.image) } satisfies AiRequest);
    this.worker = w;
    return w;
  }

  private get w() {
    return this.worker ?? this.spawn();
  }

  private onMessage(m: AiResponse) {
    if (m.type === 'cache') {
      this.cacheWaiters.splice(0).forEach((f) => f({ models: m.models, webgpu: m.webgpu }));
      return;
    }
    if (m.type === 'cleared') {
      this.clearWaiters.splice(0).forEach((f) => f());
      return;
    }
    const p = this.pending;
    if (!p || p.id !== m.id) return;
    if (m.type === 'progress') {
      this.stage = m.stage;
      p.onProgress(m);
    } else if (m.type === 'result') {
      this.pending = null;
      this.stage = null;
      p.resolve(m);
    } else if (m.type === 'error') {
      this.pending = null;
      this.stage = null;
      p.reject(m.kind === 'cancelled' ? new CancelledError() : new AiError(m.message, m.kind));
      // ONNX Runtime remembers a failed start for the life of the worker: begin the next try in a new one
      if (m.kind === 'runtime') this.restart();
    }
  }

  private restart() {
    this.worker?.terminate();
    this.worker = null;
  }

  setImage(r: Raster) {
    this.image = r;
    this.w.postMessage({ type: 'image', raster: copyRaster(r) } satisfies AiRequest);
  }

  run(job: AiJob, backend: BackendPref, onProgress: (p: AiProgress) => void): Promise<AiResult> {
    this.cancel();
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending = { id, resolve, reject, onProgress };
      this.w.postMessage({ type: 'run', id, job, backend } satisfies AiRequest);
    });
  }

  /** Stop the current job. Downloads are aborted; a running model is stopped by restarting the worker. */
  cancel() {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    if (this.stage === 'download') this.worker?.postMessage({ type: 'abort' } satisfies AiRequest);
    else this.restart();
    this.stage = null;
    p.reject(new CancelledError());
  }

  cacheInfo(): Promise<{ models: CachedModel[]; webgpu: boolean }> {
    return new Promise((resolve) => {
      this.cacheWaiters.push(resolve);
      this.w.postMessage({ type: 'cache' } satisfies AiRequest);
    });
  }

  clearCache(): Promise<void> {
    this.cancel();
    return new Promise((resolve) => {
      this.clearWaiters.push(resolve);
      this.w.postMessage({ type: 'clear' } satisfies AiRequest);
    });
  }

  dispose() {
    this.cancel();
    this.worker?.terminate();
    this.worker = null;
  }
}

type MaskKind = 'engine' | 'refine' | 'colours' | 'guided' | 'export' | 'design';
type Waiter = { kind: MaskKind; resolve: (m: MaskResponse) => void; reject: (e: Error) => void };

export class MaskClient {
  private worker: Worker;
  private seq = 0;
  private waiting = new Map<number, Waiter>();

  constructor() {
    this.worker = new Worker(new URL('./mask.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (ev: MessageEvent<MaskResponse>) => {
      const m = ev.data;
      const w = this.waiting.get(m.id);
      if (!w) return;
      this.waiting.delete(m.id);
      if (m.type === 'error') w.reject(new Error(m.message));
      else w.resolve(m);
    };
  }

  setImage(r: Raster) {
    this.worker.postMessage({ type: 'image', raster: copyRaster(r) } satisfies MaskRequest);
  }

  private send<T extends MaskResponse>(kind: MaskKind, build: (id: number) => MaskRequest, transfer: Transferable[] = []): Promise<T> {
    // a newer request of the same kind replaces an older one still waiting (except exports)
    if (kind !== 'export') {
      for (const [id, w] of this.waiting) {
        if (w.kind === kind) {
          this.waiting.delete(id);
          w.reject(new CancelledError());
        }
      }
    }
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { kind, resolve: resolve as (m: MaskResponse) => void, reject });
      this.worker.postMessage(build(id), transfer);
    });
  }

  engine(job: EngineJob) {
    return this.send<Extract<MaskResponse, { type: 'mask' }>>('engine', (id) => ({ type: 'engine', id, job }));
  }

  refine(base: Uint8Array, settings: Refine, scale: number) {
    const copy = base.slice();
    return this.send<Extract<MaskResponse, { type: 'mask' }>>('refine', (id) => ({ type: 'refine', id, base: copy, settings, scale }), [copy.buffer]);
  }

  colours(final: Uint8Array, settings: Refine, scale: number, keyHint: string | null) {
    const copy = final.slice();
    return this.send<Extract<MaskResponse, { type: 'colours' }>>('colours', (id) => ({ type: 'colours', id, final: copy, settings, scale, keyHint }), [copy.buffer]);
  }

  guided(final: Uint8Array, radius: number, detail: number) {
    const copy = final.slice();
    return this.send<Extract<MaskResponse, { type: 'mask' }>>('guided', (id) => ({ type: 'guided', id, final: copy, radius, detail }), [copy.buffer]);
  }

  export(file: Blob | null, final: Uint8Array, settings: Refine, scale: number, keyHint: string | null, kind: ExportKind, maxPixels: number, options: ExportOptions) {
    const copy = final.slice();
    return this.send<Extract<MaskResponse, { type: 'export' }>>('export', (id) => ({ type: 'export', id, file, final: copy, settings, scale, keyHint, kind, maxPixels, options }), [copy.buffer]);
  }

  /** The finished picture, scaled down for the screen. */
  design(final: Uint8Array, settings: Refine, design: Design, maxSide: number) {
    const copy = final.slice();
    return this.send<Extract<MaskResponse, { type: 'design' }>>('design', (id) => ({ type: 'design', id, final: copy, settings, design, maxSide }), [copy.buffer]);
  }

  /** The picture used by the "Your image" background (null to forget it). */
  setBackgroundImage(r: Raster | null) {
    this.worker.postMessage({ type: 'bgimage', raster: r ? copyRaster(r) : null } satisfies MaskRequest);
  }

  dispose() {
    for (const w of this.waiting.values()) w.reject(new CancelledError());
    this.waiting.clear();
    this.worker.terminate();
  }
}
