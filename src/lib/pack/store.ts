/*
 * Local history, presets and saved pipelines for the compression studio, in this browser only
 * (no account, nothing sent anywhere).
 *
 * localStorage holds settings and metadata only: algorithm, level, sizes, timings, file names.
 * The data itself (input and output) is never written there. Projects that include data are
 * stored in IndexedDB, and only when you press "Save with data", which asks first.
 */
import type { Stage } from './pipeline';
import { validateStage } from './pipeline';
import { PackError } from './limits';

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export interface Preset {
  id: string;
  name: string;
  /** Workspace settings (algorithm, level, encoding, options). No data. */
  settings: Record<string, string | number | boolean>;
  created: number;
}

export interface SavedPipeline {
  id: string;
  name: string;
  stages: Stage[];
  created: number;
}

export interface HistoryItem {
  id: string;
  when: number;
  op: string;
  detail: string;
  inputBytes: number;
  outputBytes: number;
  ms: number;
}

export interface BenchPreset {
  id: string;
  name: string;
  configs: { algo: string; level?: number }[];
  iterations: number;
  warmup: number;
  created: number;
}

export interface PackState {
  version: 1;
  presets: Preset[];
  pipelines: SavedPipeline[];
  bench: BenchPreset[];
  history: HistoryItem[];
  /** Whether history is recorded at all. */
  keepHistory: boolean;
}

const KEY = 'freetool-pack-v1';
const MAX_HISTORY = 50;
const empty = (): PackState => ({ version: 1, presets: [], pipelines: [], bench: [], history: [], keepHistory: true });

const memory = (): KV => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

const defaultKV = (): KV => {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    /* blocked storage */
  }
  return memory();
};

const id = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const str = (v: unknown, max = 120) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

const cleanSettings = (v: unknown): Record<string, string | number | boolean> => {
  const out: Record<string, string | number | boolean> = {};
  if (!v || typeof v !== 'object') return out;
  for (const [k, x] of Object.entries(v as object).slice(0, 60)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (typeof x === 'string') out[k.slice(0, 40)] = x.slice(0, 200);
    else if (typeof x === 'number' && Number.isFinite(x)) out[k.slice(0, 40)] = x;
    else if (typeof x === 'boolean') out[k.slice(0, 40)] = x;
  }
  return out;
};

/** Parses and validates stored or imported state; drops anything malformed. */
export const sanitizeState = (raw: unknown): PackState => {
  const s = empty();
  if (!raw || typeof raw !== 'object') return s;
  const r = raw as Record<string, unknown>;
  const arr = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []);
  s.keepHistory = r.keepHistory !== false;
  for (const p of arr(r.presets, 100)) {
    const x = p as Record<string, unknown>;
    if (str(x?.name)) s.presets.push({ id: str(x.id, 40) || id(), name: str(x.name), settings: cleanSettings(x.settings), created: num(x.created) });
  }
  for (const p of arr(r.pipelines, 100)) {
    const x = p as Record<string, unknown>;
    try {
      if (str(x?.name) && Array.isArray(x.stages) && x.stages.length <= 50) s.pipelines.push({ id: str(x.id, 40) || id(), name: str(x.name), stages: x.stages.map(validateStage), created: num(x.created) });
    } catch {
      /* skip invalid pipeline */
    }
  }
  for (const p of arr(r.bench, 100)) {
    const x = p as Record<string, unknown>;
    if (!str(x?.name) || !Array.isArray(x.configs)) continue;
    const configs = (x.configs as unknown[]).slice(0, 100).flatMap((c) => {
      const y = c as Record<string, unknown>;
      return typeof y?.algo === 'string' ? [{ algo: str(y.algo, 20), level: typeof y.level === 'number' ? y.level : undefined }] : [];
    });
    s.bench.push({ id: str(x.id, 40) || id(), name: str(x.name), configs, iterations: Math.min(50, Math.max(1, num(x.iterations) || 5)), warmup: Math.min(5, Math.max(0, num(x.warmup))), created: num(x.created) });
  }
  for (const h of arr(r.history, MAX_HISTORY)) {
    const x = h as Record<string, unknown>;
    if (str(x?.op)) s.history.push({ id: str(x.id, 40) || id(), when: num(x.when), op: str(x.op, 40), detail: str(x.detail, 200), inputBytes: num(x.inputBytes), outputBytes: num(x.outputBytes), ms: num(x.ms) });
  }
  return s;
};

export class PackStore {
  private kv: KV;
  constructor(kv: KV = defaultKV()) {
    this.kv = kv;
  }
  load(): PackState {
    try {
      const t = this.kv.getItem(KEY);
      return t ? sanitizeState(JSON.parse(t)) : empty();
    } catch {
      return empty();
    }
  }
  private save(s: PackState) {
    try {
      this.kv.setItem(KEY, JSON.stringify(s));
    } catch {
      /* storage full or blocked: keep working without saving */
    }
  }
  update(fn: (s: PackState) => void): PackState {
    const s = this.load();
    fn(s);
    this.save(s);
    return s;
  }
  addPreset(name: string, settings: Record<string, string | number | boolean>) {
    return this.update((s) => s.presets.unshift({ id: id(), name: name.slice(0, 120), settings: cleanSettings(settings), created: Date.now() }));
  }
  addPipeline(name: string, stages: Stage[]) {
    return this.update((s) => s.pipelines.unshift({ id: id(), name: name.slice(0, 120), stages: stages.map(validateStage), created: Date.now() }));
  }
  addBench(name: string, configs: { algo: string; level?: number }[], iterations: number, warmup: number) {
    return this.update((s) => s.bench.unshift({ id: id(), name: name.slice(0, 120), configs: configs.slice(0, 100), iterations, warmup, created: Date.now() }));
  }
  /** Records metadata of an operation (never the data). */
  record(item: Omit<HistoryItem, 'id' | 'when'>) {
    return this.update((s) => {
      if (!s.keepHistory) return;
      s.history.unshift({ ...item, op: item.op.slice(0, 40), detail: item.detail.slice(0, 200), id: id(), when: Date.now() });
      s.history.length = Math.min(s.history.length, MAX_HISTORY);
    });
  }
  remove(kind: 'presets' | 'pipelines' | 'bench' | 'history', itemId: string) {
    return this.update((s) => {
      (s as unknown as Record<string, { id: string }[]>)[kind] = s[kind].filter((x) => x.id !== itemId);
    });
  }
  setKeepHistory(on: boolean) {
    return this.update((s) => {
      s.keepHistory = on;
      if (!on) s.history = [];
    });
  }
  clearAll() {
    try {
      this.kv.removeItem(KEY);
    } catch {
      /* ignore */
    }
    return empty();
  }
  /** Settings export: presets, pipelines and benchmark configs. History is left out. */
  exportSettings(): string {
    const s = this.load();
    return JSON.stringify({ format: 'freetool-pack-settings', version: 1, presets: s.presets, pipelines: s.pipelines, bench: s.bench }, null, 2);
  }
  importSettings(text: string): { presets: number; pipelines: number; bench: number } {
    if (text.length > 2_000_000) throw new PackError('This settings file is too large.');
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(text);
    } catch {
      throw new PackError('This is not a settings file (not valid JSON).');
    }
    if (j?.format !== 'freetool-pack-settings') throw new PackError('This is not a FreeTool compression settings file.');
    const incoming = sanitizeState({ ...j, history: [] });
    this.update((s) => {
      const merge = <T extends { id: string }>(a: T[], b: T[]) => [...b.filter((x) => !a.some((y) => y.id === x.id)), ...a].slice(0, 100);
      s.presets = merge(s.presets, incoming.presets);
      s.pipelines = merge(s.pipelines, incoming.pipelines);
      s.bench = merge(s.bench, incoming.bench);
    });
    return { presets: incoming.presets.length, pipelines: incoming.pipelines.length, bench: incoming.bench.length };
  }
}

/* ---------------- projects with data (IndexedDB, explicit consent) ---------------- */

export interface Project {
  id: string;
  name: string;
  created: number;
  settings: Record<string, string | number | boolean>;
  /** Named byte blobs (input, output, dictionary). */
  files: { name: string; bytes: Uint8Array }[];
}

const DB = 'freetool-pack';
const open = (): Promise<IDBDatabase> =>
  new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') return rej(new PackError('This browser has no IndexedDB, so projects with data cannot be saved.'));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('projects', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(new PackError('Could not open local storage for projects.'));
  });

const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await open();
  return new Promise<T>((res, rej) => {
    const r = fn(db.transaction('projects', mode).objectStore('projects'));
    r.onsuccess = () => {
      res(r.result);
      db.close();
    };
    r.onerror = () => {
      rej(new PackError(r.error?.name === 'QuotaExceededError' ? 'Not enough browser storage for this project.' : 'Saving the project failed.'));
      db.close();
    };
  });
};

export const saveProject = (p: Omit<Project, 'id' | 'created'>) => {
  const full: Project = { ...p, name: p.name.slice(0, 120), id: id(), created: Date.now() };
  return tx('readwrite', (s) => s.put(full)).then(() => full);
};
export const listProjects = async (): Promise<Omit<Project, 'files'>[]> => {
  const all = (await tx('readonly', (s) => s.getAll())) as Project[];
  return all.map(({ files, ...rest }) => ({ ...rest, size: files.reduce((n, f) => n + f.bytes.length, 0) })).sort((a, b) => b.created - a.created);
};
export const loadProject = (pid: string) => tx('readonly', (s) => s.get(pid)) as Promise<Project | undefined>;
export const deleteProject = (pid: string) => tx('readwrite', (s) => s.delete(pid));
export const clearProjects = () => tx('readwrite', (s) => s.clear());
