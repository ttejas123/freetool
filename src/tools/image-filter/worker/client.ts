/*
 * Talks to the render worker. Falls back to rendering on the main thread (a little later, so the
 * page stays responsive) when workers are not available. Stale results are never delivered.
 */
import { render, runFilter, type EditState } from '../engine/pipeline';
import { applyAdjustments, isNeutral, type Adjustments } from '../engine/adjust';
import { paramsFor } from '../engine/registry';
import { cloneImg } from '../engine/util';
import type { Img } from '../engine/types';
import type { Channel, FromWorker, SubjectMask, ToWorker } from './protocol';

type Rendered = { img: Img; ms: number };

export interface Renderer {
  setSource: (channel: Channel | 'thumb', img: Img) => void;
  /** Resolves with the result, or null if a newer render on the same channel replaced it. */
  render: (channel: Channel, state: EditState) => Promise<Rendered | null>;
  /** Streams thumbnails; a new call cancels the previous batch. */
  thumbs: (adjust: Adjustments, ids: string[], seed: number, onThumb: (id: string, img: Img) => void) => void;
  /** Streams preset thumbnails (whole edits); a new call cancels the previous batch. */
  looks: (items: { id: string; state: EditState }[], onThumb: (id: string, img: Img) => void) => void;
  /** The subject mask for "Subject" masks, or null to forget it. */
  setSubject: (mask: SubjectMask | null) => void;
  /** 'worker' or 'main thread', shown in the footer for transparency. */
  readonly mode: 'worker' | 'main';
  dispose: () => void;
}

const copy = (img: Img): Img => ({ width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) });

const workerRenderer = (onFail: () => void): Renderer | null => {
  let w: Worker;
  try {
    w = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  let seq = 0;
  let batch = 0;
  let onThumb: ((id: string, img: Img) => void) | null = null;
  let lookBatch = 0;
  let onLook: ((id: string, img: Img) => void) | null = null;
  // every request waits here; a result settles its own request and every older one (those were skipped)
  const waiting: Record<Channel, Map<number, (r: Rendered | null) => void>> = { preview: new Map(), full: new Map() };
  const settle = (ch: Channel, id: number, r: Rendered | null) => {
    for (const [k, resolve] of waiting[ch]) {
      if (k > id) continue;
      waiting[ch].delete(k);
      resolve(k === id ? r : null);
    }
  };
  const post = (m: ToWorker, t: Transferable[] = []) => w.postMessage(m, t);
  w.onerror = (e) => {
    console.error('Image filter worker failed, rendering on the main thread instead.', e.message);
    settle('preview', Infinity, null);
    settle('full', Infinity, null);
    w.terminate();
    onFail();
  };
  w.onmessage = (e: MessageEvent<FromWorker>) => {
    const m = e.data;
    if (m.type === 'rendered' || (m.type === 'error' && m.channel !== 'thumb')) {
      const ch = m.channel as Channel;
      if (m.type === 'rendered') settle(ch, m.id, { img: m.img, ms: m.ms });
      else {
        console.error('Image filter render failed:', m.message);
        settle(ch, m.id, null);
      }
    } else if (m.type === 'thumb') {
      if (m.lane === 'look') {
        if (m.batch === lookBatch) onLook?.(m.filterId, m.img);
      } else if (m.batch === batch) onThumb?.(m.filterId, m.img);
    } else console.error('Thumbnail failed:', m.message);
  };
  return {
    mode: 'worker',
    setSource: (channel, img) => {
      const c = copy(img);
      post({ type: 'source', channel, img: c }, [c.data.buffer]);
    },
    render: (channel, state) =>
      new Promise((resolve) => {
        const id = ++seq;
        waiting[channel].set(id, resolve);
        post({ type: 'render', channel, id, state });
      }),
    thumbs: (adjust, ids, seed, cb) => {
      batch++;
      onThumb = cb;
      post({ type: 'thumbs', batch, adjust, ids, seed });
    },
    looks: (items, cb) => {
      lookBatch++;
      onLook = cb;
      post({ type: 'looks', batch: lookBatch, items });
    },
    setSubject: (mask) => post({ type: 'subject', mask: mask && { data: new Uint8Array(mask.data), width: mask.width, height: mask.height } }),
    dispose: () => w.terminate(),
  };
};

const mainRenderer = (): Renderer => {
  const sources: Partial<Record<Channel | 'thumb', Img>> = {};
  const latest: Partial<Record<Channel, number>> = {};
  let seq = 0;
  let batch = 0;
  let lookBatch = 0;
  let subject: SubjectMask | null = null;
  const idle = () => new Promise((r) => setTimeout(r, 16));
  return {
    mode: 'main',
    setSource: (channel, img) => {
      sources[channel] = copy(img);
    },
    render: async (channel, state) => {
      const id = ++seq;
      latest[channel] = id;
      await idle();
      const src = sources[channel];
      if (latest[channel] !== id || !src) return null;
      const t = performance.now();
      const img = render(src, state, { subject });
      return latest[channel] === id ? { img, ms: performance.now() - t } : null;
    },
    thumbs: async (adjust, ids, seed, cb) => {
      const mine = ++batch;
      const src = sources.thumb;
      if (!src) return;
      const base = isNeutral(adjust) ? src : applyAdjustments(cloneImg(src), adjust, Math.max(src.width, src.height) / 1000);
      for (const id of ids) {
        await idle();
        if (batch !== mine) return;
        cb(id, runFilter(base, { id, params: paramsFor(id), amount: 100 }, seed));
      }
    },
    looks: async (items, cb) => {
      const mine = ++lookBatch;
      const src = sources.thumb;
      if (!src) return;
      for (const it of items) {
        await idle();
        if (lookBatch !== mine) return;
        cb(it.id, render(src, it.state, { subject }));
      }
    },
    setSubject: (mask) => {
      subject = mask;
    },
    dispose: () => {},
  };
};

/** Prefers the worker; if it cannot start or crashes, switches to the main thread and keeps going. */
export const createRenderer = (): Renderer => {
  const sources: Partial<Record<Channel | 'thumb', Img>> = {};
  let subject: SubjectMask | null = null;
  let impl: Renderer;
  const fallback = () => {
    impl = mainRenderer();
    for (const [ch, img] of Object.entries(sources)) impl.setSource(ch as Channel, img!);
    impl.setSubject(subject);
  };
  impl = (typeof Worker !== 'undefined' && workerRenderer(fallback)) || mainRenderer();
  return {
    get mode() {
      return impl.mode;
    },
    setSource: (channel, img) => {
      sources[channel] = img;
      impl.setSource(channel, img);
    },
    render: (channel, state) => impl.render(channel, state),
    thumbs: (adjust, ids, seed, cb) => impl.thumbs(adjust, ids, seed, cb),
    looks: (items, cb) => impl.looks(items, cb),
    setSubject: (mask) => {
      subject = mask;
      impl.setSubject(mask);
    },
    dispose: () => impl.dispose(),
  };
};
