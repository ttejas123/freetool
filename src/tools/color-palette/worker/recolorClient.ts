/*
 * Runs recolouring in a Web Worker. Each lane (preview, export) has at most one job in the worker;
 * while it runs, only the newest request waits and older waiting ones are dropped, so dragging a
 * slider never piles up work. Falls back to the main thread if workers are unavailable.
 */
import type { Img } from '../../image-filter/engine/types';
import type { RecolorOptions } from '../engine/recolor';
import { runRecolor, type MaskSpec } from './recolor';

export class Cancelled extends Error {}

interface Job {
  img: Img;
  options: RecolorOptions;
  mask: MaskSpec;
  resolve: (i: Img) => void;
  reject: (e: Error) => void;
}

export class RecolorClient {
  private worker: Worker | null = null;
  private failed = false;
  private seq = 0;
  private running = new Map<number, { job: Job; lane: string }>();
  private busy = new Set<string>();
  private next = new Map<string, Job>();

  private get w() {
    if (this.failed) return null;
    if (this.worker) return this.worker;
    try {
      const w = new Worker(new URL('./recolor.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<{ id: number; img?: Img; error?: string }>) => {
        const r = this.running.get(e.data.id);
        if (!r) return;
        this.running.delete(e.data.id);
        this.busy.delete(r.lane);
        if (e.data.img) r.job.resolve(e.data.img);
        else r.job.reject(new Error(e.data.error));
        this.pump(r.lane);
      };
      w.onerror = (ev) => {
        ev.preventDefault();
        this.failed = true;
        this.worker = null;
        const lost = [...this.running.values()];
        this.running.clear();
        this.busy.clear();
        // finish everything on the main thread instead
        lost.forEach(({ job }) => this.local(job));
        [...this.next.values()].forEach((job) => this.local(job));
        this.next.clear();
      };
      this.worker = w;
      return w;
    } catch {
      this.failed = true;
      return null;
    }
  }

  private local(job: Job) {
    try {
      job.resolve(runRecolor(job.img, job.options, job.mask));
    } catch (e) {
      job.reject(e as Error);
    }
  }

  private pump(lane: string) {
    if (this.busy.has(lane)) return;
    const job = this.next.get(lane);
    if (!job) return;
    this.next.delete(lane);
    const w = this.w;
    if (!w) return this.local(job);
    const id = ++this.seq;
    this.busy.add(lane);
    this.running.set(id, { job, lane });
    const copy: Img = { width: job.img.width, height: job.img.height, data: job.img.data.slice() };
    const m = job.mask?.kind === 'subject' ? { ...job.mask, data: job.mask.data.slice() } : job.mask;
    w.postMessage({ id, img: copy, options: job.options, mask: m }, m?.kind === 'subject' ? [copy.data.buffer, m.data.buffer] : [copy.data.buffer]);
  }

  /** Recolours `img` (its pixels are copied, so the caller keeps them). */
  run(img: Img, options: RecolorOptions, mask: MaskSpec, lane = 'preview'): Promise<Img> {
    return new Promise<Img>((resolve, reject) => {
      this.next.get(lane)?.reject(new Cancelled());
      this.next.set(lane, { img, options, mask, resolve, reject });
      this.pump(lane);
    });
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    this.running.clear();
    this.busy.clear();
    this.next.clear();
  }
}
