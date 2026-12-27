/*
 * Benchmarks: every configuration runs on the same bytes, with warm-up runs first, then timed
 * runs. Engine loading (initialisation), compression, decompression and binary-to-text encoding
 * are timed separately. Every result is decompressed and compared byte for byte (and by SHA-256)
 * with the original. Only measured numbers are reported; they depend on this device, browser,
 * the input and each library.
 */
import { algoInfo, compress, decompress, loadAlgorithm, type AlgoId, type CompressOptions } from './codecs';
import { encodeBytes, encodingInfo, type ByteEncoding } from './encodings';
import { hashHex, sameBytes } from './hash';
import { PackError } from './limits';

export interface BenchConfig {
  algo: AlgoId;
  level?: number;
  options?: Omit<CompressOptions, 'level'>;
}

export interface BenchSettings {
  /** Timed runs per configuration (1–50). */
  iterations: number;
  /** Untimed runs first (0–5). */
  warmup: number;
  /** Binary-to-text encoding whose overhead is measured ('none' to skip). */
  encoding: ByteEncoding | 'none';
  /** Stop adding runs to one configuration after this many ms (the run count is reported). */
  budgetMs?: number;
}

export interface Timing {
  runs: number;
  min: number;
  median: number;
  p90: number;
  mean: number;
}

export interface BenchRow {
  key: string;
  algo: AlgoId;
  name: string;
  level?: number;
  initMs: number;
  original: number;
  compressed: number;
  /** original / compressed */
  ratio: number;
  /** % of bytes saved (negative when it grew). */
  saved: number;
  compress: Timing;
  decompress: Timing;
  /** MB/s of original data. */
  compressMBps: number;
  decompressMBps: number;
  encoded?: { encoding: ByteEncoding; bytes: number; ms: number; overhead: number };
  roundTrip: boolean;
  sha256Match: boolean;
  firstDiff?: number;
  error?: string;
}

export const configKey = (c: BenchConfig) => `${c.algo}${c.level !== undefined ? `:${c.level}` : ''}${c.options?.dictionary ? ':dict' : ''}${c.options?.strategy && c.options.strategy !== 'default' ? `:${c.options.strategy}` : ''}`;
export const configName = (c: BenchConfig) => {
  const a = algoInfo(c.algo);
  return `${a.name}${c.level !== undefined && a.level ? ` ${a.level.label === 'Level' ? 'L' : a.level.label === 'Quality' ? 'Q' : a.level.label === 'Mode' ? 'M' : 'B'}${c.level}` : ''}${c.options?.dictionary ? ' + dict' : ''}`;
};

export const timing = (xs: number[]): Timing => {
  const s = [...xs].sort((a, b) => a - b);
  const at = (q: number) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
  return { runs: s.length, min: s[0] ?? 0, median: s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0, p90: at(0.9) ?? 0, mean: s.reduce((a, b) => a + b, 0) / (s.length || 1) };
};

const mbps = (bytes: number, ms: number) => (ms > 0 ? bytes / 1048576 / (ms / 1000) : Infinity);

export const runBenchmark = async (
  data: Uint8Array,
  configs: BenchConfig[],
  s: BenchSettings,
  onProgress?: (done: number, total: number, label: string) => void,
  signal?: AbortSignal,
): Promise<BenchRow[]> => {
  if (!data.length) throw new PackError('Add some data to benchmark.');
  const iterations = Math.min(50, Math.max(1, Math.round(s.iterations)));
  const warmup = Math.min(5, Math.max(0, Math.round(s.warmup)));
  const budget = s.budgetMs ?? 20_000;
  const want = await hashHex(data, 'sha256');
  const rows: BenchRow[] = [];
  for (let i = 0; i < configs.length; i++) {
    const c = configs[i];
    if (signal?.aborted) throw new PackError('Stopped.');
    const name = configName(c);
    onProgress?.(i, configs.length, name);
    const opts: CompressOptions = { ...c.options, level: c.level };
    const row: BenchRow = { key: configKey(c), algo: c.algo, name, level: c.level, initMs: 0, original: data.length, compressed: 0, ratio: 0, saved: 0, compress: timing([]), decompress: timing([]), compressMBps: 0, decompressMBps: 0, roundTrip: false, sha256Match: false };
    try {
      row.initMs = await loadAlgorithm(c.algo);
      let packed: Uint8Array = new Uint8Array();
      for (let w = 0; w < warmup; w++) packed = await compress(c.algo, data, opts);
      const ct: number[] = [];
      const started = performance.now();
      for (let r = 0; r < iterations; r++) {
        const t = performance.now();
        packed = await compress(c.algo, data, opts);
        ct.push(performance.now() - t);
        if (performance.now() - started > budget) break;
        if (signal?.aborted) throw new PackError('Stopped.');
      }
      const dopts = { dictionary: c.options?.dictionary, lzFormat: c.options?.lzFormat, window: c.options?.window };
      let out: Uint8Array = new Uint8Array();
      for (let w = 0; w < warmup; w++) out = await decompress(c.algo, packed, dopts);
      const dt: number[] = [];
      const dstart = performance.now();
      for (let r = 0; r < iterations; r++) {
        const t = performance.now();
        out = await decompress(c.algo, packed, dopts);
        dt.push(performance.now() - t);
        if (performance.now() - dstart > budget) break;
        if (signal?.aborted) throw new PackError('Stopped.');
      }
      row.compressed = packed.length;
      row.ratio = packed.length ? data.length / packed.length : 0;
      row.saved = (1 - packed.length / data.length) * 100;
      row.compress = timing(ct);
      row.decompress = timing(dt);
      row.compressMBps = mbps(data.length, row.compress.median);
      row.decompressMBps = mbps(data.length, row.decompress.median);
      const same = sameBytes(out, data);
      row.roundTrip = same.equal;
      row.firstDiff = same.firstDiff;
      row.sha256Match = (await hashHex(out, 'sha256')) === want;
      if (s.encoding !== 'none') {
        const t = performance.now();
        const text = encodeBytes(packed, s.encoding);
        const ms = performance.now() - t;
        row.encoded = { encoding: s.encoding, bytes: text.length, ms, overhead: packed.length ? (text.length / packed.length - 1) * 100 : 0 };
      }
    } catch (e) {
      if ((e as Error).message === 'Stopped.') throw e;
      row.error = (e as Error).message;
    }
    rows.push(row);
  }
  onProgress?.(configs.length, configs.length, '');
  return rows;
};

/** Default comparison set: every algorithm at its default level. */
export const defaultConfigs = (ids: AlgoId[]): BenchConfig[] => ids.map((algo) => ({ algo, level: algoInfo(algo).level?.def }));

/** Every level of one algorithm (for level sweeps). */
export const levelSweep = (algo: AlgoId, step = 1): BenchConfig[] => {
  const l = algoInfo(algo).level;
  if (!l) return [{ algo }];
  const out: BenchConfig[] = [];
  for (let v = l.min; v <= l.max; v += step) out.push({ algo, level: v });
  if (out[out.length - 1].level !== l.max) out.push({ algo, level: l.max });
  return out;
};

export const encodingOverhead = (bytes: number, e: ByteEncoding) => encodingInfo(e).size(bytes);

/* ---------------- recommendations ---------------- */

export interface Recommendation {
  goal: string;
  pick: BenchRow | null;
  why: string;
}

const fmtMs = (ms: number) => (ms < 1 ? `${(ms * 1000).toFixed(0)} µs` : ms < 1000 ? `${ms.toFixed(ms < 10 ? 2 : 1)} ms` : `${(ms / 1000).toFixed(2)} s`);
const fmtB = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
const HTTP: AlgoId[] = ['gzip', 'zlib', 'brotli', 'zstd'];

/** Transfer time in ms for `bytes` at `mbit` megabits per second plus one round trip. */
export const transferMs = (bytes: number, mbit: number, rttMs = 0) => rttMs + (bytes * 8) / (mbit * 1000);

/**
 * Deterministic picks from measured results (no AI): each goal is a fixed rule over the rows
 * that round-tripped correctly, explained with the numbers it used.
 */
export const recommend = (rows: BenchRow[]): Recommendation[] => {
  const ok = rows.filter((r) => r.roundTrip && !r.error);
  if (!ok.length) return [];
  const min = <T>(xs: T[], f: (x: T) => number) => xs.reduce<T | null>((best, x) => (best === null || f(x) < f(best) ? x : best), null);
  const smallest = min(ok, (r) => r.compressed)!;
  const fastC = min(ok, (r) => r.compress.median)!;
  const fastD = min(ok, (r) => r.decompress.median)!;
  const minSize = smallest.compressed;
  const minTime = Math.max(0.001, Math.min(...ok.map((r) => r.compress.median + r.decompress.median)));
  // balanced: closest to the ideal corner on log scales of size and total time
  const balanced = min(ok, (r) => Math.hypot(Math.log(r.compressed / minSize), Math.log((r.compress.median + r.decompress.median) / minTime)))!;
  const http = ok.filter((r) => HTTP.includes(r.algo));
  const dyn = min(http.length ? http : ok, (r) => r.compress.median + transferMs(r.compressed, 10) + r.decompress.median);
  const stat = min(http.length ? http : ok, (r) => r.compressed);
  const saving = ok.filter((r) => r.saved >= 10);
  const lowLat = min(saving.length ? saving : ok, (r) => r.compress.median + r.decompress.median)!;
  const fastReaders = ok.filter((r) => r.decompressMBps >= 50);
  const storage = min(fastReaders.length ? fastReaders : ok, (r) => r.compressed)!;
  const api = min(ok, (r) => r.compress.median + transferMs(r.compressed, 50) + r.decompress.median)!;
  const medC = [...ok].sort((a, b) => a.compressMBps - b.compressMBps)[Math.floor(ok.length / 2)].compressMBps;
  const quick = ok.filter((r) => r.compressMBps >= medC);
  const logs = min(quick, (r) => r.compressed)!;
  const total = (r: BenchRow) => fmtMs(r.compress.median + r.decompress.median);
  return [
    { goal: 'Maximum compression', pick: smallest, why: `Smallest output: ${fmtB(smallest.compressed)} (${smallest.saved.toFixed(1)}% saved). It takes ${fmtMs(smallest.compress.median)} to pack, which only matters if you pack often.` },
    { goal: 'Fastest compression', pick: fastC, why: `Packs in ${fmtMs(fastC.compress.median)} (${fastC.compressMBps.toFixed(0)} MB/s), but the output is ${fmtB(fastC.compressed)} (${fastC.saved.toFixed(1)}% saved) against ${fmtB(minSize)} at best.` },
    { goal: 'Fastest decompression', pick: fastD, why: `Unpacks in ${fmtMs(fastD.decompress.median)} (${fastD.decompressMBps.toFixed(0)} MB/s). Good when data is written once and read many times.` },
    { goal: 'Balanced', pick: balanced, why: `Closest to both the smallest size and the shortest total time: ${fmtB(balanced.compressed)} with ${total(balanced)} to pack and unpack.` },
    { goal: 'HTTP: dynamic responses', pick: dyn, why: dyn ? `Lowest pack + transfer + unpack time at 10 Mbit/s among encodings browsers accept (${dyn.name}: ${fmtMs(dyn.compress.median + transferMs(dyn.compressed, 10) + dyn.decompress.median)}). Responses are packed on every request, so packing speed counts.` : 'No HTTP encoding was measured.' },
    { goal: 'HTTP: static files (pre-compressed)', pick: stat, why: stat ? `Smallest among HTTP encodings (${fmtB(stat.compressed)}). Static files are packed once at build time, so packing speed hardly matters; check that your clients accept it.` : 'No HTTP encoding was measured.' },
    { goal: 'Low latency', pick: lowLat, why: `Shortest pack + unpack time (${total(lowLat)}) among results that save at least 10%, so it adds the least delay per message.` },
    { goal: 'Data storage', pick: storage, why: `Smallest output (${fmtB(storage.compressed)}) among results that still unpack at 50 MB/s or more, so reading stays quick.` },
    { goal: 'API payloads', pick: api, why: `Lowest pack + transfer + unpack time at 50 Mbit/s (${fmtMs(api.compress.median + transferMs(api.compressed, 50) + api.decompress.median)}). For HTTP APIs prefer an encoding your clients accept.` },
    { goal: 'Log processing', pick: logs, why: `Smallest output (${fmtB(logs.compressed)}) among the faster half of packers (≥ ${medC.toFixed(0)} MB/s), since logs are written continuously.` },
  ];
};
