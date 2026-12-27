/*
 * ONNX Runtime Web in the worker. WebGPU is used when the browser offers it and the model loads
 * on it; otherwise WebAssembly on the CPU. The runtime's .wasm files are served from this site
 * (/wasm/ort/, copied at build time), not a third-party CDN.
 * Sessions are kept between images so a model is only initialised once.
 */
import type * as Ort from 'onnxruntime-web';
import { MODELS, type ModelId } from './models';

export type Backend = 'webgpu' | 'wasm';
export type BackendPref = 'auto' | Backend;

type OrtModule = typeof Ort;

let ort: OrtModule | null = null;
let ortKind: 'webgpu' | 'wasm' | null = null;
const sessions = new Map<ModelId, { session: Ort.InferenceSession; backend: Backend }>();

/** True when this browser exposes a usable WebGPU adapter. */
export const webgpuAvailable = async () => {
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
    return !!(gpu && (await gpu.requestAdapter()));
  } catch {
    return false;
  }
};

/** Changes when the runtime build is swapped; tensors kept from an older build can't be used. */
export let ortGeneration = 0;

/** Runtime builds that failed to start in this worker. ONNX Runtime remembers a failed start
 * ("previous call to initWasm() failed"), so a broken build is never tried again here. */
const brokenBuilds = new Set<'webgpu' | 'wasm'>();

/** True for errors from starting the runtime itself (its .wasm/.mjs files), not from a model. */
export const isRuntimeStartError = (e: unknown) => /initWasm|no available backend|wasm.*(fetch|load|instantiat|compile)|failed to fetch dynamically imported|ort-wasm/i.test(e instanceof Error ? e.message : String(e));

const loadOrt = async (wantGpu: boolean): Promise<OrtModule> => {
  const kind = wantGpu && !brokenBuilds.has('webgpu') ? 'webgpu' : 'wasm';
  if (brokenBuilds.has(kind)) throw new Error('initWasm: the AI runtime could not start in this browser.');
  // the WebGPU build also runs the WASM backend, so never load both (unless it is broken)
  if (ort && (ortKind === kind || (ortKind === 'webgpu' && !brokenBuilds.has('webgpu')))) return ort;
  // switching builds: each has its own Tensor class, so sessions from the old one can't be reused
  if (ort) {
    await releaseAll();
    ortGeneration++;
  }
  const mod = (wantGpu ? await import('onnxruntime-web/webgpu') : await import('onnxruntime-web/wasm')) as unknown as OrtModule;
  mod.env.wasm.wasmPaths = `${self.location.origin}/wasm/ort/`;
  mod.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  mod.env.logLevel = 'error';
  ort = mod;
  ortKind = kind;
  return mod;
};

/** Which backend `pref` resolves to on this device. */
export const resolveBackend = async (pref: BackendPref): Promise<Backend> => {
  if (pref === 'wasm') return 'wasm';
  const gpu = await webgpuAvailable();
  if (pref === 'webgpu' && !gpu) return 'wasm';
  return gpu ? 'webgpu' : 'wasm';
};

/** Models that failed while running on WebGPU in this session; they use the CPU from then on. */
const cpuOnly = new Set<ModelId>();

/** Backend a model will use: the device's, unless the model is CPU-only. */
export const backendFor = async (id: ModelId, pref: BackendPref): Promise<Backend> =>
  !MODELS[id].gpu || cpuOnly.has(id) ? 'wasm' : resolveBackend(pref);

/** After a WebGPU run failure: drop the session so the next getSession creates a CPU one. */
export const markCpuOnly = async (id: ModelId) => {
  cpuOnly.add(id);
  const have = sessions.get(id);
  sessions.delete(id);
  await have?.session.release().catch(() => {});
};

/** Create (or reuse) a session. Falls back from WebGPU to WASM when the model won't load on the GPU. */
export const getSession = async (id: ModelId, bytes: () => Promise<Uint8Array>, pref: BackendPref) => {
  const have = sessions.get(id);
  const want = await backendFor(id, pref);
  if (have && have.backend === want) return { ...have, reused: true, fellBack: false };
  if (have) {
    await have.session.release().catch(() => {});
    sessions.delete(id);
  }
  const data = await bytes();
  let fellBack = false;
  if (want === 'webgpu') {
    try {
      const o = await loadOrt(true);
      const session = await o.InferenceSession.create(data, { executionProviders: ['webgpu'], graphOptimizationLevel: 'all', logSeverityLevel: 3 });
      sessions.set(id, { session, backend: 'webgpu' });
      return { session, backend: 'webgpu' as Backend, reused: false, fellBack };
    } catch (e) {
      fellBack = true;
      if (isRuntimeStartError(e)) brokenBuilds.add('webgpu');
    }
  }
  // on a WebGPU device load the WebGPU build even for CPU sessions, so one build serves every model
  const wantGpuBuild = ortKind === 'webgpu' || (await resolveBackend(pref)) === 'webgpu';
  try {
    const o = await loadOrt(wantGpuBuild);
    const session = await o.InferenceSession.create(data, { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 });
    sessions.set(id, { session, backend: 'wasm' });
    return { session, backend: 'wasm' as Backend, reused: false, fellBack };
  } catch (e) {
    // the WebGPU build couldn't start at all: retire it and use the plain CPU build instead
    if (!isRuntimeStartError(e) || ortKind !== 'webgpu') throw e;
    brokenBuilds.add('webgpu');
    const o = await loadOrt(false);
    const session = await o.InferenceSession.create(data, { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 });
    sessions.set(id, { session, backend: 'wasm' });
    return { session, backend: 'wasm' as Backend, reused: false, fellBack: true };
  }
};

export const tensor = (type: 'float32' | 'int64', data: Float32Array | BigInt64Array, dims: number[]) => {
  if (!ort) throw new Error('The AI runtime is not loaded.');
  return new ort.Tensor(type, data, dims);
};

/** Free every session (after clearing the model cache or on memory errors). */
export const releaseAll = async () => {
  for (const { session } of sessions.values()) await session.release().catch(() => {});
  sessions.clear();
};

export const loadedModels = () => [...sessions.entries()].map(([id, s]) => ({ id, backend: s.backend }));
