/*
 * Binary comparison: byte by byte over the common length, in chunks (so large files report progress
 * and can be stopped), with the differing ranges, counts, sizes and SHA-256 of both files. The hex
 * viewer reads rows straight from the bytes, so nothing is rendered for the whole file.
 */
import { sha256 } from './folder';

export interface ByteRange {
  /** Offset of the first differing byte. */
  start: number;
  /** Offset after the last differing byte of this run. */
  end: number;
}

export interface BinaryDiff {
  sizeA: number;
  sizeB: number;
  /** Differing bytes within the common length. */
  changed: number;
  /** Bytes present on one side only (size difference). */
  extra: number;
  ranges: ByteRange[];
  /** More ranges existed than were kept. */
  truncated: boolean;
  firstDiff: number | null;
  hashA: string;
  hashB: string;
  identical: boolean;
}

const CHUNK = 1 << 20;

export const compareBinary = async (a: Uint8Array, b: Uint8Array, o: { maxRanges?: number; progress?: (done: number, total: number) => void; signal?: AbortSignal; gap?: number } = {}): Promise<BinaryDiff> => {
  const n = Math.min(a.length, b.length);
  const max = o.maxRanges ?? 100_000;
  // runs closer than `gap` bytes are joined into one range
  const gap = o.gap ?? 0;
  const ranges: ByteRange[] = [];
  let changed = 0;
  let truncated = false;
  let cur: ByteRange | null = null;
  for (let off = 0; off < n; off += CHUNK) {
    if (o.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    const end = Math.min(n, off + CHUNK);
    for (let i = off; i < end; i++) {
      if (a[i] === b[i]) continue;
      changed++;
      if (cur && i <= cur.end + gap) cur.end = i + 1;
      else {
        if (cur) {
          if (ranges.length < max) ranges.push(cur);
          else truncated = true;
        }
        cur = { start: i, end: i + 1 };
      }
    }
    o.progress?.(end, n);
    // let the event loop breathe between chunks
    if (end < n) await new Promise((r) => setTimeout(r, 0));
  }
  if (cur) {
    if (ranges.length < max) ranges.push(cur);
    else truncated = true;
  }
  const extra = Math.abs(a.length - b.length);
  if (extra && ranges.length < max) ranges.push({ start: n, end: Math.max(a.length, b.length) });
  const [hashA, hashB] = await Promise.all([sha256(a), sha256(b)]);
  return { sizeA: a.length, sizeB: b.length, changed, extra, ranges, truncated, firstDiff: ranges[0]?.start ?? null, hashA, hashB, identical: hashA === hashB && a.length === b.length };
};

/** Index of the range containing or following an offset (for next / previous). */
export const rangeAt = (ranges: ByteRange[], offset: number): number => {
  let lo = 0;
  let hi = ranges.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ranges[mid].end <= offset) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

/** True when the byte at `offset` is inside a differing range. */
export const isChanged = (ranges: ByteRange[], offset: number) => {
  const i = rangeAt(ranges, offset);
  return i < ranges.length && ranges[i].start <= offset && offset < ranges[i].end;
};

export const hex2 = (x: number) => x.toString(16).padStart(2, '0');
export const offsetText = (n: number, width = 8) => n.toString(16).padStart(width, '0');
/** Printable ASCII, or a dot. */
export const asciiOf = (x: number) => (x >= 0x20 && x < 0x7f ? String.fromCharCode(x) : '·');

/** Reads "0x1F40", "1f40h", "8000" (decimal) as an offset. */
export const parseOffset = (s: string): number | null => {
  const t = s.trim().toLowerCase();
  if (/^0x[0-9a-f]+$/.test(t)) return parseInt(t.slice(2), 16);
  if (/^[0-9a-f]+h$/.test(t)) return parseInt(t.slice(0, -1), 16);
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  if (/^[0-9a-f]+$/.test(t)) return parseInt(t, 16);
  return null;
};

/** Text report: sizes, hashes and every differing range with the bytes on each side (first 16 of each). */
export const offsetReport = (d: BinaryDiff, a: Uint8Array, b: Uint8Array, names: [string, string]) => {
  const lines = [
    `Binary comparison`,
    `${names[0]}: ${d.sizeA.toLocaleString('en')} bytes, SHA-256 ${d.hashA}`,
    `${names[1]}: ${d.sizeB.toLocaleString('en')} bytes, SHA-256 ${d.hashB}`,
    d.identical ? 'The files are identical.' : `${d.changed.toLocaleString('en')} bytes differ in the common length; ${d.extra.toLocaleString('en')} bytes on one side only. ${d.ranges.length.toLocaleString('en')} ranges${d.truncated ? ' (list cut short)' : ''}.`,
    '',
    'start      end        length  left                             right',
  ];
  const bytes = (x: Uint8Array, r: ByteRange) => Array.from(x.subarray(r.start, Math.min(r.end, r.start + 16)), hex2).join(' ') || '(none)';
  for (const r of d.ranges) lines.push(`0x${offsetText(r.start)} 0x${offsetText(r.end)} ${String(r.end - r.start).padStart(7)}  ${bytes(a, r).padEnd(32)} ${bytes(b, r)}`);
  return lines.join('\n') + '\n';
};
