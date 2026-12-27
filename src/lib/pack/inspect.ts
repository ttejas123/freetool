/*
 * Binary inspection: byte histogram, Shannon entropy, hex search and header fields of the formats
 * this tool knows. High entropy (near 8 bits per byte) is typical of compressed or encrypted data,
 * but it does not prove either: random-looking media, keys and already-packed files look the same.
 */
import { zstdContentSize, lzmaContentSize, zlibDictId } from './codecs';
import { crc32 } from './hash';

export interface ByteStats {
  histogram: number[];
  /** Bits per byte, 0–8. */
  entropy: number;
  distinct: number;
  printable: number;
  zeros: number;
}

export const byteStats = (b: Uint8Array): ByteStats => {
  const h = new Array<number>(256).fill(0);
  for (let i = 0; i < b.length; i++) h[b[i]]++;
  let e = 0;
  for (const c of h) {
    if (!c) continue;
    const p = c / b.length;
    e -= p * Math.log2(p);
  }
  let printable = 0;
  for (let i = 32; i < 127; i++) printable += h[i];
  printable += h[9] + h[10] + h[13];
  return { histogram: h, entropy: b.length ? e : 0, distinct: h.filter(Boolean).length, printable: b.length ? printable / b.length : 0, zeros: h[0] };
};

export const entropyNote = (e: number): string =>
  e > 7.8 ? 'Very high: typical of compressed, encrypted or random data (entropy alone cannot tell which).' : e > 6.5 ? 'High: dense binary data, or text that is already partly packed.' : e > 4 ? 'Medium: typical of text and structured data. It should compress well.' : 'Low: very repetitive data. It should compress extremely well.';

/** Offsets where `needle` occurs (at most `max`). Accepts hex like "1f 8b" or text in quotes. */
export const parseNeedle = (q: string): Uint8Array | null => {
  const t = q.trim();
  const quoted = t.match(/^"(.*)"$/s) ?? t.match(/^'(.*)'$/s);
  if (quoted) return new TextEncoder().encode(quoted[1]);
  const h = t.replace(/0x|\\x/gi, '').replace(/[\s:,]/g, '');
  if (h && /^[0-9a-f]+$/i.test(h) && h.length % 2 === 0) return Uint8Array.from(h.match(/../g)!, (x) => parseInt(x, 16));
  return null;
};

export const findBytes = (hay: Uint8Array, needle: Uint8Array, max = 1000): number[] => {
  const out: number[] = [];
  if (!needle.length || needle.length > hay.length) return out;
  const first = needle[0];
  outer: for (let i = hay.indexOf(first); i >= 0 && i <= hay.length - needle.length; i = hay.indexOf(first, i + 1)) {
    for (let k = 1; k < needle.length; k++) if (hay[i + k] !== needle[k]) continue outer;
    out.push(i);
    if (out.length >= max) break;
  }
  return out;
};

export interface HeaderField {
  name: string;
  value: string;
  /** Byte range in the file. */
  at?: [number, number];
}

const u32le = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u16le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const cstr = (b: Uint8Array, o: number) => {
  let e = o;
  while (e < b.length && b[e] !== 0) e++;
  return [new TextDecoder('latin1').decode(b.subarray(o, e)), e + 1] as const;
};
const OS: Record<number, string> = { 0: 'FAT (Windows)', 3: 'Unix', 7: 'Macintosh', 11: 'NTFS', 255: 'unknown' };

/** Header fields for a recognised format; empty when there is nothing to show. */
export const headerFields = (b: Uint8Array): { format: string; fields: HeaderField[] } | null => {
  if (b.length >= 18 && b[0] === 0x1f && b[1] === 0x8b) {
    const flg = b[3];
    const f: HeaderField[] = [
      { name: 'Method', value: b[2] === 8 ? 'Deflate (8)' : String(b[2]), at: [2, 3] },
      { name: 'Flags', value: ['text', 'header CRC', 'extra field', 'file name', 'comment'].filter((_, i) => flg & (1 << i)).join(', ') || 'none', at: [3, 4] },
    ];
    const mtime = u32le(b, 4);
    f.push({ name: 'Modified', value: mtime ? new Date(mtime * 1000).toISOString() : 'not recorded', at: [4, 8] });
    f.push({ name: 'Extra flags', value: b[8] === 2 ? 'maximum compression' : b[8] === 4 ? 'fastest' : String(b[8]), at: [8, 9] });
    f.push({ name: 'Made on', value: OS[b[9]] ?? `code ${b[9]}`, at: [9, 10] });
    let p = 10;
    if (flg & 4) p += 2 + u16le(b, p);
    if (flg & 8) {
      const [name, next] = cstr(b, p);
      f.push({ name: 'Original name', value: name, at: [p, next] });
      p = next;
    }
    if (flg & 16) {
      const [c, next] = cstr(b, p);
      f.push({ name: 'Comment', value: c, at: [p, next] });
      p = next;
    }
    f.push({ name: 'Stored CRC-32', value: u32le(b, b.length - 8).toString(16).padStart(8, '0'), at: [b.length - 8, b.length - 4] });
    f.push({ name: 'Original size (mod 4 GB)', value: `${u32le(b, b.length - 4).toLocaleString('en-US')} bytes (last member)`, at: [b.length - 4, b.length] });
    return { format: 'gzip', fields: f };
  }
  if (b.length >= 6 && b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd) {
    const fhd = b[4];
    const single = (fhd >> 5) & 1;
    const dictFlag = fhd & 3;
    const f: HeaderField[] = [{ name: 'Frame header', value: `0x${fhd.toString(16)}`, at: [4, 5] }];
    let p = 5;
    if (!single) {
      const wd = b[5];
      const exp = (wd >> 3) + 10;
      const win = 2 ** exp + (2 ** exp / 8) * (wd & 7);
      f.push({ name: 'Window', value: `${(win / 1024).toLocaleString('en-US')} KB`, at: [5, 6] });
      p++;
    }
    if (dictFlag) {
      const n = [0, 1, 2, 4][dictFlag];
      let id = 0;
      for (let i = n - 1; i >= 0; i--) id = id * 256 + b[p + i];
      f.push({ name: 'Dictionary id', value: String(id), at: [p, p + n] });
    } else f.push({ name: 'Dictionary id', value: 'none (or a raw-content dictionary)' });
    const cs = zstdContentSize(b);
    f.push({ name: 'Content size', value: cs !== undefined ? `${cs.toLocaleString('en-US')} bytes` : 'not recorded' });
    f.push({ name: 'Content checksum', value: fhd & 4 ? 'yes (XXH64)' : 'no' });
    return { format: 'Zstandard', fields: f };
  }
  if (b.length >= 7 && b[0] === 0x04 && b[1] === 0x22 && b[2] === 0x4d && b[3] === 0x18) {
    const flg = b[4];
    const bd = b[5];
    const f: HeaderField[] = [
      { name: 'Version', value: String(flg >> 6), at: [4, 5] },
      { name: 'Blocks', value: flg & 0x20 ? 'independent' : 'linked', at: [4, 5] },
      { name: 'Block checksums', value: flg & 0x10 ? 'yes' : 'no', at: [4, 5] },
      { name: 'Content checksum', value: flg & 4 ? 'yes' : 'no', at: [4, 5] },
      { name: 'Max block size', value: ['', '', '', '', '64 KB', '256 KB', '1 MB', '4 MB'][(bd >> 4) & 7] || 'invalid', at: [5, 6] },
    ];
    if (flg & 8) {
      let v = 0;
      for (let i = 13; i >= 6; i--) v = v * 256 + b[i];
      f.push({ name: 'Content size', value: `${v.toLocaleString('en-US')} bytes`, at: [6, 14] });
    }
    return { format: 'LZ4 frame', fields: f };
  }
  if (b.length >= 10 && b[0] === 0x42 && b[1] === 0x5a && b[2] === 0x68) {
    return { format: 'bzip2', fields: [{ name: 'Block size', value: `${(b[3] - 0x30) * 100} KB`, at: [3, 4] }, { name: 'Original size', value: 'not recorded by bzip2' }] };
  }
  if (b.length >= 2 && (b[0] & 0x0f) === 8 && ((b[0] << 8) | b[1]) % 31 === 0) {
    const dict = zlibDictId(b);
    return {
      format: 'zlib',
      fields: [
        { name: 'Method', value: 'Deflate', at: [0, 1] },
        { name: 'Window', value: `${2 ** ((b[0] >> 4) + 8) / 1024} KB`, at: [0, 1] },
        { name: 'Level hint', value: ['fastest', 'fast', 'default', 'maximum'][b[1] >> 6], at: [1, 2] },
        { name: 'Preset dictionary', value: dict !== undefined ? `yes, id ${dict.toString(16).padStart(8, '0')} (Adler-32 of the dictionary)` : 'no', at: dict !== undefined ? [2, 6] : [1, 2] },
        { name: 'Stored Adler-32', value: b.length >= 6 ? (((b[b.length - 4] << 24) | (b[b.length - 3] << 16) | (b[b.length - 2] << 8) | b[b.length - 1]) >>> 0).toString(16).padStart(8, '0') : '?', at: [b.length - 4, b.length] },
        { name: 'Original size', value: 'not recorded by zlib' },
      ],
    };
  }
  if (b.length >= 13 && b[0] < 225 && b[0] === 0x5d) {
    const props = b[0];
    const size = lzmaContentSize(b);
    return {
      format: 'LZMA',
      fields: [
        { name: 'lc / lp / pb', value: `${props % 9} / ${Math.floor(props / 9) % 5} / ${Math.floor(props / 45)}`, at: [0, 1] },
        { name: 'Dictionary', value: `${(u32le(b, 1) / 1024 / 1024).toFixed(2)} MB`, at: [1, 5] },
        { name: 'Original size', value: size !== undefined ? `${size.toLocaleString('en-US')} bytes` : 'unknown (end marker)', at: [5, 13] },
      ],
    };
  }
  if (b.length >= 30 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4) {
    // count central directory entries from the end record
    let count = '?';
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) {
      if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 5 && b[i + 3] === 6) {
        count = String(u16le(b, i + 10));
        break;
      }
    }
    const m = u16le(b, 8);
    return { format: 'ZIP', fields: [{ name: 'Entries', value: count }, { name: 'First entry method', value: m === 0 ? 'stored' : m === 8 ? 'Deflate' : m === 12 ? 'bzip2' : m === 14 ? 'LZMA' : m === 93 ? 'Zstandard' : String(m), at: [8, 10] }, { name: 'First entry encrypted', value: u16le(b, 6) & 1 ? 'yes' : 'no', at: [6, 8] }] };
  }
  return null;
};

/** CRC-32 recorded in a gzip trailer, and whether it matches the given unpacked bytes. */
export const gzipCrcCheck = (gz: Uint8Array, unpacked: Uint8Array) => {
  const stored = u32le(gz, gz.length - 8);
  return { stored, actual: crc32(unpacked), ok: stored === crc32(unpacked) };
};
