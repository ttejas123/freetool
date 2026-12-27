/*
 * Storage for tool-to-tool hand-offs: one record in this browser's IndexedDB (it can hold
 * pictures, unlike sessionStorage). It is read once by the receiving tool and then deleted.
 */
import { HANDOFF_TARGETS, cleanHandoff, type Handoff, type HandoffTarget } from './core';

export * from './core';

const DB = 'freetool-handoff';
const STORE = 'handoff';
const KEY = 'current';

const openDb = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
};

/** Leaves a hand-off for another tool. Returns that tool's route. */
export const sendHandoff = async (h: Omit<Handoff, 'v' | 'at'>): Promise<string> => {
  const record: Handoff = { ...h, v: 1, at: Date.now() };
  await tx('readwrite', (s) => s.put(record, KEY));
  return HANDOFF_TARGETS[h.to];
};

/** Takes the hand-off meant for this tool, if any (it is deleted either way once read). */
export const takeHandoff = async (to: HandoffTarget): Promise<Handoff | null> => {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const raw = await tx('readonly', (s) => s.get(KEY));
    if (!raw) return null;
    const now = Date.now();
    const clean = cleanHandoff(raw, to, now);
    // a hand-off for another tool stays for that tool, unless it has expired or is broken
    const other = (raw as { to?: unknown }).to;
    const keepForOther = !clean && typeof other === 'string' && other !== to && other in HANDOFF_TARGETS && !!cleanHandoff(raw, other as HandoffTarget, now);
    if (!keepForOther) await tx('readwrite', (s) => s.delete(KEY));
    return clean;
  } catch {
    return null;
  }
};

/** Files for handed-off PDFs, so tools can open them like uploads. */
export const handoffFiles = (h: Handoff) => (h.files ?? []).map((f, i) => new File([f], h.fileNames?.[i] || `document-${i + 1}.pdf`, { type: 'application/pdf' }));

/** A File for a handed-off picture, so tools can open it like an upload. */
export const handoffFile = (h: Handoff) => (h.image ? new File([h.image], h.imageName || 'picture', { type: h.image.type }) : null);

const inflight = new Map<HandoffTarget, Promise<Handoff | null>>();
/**
 * takeHandoff, shared by calls that come close together (React mounts effects twice in
 * development; both get the same hand-off instead of the second finding nothing).
 */
export const receiveHandoff = (to: HandoffTarget) => {
  let p = inflight.get(to);
  if (!p) {
    p = takeHandoff(to);
    inflight.set(to, p);
    setTimeout(() => inflight.delete(to), 3000);
  }
  return p;
};
