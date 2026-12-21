/// <reference lib="webworker" />
/*
 * AI worker: downloads the models (with progress), runs them with ONNX Runtime Web and returns a
 * probability mask at the working copy's size. One job at a time; a new image clears the SAM
 * embedding cache. Image data stays in this worker and is never sent anywhere.
 */
import type { Raster, Rect } from '../core/types';
import { resizeFloat } from '../core/filters';
import { MODELS, aiPlan, bestMask, inputSize, normaliseOutput, samCrop, samPoints, toTensor, type ModelId } from '../ai/models';
import { ModelError, cachedModels, clearModels, loadModel } from '../ai/fetchModel';
import { backendFor, getSession, isRuntimeStartError, markCpuOnly, ortGeneration, releaseAll, tensor, webgpuAvailable, type Backend, type BackendPref } from '../ai/session';
import type { AiJob, AiRequest, AiResponse, AiTimings } from './protocol';
import type { Subject } from '../core/presets';

const post = (m: AiResponse, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, transfer);

let image: Raster | null = null;
let samCache: { embeddings: unknown; positional: unknown; width: number; height: number; generation: number } | null = null;
let abort = new AbortController();

const now = () => performance.now();

/** Session for a model, downloading it first when needed (with progress messages). */
const session = async (id: number, model: ModelId, pref: BackendPref, t: AiTimings) => {
  const t0 = now();
  let downloaded = 0;
  const s = await getSession(
    model,
    async () => {
      const d0 = now();
      const bytes = await loadModel(model, (loaded, total, fromCache) => post({ type: 'progress', id, stage: 'download', model, loaded, total, fromCache }), abort.signal);
      downloaded = now() - d0;
      post({ type: 'progress', id, stage: 'init', model, loaded: 0, total: 1 });
      return bytes;
    },
    pref,
  );
  t.download += downloaded;
  t.init += now() - t0 - downloaded;
  return s;
};

const crop = (r: Raster, box: Rect): Raster => {
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const w = Math.max(1, Math.min(r.width - x0, Math.ceil(box.w)));
  const h = Math.max(1, Math.min(r.height - y0, Math.ceil(box.h)));
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) data.set(r.data.subarray(((y0 + y) * r.width + x0) * 4, ((y0 + y) * r.width + x0 + w) * 4), y * w * 4);
  return { width: w, height: h, data };
};

/** Salient-object / matting model on `r` → probabilities at r's size. */
const segment = async (id: number, r: Raster, model: ModelId, size: number | undefined, pref: BackendPref, t: AiTimings) => {
  const spec = MODELS[model];
  let s = await session(id, model, pref, t);
  post({ type: 'progress', id, stage: 'infer', model, loaded: 0, total: 1 });
  let t0 = now();
  const { width: W, height: H } = inputSize(spec, r.width, r.height, size);
  const input = toTensor(r, W, H, spec.mean, spec.std);
  const feeds = () => ({ [s.session.inputNames[0]]: tensor('float32', input, [1, 3, H, W]) });
  let out;
  try {
    out = await s.session.run(feeds());
  } catch (e) {
    // some operators only fail when run on WebGPU: run this model on the CPU from now on
    if (s.backend !== 'webgpu') throw e;
    await markCpuOnly(model);
    // 16-bit ISNet is very slow on the CPU: run() falls back to the 8-bit model instead
    if (model === 'isnet-fp16') throw e;
    s ={ ...(await session(id, model, pref, t)), fellBack: true };
    post({ type: 'progress', id, stage: 'infer', model, loaded: 0, total: 1 });
    t0 = now();
    out = await s.session.run(feeds());
  }
  const o = out[s.session.outputNames[0]];
  const prob = normaliseOutput(new Float32Array(o.data as Float32Array), spec.output);
  for (const v of Object.values(out)) (v as { dispose?: () => void }).dispose?.();
  t.infer += now() - t0;
  const t1 = now();
  const res = resizeFloat(prob, W, H, r.width, r.height);
  t.post += now() - t1;
  return { prob: res, backend: s.backend, fellBack: s.fellBack };
};

/** Segment Anything: one decoder run per subject, combined. */
const subjects = async (id: number, r: Raster, list: Subject[], pref: BackendPref, t: AiTimings) => {
  const enc = await session(id, 'sam-encoder', pref, t);
  const dec = await session(id, 'sam-decoder', pref, t);
  const { width: rw, height: rh } = inputSize(MODELS['sam-encoder'], r.width, r.height);
  if (samCache && samCache.generation !== ortGeneration) samCache = null;
  if (!samCache) {
    post({ type: 'progress', id, stage: 'encode', model: 'sam-encoder', loaded: 0, total: 1 });
    const t0 = now();
    const spec = MODELS['sam-encoder'];
    const input = toTensor(r, rw, rh, spec.mean, spec.std, { width: 1024, height: 1024 });
    const e = await enc.session.run({ pixel_values: tensor('float32', input, [1, 3, 1024, 1024]) });
    samCache = { embeddings: e.image_embeddings, positional: e.image_positional_embeddings, width: rw, height: rh, generation: ortGeneration };
    t.infer += now() - t0;
  }
  post({ type: 'progress', id, stage: 'infer', model: 'sam-decoder', loaded: 0, total: 1 });
  const out = new Float32Array(r.width * r.height);
  for (const subj of list) {
    if (!subj.points.some((p) => p.positive)) continue;
    const t0 = now();
    const { coords, labels } = samPoints(subj.points, r.width, r.height);
    const n = subj.points.length;
    const d = await dec.session.run({
      image_embeddings: samCache.embeddings as never,
      image_positional_embeddings: samCache.positional as never,
      input_points: tensor('float32', coords, [1, 1, n, 2]),
      input_labels: tensor('int64', labels, [1, 1, n]),
    });
    const k = bestMask(d.iou_scores.data as Float32Array);
    const logits = (d.pred_masks.data as Float32Array).subarray(k * 65536, (k + 1) * 65536);
    t.infer += now() - t0;
    const t1 = now();
    const c = samCrop(logits, rw, rh);
    const big = resizeFloat(c.data, c.width, c.height, r.width, r.height);
    normaliseOutput(big, 'sam');
    for (let i = 0; i < out.length; i++) if (big[i] > out[i]) out[i] = big[i];
    t.post += now() - t1;
  }
  return { prob: out, backend: enc.backend, fellBack: enc.fellBack };
};

const run = async (id: number, job: AiJob, pref: BackendPref) => {
  if (!image) throw new Error('No image loaded.');
  const t: AiTimings = { download: 0, init: 0, infer: 0, post: 0 };
  const notes: string[] = [];
  let prob: Float32Array;
  let backend: Backend;
  let models: ModelId[];
  if (job.kind === 'subjects') {
    const r = await subjects(id, image, job.subjects, pref, t);
    prob = r.prob;
    backend = r.backend;
    models = ['sam-encoder', 'sam-decoder'];
    if (r.fellBack) notes.push('WebGPU couldn’t run this model, so the CPU was used.');
  } else {
    const plan = aiPlan(job.family, job.quality, (await backendFor('isnet-fp16', pref)) === 'webgpu');
    let model = plan.model;
    const target = job.kind === 'box' ? crop(image, job.box) : image;
    let r;
    try {
      r = await segment(id, target, model, plan.size, pref, t);
    } catch (e) {
      // 16-bit weights need WebGPU or a recent WASM build; fall back to the 8-bit model rather than fail
      if (model !== 'isnet-fp16' || e instanceof ModelError) throw e;
      notes.push('The 16-bit model couldn’t run on this device, so the 8-bit model was used.');
      model = 'isnet-q8';
      r = await segment(id, target, model, undefined, pref, t);
    }
    backend = r.backend;
    models = [model];
    if (r.fellBack) notes.push('WebGPU couldn’t run this model, so the CPU was used.');
    if (job.kind === 'box') {
      const x0 = Math.max(0, Math.floor(job.box.x));
      const y0 = Math.max(0, Math.floor(job.box.y));
      prob = new Float32Array(image.width * image.height);
      for (let y = 0; y < target.height; y++) prob.set(r.prob.subarray(y * target.width, (y + 1) * target.width), (y0 + y) * image.width + x0);
    } else prob = r.prob;
  }
  const mask = new Uint8Array(prob.length);
  for (let i = 0; i < prob.length; i++) mask[i] = Math.round(Math.min(1, Math.max(0, prob[i])) * 255);
  post({ type: 'result', id, mask, width: image.width, height: image.height, backend, models, timings: t, notes }, [mask.buffer]);
};

/** Is the runtime's .wasm file reachable on this site? (tells a missing deploy from a browser problem) */
const runtimeFilesMissing = async () => {
  try {
    const r = await fetch(`${self.location.origin}/wasm/ort/ort-wasm-simd-threaded.wasm`, { method: 'HEAD', cache: 'no-store' });
    return !r.ok;
  } catch {
    return false;
  }
};

const classify = async (e: unknown): Promise<{ message: string; kind: 'network' | 'integrity' | 'cancelled' | 'memory' | 'unsupported' | 'storage' | 'runtime' | 'other' }> => {
  if (e instanceof ModelError) return { message: e.message, kind: e.kind };
  const text = e instanceof Error ? e.message : String(e);
  if (/memory|allocat|RangeError|Aborted\(\)|OOM/i.test(text) || e instanceof RangeError)
    return { message: 'The device ran out of memory while running the AI model. Close other tabs, or try Fast quality or a smaller image.', kind: 'memory' };
  if (typeof WebAssembly === 'undefined') return { message: 'This browser doesn’t support WebAssembly, which the AI models need. Try Chrome, Edge, Firefox or Safari.', kind: 'unsupported' };
  if (isRuntimeStartError(e))
    return (await runtimeFilesMissing())
      ? { message: 'The AI engine files are missing from this site (/wasm/ort/). Run “node scripts/copy-wasm-assets.mjs” or rebuild, then press Try again.', kind: 'runtime' }
      : { message: 'The AI engine couldn’t start in this browser. Press Try again; if it keeps failing, turn off ad or script blockers, or try Chrome or Edge.', kind: 'runtime' };
  return { message: `The AI model failed: ${text.slice(0, 200)}`, kind: 'other' };
};

self.onmessage = async (ev: MessageEvent<AiRequest>) => {
  const m = ev.data;
  if (m.type === 'image') {
    image = m.raster;
    samCache = null;
  } else if (m.type === 'abort') {
    abort.abort();
    abort = new AbortController();
  } else if (m.type === 'cache') {
    post({ type: 'cache', models: await cachedModels(), webgpu: await webgpuAvailable() });
  } else if (m.type === 'clear') {
    await releaseAll();
    samCache = null;
    await clearModels();
    post({ type: 'cleared' });
  } else if (m.type === 'run') {
    try {
      await run(m.id, m.job, m.backend);
    } catch (e) {
      const c = await classify(e);
      if (c.kind === 'memory') {
        await releaseAll();
        samCache = null;
      }
      post({ type: 'error', id: m.id, ...c });
    }
  }
};
