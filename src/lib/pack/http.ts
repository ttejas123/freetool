/*
 * HTTP compression simulator. Compression and decompression times are measured here on this
 * device; transfer times are estimates from the bandwidth and round-trip time you enter (they are
 * labelled as estimates everywhere). Headers are what a server would send for each encoding.
 *
 * HTTP "deflate" is the zlib format (RFC 9110 §8.4.1.2), not raw Deflate, so it is packed as zlib.
 */
import { compress, decompress, loadAlgorithm, type AlgoId } from './codecs';

export type HttpEncoding = 'identity' | 'gzip' | 'br' | 'deflate' | 'zstd';

export const HTTP_ENCODINGS: { id: HttpEncoding; name: string; algo?: AlgoId; support: string }[] = [
  { id: 'identity', name: 'identity (none)', support: 'Always accepted.' },
  { id: 'gzip', name: 'gzip', algo: 'gzip', support: 'Every browser and HTTP client.' },
  { id: 'br', name: 'br (Brotli)', algo: 'brotli', support: 'All current browsers, over HTTPS only. Many non-browser clients do not send it.' },
  { id: 'deflate', name: 'deflate (zlib)', algo: 'zlib', support: 'Widely accepted, but rarely used: some old clients wrongly expected raw Deflate.' },
  { id: 'zstd', name: 'zstd', algo: 'zstd', support: 'Newer: Chromium-based browsers and Firefox accept it; check your audience and CDN before relying on it.' },
];

export type ContentKind = 'json' | 'html' | 'css' | 'js' | 'svg' | 'text' | 'other';
export const CONTENT_TYPES: Record<ContentKind, string> = {
  json: 'application/json',
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  svg: 'image/svg+xml',
  text: 'text/plain; charset=utf-8',
  other: 'application/octet-stream',
};

export type HttpProfile = 'dynamic' | 'static';
/** Typical server levels: dynamic responses are packed per request, static files once at build time. */
export const PROFILE_LEVELS: Record<HttpProfile, Partial<Record<AlgoId, number>>> = {
  dynamic: { gzip: 6, brotli: 5, zlib: 6, zstd: 3 },
  static: { gzip: 9, brotli: 11, zlib: 9, zstd: 19 },
};

export interface HttpSettings {
  encodings: HttpEncoding[];
  profile: HttpProfile;
  /** Megabits per second. */
  bandwidthMbit: number;
  rttMs: number;
  /** Responses smaller than this are sent uncompressed (as servers usually do). */
  thresholdBytes: number;
  kind: ContentKind;
}

export interface HttpRow {
  encoding: HttpEncoding;
  level?: number;
  bytes: number;
  /** Measured on this device. */
  compressMs: number;
  decompressMs: number;
  /** Estimate: rtt + bytes / bandwidth. */
  transferMs: number;
  totalMs: number;
  belowThreshold: boolean;
  headers: [string, string][];
  error?: string;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

export const estimateTransfer = (bytes: number, mbit: number, rtt: number) => rtt + (bytes * 8) / (Math.max(0.001, mbit) * 1000);

export const simulateHttp = async (body: Uint8Array, s: HttpSettings, runs = 3): Promise<HttpRow[]> => {
  const rows: HttpRow[] = [];
  const small = body.length < s.thresholdBytes;
  for (const e of s.encodings) {
    const info = HTTP_ENCODINGS.find((x) => x.id === e)!;
    const headers: [string, string][] = [['Content-Type', CONTENT_TYPES[s.kind]]];
    if (!info.algo || (small && e !== 'identity')) {
      headers.push(['Content-Length', String(body.length)]);
      if (e !== 'identity') headers.push(['Vary', 'Accept-Encoding']);
      rows.push({ encoding: e, bytes: body.length, compressMs: 0, decompressMs: 0, transferMs: estimateTransfer(body.length, s.bandwidthMbit, s.rttMs), totalMs: estimateTransfer(body.length, s.bandwidthMbit, s.rttMs), belowThreshold: small && e !== 'identity', headers });
      continue;
    }
    const level = PROFILE_LEVELS[s.profile][info.algo];
    try {
      await loadAlgorithm(info.algo);
      const ct: number[] = [];
      const dt: number[] = [];
      let packed = new Uint8Array() as Uint8Array;
      for (let i = 0; i < runs; i++) {
        const t = performance.now();
        packed = await compress(info.algo, body, { level });
        ct.push(performance.now() - t);
      }
      for (let i = 0; i < runs; i++) {
        const t = performance.now();
        await decompress(info.algo, packed);
        dt.push(performance.now() - t);
      }
      const transfer = estimateTransfer(packed.length, s.bandwidthMbit, s.rttMs);
      const cMs = s.profile === 'static' ? 0 : median(ct);
      headers.push(['Content-Encoding', e], ['Content-Length', String(packed.length)], ['Vary', 'Accept-Encoding']);
      rows.push({ encoding: e, level, bytes: packed.length, compressMs: median(ct), decompressMs: median(dt), transferMs: transfer, totalMs: cMs + transfer + median(dt), belowThreshold: false, headers });
    } catch (err) {
      rows.push({ encoding: e, level, bytes: 0, compressMs: 0, decompressMs: 0, transferMs: 0, totalMs: 0, belowThreshold: false, headers, error: (err as Error).message });
    }
  }
  return rows;
};

export const acceptEncoding = (encs: HttpEncoding[]) => encs.filter((e) => e !== 'identity').join(', ') || 'identity';

export const HTTP_NOTES = [
  'Accept-Encoding (request): the encodings the client can read, e.g. "gzip, br, zstd".',
  'Content-Encoding (response): the one the server chose. The browser unpacks it before your code sees the body.',
  'Content-Length (response): the size on the wire, after compression.',
  'Vary: Accept-Encoding tells caches to keep a separate copy per encoding.',
  'Static files are usually pre-compressed once at the highest level, so their packing time does not count per request (the totals reflect that in the static profile).',
  'Already-compressed files (JPEG, PNG, WebP, MP4, ZIP, WOFF2) gain nothing and should be sent as identity.',
  'Servers commonly skip responses under about 1 KB, where headers and latency dominate.',
];
