/*
 * Folder comparison: two lists of files (from a folder picker, a dropped folder or a ZIP archive)
 * matched by relative path. Files are compared by SHA-256 (Web Crypto), so equal content is
 * detected whatever the dates; files removed on one side and added on the other with the same
 * hash are reported as possible renames. Paths from archives are cleaned: no absolute paths, no
 * "..", no drive letters; anything else is refused with a note.
 */
import { readZipEntries } from '@/lib/data/archive';
import { limits as defaultLimits, type Limits } from '@/lib/data/limits';
import { CompareError } from './rules';

export interface FileEntry {
  /** Relative path with "/" separators. */
  path: string;
  size: number;
  read: () => Promise<Uint8Array>;
  modified?: number;
}

export const DEFAULT_IGNORES = ['node_modules', '.git', '.svn', '.hg', 'dist', 'build', 'out', '.next', '.nuxt', 'coverage', '__pycache__', '.venv', 'venv', 'target', '.idea', '.vscode', '.DS_Store', 'Thumbs.db', '__MACOSX'];

/** Cleans an archive or folder path; null when it is unsafe or not a file. */
export const safePath = (raw: string): string | null => {
  // eslint-disable-next-line no-control-regex -- control characters are never valid in paths here
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  const p = raw.replace(/\\/g, '/');
  if (!p || p.endsWith('/')) return null;
  if (/^[a-zA-Z]:/.test(p) || p.startsWith('/') || p.startsWith('//')) return null;
  const parts = p.split('/').filter((x) => x && x !== '.');
  if (!parts.length || parts.some((x) => x === '..')) return null;
  return parts.join('/');
};

/** Strips a single folder that wraps every entry (project.zip → project/…), so two archives line up. */
export const stripCommonRoot = (paths: string[]): { root: string; paths: string[] } => {
  if (paths.length < 1) return { root: '', paths };
  const first = paths[0].split('/')[0];
  if (paths.every((p) => p.includes('/') && p.split('/')[0] === first)) return { root: first, paths: paths.map((p) => p.slice(first.length + 1)) };
  return { root: '', paths };
};

export interface ZipRead {
  entries: FileEntry[];
  refused: string[];
  root: string;
}

/** Files of a ZIP archive, with unsafe paths refused and the unpacking limits applied. */
export const zipEntries = (bytes: Uint8Array, l: Limits = defaultLimits()): ZipRead => {
  let raw: { name: string; bytes: Uint8Array }[];
  try {
    raw = readZipEntries(bytes, l);
  } catch (e) {
    throw new CompareError((e as Error).message);
  }
  const refused: string[] = [];
  const ok: { path: string; bytes: Uint8Array }[] = [];
  const seen = new Set<string>();
  for (const e of raw) {
    const p = safePath(e.name);
    if (!p) {
      if (!e.name.endsWith('/')) refused.push(`${e.name.slice(0, 200)}: unsafe path, left out`);
      continue;
    }
    if (seen.has(p)) {
      refused.push(`${p}: appears twice in the archive, the first copy is used`);
      continue;
    }
    seen.add(p);
    ok.push({ path: p, bytes: e.bytes });
  }
  const { root, paths } = stripCommonRoot(ok.map((x) => x.path));
  return { root, refused, entries: ok.map((x, i) => ({ path: paths[i], size: x.bytes.length, read: async () => x.bytes })) };
};

/* ---------------- filters ---------------- */

/** Glob to a test: "*.log", "build/**", "src/*.ts"; a pattern without "/" matches any path part. */
export const globTest = (pattern: string): ((path: string) => boolean) => {
  const p = pattern.trim().replace(/^\.\//, '');
  if (!p) return () => false;
  const esc = (s: string) => s.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const toRe = (g: string) => esc(g).replace(/\*\*$/, '\uE001').replace(/\*\*\/?/g, '\uE000').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\uE000/g, '(?:.*/)?').replace(/\uE001/g, '.*');
  if (!p.includes('/')) {
    const re = new RegExp(`^${toRe(p)}$`);
    return (path) => path.split('/').some((part) => re.test(part));
  }
  const re = new RegExp(`^${toRe(p.replace(/\/$/, '/**'))}${p.endsWith('/**') || p.endsWith('/') ? '' : '(?:/.*)?'}$`);
  return (path) => re.test(path);
};

export interface FolderOptions {
  ignore: string[];
  /** Only these patterns (empty: all files). */
  include: string[];
}

export const filterEntries = (list: FileEntry[], o: FolderOptions) => {
  const ign = o.ignore.map(globTest);
  const inc = o.include.filter((x) => x.trim()).map(globTest);
  let skipped = 0;
  const kept = list.filter((e) => {
    const ok = !ign.some((t) => t(e.path)) && (!inc.length || inc.some((t) => t(e.path)));
    if (!ok) skipped++;
    return ok;
  });
  return { kept, skipped };
};

/* ---------------- hashing and comparing ---------------- */

export const sha256 = async (bytes: Uint8Array): Promise<string> => {
  const d = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, '0')).join('');
};

export type FileStatus = 'same' | 'changed' | 'added' | 'removed' | 'renamed';

export interface FolderItem {
  path: string;
  status: FileStatus;
  sizeA?: number;
  sizeB?: number;
  hashA?: string;
  hashB?: string;
  /** For renames: the old path. */
  from?: string;
  entryA?: FileEntry;
  entryB?: FileEntry;
}

export interface FolderDiff {
  items: FolderItem[];
  counts: Record<FileStatus, number>;
  skippedA: number;
  skippedB: number;
  bytesHashed: number;
}

/** Runs tasks with at most `n` at a time. */
export const pool = async <T, R>(items: T[], n: number, fn: (x: T, i: number) => Promise<R>, signal?: AbortSignal): Promise<R[]> => {
  const out = new Array<R>(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, run));
  return out;
};

export const compareFolders = async (a: FileEntry[], b: FileEntry[], o: FolderOptions, progress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<FolderDiff> => {
  const fa = filterEntries(a, o);
  const fb = filterEntries(b, o);
  const ma = new Map(fa.kept.map((e) => [e.path, e]));
  const mb = new Map(fb.kept.map((e) => [e.path, e]));
  const paths = [...new Set([...ma.keys(), ...mb.keys()])].sort((x, y) => x.localeCompare(y));
  let done = 0;
  let bytesHashed = 0;
  const total = fa.kept.length + fb.kept.length;
  const hash = async (e: FileEntry) => {
    const bytes = await e.read();
    bytesHashed += bytes.length;
    const h = await sha256(bytes);
    progress?.(++done, total);
    return h;
  };
  const items = await pool(
    paths,
    4,
    async (p): Promise<FolderItem> => {
      const x = ma.get(p);
      const y = mb.get(p);
      const hashA = x ? await hash(x) : undefined;
      const hashB = y ? await hash(y) : undefined;
      const status: FileStatus = !x ? 'added' : !y ? 'removed' : hashA === hashB ? 'same' : 'changed';
      return { path: p, status, sizeA: x?.size, sizeB: y?.size, hashA, hashB, entryA: x, entryB: y };
    },
    signal,
  );
  // possible renames: same content removed in one place and added in another
  const added = new Map<string, FolderItem[]>();
  for (const it of items) if (it.status === 'added' && it.hashB) added.set(it.hashB, [...(added.get(it.hashB) ?? []), it]);
  const drop = new Set<FolderItem>();
  for (const it of items) {
    if (it.status !== 'removed' || !it.hashA || !(it.sizeA ?? 0)) continue;
    const list = added.get(it.hashA);
    if (!list?.length) continue;
    const to = list.shift()!;
    to.status = 'renamed';
    to.from = it.path;
    to.hashA = it.hashA;
    to.sizeA = it.sizeA;
    to.entryA = it.entryA;
    drop.add(it);
  }
  const final = items.filter((x) => !drop.has(x));
  const counts: Record<FileStatus, number> = { same: 0, changed: 0, added: 0, removed: 0, renamed: 0 };
  for (const it of final) counts[it.status]++;
  return { items: final, counts, skippedA: fa.skipped, skippedB: fb.skipped, bytesHashed };
};

/* ---------------- tree ---------------- */

export interface TreeNode {
  name: string;
  path: string;
  item?: FolderItem;
  children: TreeNode[];
  /** Changed, added, removed or renamed files below. */
  changes: number;
}

export const buildTree = (items: FolderItem[]): TreeNode => {
  const root: TreeNode = { name: '', path: '', children: [], changes: 0 };
  for (const it of items) {
    const parts = it.path.split('/');
    let node = root;
    parts.forEach((part, i) => {
      const isFile = i === parts.length - 1;
      let child = node.children.find((c) => c.name === part && !!c.item === isFile);
      if (!child) {
        child = { name: part, path: parts.slice(0, i + 1).join('/'), children: [], changes: 0 };
        node.children.push(child);
      }
      if (isFile) child.item = it;
      node = child;
    });
  }
  const count = (n: TreeNode): number => {
    n.children.sort((x, y) => (x.item ? 1 : 0) - (y.item ? 1 : 0) || x.name.localeCompare(y.name));
    n.changes = n.item ? (n.item.status === 'same' ? 0 : 1) : n.children.reduce((s, c) => s + count(c), 0);
    return n.changes;
  };
  count(root);
  return root;
};

/* ---------------- export ---------------- */

const q = (s: string) => (/[",\n\r]/.test(s) || /^[=+\-@\t\r]/.test(s) ? `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"` : s);

/** One side's files: path, size, SHA-256. */
export const manifestCsv = (items: FolderItem[], side: 'left' | 'right') =>
  ['path,size,sha256', ...items.filter((x) => (side === 'left' ? x.hashA && x.status !== 'added' : x.hashB && x.status !== 'removed')).map((x) => [side === 'left' ? (x.from ?? x.path) : x.path, String(side === 'left' ? x.sizeA : x.sizeB), (side === 'left' ? x.hashA : x.hashB) ?? ''].map(q).join(','))].join('\n') + '\n';

export const folderReportCsv = (d: FolderDiff) =>
  ['status,path,renamed_from,size_left,size_right,sha256_left,sha256_right', ...d.items.map((x) => [x.status, x.path, x.from ?? '', String(x.sizeA ?? ''), String(x.sizeB ?? ''), x.hashA ?? '', x.hashB ?? ''].map(q).join(','))].join('\n') + '\n';
