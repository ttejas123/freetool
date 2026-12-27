/*
 * Archives: list, extract and create ZIP, TAR, TAR.GZ, TAR.BZ2 and TAR.ZST. A single .gz/.bz2/.zst
 * file (not a tarball) is shown as one entry. 7z, RAR and xz are recognised but not opened.
 *
 * Safety: entry paths are checked (no "..", absolute paths, drive letters or control characters),
 * entry count, per-entry size, total size and expansion ratio are limited, and encrypted entries
 * or unsupported ZIP methods are listed but never extracted.
 */
import { Unzip, UnzipInflate, zipSync, type ZipOptions } from 'fflate';
import { compress, decompress, type AlgoId } from './codecs';
import { detectSignature } from './detect';
import { PackError, PackLimitError, checkOutput, packLimits, type PackLimits } from './limits';
import { readTar, tarData, writeTar } from './tar';

export type ArchiveKind = 'zip' | 'tar' | 'tar.gz' | 'tar.bz2' | 'tar.zst' | 'gz' | 'bz2' | 'zst';

export const ARCHIVE_KINDS: { id: ArchiveKind; name: string; ext: string; mime: string; create: boolean }[] = [
  { id: 'zip', name: 'ZIP', ext: 'zip', mime: 'application/zip', create: true },
  { id: 'tar', name: 'TAR', ext: 'tar', mime: 'application/x-tar', create: true },
  { id: 'tar.gz', name: 'TAR.GZ', ext: 'tar.gz', mime: 'application/gzip', create: true },
  { id: 'tar.bz2', name: 'TAR.BZ2', ext: 'tar.bz2', mime: 'application/x-bzip2', create: true },
  { id: 'tar.zst', name: 'TAR.ZST', ext: 'tar.zst', mime: 'application/zstd', create: true },
];

export interface ArchiveEntry {
  path: string;
  dir: boolean;
  size: number;
  /** Stored (compressed) size, for ZIP. */
  compressed?: number;
  method?: string;
  mtime?: string;
  encrypted?: boolean;
  /** Why this entry cannot be extracted (unsafe path, encryption, method, link). */
  blocked?: string;
  /** The entry looks like an archive itself. */
  nested?: boolean;
}

export interface ArchiveListing {
  kind: ArchiveKind;
  entries: ArchiveEntry[];
  totalSize: number;
  packedSize: number;
  comment?: string;
  notes: string[];
}

/** Why a stored path is unsafe to write, or null when it is fine. */
export const unsafePath = (p: string): string | null => {
  if (!p) return 'empty name';
  // eslint-disable-next-line no-control-regex -- control characters are refused in entry names
  if (/[\u0000-\u001f\u007f]/.test(p)) return 'control characters in the name';
  if (p.startsWith('/') || p.startsWith('\\')) return 'absolute path';
  if (/^[a-zA-Z]:/.test(p)) return 'drive letter in the path';
  if (p.split(/[\\/]/).some((s) => s === '..')) return '".." in the path (could write outside the folder)';
  return null;
};

const NESTED = /\.(zip|tar|tgz|tar\.gz|tbz2?|tar\.bz2|tzst|tar\.zst|gz|bz2|zst|7z)$/i;
const ZIP_METHODS: Record<number, string> = { 0: 'stored', 8: 'Deflate', 9: 'Deflate64', 12: 'bzip2', 14: 'LZMA', 93: 'Zstandard', 95: 'xz', 98: 'PPMd', 99: 'AES' };

const dosTime = (time: number, date: number) => {
  const y = 1980 + (date >> 9);
  const m = (date >> 5) & 15;
  const d = date & 31;
  if (!m || !d) return undefined;
  return new Date(Date.UTC(y, m - 1, d, time >> 11, (time >> 5) & 63, (time & 31) * 2)).toISOString();
};

/** ZIP listing from the central directory (no extraction). */
const listZip = (b: Uint8Array, l: PackLimits): ArchiveListing => {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new PackError('This ZIP archive is damaged (its end record is missing), or it is cut off.');
  const count = dv.getUint16(eocd + 10, true);
  const cdSize = dv.getUint32(eocd + 12, true);
  let p = dv.getUint32(eocd + 16, true);
  const notes: string[] = [];
  if (count === 0xffff || p === 0xffffffff) throw new PackError('This is a ZIP64 archive (over 4 GB or 65 535 entries), which is not supported here.');
  if (count > l.maxEntries) throw new PackLimitError(`This archive has ${count.toLocaleString('en-US')} entries; the limit here is ${l.maxEntries.toLocaleString('en-US')}.`);
  if (p + cdSize > b.length) throw new PackError('This ZIP archive is damaged (the directory points past the end).');
  const commentLen = dv.getUint16(eocd + 20, true);
  const comment = commentLen ? new TextDecoder().decode(b.subarray(eocd + 22, eocd + 22 + commentLen)) : undefined;
  const entries: ArchiveEntry[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || dv.getUint32(p, true) !== 0x02014b50) throw new PackError('This ZIP archive is damaged (a directory record is broken).');
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const time = dv.getUint16(p + 12, true);
    const date = dv.getUint16(p + 14, true);
    const csize = dv.getUint32(p + 20, true);
    const usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true);
    const elen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const nameBytes = b.subarray(p + 46, p + 46 + nlen);
    const path = new TextDecoder(flags & 0x800 ? 'utf-8' : 'latin1').decode(nameBytes);
    p += 46 + nlen + elen + clen;
    const dir = path.endsWith('/');
    const encrypted = !!(flags & 1);
    const bad = unsafePath(path);
    total += usize;
    let blocked: string | undefined;
    if (bad) blocked = `Unsafe path: ${bad}`;
    else if (encrypted) blocked = 'Encrypted (password-protected entries are not supported)';
    else if (!dir && method !== 0 && method !== 8) blocked = `Compression method ${ZIP_METHODS[method] ?? method} is not supported (only stored and Deflate)`;
    else if (usize > l.maxEntry) blocked = 'Larger than the per-file limit';
    entries.push({ path, dir, size: usize, compressed: csize, method: ZIP_METHODS[method] ?? `method ${method}`, mtime: dosTime(time, date), encrypted, blocked, nested: !dir && NESTED.test(path) });
  }
  if (entries.some((e) => e.encrypted)) notes.push('Some entries are encrypted; they are listed but cannot be extracted.');
  if (total > l.maxOutput) notes.push('Extracting everything would pass the size limit on this device; extract files one at a time.');
  return { kind: 'zip', entries, totalSize: total, packedSize: b.length, comment, notes };
};

/** Extracts the named ZIP entries (all when `names` is undefined), with running limits. */
const extractZip = (b: Uint8Array, names: Set<string> | undefined, listing: ArchiveListing, l: PackLimits): { path: string; bytes: Uint8Array }[] => {
  const allowed = new Map(listing.entries.filter((e) => !e.dir && !e.blocked && (!names || names.has(e.path))).map((e) => [e.path, e]));
  const got: { path: string; chunks: Uint8Array[]; size: number }[] = [];
  let total = 0;
  let failure: Error | null = null;
  const uz = new Unzip((file) => {
    const meta = allowed.get(file.name);
    if (!meta || failure) return;
    const entry = { path: file.name, chunks: [] as Uint8Array[], size: 0 };
    got.push(entry);
    file.ondata = (err, chunk) => {
      if (failure) return;
      if (err) {
        failure = new PackError(`"${file.name}" in this archive is damaged.`);
        return;
      }
      entry.size += chunk.length;
      total += chunk.length;
      try {
        if (entry.size > l.maxEntry || entry.size > meta.size + 1024) throw new PackLimitError(`"${file.name}" unpacks to more than its recorded size or the per-file limit, so it was stopped.`);
        checkOutput(total, b.length, l);
      } catch (e) {
        failure = e as Error;
        file.terminate();
        return;
      }
      entry.chunks.push(chunk);
    };
    file.start();
  });
  uz.register(UnzipInflate);
  try {
    for (let p = 0; p < b.length && !failure; p += 1 << 16) uz.push(b.subarray(p, p + (1 << 16)), p + (1 << 16) >= b.length);
  } catch (e) {
    if (!failure) failure = new PackError(`This ZIP archive could not be read (${(e as Error).message}).`);
  }
  if (failure) throw failure;
  return got.map((e) => {
    const out = new Uint8Array(e.size);
    let o = 0;
    for (const c of e.chunks) {
      out.set(c, o);
      o += c.length;
    }
    return { path: e.path, bytes: out };
  });
};

const TAR_OUTER: Partial<Record<ArchiveKind, AlgoId>> = { 'tar.gz': 'gzip', 'tar.bz2': 'bzip2', 'tar.zst': 'zstd', gz: 'gzip', bz2: 'bzip2', zst: 'zstd' };

/** Which archive kind these bytes are (null when not an archive this tool opens). */
export const archiveKind = (b: Uint8Array, name = ''): ArchiveKind | null => {
  const d = detectSignature(b, name)[0];
  if (!d) return null;
  if (d.container === 'zip') return 'zip';
  if (d.container === 'tar') return 'tar';
  if (d.unsupported) throw new PackError(d.unsupported);
  if (d.algo === 'gzip') return /\.(tgz|tar\.gz)$/i.test(name) ? 'tar.gz' : 'gz';
  if (d.algo === 'bzip2') return /\.(tbz2?|tar\.bz2)$/i.test(name) ? 'tar.bz2' : 'bz2';
  if (d.algo === 'zstd') return /\.(tzst|tar\.zst)$/i.test(name) ? 'tar.zst' : 'zst';
  return null;
};

export interface OpenedArchive {
  listing: ArchiveListing;
  /** Extract entries by path (all when omitted). */
  extract: (paths?: string[]) => { path: string; bytes: Uint8Array }[];
}

/** Opens an archive for listing and extraction. */
export const openArchive = async (b: Uint8Array, name = '', l: PackLimits = packLimits()): Promise<OpenedArchive> => {
  let kind = archiveKind(b, name);
  if (!kind) throw new PackError('This is not an archive this tool can open (ZIP, TAR, TAR.GZ, TAR.BZ2, TAR.ZST, or a single .gz/.bz2/.zst file).');
  if (kind === 'zip') {
    const listing = listZip(b, l);
    return { listing, extract: (paths) => extractZip(b, paths ? new Set(paths) : undefined, listing, l) };
  }
  let tar = b;
  if (TAR_OUTER[kind]) {
    const inner = await decompress(TAR_OUTER[kind]!, b, { limits: l });
    // a compressed file without a tar inside is a single entry
    const isTar = inner.length >= 512 && (new TextDecoder().decode(inner.subarray(257, 262)) === 'ustar' || detectSignature(inner)[0]?.container === 'tar');
    if (!isTar) {
      const base = name.replace(/\.(gz|bz2|zst|tgz|tbz2?|tzst)$/i, '') || 'file';
      const listing: ArchiveListing = { kind: kind.replace('tar.', '') as ArchiveKind, entries: [{ path: base, dir: false, size: inner.length, compressed: b.length, method: TAR_OUTER[kind] }], totalSize: inner.length, packedSize: b.length, notes: ['A single compressed file (not a tarball).'] };
      return { listing, extract: () => [{ path: base, bytes: inner }] };
    }
    if (!kind.startsWith('tar.')) kind = `tar.${kind}` as ArchiveKind;
    tar = inner;
  }
  const raw = readTar(tar, l);
  let total = 0;
  const entries: ArchiveEntry[] = raw.map((e) => {
    total += e.size;
    const bad = unsafePath(e.path.replace(/\/$/, ''));
    const blocked = bad ? `Unsafe path: ${bad}` : e.type === 'symlink' || e.type === 'hardlink' ? `A ${e.type === 'symlink' ? 'symbolic' : 'hard'} link to "${e.linkTarget ?? '?'}" (links are listed, never created)` : e.type === 'other' ? 'Special file (device or FIFO), not extracted' : undefined;
    return { path: e.path, dir: e.type === 'dir', size: e.size, method: kind === 'tar' ? 'stored' : TAR_OUTER[kind], mtime: e.mtime?.toISOString(), blocked, nested: e.type === 'file' && NESTED.test(e.path) };
  });
  if (total > l.maxOutput) throw new PackLimitError('This archive unpacks to more than the limit on this device.');
  const listing: ArchiveListing = { kind, entries, totalSize: total, packedSize: b.length, notes: [] };
  return {
    listing,
    extract: (paths) => {
      const want = paths ? new Set(paths) : undefined;
      return raw.filter((e, i) => e.type === 'file' && !entries[i].blocked && (!want || want.has(e.path))).map((e) => ({ path: e.path, bytes: tarData(tar, e) }));
    },
  };
};

export interface ArchiveInput {
  path: string;
  bytes: Uint8Array;
  mtime?: Date;
}

/** Folders implied by the file paths, for formats that list them. */
const folders = (files: ArchiveInput[]) => {
  const set = new Set<string>();
  for (const f of files) {
    const parts = f.path.split('/');
    for (let i = 1; i < parts.length; i++) set.add(parts.slice(0, i).join('/') + '/');
  }
  return [...set].sort();
};

/** Creates an archive. `level` is the Deflate level for ZIP, or the outer compressor's level. */
export const createArchive = async (files: ArchiveInput[], kind: ArchiveKind, level?: number): Promise<Uint8Array> => {
  if (!files.length) throw new PackError('Add at least one file.');
  for (const f of files) {
    const bad = unsafePath(f.path);
    if (bad) throw new PackError(`"${f.path}" cannot go in an archive: ${bad}.`);
  }
  const seen = new Set<string>();
  for (const f of files) {
    if (seen.has(f.path)) throw new PackError(`Two files are both named "${f.path}".`);
    seen.add(f.path);
  }
  if (kind === 'zip') {
    const tree: Record<string, [Uint8Array, ZipOptions]> = {};
    for (const f of files) tree[f.path] = [f.bytes, { level: (level ?? 6) as ZipOptions['level'], mtime: f.mtime ?? new Date() }];
    return zipSync(tree as never);
  }
  const tar = writeTar([...folders(files).map((p) => ({ path: p, dir: true })), ...files.map((f) => ({ path: f.path, bytes: f.bytes, mtime: f.mtime }))]);
  if (kind === 'tar') return tar;
  const outer = TAR_OUTER[kind];
  if (!outer) throw new PackError(`${kind} archives cannot be created here.`);
  return compress(outer, tar, level !== undefined ? { level } : {});
};
