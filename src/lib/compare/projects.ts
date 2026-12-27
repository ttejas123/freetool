/*
 * Saved comparisons ("projects") and notes on changes.
 *
 * A project is saved only when the person presses Save, so keeping its contents is their explicit
 * choice. It holds the mode, every setting, both inputs (and the merge base) and the notes, in this
 * browser's IndexedDB. Nothing is uploaded. A project can be exported as a .diffproj file (a ZIP
 * with project.json and the raw input files) to move it to another browser, and imported back.
 * Imports are checked like any other ZIP: entry names, count, sizes and JSON shape.
 */
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { CompareError } from './rules';

/** A note on one change (or on the whole comparison when `anchor` is empty). */
export interface DiffNote {
  id: string;
  /** Key of the change the note is about, as the view lists it; '' means the whole comparison. */
  anchor: string;
  /** What the change looked like when the note was written, so the note still reads well if it is gone. */
  label: string;
  text: string;
  when: string;
}

/** A change a note can be attached to. */
export interface NoteAnchor {
  key: string;
  label: string;
}

export interface ProjectInput {
  name: string;
  text: string;
  bytes: Uint8Array | null;
  size: number;
  encoding?: string;
  eol?: string;
}

export interface Project {
  id: string;
  name: string;
  created: string;
  updated: string;
  mode: string;
  settings: Record<string, unknown>;
  inputs: { a: ProjectInput; b: ProjectInput; base?: ProjectInput };
  notes: DiffNote[];
}

export type ProjectMeta = Pick<Project, 'id' | 'name' | 'created' | 'updated' | 'mode'> & { nameA: string; nameB: string; bytes: number; notes: number };

/** Largest project kept or imported (all inputs together). */
export const MAX_PROJECT_BYTES = 100 * 1024 * 1024;
export const MAX_NOTE = 5000;

export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const makeNote = (anchor: NoteAnchor | null, text: string): DiffNote => ({
  id: newId(),
  anchor: anchor?.key ?? '',
  label: anchor?.label ?? 'Whole comparison',
  text: text.trim().slice(0, MAX_NOTE),
  when: new Date().toISOString(),
});

const inputBytes = (i?: ProjectInput) => (i ? (i.bytes?.length ?? 0) + i.text.length * 2 : 0);
export const projectBytes = (p: Pick<Project, 'inputs'>) => inputBytes(p.inputs.a) + inputBytes(p.inputs.b) + inputBytes(p.inputs.base);

export const metaOf = (p: Project): ProjectMeta => ({
  id: p.id,
  name: p.name,
  created: p.created,
  updated: p.updated,
  mode: p.mode,
  nameA: p.inputs.a.name,
  nameB: p.inputs.b.name,
  bytes: projectBytes(p),
  notes: p.notes.length,
});

/** Notes as report rows: where, what, when. Notes whose change is gone are marked. */
export const notesTable = (notes: DiffNote[], anchors: NoteAnchor[] | undefined): { head: string[]; rows: string[][] } => {
  const live = new Set((anchors ?? []).map((a) => a.key));
  return {
    head: ['Change', 'Note', 'Written'],
    rows: notes.map((n) => [n.anchor && anchors && !live.has(n.anchor) ? `${n.label} (no longer in the result)` : n.label, n.text, n.when.slice(0, 16).replace('T', ' ')]),
  };
};

/* ---------------- export and import (.diffproj) ---------------- */

const FILES = { a: 'a.bin', b: 'b.bin', base: 'base.bin' } as const;

/** A .diffproj file: project.json (settings, notes, text) plus raw bytes of file inputs. */
export const packProject = (p: Project): Uint8Array => {
  const files: Record<string, Uint8Array> = {};
  const strip = (k: keyof typeof FILES, i?: ProjectInput) => {
    if (!i) return undefined;
    if (i.bytes) files[FILES[k]] = i.bytes;
    return { ...i, bytes: i.bytes ? FILES[k] : null };
  };
  const json = { format: 'freetool-diffproj', version: 1, ...p, inputs: { a: strip('a', p.inputs.a), b: strip('b', p.inputs.b), base: strip('base', p.inputs.base) } };
  return zipSync({ 'project.json': strToU8(JSON.stringify(json)), ...files }, { level: 6 });
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 1000) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Reads a .diffproj file. Refuses anything that is not one, too big, or oddly shaped. */
export const unpackProject = (zip: Uint8Array): Project => {
  if (zip.length > MAX_PROJECT_BYTES) throw new CompareError('This project file is larger than 100 MB.');
  let entries: Record<string, Uint8Array>;
  let total = 0;
  try {
    entries = unzipSync(zip, {
      filter: (f) => {
        if (!['project.json', ...Object.values(FILES)].includes(f.name)) return false;
        total += f.originalSize;
        if (total > MAX_PROJECT_BYTES) throw new CompareError('This project unpacks to more than 100 MB.');
        return true;
      },
    });
  } catch (e) {
    if (e instanceof CompareError) throw e;
    throw new CompareError('This is not a Diff Checker project file.');
  }
  if (!entries['project.json']) throw new CompareError('This is not a Diff Checker project file (project.json is missing).');
  let j: unknown;
  try {
    j = JSON.parse(strFromU8(entries['project.json']));
  } catch {
    throw new CompareError('The project file is damaged (project.json is not valid JSON).');
  }
  if (!isObj(j) || j.format !== 'freetool-diffproj' || !isObj(j.inputs)) throw new CompareError('This is not a Diff Checker project file.');
  const input = (v: unknown, k: keyof typeof FILES): ProjectInput | undefined => {
    if (!isObj(v)) return undefined;
    const bytes = v.bytes === FILES[k] ? (entries[FILES[k]] ?? null) : null;
    const text = typeof v.text === 'string' ? v.text : '';
    return { name: str(v.name, 500), text, bytes, size: bytes ? bytes.length : text.length, encoding: str(v.encoding, 40) || undefined, eol: str(v.eol, 10) || undefined };
  };
  const a = input(j.inputs.a, 'a') ?? { name: '', text: '', bytes: null, size: 0 };
  const b = input(j.inputs.b, 'b') ?? { name: '', text: '', bytes: null, size: 0 };
  const notes = (Array.isArray(j.notes) ? j.notes : [])
    .filter(isObj)
    .slice(0, 5000)
    .map((n) => ({ id: str(n.id, 60) || newId(), anchor: str(n.anchor, 2000), label: str(n.label, 2000), text: str(n.text, MAX_NOTE), when: str(n.when, 40) }));
  const now = new Date().toISOString();
  return {
    id: newId(),
    name: str(j.name, 200) || 'Imported comparison',
    created: str(j.created, 40) || now,
    updated: now,
    mode: str(j.mode, 40) || 'text',
    settings: isObj(j.settings) ? j.settings : {},
    inputs: { a, b, base: input(j.inputs.base, 'base') },
    notes,
  };
};

/* ---------------- storage (IndexedDB) ---------------- */

const DB = 'freetool-diff-projects';
// metadata and contents live apart, so listing projects does not load every file
const META = 'meta';
const DATA = 'data';

const open = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('This browser does not allow saving projects.'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(META, { keyPath: 'id' });
      req.result.createObjectStore(DATA, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Projects could not be opened.'));
  });

const run = async <T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> => {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const t = db.transaction(stores, mode);
      const req = fn(t);
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error ?? new Error('Not saved'));
      t.onabort = () => reject(t.error ?? new Error('Not saved (the browser may be out of space).'));
    });
  } finally {
    db.close();
  }
};

export const listProjects = async (): Promise<ProjectMeta[]> => {
  const all = ((await run<ProjectMeta[]>([META], 'readonly', (t) => t.objectStore(META).getAll())) ?? []) as ProjectMeta[];
  return all.sort((x, y) => y.updated.localeCompare(x.updated));
};

export const saveProject = async (p: Project): Promise<ProjectMeta> => {
  if (projectBytes(p) > MAX_PROJECT_BYTES) throw new CompareError('This comparison is larger than 100 MB, too big to keep as a project.');
  const meta = metaOf(p);
  await run([META, DATA], 'readwrite', (t) => {
    t.objectStore(META).put(meta);
    t.objectStore(DATA).put(p);
  });
  return meta;
};

export const loadProject = async (id: string): Promise<Project | undefined> => (await run<Project>([DATA], 'readonly', (t) => t.objectStore(DATA).get(id))) as Project | undefined;

export const deleteProject = (id: string) =>
  run([META, DATA], 'readwrite', (t) => {
    t.objectStore(META).delete(id);
    t.objectStore(DATA).delete(id);
  });
