/*
 * Every heavy job the compression studio runs, as plain functions of plain data, so they can run
 * in a worker (or on the page when workers are unavailable). The last argument of a job may be a
 * progress callback; the worker turns it into progress messages.
 */
import { ALGORITHMS, compress, decompress, loadAlgorithm, type AlgoId, type CompressOptions, type DecompressOptions } from './codecs';
import { detectFormat } from './detect';
import { runBenchmark, type BenchConfig, type BenchSettings } from './bench';
import { compareSerializations, type SerialOptions } from './serialize';
import { runPipeline, verifyPipeline, type Stage } from './pipeline';
import { createArchive, openArchive, type ArchiveInput, type ArchiveKind } from './archive';
import { byteStats, headerFields } from './inspect';
import { hashAll, type HashId } from './hash';
import { analyzeRedundancy, minify, type MinifyKind, type MinifyOptions } from './minify';
import { simulateHttp, type HttpSettings } from './http';
import { benchDictionary, trainDictionary, type DictAlgo } from './dictionary';
import { packLimits, type PackLimits } from './limits';

export type Progress = (done: number, total: number, label?: string) => void;

const time = async <T>(f: () => Promise<T>) => {
  const t = performance.now();
  const v = await f();
  return { v, ms: performance.now() - t };
};

/** Auto choice for batch: skip already-compressed data, else the smallest of three quick candidates. */
const autoPick = async (data: Uint8Array): Promise<{ algo: AlgoId | null; level?: number; why: string }> => {
  const sample = data.subarray(0, 1 << 20);
  const e = byteStats(sample).entropy;
  if (e > 7.9 && sample.length > 512) return { algo: null, why: `Looks already compressed or random (entropy ${e.toFixed(2)} bits/byte); stored as is.` };
  const cands: [AlgoId, number][] = [
    ['gzip', 6],
    ['zstd', 6],
    ['brotli', 6],
  ];
  let best: [AlgoId, number, number] | null = null;
  for (const [a, l] of cands) {
    const n = (await compress(a, sample, { level: l })).length;
    if (!best || n < best[2]) best = [a, l, n];
  }
  return { algo: best![0], level: best![1], why: `Smallest of gzip 6, Zstandard 6 and Brotli 6 on ${sample.length === data.length ? 'the file' : 'the first 1 MB'}.` };
};

export const OPS = {
  load: async (algo: AlgoId) => loadAlgorithm(algo),
  compress: async (algo: AlgoId, data: Uint8Array, o: CompressOptions = {}) => {
    const initMs = await loadAlgorithm(algo);
    const { v, ms } = await time(() => compress(algo, data, o));
    return { out: v, ms, initMs };
  },
  decompress: async (algo: AlgoId, data: Uint8Array, o: DecompressOptions = {}) => {
    const initMs = await loadAlgorithm(algo);
    const { v, ms } = await time(() => decompress(algo, data, { limits: packLimits(), ...o }));
    return { out: v, ms, initMs };
  },
  detect: async (data: Uint8Array, name: string) => detectFormat(data, name),
  benchmark: async (data: Uint8Array, configs: BenchConfig[], s: BenchSettings, progress?: Progress) => runBenchmark(data, configs, s, (i, n, label) => progress?.(i, n, label)),
  serialize: async (json: string, o: SerialOptions) => compareSerializations(json, o),
  pipeline: async (stages: Stage[], input: Uint8Array, verify: boolean) => {
    const run = await runPipeline(stages, input);
    const check = verify && run.failedAt === undefined ? await verifyPipeline(stages, run, input) : null;
    return { run, check: check ? { ok: check.ok, oneWay: check.oneWay, steps: check.run.steps, failedAt: check.run.failedAt } : null };
  },
  archiveList: async (data: Uint8Array, name: string, limits?: PackLimits) => (await openArchive(data, name, limits)).listing,
  archiveExtract: async (data: Uint8Array, name: string, paths?: string[], limits?: PackLimits) => (await openArchive(data, name, limits)).extract(paths),
  archiveCreate: async (files: ArchiveInput[], kind: ArchiveKind, level?: number) => createArchive(files, kind, level),
  inspect: async (data: Uint8Array) => ({ stats: byteStats(data), header: headerFields(data) }),
  hashes: async (data: Uint8Array, ids: HashId[]) => hashAll(data, ids),
  minify: async (text: string, kind: MinifyKind, o: MinifyOptions = {}) => minify(text, kind, o),
  analyze: async (text: string) => analyzeRedundancy(text),
  http: async (body: Uint8Array, s: HttpSettings) => simulateHttp(body, s),
  dictTrain: async (samples: Uint8Array[], size: number) => trainDictionary(samples, size),
  dictBench: async (samples: Uint8Array[], dict: Uint8Array, algos: DictAlgo[], levels: Partial<Record<DictAlgo, number>>) => benchDictionary(samples, dict, algos, levels),
  /** One batch file: compress with the given algorithm, or pick automatically. */
  batchFile: async (data: Uint8Array, algo: AlgoId | 'auto', level?: number) => {
    const t = performance.now();
    let pick: { algo: AlgoId | null; level?: number; why: string } = { algo: algo === 'auto' ? null : algo, level, why: '' };
    if (algo === 'auto') pick = await autoPick(data);
    if (!pick.algo) return { out: data, algo: null, level: undefined, why: pick.why, ms: performance.now() - t, ext: '' };
    const out = await compress(pick.algo, data, { level: pick.level });
    return { out, algo: pick.algo, level: pick.level, why: pick.why, ms: performance.now() - t, ext: ALGORITHMS.find((a) => a.id === pick.algo)!.ext };
  },
};

export type OpName = keyof typeof OPS;
export type OpArgs<K extends OpName> = Parameters<(typeof OPS)[K]>;
export type OpResult<K extends OpName> = Awaited<ReturnType<(typeof OPS)[K]>>;
