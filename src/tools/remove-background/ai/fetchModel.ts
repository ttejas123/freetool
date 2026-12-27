/*
 * Model downloads (worker side): streamed with progress, checked against the pinned SHA-256, and
 * kept in the browser's Cache Storage under a versioned name. Only model files are fetched; no
 * image data ever leaves the device.
 */
import { MODELS, modelUrl, type ModelId, type ModelSpec } from './models';

/** Bump when the cache layout changes; older caches are deleted on clear. */
export const CACHE_NAME = 'freetool-bg-models-v1';
const CACHE_PREFIX = 'freetool-bg-models-';

export class ModelError extends Error {
  constructor(
    message: string,
    readonly kind: 'network' | 'integrity' | 'cancelled' | 'storage',
  ) {
    super(message);
  }
}

/** Model mirror, set at build time (NEXT_PUBLIC_BG_MODEL_BASE) to self-host the files with the same paths. */
const base = () => {
  try {
    return process.env.NEXT_PUBLIC_BG_MODEL_BASE || 'https://huggingface.co';
  } catch {
    return 'https://huggingface.co';
  }
};

const hasCache = () => typeof caches !== 'undefined';

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

const verify = async (spec: ModelSpec, data: Uint8Array) => {
  if (data.byteLength !== spec.bytes) throw new ModelError(`${spec.label}: the download was incomplete (${data.byteLength} of ${spec.bytes} bytes).`, 'integrity');
  if (typeof crypto === 'undefined' || !crypto.subtle) return; // non-secure page: size check only
  const sum = hex(await crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>));
  if (sum !== spec.sha256) throw new ModelError(`${spec.label}: the file doesn’t match its published checksum, so it wasn’t used.`, 'integrity');
};

export type DownloadProgress = (loaded: number, total: number, fromCache: boolean) => void;

/** Model bytes from the cache, or downloaded (and then cached). */
export const loadModel = async (id: ModelId, onProgress: DownloadProgress, signal: AbortSignal): Promise<Uint8Array> => {
  const spec = MODELS[id];
  const url = modelUrl(spec, base());
  const cache = hasCache() ? await caches.open(CACHE_NAME).catch(() => null) : null;
  const hit = cache ? await cache.match(url).catch(() => undefined) : undefined;
  if (hit) {
    const data = new Uint8Array(await hit.arrayBuffer());
    onProgress(data.byteLength, spec.bytes, true);
    try {
      await verify(spec, data);
      return data;
    } catch {
      await cache?.delete(url); // damaged cache entry: download again
    }
  }
  let res: Response;
  try {
    res = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', mode: 'cors' });
  } catch (e) {
    if (signal.aborted) throw new ModelError('Download cancelled.', 'cancelled');
    throw new ModelError(`Couldn’t download the ${spec.label} model. Check your internet connection and try again. (${e instanceof Error ? e.message : 'network error'})`, 'network');
  }
  if (!res.ok) throw new ModelError(`The model server answered ${res.status} for ${spec.label}. Try again later.`, 'network');
  const data = new Uint8Array(spec.bytes);
  let loaded = 0;
  const reader = res.body?.getReader();
  if (!reader) {
    const all = new Uint8Array(await res.arrayBuffer());
    if (all.byteLength !== spec.bytes) throw new ModelError(`${spec.label}: unexpected file size.`, 'integrity');
    data.set(all);
    loaded = all.byteLength;
  } else {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (loaded + value.byteLength > data.byteLength) throw new ModelError(`${spec.label}: the file is larger than expected, so it wasn’t used.`, 'integrity');
        data.set(value, loaded);
        loaded += value.byteLength;
        onProgress(loaded, spec.bytes, false);
      }
    } catch (e) {
      if (e instanceof ModelError) throw e;
      if (signal.aborted) throw new ModelError('Download cancelled.', 'cancelled');
      throw new ModelError(`The ${spec.label} download was interrupted. Try again.`, 'network');
    }
  }
  await verify(spec, loaded === data.byteLength ? data : data.subarray(0, loaded));
  if (cache) {
    try {
      await cache.put(url, new Response(data, { headers: { 'content-type': 'application/octet-stream', 'content-length': String(data.byteLength) } }));
    } catch {
      // storage full or blocked (private window): keep going without caching
    }
  }
  return data;
};

export interface CachedModel {
  id: ModelId;
  cached: boolean;
  bytes: number;
}

/** Which models are stored on this device. */
export const cachedModels = async (): Promise<CachedModel[]> => {
  const cache = hasCache() ? await caches.open(CACHE_NAME).catch(() => null) : null;
  const out: CachedModel[] = [];
  for (const spec of Object.values(MODELS)) {
    const hit = cache ? await cache.match(modelUrl(spec, base())).catch(() => undefined) : undefined;
    out.push({ id: spec.id, cached: !!hit, bytes: hit ? spec.bytes : 0 });
  }
  return out;
};

/** Delete every stored model (this and older cache versions). */
export const clearModels = async () => {
  if (!hasCache()) return;
  for (const name of await caches.keys()) if (name.startsWith(CACHE_PREFIX)) await caches.delete(name);
};
