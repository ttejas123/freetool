/*
 * Checksums and hashes. SHA-1/256/384/512 use the browser's Web Crypto; CRC-32, Adler-32 and MD5
 * are computed here. MD5 and SHA-1 are offered only to match older systems: both have practical
 * collision attacks and must not be trusted where someone could tamper with the data.
 */
import { adler32 } from './codecs';

export type HashId = 'sha256' | 'sha384' | 'sha512' | 'crc32' | 'adler32' | 'sha1' | 'md5';

export const HASHES: { id: HashId; name: string; legacy?: boolean; note: string }[] = [
  { id: 'sha256', name: 'SHA-256', note: 'Secure hash; the usual choice for verifying downloads.' },
  { id: 'sha384', name: 'SHA-384', note: 'Secure hash (SHA-2 family).' },
  { id: 'sha512', name: 'SHA-512', note: 'Secure hash (SHA-2 family); fast on 64-bit devices.' },
  { id: 'crc32', name: 'CRC-32', note: 'Error-detecting checksum (gzip, ZIP, PNG). Catches accidents, not tampering.' },
  { id: 'adler32', name: 'Adler-32', note: 'zlib\u2019s checksum. Catches accidents, not tampering.' },
  { id: 'sha1', name: 'SHA-1', legacy: true, note: 'Legacy: broken for security (collisions exist). Use only to match old systems.' },
  { id: 'md5', name: 'MD5', legacy: true, note: 'Legacy: broken for security (collisions are easy). Use only to match old systems.' },
];

const CRC32 = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

export const crc32 = (b: Uint8Array, seed = 0): number => {
  let c = ~seed >>> 0;
  for (let i = 0; i < b.length; i++) c = CRC32[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
};

/* MD5 (RFC 1321) */
const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);

export const md5 = (input: Uint8Array): Uint8Array => {
  const len = input.length;
  const padded = new Uint8Array(((len + 8) >> 6) * 64 + 64);
  padded.set(input);
  padded[len] = 0x80;
  const bits = len * 8;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, bits >>> 0, true);
  dv.setUint32(padded.length - 4, Math.floor(bits / 2 ** 32), true);
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const M = new Uint32Array(16);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) M[i] = dv.getUint32(off + i * 4, true);
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number;
      let g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + ((F << S[i]) | (F >>> (32 - S[i])))) >>> 0;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }
  const out = new Uint8Array(16);
  const ov = new DataView(out.buffer);
  [a0, b0, c0, d0].forEach((v, i) => ov.setUint32(i * 4, v, true));
  return out;
};

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const hex32 = (n: number) => n.toString(16).padStart(8, '0');

const SUBTLE: Partial<Record<HashId, string>> = { sha1: 'SHA-1', sha256: 'SHA-256', sha384: 'SHA-384', sha512: 'SHA-512' };

/** Lower-case hex digest. */
export const hashHex = async (b: Uint8Array, id: HashId): Promise<string> => {
  if (id === 'crc32') return hex32(crc32(b));
  if (id === 'adler32') return hex32(adler32(b));
  if (id === 'md5') return hex(md5(b));
  if (!globalThis.crypto?.subtle) throw new Error('This browser does not offer Web Crypto here (it needs a secure https page).');
  return hex(new Uint8Array(await crypto.subtle.digest(SUBTLE[id]!, b as BufferSource)));
};

export const hashAll = async (b: Uint8Array, ids: HashId[]): Promise<Record<string, string>> => {
  const out: Record<string, string> = {};
  for (const id of ids) out[id] = await hashHex(b, id);
  return out;
};

/** Normalises an expected checksum (hex with spaces/colons, or Base64) to lower-case hex. */
export const normalizeDigest = (s: string): string | null => {
  const t = s.trim().replace(/^(sha\d+|md5|crc32)[-:=\s]+/i, '');
  const h = t.replace(/[\s:]/g, '');
  if (/^[0-9a-f]+$/i.test(h) && h.length % 2 === 0) return h.toLowerCase();
  if (/^[A-Za-z0-9+/_-]+=*$/.test(t)) {
    try {
      const bin = atob(t.replace(/-/g, '+').replace(/_/g, '/'));
      return hex(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    } catch {
      return null;
    }
  }
  return null;
};

/** Which hash an expected value matches (by length), and whether it matches the computed one. */
export const matchDigest = (expected: string, computed: Record<string, string>): { id?: string; match: boolean; note: string } => {
  const want = normalizeDigest(expected);
  if (!want) return { match: false, note: 'This does not look like a hex or Base64 checksum.' };
  const hit = Object.entries(computed).find(([, v]) => v === want);
  if (hit) return { id: hit[0], match: true, note: `Matches the ${HASHES.find((h) => h.id === hit[0])?.name ?? hit[0]}.` };
  const sameLen = Object.entries(computed).filter(([, v]) => v.length === want.length);
  return { id: sameLen[0]?.[0], match: false, note: sameLen.length ? `Does not match the ${sameLen.map(([k]) => HASHES.find((h) => h.id === k)?.name ?? k).join(' or ')}.` : 'No computed checksum has this length.' };
};

/** Byte-by-byte equality, with the first differing offset. */
export const sameBytes = (a: Uint8Array, b: Uint8Array): { equal: boolean; firstDiff?: number } => {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return { equal: false, firstDiff: i };
  return a.length === b.length ? { equal: true } : { equal: false, firstDiff: n };
};
