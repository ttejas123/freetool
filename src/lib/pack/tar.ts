/*
 * TAR, read and written here (POSIX ustar with PAX extended headers for long or non-ASCII names;
 * GNU long names are read too). Header checksums are verified. Only regular files and folders
 * are extracted; links and devices are listed but never created.
 */
import { PackError, PackLimitError, type PackLimits } from './limits';

export interface TarEntry {
  path: string;
  size: number;
  mtime?: Date;
  mode?: number;
  type: 'file' | 'dir' | 'symlink' | 'hardlink' | 'other';
  linkTarget?: string;
  /** Offset of the data in the archive. */
  offset: number;
}

const dec = new TextDecoder();
const enc = new TextEncoder();

const field = (b: Uint8Array, o: number, n: number) => {
  let e = o;
  while (e < o + n && b[e] !== 0) e++;
  return dec.decode(b.subarray(o, e));
};
const octal = (b: Uint8Array, o: number, n: number) => {
  // GNU base-256 for large numbers
  if (b[o] & 0x80) {
    let v = 0;
    for (let i = o + 1; i < o + n; i++) v = v * 256 + b[i];
    return v;
  }
  const s = field(b, o, n).trim();
  return s ? parseInt(s, 8) : 0;
};

const checksumOk = (h: Uint8Array) => {
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
  return sum === octal(h, 148, 8);
};

const parsePax = (b: Uint8Array): Record<string, string> => {
  const out: Record<string, string> = {};
  let p = 0;
  while (p < b.length) {
    const sp = b.indexOf(0x20, p);
    if (sp < 0) break;
    const len = parseInt(dec.decode(b.subarray(p, sp)), 10);
    if (!len || p + len > b.length) break;
    const rec = dec.decode(b.subarray(sp + 1, p + len - 1));
    const eq = rec.indexOf('=');
    if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1);
    p += len;
  }
  return out;
};

/** Lists a tar archive. */
export const readTar = (b: Uint8Array, l: PackLimits): TarEntry[] => {
  const out: TarEntry[] = [];
  let p = 0;
  let pax: Record<string, string> = {};
  let longName: string | null = null;
  let longLink: string | null = null;
  while (p + 512 <= b.length) {
    const h = b.subarray(p, p + 512);
    if (h.every((x) => x === 0)) break; // end of archive
    if (!checksumOk(h)) throw new PackError(`This TAR archive is damaged (a header checksum is wrong at offset ${p}).`);
    const type = String.fromCharCode(h[156] || 0x30);
    const size = octal(h, 124, 12);
    const dataAt = p + 512;
    if (dataAt + size > b.length) throw new PackError('This TAR archive is cut off.');
    const data = b.subarray(dataAt, dataAt + size);
    p = dataAt + Math.ceil(size / 512) * 512;
    if (type === 'x') {
      pax = parsePax(data);
      continue;
    }
    if (type === 'g') continue;
    if (type === 'L') {
      longName = dec.decode(data).replace(/\0+$/, '');
      continue;
    }
    if (type === 'K') {
      longLink = dec.decode(data).replace(/\0+$/, '');
      continue;
    }
    const magic = field(h, 257, 6);
    const prefix = magic.startsWith('ustar') ? field(h, 345, 155) : '';
    let path = pax.path ?? longName ?? (prefix ? `${prefix}/${field(h, 0, 100)}` : field(h, 0, 100));
    const realSize = pax.size !== undefined ? Number(pax.size) : size;
    const mtime = pax.mtime !== undefined ? Number(pax.mtime) : octal(h, 136, 12);
    const kind: TarEntry['type'] = type === '0' || type === '\0' || type === '7' ? 'file' : type === '5' ? 'dir' : type === '2' ? 'symlink' : type === '1' ? 'hardlink' : 'other';
    if (kind === 'dir' && !path.endsWith('/')) path += '/';
    if (out.length >= l.maxEntries) throw new PackLimitError(`This archive has more than ${l.maxEntries.toLocaleString('en-US')} entries, the limit here.`);
    if (realSize > l.maxEntry) throw new PackLimitError(`"${path}" is larger than the per-file limit.`);
    out.push({ path, size: kind === 'file' ? realSize : 0, mtime: mtime ? new Date(mtime * 1000) : undefined, mode: octal(h, 100, 8), type: kind, linkTarget: pax.linkpath ?? longLink ?? (field(h, 157, 100) || undefined), offset: dataAt });
    pax = {};
    longName = null;
    longLink = null;
  }
  return out;
};

export const tarData = (b: Uint8Array, e: TarEntry) => b.slice(e.offset, e.offset + e.size);

/* ---------------- write ---------------- */

const putStr = (h: Uint8Array, o: number, n: number, s: string) => {
  const bytes = enc.encode(s);
  h.set(bytes.subarray(0, n), o);
};
const putOctal = (h: Uint8Array, o: number, n: number, v: number) => putStr(h, o, n, Math.floor(v).toString(8).padStart(n - 1, '0') + '\0');

const header = (name: string, size: number, type: string, mtime: number, mode: number, linkname = '') => {
  const h = new Uint8Array(512);
  putStr(h, 0, 100, name);
  putOctal(h, 100, 8, mode);
  putOctal(h, 108, 8, 0);
  putOctal(h, 116, 8, 0);
  putOctal(h, 124, 12, size);
  putOctal(h, 136, 12, mtime);
  h.fill(0x20, 148, 156);
  h[156] = type.charCodeAt(0);
  putStr(h, 157, 100, linkname);
  putStr(h, 257, 6, 'ustar\0');
  putStr(h, 263, 2, '00');
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += h[i];
  putStr(h, 148, 8, sum.toString(8).padStart(6, '0') + '\0 ');
  return h;
};

const paxRecord = (k: string, v: string) => {
  // the record starts with its own total length in decimal, which counts its own digits
  const body = ` ${k}=${v}\n`;
  const n = enc.encode(body).length;
  let total = n + String(n).length;
  if (String(total).length !== String(n).length) total = n + String(total).length;
  return `${total}${body}`;
};

export interface TarInput {
  path: string;
  bytes?: Uint8Array;
  dir?: boolean;
  mtime?: Date;
}

/** Builds a tar archive; long or non-ASCII names get a PAX header. */
export const writeTar = (files: TarInput[]): Uint8Array => {
  const parts: Uint8Array[] = [];
  for (const f of files) {
    const path = f.dir && !f.path.endsWith('/') ? `${f.path}/` : f.path;
    const size = f.dir ? 0 : (f.bytes?.length ?? 0);
    const mtime = Math.floor((f.mtime ?? new Date()).getTime() / 1000);
    const needsPax = enc.encode(path).length > 100 || /[^\x20-\x7e]/.test(path);
    if (needsPax) {
      const rec = enc.encode(paxRecord('path', path));
      parts.push(header('PaxHeader/' + path.replace(/[^\x20-\x7e]/g, '_').slice(-80), rec.length, 'x', mtime, 0o644));
      parts.push(rec, new Uint8Array((512 - (rec.length % 512)) % 512));
    }
    const short = needsPax ? path.replace(/[^\x20-\x7e]/g, '_').slice(-100) : path;
    parts.push(header(short, size, f.dir ? '5' : '0', mtime, f.dir ? 0o755 : 0o644));
    if (!f.dir && f.bytes) parts.push(f.bytes, new Uint8Array((512 - (size % 512)) % 512));
  }
  parts.push(new Uint8Array(1024));
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
