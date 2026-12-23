/*
 * The open files. Each keeps its original bytes (a Blob, not copied) so it can be read again with
 * other options, or reopened after Stop. All reading and converting happens in the worker.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { defaultRead, type ReadOptions } from '@/lib/data/options';
import { defaultSteps, type Steps, type View } from '@/lib/data/transform';
import type { Op } from '@/lib/data/ops';
import { Cancelled, WorkError, cancelAll, request, workerGeneration } from '../worker/client';
import type { ResultInfo, SourceInfo } from '../worker/protocol';

export interface Ds {
  key: string;
  name: string;
  size: number;
  file: Blob;
  options: ReadOptions;
  steps: Steps;
  /** The step list (Steps tab). */
  ops: Op[];
  /** Show the data as it is after this step. */
  stopAt?: string;
  view: View;
  status: 'loading' | 'ready' | 'error';
  error?: string;
  /** The error is a size limit (shown with advice). */
  limit?: boolean;
  source?: SourceInfo;
  result?: ResultInfo;
  /** Bumped whenever rows may have changed: the table refetches. */
  version: number;
  /** Edits were lost when work was stopped. */
  editsLost?: boolean;
  /** Unpacked from this archive, with the entries that were left out. */
  from?: { archive: string; skipped: string[] };
}

let counter = 0;
const newKey = () => `d${Date.now().toString(36)}${(counter++).toString(36)}`;

export const useDatasets = () => {
  const [list, setList] = useState<Ds[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [busy, setBusy] = useState(0);
  const listRef = useRef(list);
  useEffect(() => {
    listRef.current = list;
  }, [list]);

  const patch = useCallback((key: string, p: Partial<Ds> | ((d: Ds) => Partial<Ds>)) => {
    setList((l) => l.map((d) => (d.key === key ? { ...d, ...(typeof p === 'function' ? p(d) : p) } : d)));
  }, []);

  const track = useCallback(async <R,>(p: Promise<R>): Promise<R> => {
    setBusy((b) => b + 1);
    try {
      return await p;
    } finally {
      setBusy((b) => b - 1);
    }
  }, []);

  const fail = useCallback(
    (key: string, err: unknown) => {
      if (err instanceof Cancelled) return;
      patch(key, (d) => ({ status: d.source ? 'ready' : 'error', error: err instanceof Error ? err.message : 'Something went wrong.', limit: err instanceof WorkError && err.limit, version: d.version + 1 }));
    },
    [patch],
  );

  const open = useCallback(
    async (d: Pick<Ds, 'key' | 'file' | 'name' | 'options' | 'steps' | 'view' | 'ops' | 'stopAt'>) => {
      patch(d.key, { status: 'loading', error: undefined, limit: false });
      try {
        const r = await track(request<'opened'>({ type: 'open', key: d.key, file: d.file, name: d.name, options: d.options }));
        let result = r.result;
        // steps and view are applied again (a reopened file starts from the defaults)
        result = (await request<'result'>({ type: 'steps', key: d.key, steps: d.steps })).result;
        if (d.ops.length) result = (await request<'result'>({ type: 'ops', key: d.key, ops: d.ops, stopAt: d.stopAt })).result;
        if (d.view.filters.length || d.view.search || d.view.sort) result = (await request<'result'>({ type: 'view', key: d.key, view: d.view })).result;
        patch(d.key, (x) => ({ status: 'ready', source: r.source, result, version: x.version + 1, options: r.source.sheets && !x.options.sheet ? { ...x.options, sheet: r.source.sheets[0] } : x.options }));
      } catch (err) {
        fail(d.key, err);
      }
    },
    [fail, patch, track],
  );

  const addNow = useCallback(
    (files: { file: Blob; name: string; from?: Ds['from'] }[]) => {
      const items: Ds[] = files.map(({ file, name, from }) => ({ key: newKey(), name, size: file.size, file, options: defaultRead(), steps: defaultSteps(), ops: [], view: { filters: [], search: '' }, status: 'loading', version: 0, from }));
      if (!items.length) return;
      setList((l) => [...l, ...items]);
      setActive(items[0].key);
      for (const d of items) void open(d);
    },
    [open],
  );

  /** Adds files; ZIP and GZIP archives are unpacked in the worker (with limits) into their data files. */
  const add = useCallback(
    (files: { file: Blob; name: string }[]) => {
      void (async () => {
        const { shouldUnpack } = await import('@/lib/data/archive');
        const plain: { file: Blob; name: string }[] = [];
        for (const f of files) {
          const head = new Uint8Array(await f.file.slice(0, 4).arrayBuffer());
          if (!shouldUnpack(head, f.name)) {
            plain.push(f);
            continue;
          }
          try {
            const r = await track(request<'unpacked'>({ type: 'unpack', file: f.file, name: f.name }));
            if (!r.files.length) throw new Error(`${f.name} has no data files this tool reads.${r.skipped.length ? ` Left out: ${r.skipped.slice(0, 3).join('; ')}${r.skipped.length > 3 ? '…' : ''}` : ''}`);
            addNow(r.files.map((x, i) => ({ file: new Blob([x.bytes as BlobPart]), name: x.name, from: { archive: f.name, skipped: i === 0 ? r.skipped : [] } })));
          } catch (err) {
            if (err instanceof Cancelled) continue;
            const key = newKey();
            setList((l) => [...l, { key, name: f.name, size: f.file.size, file: f.file, options: defaultRead(), steps: defaultSteps(), ops: [], view: { filters: [], search: '' }, status: 'error', error: err instanceof Error ? err.message : 'This archive could not be opened.', limit: err instanceof WorkError && err.limit, version: 0 }]);
            setActive(key);
          }
        }
        addNow(plain);
      })();
    },
    [addNow, track],
  );

  const remove = useCallback((key: string) => {
    setList((l) => {
      const next = l.filter((d) => d.key !== key);
      setActive((a) => (a === key ? (next[0]?.key ?? null) : a));
      return next;
    });
    void request({ type: 'close', key }).catch(() => undefined);
  }, []);

  const clear = useCallback(() => {
    for (const d of listRef.current) void request({ type: 'close', key: d.key }).catch(() => undefined);
    setList([]);
    setActive(null);
  }, []);

  /** Read again with other options (format, separator, sheet…). Edits are cleared. */
  const setOptions = useCallback(
    (key: string, options: ReadOptions) => {
      const d = listRef.current.find((x) => x.key === key);
      if (!d) return;
      patch(key, { options, editsLost: false });
      void open({ ...d, options });
    },
    [open, patch],
  );

  const run = useCallback(
    async (key: string, f: () => Promise<{ result: ResultInfo }>) => {
      try {
        const { result } = await track(f());
        patch(key, (d) => ({ result, version: d.version + 1, error: undefined }));
        return result;
      } catch (err) {
        fail(key, err);
      }
    },
    [fail, patch, track],
  );

  const setSteps = useCallback(
    (key: string, steps: Steps) => {
      patch(key, { steps });
      return run(key, () => request<'result'>({ type: 'steps', key, steps }));
    },
    [patch, run],
  );

  const setOps = useCallback(
    (key: string, ops: Op[], stopAt?: string) => {
      patch(key, { ops, stopAt });
      return run(key, () => request<'result'>({ type: 'ops', key, ops, stopAt }));
    },
    [patch, run],
  );

  const setView = useCallback(
    (key: string, view: View) => {
      patch(key, { view });
      return run(key, () => request<'result'>({ type: 'view', key, view }));
    },
    [patch, run],
  );

  const edit = useCallback(
    async (key: string, row: number, column: string, text: string): Promise<string | undefined> => {
      try {
        const r = await track(request<'edited'>({ type: 'edit', key, row, column, text }));
        if (r.error) return r.error;
        patch(key, (d) => ({ result: r.result, version: d.version + 1 }));
      } catch (err) {
        fail(key, err);
        return err instanceof Error ? err.message : 'Not saved.';
      }
    },
    [fail, patch, track],
  );

  const undoEdits = useCallback((key: string) => run(key, () => request<'result'>({ type: 'undoEdits', key })), [run]);

  /** Stops whatever is running and opens every file again with its options and steps. */
  const stop = useCallback(() => {
    cancelAll();
    const gen = workerGeneration();
    for (const d of listRef.current) {
      if (workerGeneration() !== gen) break;
      const hadEdits = !!d.result?.edits;
      patch(d.key, { editsLost: hadEdits });
      void open(d);
    }
  }, [open, patch]);

  return { list, active: list.find((d) => d.key === active) ?? null, setActive, busy: busy > 0, add, remove, clear, setOptions, setSteps, setOps, setView, edit, undoEdits, stop, track };
};

export type Datasets = ReturnType<typeof useDatasets>;
