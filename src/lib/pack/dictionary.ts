/*
 * Compression dictionaries for small, similar payloads (API responses, log lines, records).
 *
 * Training here builds a raw-content dictionary: the substrings that occur in the most samples,
 * scored by how many bytes they would save, packed with the most useful ones at the end (closest
 * to the data, which LZ matchers favour). Raw-content dictionaries work with Zstandard and with
 * zlib / raw Deflate preset dictionaries. Dictionaries trained by `zstd --train` (with the
 * 0xEC30A437 magic) can be imported and are used as they are; their dictionary ID is shown.
 *
 * Whoever unpacks the data needs exactly the same dictionary bytes.
 */
import { adler32, compress, decompress, type AlgoId } from './codecs';
import { PackError } from './limits';

export type DictAlgo = Extract<AlgoId, 'zstd' | 'zlib' | 'deflate'>;
export const DICT_ALGOS: DictAlgo[] = ['zstd', 'zlib', 'deflate'];

export interface DictInfo {
  size: number;
  /** "zstd" when it carries the Zstandard dictionary header, else "raw". */
  kind: 'zstd' | 'raw';
  /** Zstandard dictionary ID (0 for raw content, which has none). */
  zstdId: number;
  /** zlib's preset-dictionary id: the Adler-32 of the bytes. */
  zlibId: string;
}

export const dictInfo = (d: Uint8Array): DictInfo => {
  const zstd = d.length >= 8 && d[0] === 0x37 && d[1] === 0xa4 && d[2] === 0x30 && d[3] === 0xec;
  const id = zstd ? (d[4] | (d[5] << 8) | (d[6] << 16) | (d[7] << 24)) >>> 0 : 0;
  return { size: d.length, kind: zstd ? 'zstd' : 'raw', zstdId: id, zlibId: adler32(d).toString(16).padStart(8, '0') };
};

/** Splits one text into samples (by line or by JSON array element). */
export const splitSamples = (text: string, mode: 'lines' | 'json-array' | 'blank-line'): Uint8Array[] => {
  const enc = new TextEncoder();
  if (mode === 'json-array') {
    let arr: unknown;
    try {
      arr = JSON.parse(text);
    } catch {
      throw new PackError('Samples: this is not valid JSON.');
    }
    if (!Array.isArray(arr)) throw new PackError('Samples: expected a JSON array, one sample per element.');
    return arr.map((x) => enc.encode(JSON.stringify(x)));
  }
  const parts = mode === 'lines' ? text.split(/\r?\n/) : text.split(/\r?\n\s*\r?\n/);
  return parts.filter((p) => p.trim()).map((p) => enc.encode(p));
};

/**
 * Trains a raw-content dictionary of at most `size` bytes from samples. Deterministic: the same
 * samples always give the same dictionary.
 */
export const trainDictionary = (samples: Uint8Array[], size = 16 * 1024): Uint8Array => {
  if (samples.length < 2) throw new PackError('Training needs at least 2 samples (more is better: 20 or more).');
  const cap = Math.max(256, Math.min(size, 1 << 20));
  const K = 8;
  // count, per 8-byte gram, in how many samples it appears and how often in total
  const docs = new Map<string, number>();
  const key = (b: Uint8Array, i: number) => String.fromCharCode(...b.subarray(i, i + K));
  let budget = 8_000_000;
  for (const s of samples) {
    const seen = new Set<string>();
    for (let i = 0; i + K <= s.length && budget > 0; i++, budget--) {
      const k = key(s, i);
      if (!seen.has(k)) {
        seen.add(k);
        docs.set(k, (docs.get(k) ?? 0) + 1);
      }
    }
  }
  const minDocs = Math.max(2, Math.ceil(samples.length * 0.05));
  // extend frequent grams to maximal segments inside each sample
  const segScore = new Map<string, number>();
  for (const s of samples) {
    let i = 0;
    while (i + K <= s.length) {
      if ((docs.get(key(s, i)) ?? 0) < minDocs) {
        i++;
        continue;
      }
      let j = i + 1;
      while (j + K <= s.length && (docs.get(key(s, j)) ?? 0) >= minDocs && j - i < 256) j++;
      const seg = String.fromCharCode(...s.subarray(i, j + K - 1));
      segScore.set(seg, (segScore.get(seg) ?? 0) + 1);
      i = j + K - 1;
    }
  }
  const ranked = [...segScore.entries()]
    .filter(([, n]) => n >= minDocs)
    .map(([seg, n]) => ({ seg, score: n * (seg.length - 3) }))
    .sort((a, b) => b.score - a.score || (a.seg < b.seg ? -1 : 1));
  const chosen: string[] = [];
  let used = 0;
  for (const { seg } of ranked) {
    if (used + seg.length > cap) continue;
    if (chosen.some((c) => c.includes(seg))) continue;
    chosen.push(seg);
    used += seg.length;
    if (used >= cap - K) break;
  }
  if (!chosen.length) throw new PackError('The samples have too little in common to build a dictionary.');
  // most useful last
  const out = new Uint8Array(used);
  let p = 0;
  for (const seg of chosen.reverse()) {
    for (let i = 0; i < seg.length; i++) out[p++] = seg.charCodeAt(i);
  }
  return out;
};

export interface DictBenchRow {
  algo: DictAlgo;
  level: number;
  samples: number;
  original: number;
  without: number;
  with: number;
  /** % smaller with the dictionary than without. */
  improvement: number;
  roundTrip: boolean;
  msWithout: number;
  msWith: number;
  error?: string;
}

/** Packs every sample separately with and without the dictionary (that is where dictionaries help). */
export const benchDictionary = async (samples: Uint8Array[], dict: Uint8Array, algos: DictAlgo[] = DICT_ALGOS, levels: Partial<Record<DictAlgo, number>> = {}): Promise<DictBenchRow[]> => {
  const rows: DictBenchRow[] = [];
  const original = samples.reduce((n, s) => n + s.length, 0);
  for (const algo of algos) {
    const level = levels[algo] ?? (algo === 'zstd' ? 3 : 6);
    const row: DictBenchRow = { algo, level, samples: samples.length, original, without: 0, with: 0, improvement: 0, roundTrip: true, msWithout: 0, msWith: 0 };
    try {
      for (const s of samples) {
        let t = performance.now();
        const a = await compress(algo, s, { level });
        row.msWithout += performance.now() - t;
        t = performance.now();
        const b = await compress(algo, s, { level, dictionary: dict });
        row.msWith += performance.now() - t;
        row.without += a.length;
        row.with += b.length;
        const back = await decompress(algo, b, { dictionary: dict });
        if (back.length !== s.length || back.some((x, i) => x !== s[i])) row.roundTrip = false;
      }
      row.improvement = row.without ? (1 - row.with / row.without) * 100 : 0;
    } catch (e) {
      row.error = (e as Error).message;
    }
    rows.push(row);
  }
  return rows;
};
