/*
 * Render worker: keeps the heavy pixel work off the main thread so sliders stay smooth.
 * Only the newest request per channel is rendered; anything that queued up behind a slow render
 * is dropped. Thumbnails render one at a time and stop as soon as a newer batch arrives.
 */
import { cachedRenderer, render, runFilter, type EditState } from '../engine/pipeline';
import { applyAdjustments, isNeutral } from '../engine/adjust';
import { paramsFor } from '../engine/registry';
import { cloneImg } from '../engine/util';
import type { Img } from '../engine/types';
import type { Channel, FromWorker, SubjectMask, ToWorker } from './protocol';

const ctx = self as unknown as { postMessage: (m: FromWorker, t?: Transferable[]) => void; onmessage: ((e: MessageEvent<ToWorker>) => void) | null };

const sources: Partial<Record<Channel | 'thumb', Img>> = {};
const renderers: Record<Channel, ReturnType<typeof cachedRenderer>> = { preview: cachedRenderer(), full: cachedRenderer() };
const pending: Partial<Record<Channel, { id: number; state: EditState }>> = {};
let thumbJob: Extract<ToWorker, { type: 'thumbs' }> | null = null;
let lookJob: Extract<ToWorker, { type: 'looks' }> | null = null;
let subject: SubjectMask | null = null;
let scheduled = false;

const send = (m: FromWorker, img?: Img) => ctx.postMessage(m, img ? [img.data.buffer] : []);

const drain = () => {
  scheduled = false;
  for (const ch of ['preview', 'full'] as Channel[]) {
    const job = pending[ch];
    if (!job) continue;
    delete pending[ch];
    const src = sources[ch];
    if (!src) continue;
    try {
      const t = performance.now();
      const out = renderers[ch](src, job.state, { subject });
      // the renderer may return its cached base; always send a copy we can transfer
      const img = out === src ? cloneImg(out) : out;
      send({ type: 'rendered', channel: ch, id: job.id, img, ms: performance.now() - t }, img);
    } catch (e) {
      send({ type: 'error', channel: ch, id: job.id, message: (e as Error).message });
    }
    // let newer messages in before the next channel
    schedule();
    return;
  }
};
const schedule = () => {
  if (scheduled) return;
  scheduled = true;
  setTimeout(drain, 0);
};

const runThumbs = async (job: Extract<ToWorker, { type: 'thumbs' }>) => {
  const src = sources.thumb;
  if (!src) return;
  const base = isNeutral(job.adjust) ? src : applyAdjustments(cloneImg(src), job.adjust, Math.max(src.width, src.height) / 1000);
  for (const id of job.ids) {
    // yield so a newer batch (or a preview render) can take over
    await new Promise((r) => setTimeout(r, 0));
    if (thumbJob !== job) return;
    try {
      const img = runFilter(base, { id, params: paramsFor(id), amount: 100 }, job.seed);
      send({ type: 'thumb', lane: 'filter', batch: job.batch, filterId: id, img }, img);
    } catch (e) {
      send({ type: 'error', channel: 'thumb', id: job.batch, message: `${id}: ${(e as Error).message}` });
    }
  }
};

const runLooks = async (job: Extract<ToWorker, { type: 'looks' }>) => {
  const src = sources.thumb;
  if (!src) return;
  for (const it of job.items) {
    await new Promise((r) => setTimeout(r, 0));
    if (lookJob !== job) return;
    try {
      const img = render(src, it.state, { subject });
      send({ type: 'thumb', lane: 'look', batch: job.batch, filterId: it.id, img }, img);
    } catch (e) {
      send({ type: 'error', channel: 'thumb', id: job.batch, message: `${it.id}: ${(e as Error).message}` });
    }
  }
};

ctx.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'source') {
    sources[m.channel] = m.img;
  } else if (m.type === 'render') {
    pending[m.channel] = { id: m.id, state: m.state };
    schedule();
  } else if (m.type === 'subject') {
    subject = m.mask;
  } else if (m.type === 'looks') {
    lookJob = m;
    void runLooks(m);
  } else if (m.type === 'thumbs') {
    thumbJob = m;
    void runThumbs(m);
  }
};
