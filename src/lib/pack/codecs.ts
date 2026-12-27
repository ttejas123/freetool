/*
 * Compression algorithms. Each engine loads only when first used (WebAssembly for Brotli and
 * Zstandard), so the page stays light. Decompression always runs against an output limit, and the
 * engines that cannot stop mid-way check the size recorded in the header first.
 *
 * Framed formats carry a header (and usually a checksum) so they can be recognised and checked:
 * gzip, zlib, Zstandard, LZ4 frame, LZMA ("alone"), bzip2. Raw formats have no header and must be
 * named by the person: raw Deflate, Brotli, raw Snappy blocks, LZ-String.
 */
import { PackError, PackLimitError, checkOutput, packLimits, type PackLimits } from './limits';
import { bzip2Compress, bzip2Decompress } from './bzip2';

export type AlgoId = 'gzip' | 'zlib' | 'deflate' | 'brotli' | 'zstd' | 'lz4' | 'snappy' | 'lzma' | 'bzip2' | 'lzstring';
export type Strategy = 'default' | 'filtered' | 'huffman' | 'rle' | 'fixed';
/** LZ-String's own text forms (it was built to pack JavaScript strings into URLs and storage). */
export type LzFormat = 'bytes' | 'base64' | 'uri' | 'utf16';

export interface AlgoInfo {
  id: AlgoId;
  name: string;
  /** framed: has a header to recognise and check; raw: no header; string: works on text, not bytes. */
  kind: 'framed' | 'raw' | 'string';
  ext: string;
  mime: string;
  /** HTTP Content-Encoding token, for the algorithms browsers and servers speak. */
  http?: string;
  level?: { min: number; max: number; def: number; label: string };
  /** zlib window bits (9–15). */
  window?: boolean;
  strategy?: boolean;
  dictionary?: boolean;
  /** Can stream large files with the browser's own CompressionStream. */
  nativeStream?: 'gzip' | 'deflate' | 'deflate-raw';
  /** Needs the whole input in memory at once. */
  buffered: boolean;
  library: string;
  licence: string;
  note: string;
}

export const ALGORITHMS: AlgoInfo[] = [
  { id: 'gzip', name: 'Gzip', kind: 'framed', ext: 'gz', mime: 'application/gzip', http: 'gzip', level: { min: 0, max: 9, def: 6, label: 'Level' }, window: true, strategy: true, nativeStream: 'gzip', buffered: false, library: 'pako 2.1', licence: 'MIT AND Zlib', note: 'Deflate with a header, file name and CRC-32. The format of .gz files and the most common web encoding.' },
  { id: 'zlib', name: 'Zlib', kind: 'framed', ext: 'zz', mime: 'application/zlib', http: 'deflate', level: { min: 0, max: 9, def: 6, label: 'Level' }, window: true, strategy: true, dictionary: true, nativeStream: 'deflate', buffered: false, library: 'pako 2.1', licence: 'MIT AND Zlib', note: 'Deflate with a 2-byte header and Adler-32 checksum. What HTTP calls "deflate" and most libraries produce by default.' },
  { id: 'deflate', name: 'Raw Deflate', kind: 'raw', ext: 'deflate', mime: 'application/octet-stream', level: { min: 0, max: 9, def: 6, label: 'Level' }, window: true, strategy: true, dictionary: true, nativeStream: 'deflate-raw', buffered: false, library: 'pako 2.1', licence: 'MIT AND Zlib', note: 'Deflate with no header or checksum. Smallest, but the other side must know to expect it.' },
  { id: 'brotli', name: 'Brotli', kind: 'raw', ext: 'br', mime: 'application/x-brotli', http: 'br', level: { min: 0, max: 11, def: 11, label: 'Quality' }, buffered: true, library: 'brotli-wasm 3.0 (Google brotli, WebAssembly)', licence: 'Apache-2.0 (brotli: MIT)', note: 'Often 15–25% smaller than gzip on text; slow at quality 11. No header, so it cannot be detected reliably.' },
  { id: 'zstd', name: 'Zstandard', kind: 'framed', ext: 'zst', mime: 'application/zstd', http: 'zstd', level: { min: 1, max: 22, def: 3, label: 'Level' }, dictionary: true, buffered: true, library: '@bokuweb/zstd-wasm 0.0.28 (compress), fzstd 0.1 (decompress)', licence: 'MIT (zstd: BSD-3-Clause)', note: 'Fast at every level with ratios near Brotli at high levels. Supports dictionaries for small payloads.' },
  { id: 'lz4', name: 'LZ4', kind: 'framed', ext: 'lz4', mime: 'application/x-lz4', buffered: true, library: 'lz4js 0.2', licence: 'ISC', note: 'LZ4 frame format: very fast, modest ratio. This build has no high-compression mode, so there is no level.' },
  { id: 'snappy', name: 'Snappy', kind: 'raw', ext: 'snappy', mime: 'application/x-snappy', buffered: true, library: 'snappyjs 0.7', licence: 'MIT', note: 'Raw Snappy block (as in Parquet, Avro and LevelDB), not the framed .sz stream. Fast, modest ratio.' },
  { id: 'lzma', name: 'LZMA', kind: 'framed', ext: 'lzma', mime: 'application/x-lzma', level: { min: 1, max: 9, def: 6, label: 'Mode' }, buffered: true, library: 'LZMA-JS 2.3 (vendored)', licence: 'MIT', note: 'The .lzma ("LZMA alone") format: strong ratio, slow. Not .xz, which wraps LZMA2 in a different container.' },
  { id: 'bzip2', name: 'Bzip2', kind: 'framed', ext: 'bz2', mime: 'application/x-bzip2', level: { min: 1, max: 9, def: 9, label: 'Block size (×100 KB)' }, buffered: true, library: 'FreeTool (written from the format)', licence: 'MIT (project code)', note: 'Block-sorting compression: good on text, slow on both sides.' },
  { id: 'lzstring', name: 'LZ-String', kind: 'string', ext: 'lzs', mime: 'application/octet-stream', buffered: true, library: 'lz-string 1.5', licence: 'MIT', note: 'Packs JavaScript text (UTF-16) for URLs and localStorage. Text only; binary input is refused.' },
];

export const algoInfo = (id: AlgoId) => ALGORITHMS.find((a) => a.id === id)!;
export const isAlgo = (s: string): s is AlgoId => ALGORITHMS.some((a) => a.id === s);

export interface CompressOptions {
  level?: number;
  /** zlib window bits 9–15. */
  window?: number;
  memLevel?: number;
  strategy?: Strategy;
  /** Preset dictionary (zlib, raw Deflate, Zstandard). */
  dictionary?: Uint8Array;
  /** LZ-String output form. */
  lzFormat?: LzFormat;
}

export interface DecompressOptions {
  dictionary?: Uint8Array;
  window?: number;
  lzFormat?: LzFormat;
  limits?: PackLimits;
}

/* ---------------- engines (lazy) ---------------- */

type Pako = typeof import('pako');
type Brotli = { compress: (b: Uint8Array, o?: { quality?: number }) => Uint8Array; decompress: (b: Uint8Array) => Uint8Array; DecompressStream: new () => { decompress: (input: Uint8Array, outSize: number) => { buf: Uint8Array; code: number; input_offset: number }; free?: () => void } };
type Zstd = typeof import('@bokuweb/zstd-wasm');
type Lz4 = { compress: (b: Uint8Array) => Uint8Array; decompress: (b: Uint8Array, max?: number) => Uint8Array; decompressBound: (b: Uint8Array) => number };
type Snappy = { compress: (b: Uint8Array) => Uint8Array; uncompress: (b: Uint8Array, max?: number) => Uint8Array };
type Lzma = { compress: (d: Uint8Array | number[], mode: number) => number[]; decompress: (d: Uint8Array | number[]) => number[]; set_max_out: (n: number) => void };
type LzString = typeof import('lz-string');

const def = <T>(m: unknown): T => ((m as { default?: T }).default ?? m) as T;

const loaders = {
  pako: async () => def<Pako>(await import('pako')),
  brotli: async () => (await def<Promise<Brotli>>(await import('brotli-wasm'))) as Brotli,
  zstd: async () => {
    const m = (await import('@bokuweb/zstd-wasm')) as Zstd;
    await m.init();
    return m;
  },
  fzstd: async () => import('fzstd'),
  lz4: async () => def<Lz4>(await import('lz4js')),
  snappy: async () => def<Snappy>(await import('snappyjs')),
  lzma: async () => def<Lzma>(await import('./vendor/lzma')),
  lzstring: async () => def<LzString>(await import('lz-string')),
};
type Loaders = typeof loaders;
const cache = new Map<keyof Loaders, Promise<unknown>>();

/** Replaces an engine loader (tests use Node builds of the WebAssembly engines). */
export const overrideEngine = <K extends keyof Loaders>(k: K, fn: Loaders[K]) => {
  (loaders as Record<string, unknown>)[k] = fn;
  cache.delete(k);
};

const engine = <K extends keyof Loaders>(k: K): Promise<Awaited<ReturnType<Loaders[K]>>> => {
  let p = cache.get(k);
  if (!p) {
    p = loaders[k]().catch((e) => {
      cache.delete(k);
      throw new PackError(`The ${k} engine could not be loaded (${(e as Error).message}).`);
    });
    cache.set(k, p);
  }
  return p as Promise<Awaited<ReturnType<Loaders[K]>>>;
};

const ENGINES: Record<AlgoId, (keyof Loaders)[]> = {
  gzip: ['pako'],
  zlib: ['pako'],
  deflate: ['pako'],
  brotli: ['brotli'],
  zstd: ['zstd', 'fzstd'],
  lz4: ['lz4'],
  snappy: ['snappy'],
  lzma: ['lzma'],
  bzip2: [],
  lzstring: ['lzstring'],
};

/** Loads an algorithm's engines; returns milliseconds spent (0 when already loaded). */
export const loadAlgorithm = async (id: AlgoId): Promise<number> => {
  const fresh = ENGINES[id].filter((k) => !cache.has(k));
  const t = performance.now();
  await Promise.all(ENGINES[id].map((k) => engine(k)));
  return fresh.length ? performance.now() - t : 0;
};

/* ---------------- helpers ---------------- */

const STRATEGY: Record<Strategy, number> = { default: 0, filtered: 1, huffman: 2, rle: 3, fixed: 4 };
const clamp = (v: number | undefined, lo: number, hi: number, d: number) => (v === undefined || Number.isNaN(v) ? d : Math.min(hi, Math.max(lo, Math.round(v))));

const concat = (parts: Uint8Array[], total: number) => {
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

const utf8 = new TextEncoder();
const strictUtf8 = () => new TextDecoder('utf-8', { fatal: true });

/** LZ-String text form → bytes (ASCII text of the packed string, or UTF-16 code units for 'utf16'). */
const lzOut = (s: string, f: LzFormat): Uint8Array => (f === 'utf16' ? new Uint8Array(new Uint16Array(Array.from(s, (c) => c.charCodeAt(0))).buffer) : utf8.encode(s));

/* ---------------- compress ---------------- */

export const compress = async (id: AlgoId, data: Uint8Array, o: CompressOptions = {}): Promise<Uint8Array> => {
  const info = algoInfo(id);
  const level = info.level ? clamp(o.level, info.level.min, info.level.max, info.level.def) : undefined;
  switch (id) {
    case 'gzip':
    case 'zlib':
    case 'deflate': {
      const p = await engine('pako');
      const windowBits = clamp(o.window, 9, 15, 15);
      const opts = {
        level: level as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9,
        windowBits,
        memLevel: clamp(o.memLevel, 1, 9, 8) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9,
        strategy: STRATEGY[o.strategy ?? 'default'] as 0 | 1 | 2 | 3 | 4,
        ...(o.dictionary && id !== 'gzip' ? { dictionary: o.dictionary } : {}),
      };
      if (id === 'gzip') return p.gzip(data, opts);
      if (id === 'deflate') return p.deflateRaw(data, opts);
      return p.deflate(data, opts);
    }
    case 'brotli':
      return (await engine('brotli')).compress(data, { quality: level });
    case 'zstd': {
      const z = await engine('zstd');
      if (o.dictionary?.length) {
        const ctx = z.createCCtx();
        try {
          return z.compressUsingDict(ctx, data, o.dictionary, level);
        } finally {
          z.freeCCtx(ctx);
        }
      }
      return z.compress(data, level);
    }
    case 'lz4':
      return (await engine('lz4')).compress(data);
    case 'snappy':
      return (await engine('snappy')).compress(data);
    case 'lzma':
      return Uint8Array.from((await engine('lzma')).compress(data, level ?? 6), (x) => x & 0xff);
    case 'bzip2':
      return bzip2Compress(data, level);
    case 'lzstring': {
      const lz = await engine('lzstring');
      let text: string;
      try {
        text = strictUtf8().decode(data);
      } catch {
        throw new PackError('LZ-String packs text, and this input is not valid UTF-8 text. Pick another algorithm for binary data.');
      }
      const f = o.lzFormat ?? 'bytes';
      if (f === 'bytes') return lz.compressToUint8Array(text);
      if (f === 'base64') return lzOut(lz.compressToBase64(text), f);
      if (f === 'uri') return lzOut(lz.compressToEncodedURIComponent(text), f);
      return lzOut(lz.compressToUTF16(text), f);
    }
  }
};

/* ---------------- decompress ---------------- */

/** Adler-32 (zlib's checksum and dictionary id). */
export const adler32 = (b: Uint8Array): number => {
  let a = 1;
  let s = 0;
  for (let i = 0; i < b.length; ) {
    const end = Math.min(b.length, i + 3800);
    for (; i < end; i++) {
      a += b[i];
      s += a;
    }
    a %= 65521;
    s %= 65521;
  }
  return ((s << 16) | a) >>> 0;
};

/** The preset-dictionary id a zlib stream asks for, if any. */
export const zlibDictId = (b: Uint8Array): number | undefined => (b.length >= 6 && (b[0] & 0x0f) === 8 && ((b[0] << 8) | b[1]) % 31 === 0 && b[1] & 0x20 ? ((b[2] << 24) | (b[3] << 16) | (b[4] << 8) | b[5]) >>> 0 : undefined);

const inflateLimited = (p: Pako, data: Uint8Array, kind: 'gzip' | 'zlib' | 'deflate', l: PackLimits, o: DecompressOptions): Uint8Array => {
  if (kind === 'zlib') {
    const want = zlibDictId(data);
    if (want !== undefined && !o.dictionary) throw new PackError(`This data was packed with a preset dictionary (id ${want.toString(16).padStart(8, '0')}). Add the same dictionary to unpack it.`);
    if (want !== undefined && o.dictionary && adler32(o.dictionary) !== want) throw new PackError(`The dictionary does not match: the data needs id ${want.toString(16).padStart(8, '0')}, this dictionary is ${adler32(o.dictionary).toString(16).padStart(8, '0')}.`);
  }
  const parts: Uint8Array[] = [];
  let total = 0;
  const inf = new p.Inflate({ ...(kind === 'deflate' ? { raw: true } : {}), ...(kind === 'gzip' ? {} : { windowBits: kind === 'deflate' ? -clamp(o.window, 9, 15, 15) : clamp(o.window, 8, 15, 15) }), ...(o.dictionary ? { dictionary: o.dictionary } : {}) } as never);
  inf.onData = (chunk: Uint8Array) => {
    total += chunk.length;
    checkOutput(total, data.length, l);
    parts.push(chunk);
  };
  inf.push(data, true);
  if (inf.err) {
    const msg = String(inf.msg || '');
    if (/dictionary/i.test(msg)) throw new PackError(o.dictionary ? 'The dictionary does not match the one this data was packed with.' : 'This data was packed with a preset dictionary. Add the same dictionary to unpack it.');
    throw new PackError(`This is not valid ${kind === 'gzip' ? 'gzip' : kind === 'zlib' ? 'zlib' : 'raw Deflate'} data${msg ? ` (${msg})` : ''}.`);
  }
  if (!(inf as unknown as { ended: boolean }).ended && kind !== 'deflate') throw new PackError('The data ends too early: it looks cut off.');
  return concat(parts, total);
};

/** Content size from a Zstandard frame header, when the frame records it. */
export const zstdContentSize = (b: Uint8Array): number | undefined => {
  if (b.length < 6 || b[0] !== 0x28 || b[1] !== 0xb5 || b[2] !== 0x2f || b[3] !== 0xfd) return undefined;
  const fhd = b[4];
  const fcsFlag = fhd >> 6;
  const single = (fhd >> 5) & 1;
  const dictFlag = fhd & 3;
  let p = 5 + (single ? 0 : 1) + [0, 1, 2, 4][dictFlag];
  const size = fcsFlag === 0 ? (single ? 1 : 0) : [1, 2, 4, 8][fcsFlag];
  if (!size || p + size > b.length) return undefined;
  let v = 0;
  for (let i = size - 1; i >= 0; i--) v = v * 256 + b[p + i];
  if (size === 2) v += 256;
  p += size;
  return v;
};

/** Uncompressed size from an .lzma header (undefined when it says "unknown"). */
export const lzmaContentSize = (b: Uint8Array): number | undefined => {
  if (b.length < 13) return undefined;
  let unknown = true;
  for (let i = 5; i < 13; i++) if (b[i] !== 0xff) unknown = false;
  if (unknown) return undefined;
  let v = 0;
  for (let i = 12; i >= 5; i--) v = v * 256 + b[i];
  return v;
};

export const decompress = async (id: AlgoId, data: Uint8Array, o: DecompressOptions = {}): Promise<Uint8Array> => {
  const l = o.limits ?? packLimits();
  if (!data.length) throw new PackError('There is nothing to unpack.');
  switch (id) {
    case 'gzip':
    case 'zlib':
    case 'deflate':
      return inflateLimited(await engine('pako'), data, id, l, o);
    case 'brotli': {
      const b = await engine('brotli');
      const ds = new b.DecompressStream();
      const parts: Uint8Array[] = [];
      let total = 0;
      let input = data;
      try {
        for (let guard = 0; guard < 1_000_000; guard++) {
          const r = ds.decompress(input, 1 << 20);
          if (r.buf.length) {
            total += r.buf.length;
            checkOutput(total, data.length, l);
            parts.push(r.buf.slice());
          }
          input = input.subarray(r.input_offset);
          // 1 = done, 2 = needs more input, 3 = needs more output
          if (r.code === 1) break;
          if (r.code === 2 && !input.length) throw new PackError('The Brotli data ends too early: it looks cut off.');
        }
      } catch (e) {
        if (e instanceof PackError) throw e;
        throw new PackError('This is not valid Brotli data (or it was packed differently).');
      } finally {
        ds.free?.();
      }
      return concat(parts, total);
    }
    case 'zstd': {
      if (o.dictionary?.length) {
        const size = zstdContentSize(data);
        if (size === undefined) throw new PackError('This Zstandard frame does not record its size, which is needed to unpack it with a dictionary here.');
        checkOutput(size, data.length, l);
        const z = await engine('zstd');
        const ctx = z.createDCtx();
        try {
          return z.decompressUsingDict(ctx, data, o.dictionary);
        } catch {
          throw new PackError('Could not unpack with this dictionary. It must be the same dictionary the data was packed with.');
        } finally {
          z.freeDCtx(ctx);
        }
      }
      const fz = await engine('fzstd');
      const parts: Uint8Array[] = [];
      let total = 0;
      try {
        const d = new fz.Decompress((chunk: Uint8Array) => {
          total += chunk.length;
          checkOutput(total, data.length, l);
          parts.push(chunk);
        });
        for (let i = 0; i < data.length; i += 1 << 20) d.push(data.subarray(i, i + (1 << 20)), i + (1 << 20) >= data.length);
      } catch (e) {
        if (e instanceof PackLimitError) throw e;
        const m = (e as Error).message || '';
        if (/dictionary/i.test(m)) throw new PackError('This Zstandard data was packed with a dictionary. Add the same dictionary to unpack it.');
        throw new PackError(`This is not valid Zstandard data${m ? ` (${m})` : ''}.`);
      }
      return concat(parts, total);
    }
    case 'lz4': {
      const z = await engine('lz4');
      if (data.length < 7 || data[0] !== 0x04 || data[1] !== 0x22 || data[2] !== 0x4d || data[3] !== 0x18) throw new PackError('This is not an LZ4 frame (it should start with 04 22 4D 18). Raw LZ4 blocks are not supported.');
      let bound: number;
      try {
        bound = z.decompressBound(data);
      } catch {
        throw new PackError('This LZ4 frame header is damaged.');
      }
      // the bound is blocks × block size (an over-estimate), so it is checked against the size cap only
      if (bound > l.maxOutput) checkOutput(bound, 0, l);
      let out: Uint8Array;
      try {
        out = z.decompress(data, bound);
      } catch {
        throw new PackError('This LZ4 data is damaged or cut off.');
      }
      checkOutput(out.length, data.length, l);
      return out;
    }
    case 'snappy': {
      const s = await engine('snappy');
      // the block starts with its uncompressed length as a varint
      let len = 0;
      for (let i = 0, shift = 0; i < 5 && i < data.length; i++, shift += 7) {
        len += (data[i] & 0x7f) * 2 ** shift;
        if (!(data[i] & 0x80)) break;
      }
      checkOutput(len, data.length, l);
      try {
        return s.uncompress(data, l.maxOutput);
      } catch {
        throw new PackError('This is not a valid raw Snappy block.');
      }
    }
    case 'lzma': {
      const z = await engine('lzma');
      const size = lzmaContentSize(data);
      if (size !== undefined) checkOutput(size, data.length, l);
      if (data.length < 13 || data[0] > 224) throw new PackError('This is not .lzma data (the header is invalid).');
      z.set_max_out(Math.min(l.maxOutput, data.length * l.maxRatio + 1024 * 1024));
      try {
        return Uint8Array.from(z.decompress(data), (x) => x & 0xff);
      } catch (e) {
        if ((e as Error).message === 'LZMA_LIMIT') throw new PackLimitError('The unpacked data would pass the limit on this device, so it was stopped.');
        throw new PackError('This .lzma data is damaged or cut off.');
      } finally {
        z.set_max_out(0);
      }
    }
    case 'bzip2':
      return bzip2Decompress(data, Math.min(l.maxOutput, Math.max(1024 * 1024, data.length * l.maxRatio)));
    case 'lzstring': {
      const lz = await engine('lzstring');
      const f = o.lzFormat ?? 'bytes';
      let s: string | null;
      if (f === 'bytes') s = lz.decompressFromUint8Array(data);
      else if (f === 'utf16') s = lz.decompressFromUTF16(String.fromCharCode(...new Uint16Array(data.buffer.slice(data.byteOffset, data.byteOffset + (data.length & ~1)))));
      else {
        const text = new TextDecoder().decode(data).trim();
        s = f === 'base64' ? lz.decompressFromBase64(text) : lz.decompressFromEncodedURIComponent(text);
      }
      if (s === null || (s === '' && data.length > 2)) throw new PackError('This is not LZ-String data in the chosen form.');
      const out = utf8.encode(s);
      checkOutput(out.length, data.length, l);
      return out;
    }
  }
};

/* ---------------- streaming (native) ---------------- */

/** True when the browser can stream this algorithm with CompressionStream. */
export const canStream = (id: AlgoId) => !!algoInfo(id).nativeStream && typeof CompressionStream !== 'undefined';

/**
 * Streams a large input through the browser's own (de)compressor, chunk by chunk, so the input is
 * never held in memory as a whole. Native streams use the browser's default level.
 */
export const streamTransform = async (
  id: AlgoId,
  input: ReadableStream<Uint8Array>,
  dir: 'compress' | 'decompress',
  o: { total?: number; onProgress?: (done: number, out: number) => void; signal?: AbortSignal; limits?: PackLimits } = {},
): Promise<Blob> => {
  const fmt = algoInfo(id).nativeStream;
  if (!fmt) throw new PackError(`${algoInfo(id).name} cannot be streamed by the browser; it is processed as a whole.`);
  const l = o.limits ?? packLimits();
  let inBytes = 0;
  let outBytes = 0;
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctl) {
      inBytes += chunk.length;
      ctl.enqueue(chunk);
    },
  });
  const tx = dir === 'compress' ? new CompressionStream(fmt) : new DecompressionStream(fmt);
  const parts: BlobPart[] = [];
  const reader = input
    .pipeThrough(counter, { signal: o.signal })
    .pipeThrough(tx as unknown as TransformStream<Uint8Array, Uint8Array>, { signal: o.signal })
    .getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      outBytes += value.length;
      if (dir === 'decompress') checkOutput(outBytes, Math.max(inBytes, 1), l);
      parts.push(value as BlobPart);
      o.onProgress?.(inBytes, outBytes);
    }
  } catch (e) {
    if (e instanceof PackError) throw e;
    if (o.signal?.aborted) throw new PackError('Stopped.');
    throw new PackError(dir === 'decompress' ? `This is not valid ${algoInfo(id).name} data, or it is cut off.` : (e as Error).message);
  }
  return new Blob(parts);
};
