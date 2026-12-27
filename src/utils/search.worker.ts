/// <reference lib="webworker" />
/*
 * Runs the search's language model away from the page, so typing never waits for it. The model
 * (11 MB) and the runtime come from this site; the model is kept in Cache Storage, so it downloads
 * once. What people type goes from the page to this worker and nowhere else.
 */
import { makeBrain, type SearchBrain } from './searchBrain';

export type SearchAiRequest = { type: 'start'; tools: string[][] } | { type: 'read'; texts: string[] };
export type SearchAiResponse = { type: 'ready'; words: string[] } | { type: 'read'; texts: string[]; near: number[][] } | { type: 'failed'; message: string };

/** Change the name together with the files (scripts/build-search-model.py). */
const NAME = 'search-v1';
const CACHE_PREFIX = 'freetool-search-';
const post = (m: SearchAiResponse) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

const file = async (path: string): Promise<{ data: ArrayBuffer; keep: () => Promise<void>; forget: () => Promise<void> }> => {
  // no Cache Storage on plain http or in some private windows: just download
  const cache = typeof caches === 'undefined' ? null : await caches.open(CACHE_PREFIX + NAME).catch(() => null);
  const forget = async () => void (await cache?.delete(path).catch(() => false));
  const saved = await cache?.match(path).catch(() => undefined);
  if (saved) return { data: await saved.arrayBuffer(), keep: async () => {}, forget };
  const res = await fetch(path, { priority: 'low' } as RequestInit);
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  const data = await res.arrayBuffer();
  const copy = new Response(data.slice(0));
  // storage full or blocked: it still works for this visit
  return { data, keep: async () => void (await cache?.put(path, copy).catch(() => {})), forget };
};

const start = async (tools: string[][]): Promise<SearchBrain> => {
  const [ort, model, vocab] = await Promise.all([import('onnxruntime-web/wasm'), file(`/ai/${NAME}.onnx`), file(`/ai/${NAME}.txt`)]);
  try {
    ort.env.wasm.wasmPaths = `${self.location.origin}/wasm/ort/`;
    ort.env.wasm.numThreads = 1;
    ort.env.logLevel = 'error';
    const session = await ort.InferenceSession.create(new Uint8Array(model.data), { executionProviders: ['wasm'] });
    const brain = await makeBrain(new TextDecoder().decode(vocab.data), tools, { session, tensor: (data, dims) => new ort.Tensor('int64', data, dims) });
    // only files that worked are kept
    await Promise.all([model.keep(), vocab.keep()]);
    if (typeof caches !== 'undefined') for (const n of await caches.keys()) if (n.startsWith(CACHE_PREFIX) && n !== CACHE_PREFIX + NAME) await caches.delete(n);
    return brain;
  } catch (e) {
    await Promise.all([model.forget(), vocab.forget()]); // perhaps damaged: download again next time
    throw e;
  }
};

let brain: Promise<SearchBrain> | null = null;
let queue: Promise<void> = Promise.resolve(); // a session runs one job at a time

self.onmessage = (e: MessageEvent<SearchAiRequest>) => {
  const m = e.data;
  queue = queue.then(async () => {
    try {
      if (m.type === 'start') {
        brain = start(m.tools);
        post({ type: 'ready', words: (await brain).words });
      } else if (brain) post({ type: 'read', texts: m.texts, near: await (await brain).read(m.texts) });
    } catch (err) {
      post({ type: 'failed', message: err instanceof Error ? err.message : String(err) });
    }
  });
};
