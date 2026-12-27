/*
 * The page's side of the conversion worker: one worker that stays up and keeps documents by
 * version, so edits and the live preview only send what changed. Cancel stops it at once (it is
 * started again on the next call). Without workers, everything runs on the main thread.
 */
import type { ConvertOptions } from '../engine/convert';
import type { Doc } from '../engine/model';
import type { DocRef, FileResult, FromWorker, ToWorker } from './convert.worker';

export class Cancelled extends Error {
  constructor() {
    super('Cancelled');
  }
}

export class ReadError extends Error {
  constructor(
    message: string,
    public unsupported: boolean,
  ) {
    super(message);
  }
}

export interface Converted {
  files: FileResult[];
  zip?: Uint8Array;
  missing: string[];
}

export interface DocInput {
  key: string;
  version: number;
  name: string;
  doc: Doc;
}

/** A message without its id (added when it is sent). */
type Message = ToWorker extends infer T ? (T extends { id: number } ? Omit<T, 'id'> : T) : never;

type Pending = { resolve: (m: FromWorker) => void; reject: (e: Error) => void; progress?: (stage: string, done: number, total: number) => void };

let worker: Worker | null = null;
let ready: Promise<Worker | null> | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();
/** Document versions the worker has. */
const sent = new Map<string, number>();
/** Fonts sent to the worker, to send again after a restart. */
const fontsSent: Extract<ToWorker, { type: 'fonts' }>['files'] = [];
let mainThread = false;

const start = (): Promise<Worker | null> => {
  if (mainThread) return Promise.resolve(null);
  ready ??= new Promise<Worker | null>((resolve) => {
    let w: Worker;
    try {
      w = new Worker(new URL('./convert.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      mainThread = true;
      resolve(null);
      return;
    }
    let started = false;
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.type === 'ready') {
        started = true;
        worker = w;
        resolve(w);
        return;
      }
      const p = pending.get(m.id);
      if (!p) return;
      if (m.type === 'progress') {
        p.progress?.(m.stage, m.done, m.total);
        return;
      }
      pending.delete(m.id);
      p.resolve(m);
    };
    w.onerror = (e) => {
      e.preventDefault();
      if (!started) {
        // a worker that cannot start (old browser, blocked) falls back to the main thread
        mainThread = true;
        ready = null;
        resolve(null);
        return;
      }
      const err = new Error(e.message || 'The conversion stopped unexpectedly.');
      for (const p of pending.values()) p.reject(err);
      pending.clear();
      reset();
    };
  });
  return ready.then(async (w) => {
    // fonts the person added are sent again to a new worker
    if (w && fontsSent.length && !(w as Worker & { _fonts?: boolean })._fonts) {
      (w as Worker & { _fonts?: boolean })._fonts = true;
      const id = nextId++;
      await new Promise<FromWorker>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        w.postMessage({ type: 'fonts', id, files: fontsSent } satisfies ToWorker);
      });
    }
    return w;
  });
};

const reset = () => {
  worker?.terminate();
  worker = null;
  ready = null;
  sent.clear();
};

const call = async (msg: Message, transfer: Transferable[] = [], progress?: Pending['progress'], signal?: AbortSignal): Promise<FromWorker> => {
  const w = await start();
  if (!w) throw new Error('no worker');
  const id = nextId++;
  return new Promise<FromWorker>((resolve, reject) => {
    const stop = () => {
      pending.delete(id);
      // stopping means ending the worker: it may be in the middle of a long conversion
      for (const p of pending.values()) p.reject(new Cancelled());
      pending.clear();
      reset();
      reject(new Cancelled());
    };
    if (signal?.aborted) return stop();
    signal?.addEventListener('abort', stop, { once: true });
    pending.set(id, {
      resolve: (m) => {
        signal?.removeEventListener('abort', stop);
        resolve(m);
      },
      reject: (e) => {
        signal?.removeEventListener('abort', stop);
        reject(e);
      },
      progress,
    });
    w.postMessage({ ...msg, id } as ToWorker, transfer);
  });
};

/** Reads a file into the document model. */
export const readFile = async (file: File): Promise<Doc> => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!mainThread) {
    try {
      const m = await call({ type: 'read', name: file.name, bytes }, [bytes.buffer]);
      if (m.type === 'read') {
        if (m.doc) return m.doc;
        throw new ReadError(m.error ?? 'This file could not be read.', !!m.unsupported);
      }
    } catch (e) {
      if (e instanceof ReadError || e instanceof Cancelled) throw e;
      if (!mainThread) throw e;
    }
  }
  const { readDocument, UnsupportedFile } = await import('../engine/read');
  try {
    return readDocument(new Uint8Array(await file.arrayBuffer()), file.name);
  } catch (e) {
    throw new ReadError(e instanceof Error ? e.message : String(e), e instanceof UnsupportedFile);
  }
};

/** Main-thread copies of what the worker keeps, used when workers are not available. */
const localFonts: import('../engine/fonts').FontFile[] = [];

/** Adds fonts (uploaded or from the device). Returns the faces found and the files that were not fonts. */
export const addFonts = async (files: { name: string; bytes: Uint8Array; from: 'upload' | 'device'; only?: string }[]) => {
  fontsSent.push(...files.map((f) => ({ ...f, bytes: f.bytes.slice() })));
  if (!mainThread) {
    try {
      const m = await call({ type: 'fonts', files });
      if (m.type === 'fonts') return { added: m.added, failed: m.failed };
    } catch (e) {
      if (!mainThread) throw e;
    }
  }
  const { fontFaces } = await import('../engine/fonts');
  const added: { family: string; bold: boolean; italic: boolean; from: string }[] = [];
  const failed: string[] = [];
  for (const f of files) {
    const faces = fontFaces(f.bytes, f.from, f.only);
    if (!faces.length) failed.push(f.name);
    localFonts.push(...faces);
    added.push(...faces.map((x) => ({ family: x.family, bold: x.bold, italic: x.italic, from: x.from })));
  }
  return { added, failed };
};

/** Lets the worker drop documents that were removed. */
export const forget = (keys: string[]) => {
  for (const k of keys) sent.delete(k);
  worker?.postMessage({ type: 'forget', keys } satisfies ToWorker);
};

/**
 * Converts documents: one PDF for all (`combine`) or one per document (several are zipped).
 * `preview` makes a quick draft without compression or password.
 */
export const convertDocs = async (inputs: DocInput[], options: ConvertOptions, o: { combine: boolean; preview: boolean; zipName?: string; onProgress?: Pending['progress']; signal?: AbortSignal }): Promise<Converted> => {
  if (!mainThread) {
    try {
      const docs: DocRef[] = inputs.map((i) => ({ key: i.key, version: i.version, name: i.name, ...(sent.get(i.key) !== i.version && { doc: i.doc }) }));
      const m = await call({ type: 'convert', docs, options, combine: o.combine, preview: o.preview, zipName: o.zipName }, [], o.onProgress, o.signal);
      for (const i of inputs) sent.set(i.key, i.version);
      if (m.type === 'done') return { files: m.files, zip: m.zip, missing: m.missing };
      if (m.type === 'error') {
        // the worker may have lost a document (it was restarted): send everything again once
        if (/changed while/.test(m.message)) {
          for (const i of inputs) sent.delete(i.key);
          return convertDocs(inputs, options, o);
        }
        throw new Error(m.message);
      }
    } catch (e) {
      if (e instanceof Cancelled || !mainThread) throw e;
    }
  }
  return convertHere(inputs, options, o);
};

const convertHere = async (inputs: DocInput[], options: ConvertOptions, o: { combine: boolean; preview: boolean; zipName?: string; onProgress?: Pending['progress']; signal?: AbortSignal }): Promise<Converted> => {
  const [{ convert }, { canvasCodec }, { zipSync }] = await Promise.all([import('../engine/convert'), import('../../merge-pdf/worker/codec'), import('fflate')]);
  const load = (file: string) => fetch(`/fonts/doc/${file}`).then(async (r) => new Uint8Array(await r.arrayBuffer()));
  const missing = new Set<string>();
  const files: FileResult[] = [];
  const groups = o.combine ? [inputs] : inputs.map((i) => [i]);
  for (const group of groups) {
    if (o.signal?.aborted) throw new Cancelled();
    const { bytes, ...info } = await convert(
      group.map((g) => ({ doc: g.doc, name: g.name })),
      options,
      {
        load,
        fonts: localFonts,
        codec: o.preview ? null : canvasCodec(),
        preview: o.preview,
        progress: (s, d, t) => {
          if (o.signal?.aborted) throw new Cancelled();
          o.onProgress?.(s, d, t);
        },
      },
    );
    info.missing.forEach((c) => missing.add(c));
    files.push({ name: `${o.combine && group.length > 1 ? (o.zipName ?? 'documents') : group[0].name}.pdf`, bytes, info });
  }
  const zip = !o.preview && files.length > 1 ? zipSync(Object.fromEntries(files.map((f) => [f.name, [f.bytes, { level: 0 }]]))) : undefined;
  return { files, zip, missing: [...missing] };
};
