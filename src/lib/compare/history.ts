/*
 * Recent comparisons, kept only when the person turns it on. Stored in this browser's IndexedDB,
 * never sent anywhere. By default only names, mode, settings and the summary are kept; the
 * contents are kept only when "Keep file contents" is also on (text up to 2 MB per side). Old
 * entries are removed beyond the limit, and everything can be cleared at once.
 */

export interface HistoryEntry {
  id: string;
  when: string;
  mode: string;
  nameA: string;
  nameB: string;
  headline: string;
  /** Settings to restore (rules, options). */
  settings: unknown;
  /** Contents, only when the person chose to keep them. */
  textA?: string;
  textB?: string;
  pinned?: boolean;
}

const DB = 'freetool-diff';
const STORE = 'history';
const PREF = 'freetool-diff-history';
export const MAX_ENTRIES = 50;
export const MAX_TEXT = 2 * 1024 * 1024;

export interface HistoryPrefs {
  on: boolean;
  keepContents: boolean;
}

export const readPrefs = (): HistoryPrefs => {
  try {
    const v = JSON.parse(localStorage.getItem(PREF) ?? '{}');
    return { on: v.on === true, keepContents: v.keepContents === true };
  } catch {
    return { on: false, keepContents: false };
  }
};

export const writePrefs = (p: HistoryPrefs) => {
  try {
    localStorage.setItem(PREF, JSON.stringify(p));
  } catch {
    // storage blocked: history simply stays off
  }
};

const open = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('This browser does not allow saving history.'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const s = req.result.createObjectStore(STORE, { keyPath: 'id' });
      s.createIndex('when', 'when');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('History could not be opened.'));
  });

const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> => {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error ?? new Error('Not saved'));
    });
  } finally {
    db.close();
  }
};

export const listHistory = async (): Promise<HistoryEntry[]> => {
  const all = ((await tx<HistoryEntry[]>('readonly', (s) => s.getAll())) ?? []) as HistoryEntry[];
  return all.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.when.localeCompare(a.when));
};

/** Saves an entry when history is on; contents only when that is on too and they are small enough. */
export const saveHistory = async (e: Omit<HistoryEntry, 'id' | 'when'>): Promise<boolean> => {
  const p = readPrefs();
  if (!p.on) return false;
  const keep = p.keepContents && (e.textA?.length ?? 0) <= MAX_TEXT && (e.textB?.length ?? 0) <= MAX_TEXT;
  const entry: HistoryEntry = { ...e, id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, when: new Date().toISOString(), ...(keep ? {} : { textA: undefined, textB: undefined }) };
  await tx('readwrite', (s) => s.put(entry));
  const all = await listHistory();
  const extra = all.filter((x) => !x.pinned).slice(MAX_ENTRIES);
  if (extra.length) await tx('readwrite', (s) => void extra.forEach((x) => s.delete(x.id)));
  return true;
};

export const deleteHistory = (id: string) => tx('readwrite', (s) => s.delete(id));
export const pinHistory = async (id: string, pinned: boolean) => {
  const all = await listHistory();
  const e = all.find((x) => x.id === id);
  if (e) await tx('readwrite', (s) => s.put({ ...e, pinned }));
};
export const clearHistory = () => tx('readwrite', (s) => s.clear());
