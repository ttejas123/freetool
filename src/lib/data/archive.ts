/*
 * ZIP, GZIP and .tar.gz input. Archives are unpacked in the worker with hard limits, counted
 * while unpacking (not from the sizes the archive claims, which can lie):
 *   total unpacked bytes, the ratio of unpacked to packed size (decompression bombs),
 *   the number of entries. Folders, hidden files and __MACOSX are skipped; nested archives are
 *   not opened. Entry names are cut to their last part, so no path from the archive is used.
 */
import { Gunzip, Unzip, UnzipInflate } from 'fflate';
import { formatFromName } from './formats';
import { DataError, LimitError, mb, type Limits } from './limits';

export interface Unpacked {
  files: { name: string; bytes: Uint8Array }[];
  /** Entries left out, with the reason. */
  skipped: string[];
}

const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5);
const isGzip = (b: Uint8Array) => b[0] === 0x1f && b[1] === 0x8b;
export const isArchive = (b: Uint8Array) => isZip(b) || isGzip(b);

/** Office files are zips too; they are opened as themselves. */
const OFFICE = /\.(xlsx|xlsm|xlsb|ods|docx)$/i;
export const shouldUnpack = (head: Uint8Array, name: string) => isGzip(head) || (isZip(head) && !OFFICE.test(name));

// eslint-disable-next-line no-control-regex -- control characters are removed from entry names
const baseName = (n: string) => (n.split(/[\\/]/).pop() ?? n).replace(/[\u0000-\u001f]/g, '').slice(0, 200);
const bombMessage = (l: Limits) => `This archive unpacks to more than this device can hold (${mb(l.unzippedBytes)}), or looks like a decompression bomb. It was not opened.`;

const gunzip = (bytes: Uint8Array, l: Limits): Uint8Array => {
  // a gzip stream is at least a 10-byte header and an 8-byte trailer
  if (bytes.length < 18) throw new DataError('This .gz file is damaged (it ends too early).');
  const chunks: Uint8Array[] = [];
  let total = 0;
  const max = Math.min(l.unzippedBytes, bytes.length * l.ratio + 1024 * 1024);
  const g = new Gunzip((chunk) => {
    total += chunk.length;
    if (total > max) throw new LimitError(bombMessage(l));
    chunks.push(chunk);
  });
  try {
    for (let p = 0; p < bytes.length; p += 1 << 16) g.push(bytes.subarray(p, p + (1 << 16)), p + (1 << 16) >= bytes.length);
  } catch (e) {
    if (e instanceof LimitError) throw e;
    throw new DataError('This .gz file is damaged.');
  }
  // the trailer holds the unpacked size of the last member: nothing unpacked but a size claimed means a cut file
  const claimed = new DataView(bytes.buffer, bytes.byteOffset + bytes.length - 4, 4).getUint32(0, true);
  if (total === 0 && claimed !== 0) throw new DataError('This .gz file is damaged (it ends too early).');
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) out.set(c, (p += c.length) - c.length);
  return out;
};

const untar = (b: Uint8Array, l: Limits, out: Unpacked) => {
  let p = 0;
  let longName: string | null = null;
  const text = (from: number, len: number) => {
    const s = b.subarray(from, from + len);
    const z = s.indexOf(0);
    return new TextDecoder().decode(z < 0 ? s : s.subarray(0, z));
  };
  while (p + 512 <= b.length) {
    if (b.subarray(p, p + 512).every((x) => x === 0)) break;
    const name = text(p, 100);
    const size = parseInt(text(p + 124, 12).trim() || '0', 8);
    const type = String.fromCharCode(b[p + 156] || 48);
    const prefix = text(p + 257, 6).startsWith('ustar') ? text(p + 345, 155) : '';
    if (!Number.isFinite(size) || size < 0 || p + 512 + size > b.length) throw new DataError('This .tar archive is damaged.');
    const data = b.subarray(p + 512, p + 512 + size);
    p += 512 + Math.ceil(size / 512) * 512;
    if (type === 'L') {
      longName = text(p - Math.ceil(size / 512) * 512, size);
      continue;
    }
    if (type === 'x') {
      const m = /\d+ path=([^\n]*)\n/.exec(new TextDecoder().decode(data));
      if (m) longName = m[1];
      continue;
    }
    const full = longName ?? (prefix ? `${prefix}/${name}` : name);
    longName = null;
    if (type !== '0' && type !== '\0') continue;
    add(out, full, data.slice(), l);
  }
};

const add = (out: Unpacked, path: string, bytes: Uint8Array, l: Limits) => {
  const name = baseName(path);
  if (!name || name.startsWith('.') || path.includes('__MACOSX/')) return;
  if (out.files.length + out.skipped.length >= l.entries) throw new LimitError(`This archive has more than ${l.entries.toLocaleString('en')} files.`);
  if (/\.(zip|gz|tgz|tar)$/i.test(name)) return void out.skipped.push(`${name}: archives inside archives are not opened`);
  if (!formatFromName(name)) return void out.skipped.push(`${name}: not a data file this tool reads`);
  out.files.push({ name, bytes });
};

/**
 * Every file in a ZIP archive with its path as stored (not cleaned: callers decide what to do with
 * folders and "..", see lib/compare/folder.ts). Limits are counted while unpacking.
 */
export const readZipEntries = (bytes: Uint8Array, l: Limits): { name: string; bytes: Uint8Array }[] => {
  if (!isZip(bytes)) throw new DataError('This is not a ZIP archive.');
  let total = 0;
  const pending: { name: string; chunks: Uint8Array[]; size: number }[] = [];
  let failure: Error | null = null;
  const uz = new Unzip((file) => {
    if (failure) return;
    if (file.name.endsWith('/')) return;
    if (pending.length + 1 > l.entries) {
      failure = new LimitError(`This archive has more than ${l.entries.toLocaleString('en')} files.`);
      return;
    }
    const entry = { name: file.name, chunks: [] as Uint8Array[], size: 0 };
    pending.push(entry);
    file.ondata = (err, chunk) => {
      if (failure) return;
      if (err) {
        failure = new DataError(`${baseName(file.name)} in this archive is damaged.`);
        return;
      }
      entry.size += chunk.length;
      total += chunk.length;
      if (total > l.unzippedBytes || total > bytes.length * l.ratio + 1024 * 1024) {
        failure = new LimitError(bombMessage(l));
        file.terminate();
        return;
      }
      entry.chunks.push(chunk);
    };
    file.start();
  });
  uz.register(UnzipInflate);
  try {
    for (let p = 0; p < bytes.length && !failure; p += 1 << 16) uz.push(bytes.subarray(p, p + (1 << 16)), p + (1 << 16) >= bytes.length);
  } catch (e) {
    if (!failure) failure = e instanceof DataError ? e : new DataError('This ZIP archive is damaged or uses a compression method this tool cannot read.');
  }
  if (failure) throw failure;
  return pending.map((e) => {
    const b = new Uint8Array(e.size);
    let p = 0;
    for (const c of e.chunks) b.set(c, (p += c.length) - c.length);
    return { name: e.name, bytes: b };
  });
};

export const unpack = (bytes: Uint8Array, name: string, l: Limits): Unpacked => {
  const out: Unpacked = { files: [], skipped: [] };
  if (isGzip(bytes)) {
    const inner = gunzip(bytes, l);
    const base = baseName(name).replace(/\.(gz|tgz)$/i, (m) => (m.toLowerCase() === '.tgz' ? '.tar' : ''));
    if (/\.tar$/i.test(base) || (inner.length > 262 && new TextDecoder().decode(inner.subarray(257, 262)) === 'ustar')) untar(inner, l, out);
    else add(out, base || 'data', inner, l);
    return out;
  }
  if (!isZip(bytes)) throw new DataError('This is not a ZIP or GZIP archive.');
  for (const e of readZipEntries(bytes, l)) add(out, e.name, e.bytes, l);
  return out;
};
