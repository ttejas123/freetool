'use client';

/*
 * Data Studio: open CSV, JSON, Excel, Parquet, Arrow and more, look through them in a fast table,
 * clean them, and save them as another format. Two ways to work:
 *   Studio — one file at a time: table, tree, columns, cleaning, edits, export options.
 *   Quick convert — many files to one format in one go.
 * Everything runs in a worker on this device; files are never uploaded.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRightLeft, Columns3, FileInput, FileUp, Filter, Info, ListOrdered, Loader2, Search, Settings2, Sparkles, Square, X } from 'lucide-react';
import { zipSync } from 'fflate';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, ToolbarSegment, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { CopyAction } from '@/components/tools/TextKit';
import { fieldClass } from '@/components/tools/Studio';
import { useFilePaste } from '@/hooks/useFilePaste';
import { useToolStore } from '../../store/toolStore';
import { cn } from '@/lib/utils';
import { ACCEPT, WRITABLE, formatInfo, sniffText, type FormatId } from '@/lib/data/formats';
import { defaultWrite } from '@/lib/data/options';
import type { Filter as RowFilter, FilterOp, View } from '@/lib/data/transform';
import { Cancelled, request } from './worker/client';
import type { Exported, TreeNode } from './worker/protocol';
import { Grid } from './ui/Grid';
import { TreeView } from './ui/TreeView';
import { CleanPanel, ColumnsPanel, DetailsPanel, ErrorBox, ExportPanel, FilesPanel, LossList, ReadPanel, formatBytes, type ExportState } from './ui/panels';
import { useDatasets, type Ds } from './ui/useDatasets';
import { poolSize, runBatch, type BatchJob } from './worker/pool';
import { SendTo } from './ui/SendTo';
import { useHandoff } from '@/lib/handoff/useHandoff';
import { parseRecipe, resolveFiles, type Recipe } from '@/lib/data/recipe';
import { StepsPanel } from './ui/StepsPanel';
import { ProfileView } from './ui/ProfileView';
import { SqlView, type SqlResult } from './ui/SqlView';

export const SAMPLE = `name,city,drink,price,member,joined
Asha Rao,Pune,Cold brew,220,true,2024-03-02
Leo Martins,Lisbon,Flat white,180,false,2024-05-19
Mei Chen,Singapore,Masala chai,90,true,2023-11-30
Omar Haddad,Dubai,Iced latte,210,true,2025-01-08
Asha Rao,Pune,Cold brew,220,true,2024-03-02
Sara Lind,Stockholm,Espresso,150,false,2024-09-14`;

const PREVIEW_BYTES = 200_000;
const URL_MAX = 512 * 1024 * 1024;

const outName = (name: string, f: FormatId) => `${name.replace(/\.[^.]+$/, '') || 'data'}.${formatInfo(f).exts[0]}`;

const save = (bytes: Uint8Array, name: string, mime: string) => {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

const OPS: { value: FilterOp; label: string; needs: boolean }[] = [
  { value: 'contains', label: 'contains', needs: true },
  { value: 'equals', label: 'is', needs: true },
  { value: 'not', label: 'is not', needs: true },
  { value: 'gt', label: 'more than', needs: true },
  { value: 'lt', label: 'less than', needs: true },
  { value: 'gte', label: 'at least', needs: true },
  { value: 'lte', label: 'at most', needs: true },
  { value: 'empty', label: 'is empty', needs: false },
  { value: 'filled', label: 'is not empty', needs: false },
];

/** Filters popover for the top bar. */
const Filters = ({ ds, onView }: { ds: Ds; onView: (v: View) => void }) => {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const filters = ds.view.filters;
  const cols = ds.result?.columns ?? [];
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  const set = (next: RowFilter[]) => onView({ ...ds.view, filters: next });
  const [draft, setDraft] = useState<RowFilter[]>(filters);
  const toggle = () => {
    setDraft(filters.length ? filters : cols[0] ? [{ column: cols[0].name, op: 'contains', value: '' }] : []);
    setOpen(!open);
  };
  const sel = 'h-9 rounded-lg border-[1.5px] border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-2 text-sm text-ft-ink dark:text-white min-w-0';
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={toggle} aria-expanded={open} aria-label="Filter rows" className={cn(toolbarSecondary, filters.length && 'border-ft-purple text-ft-purple')}>
        <Filter className="w-4 h-4" />
        <span className="hidden 2xl:inline">{filters.length ? `Filters (${filters.length})` : 'Filter'}</span>
        {filters.length > 0 && <span className="2xl:hidden tabular-nums">{filters.length}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Filters" className="absolute left-0 top-12 z-40 w-[min(92vw,440px)] rounded-2xl border border-gray-200 dark:border-white/15 bg-white dark:bg-[#151515] p-4">
          <div className="space-y-2">
            {draft.map((f, i) => {
              const op = OPS.find((o) => o.value === f.op)!;
              const upd = (p: Partial<RowFilter>) => setDraft(draft.map((x, k) => (k === i ? { ...x, ...p } : x)));
              return (
                <div key={i} className="flex items-center gap-1.5">
                  <select aria-label="Column" value={f.column} onChange={(e) => upd({ column: e.target.value })} className={cn(sel, 'flex-[1.2]')}>
                    {cols.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select aria-label="Condition" value={f.op} onChange={(e) => upd({ op: e.target.value as FilterOp })} className={cn(sel, 'flex-1')}>
                    {OPS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  {op.needs && <input aria-label="Value" value={f.value} onChange={(e) => upd({ value: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && set(draft)} className={cn(sel, 'flex-1 px-2.5')} />}
                  <button type="button" onClick={() => setDraft(draft.filter((_, k) => k !== i))} aria-label="Remove filter" className="w-8 h-8 shrink-0 grid place-items-center rounded-full text-gray-400 hover:text-ft-ink hover:bg-ft-mist dark:hover:bg-white/10">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <button type="button" disabled={!cols.length} onClick={() => setDraft([...draft, { column: cols[0].name, op: 'contains', value: '' }])} className="text-sm font-medium text-ft-purple">
              Add a filter
            </button>
            <span className="flex gap-2">
              {filters.length > 0 && (
                <button
                  type="button"
                  className={cn(toolbarSecondary, 'h-9')}
                  onClick={() => {
                    set([]);
                    setOpen(false);
                  }}
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                className={cn(toolbarPrimary, 'h-9')}
                onClick={() => {
                  set(draft.filter((f) => !OPS.find((o) => o.value === f.op)!.needs || f.value.trim()));
                  setOpen(false);
                }}
              >
                Apply
              </button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

type QuickRow = { key: string; status: 'waiting' | 'working' | 'done' | 'error'; out?: Exported; error?: string; skipped?: { step: number; error: string }[] };
type QuickSteps = { kind: 'own' } | { kind: 'file'; key: string } | { kind: 'recipe'; recipe: Recipe };

export default function DataConverter() {
  const data = useDatasets();
  const ds = data.active;
  const setOutputGlobal = useToolStore((s) => s.setOutput);
  const [mode, setMode] = useState<'studio' | 'quick'>('studio');
  const [show, setShow] = useState<'table' | 'tree' | 'profile' | 'sql' | 'output'>('table');
  const [sqlResult, setSqlResult] = useState<SqlResult | null>(null);
  const queryCount = useRef(0);
  const [tab, setTab] = useState<string | null>('files');
  const [exp, setExp] = useState<ExportState>({ format: 'json', options: defaultWrite(), onlyShown: false });
  const [out, setOut] = useState<{ tag: string; out: Exported } | null>(null);
  const [outErr, setOutErr] = useState<{ tag: string; error: string } | null>(null);
  const [working, setWorking] = useState(false);
  const [note, setNote] = useState('');
  const [tree, setTree] = useState<{ tag: string; row: number; node: TreeNode } | null>(null);
  const [search, setSearch] = useState('');
  const [jump, setJump] = useState<{ row: number; n: number } | undefined>();
  const [jumpText, setJumpText] = useState('');
  const [quick, setQuick] = useState<QuickRow[]>([]);
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickSteps, setQuickSteps] = useState<QuickSteps>({ kind: 'own' });
  const [quickErr, setQuickErr] = useState('');
  const batchStop = useRef<AbortController | null>(null);
  const [dragging, setDragging] = useState(false);

  const flash = useCallback((s: string) => {
    setNote(s);
    window.setTimeout(() => setNote((n) => (n === s ? '' : n)), 3200);
  }, []);

  /* ---------- adding files ---------- */
  const addFiles = useCallback((files: File[]) => data.add(files.map((f) => ({ file: f, name: f.name }))), [data]);
  const addText = useCallback(
    (text: string) => {
      const f = sniffText(text);
      data.add([{ file: new Blob([text], { type: 'text/plain' }), name: `pasted.${formatInfo(f).exts[0]}` }]);
    },
    [data],
  );
  const addUrl = useCallback(
    async (url: string): Promise<string | undefined> => {
      let u: URL;
      try {
        u = new URL(url);
      } catch {
        return 'That is not a full link. It should start with https://';
      }
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'Only http and https links can be opened.';
      try {
        const res = await fetch(u, { credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (!res.ok) return `The site answered ${res.status}${res.statusText ? ` (${res.statusText})` : ''}. Check the link.`;
        const len = Number(res.headers.get('content-length') || 0);
        if (len > URL_MAX) return `This file is ${formatBytes(len)}, more than this tool opens from a link. Download it and open it from your device.`;
        const blob = await res.blob();
        const name = decodeURIComponent(u.pathname.split('/').pop() || '') || 'download';
        data.add([{ file: blob, name }]);
        return undefined;
      } catch {
        return 'The file could not be fetched. Most often the site does not allow other pages to download its files (CORS). Download it yourself, then open it here.';
      }
    },
    [data],
  );

  useFilePaste(addFiles);
  // text sent from another tool (OCR) opens as a file
  useHandoff('data-converter', (h) => {
    if (!h.text) return;
    data.add([{ file: new Blob([h.text], { type: 'text/plain' }), name: h.textName || 'data.txt' }]);
    setMode('studio');
    setShow('table');
  });
  // pasting text anywhere outside a field adds it as data
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('input, textarea, select, [contenteditable="true"]') || t.isContentEditable)) return;
      if (e.clipboardData?.files.length) return;
      const text = e.clipboardData?.getData('text/plain');
      if (text && text.trim() && /[\n,\t:{[<]/.test(text)) {
        e.preventDefault();
        addText(text);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addText]);

  /* ---------- search (debounced) ---------- */
  const activeKey = ds?.key;
  const viewSearch = ds?.view.search ?? '';
  useEffect(() => {
    const t = setTimeout(() => setSearch(viewSearch));
    return () => clearTimeout(t);
  }, [activeKey, viewSearch]);
  useEffect(() => {
    if (!ds || ds.status !== 'ready' || search === ds.view.search) return;
    const t = setTimeout(() => data.setView(ds.key, { ...ds.view, search }), 250);
    return () => clearTimeout(t);
  }, [search, ds, data]);

  /* ---------- export: computed when the Export panel or the output view is open ---------- */
  const tag = ds && ds.status === 'ready' ? `${ds.key}:${ds.version}:${JSON.stringify(exp)}` : '';
  const wantOut = mode === 'studio' && !!tag && (tab === 'export' || show === 'output');
  const runExport = useCallback(
    async (d: Ds, state: ExportState, preview: number) => {
      const r = await request<'exported'>({ type: 'export', key: d.key, format: state.format, options: state.options, preview, all: !state.onlyShown });
      return r.out;
    },
    [],
  );
  useEffect(() => {
    if (!wantOut || !ds || out?.tag === tag || outErr?.tag === tag) return;
    let live = true;
    const t = setTimeout(async () => {
      setWorking(true);
      try {
        const o = await runExport(ds, exp, formatInfo(exp.format).binary ? 0 : PREVIEW_BYTES);
        if (live) setOut({ tag, out: o });
      } catch (err) {
        if (live && !(err instanceof Cancelled)) setOutErr({ tag, error: err instanceof Error ? err.message : 'Could not convert.' });
      } finally {
        if (live) setWorking(false);
      }
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [wantOut, tag, ds, exp, out?.tag, outErr?.tag, runExport]);
  const fresh = out && out.tag === tag ? out.out : null;
  const freshErr = outErr && outErr.tag === tag ? outErr.error : undefined;

  const download = async () => {
    if (!ds || ds.status !== 'ready') return;
    let o = fresh;
    if (!o) {
      setWorking(true);
      try {
        o = await runExport(ds, exp, formatInfo(exp.format).binary ? 0 : PREVIEW_BYTES);
        setOut({ tag, out: o });
      } catch (err) {
        if (!(err instanceof Cancelled)) {
          setOutErr({ tag, error: err instanceof Error ? err.message : 'Could not convert.' });
          setTab('export');
        }
        return;
      } finally {
        setWorking(false);
      }
    }
    const info = formatInfo(exp.format);
    save(o.bytes, outName(ds.name, exp.format), info.mime);
    if (o.preview) setOutputGlobal(o.preview);
    if (o.losses.length) flash(`Saved. ${o.losses.length} ${o.losses.length === 1 ? 'note' : 'notes'} about changed values under Export.`);
  };

  const fullText = fresh && !formatInfo(exp.format).binary && !fresh.previewCut ? (fresh.preview ?? '') : '';

  /* ---------- tree ---------- */
  const treeTag = ds ? `${ds.key}:${ds.version}` : '';
  const openTree = useCallback(
    async (row: number) => {
      if (!ds) return;
      try {
        const r = await request<'tree'>({ type: 'tree', key: ds.key, row });
        setTree({ tag: `${ds.key}:${ds.version}`, row, node: r.node });
        setShow('tree');
      } catch {
        /* closed meanwhile */
      }
    },
    [ds],
  );
  const treeNow = tree && tree.tag === treeTag ? tree : null;
  useEffect(() => {
    // the tree view follows edits and step changes for the same row
    if (show === 'tree' && tree && !treeNow && ds?.status === 'ready' && ds.result && tree.row < ds.result.rows) {
      const t = setTimeout(() => void openTree(tree.row));
      return () => clearTimeout(t);
    }
  }, [show, tree, treeNow, ds, openTree]);

  /* ---------- quick convert ---------- */
  const runQuick = async (only?: string[]) => {
    const ready = data.list.filter((d) => d.status === 'ready' && (!only || only.includes(d.key)));
    if (!ready.length) return;
    setQuickBusy(true);
    setQuick((q) => (only ? q.map((x) => (only.includes(x.key) ? { key: x.key, status: 'waiting' } : x)) : ready.map((d) => ({ key: d.key, status: 'waiting' }))));
    const ctrl = new AbortController();
    batchStop.current = ctrl;
    const from = quickSteps.kind === 'file' ? data.list.find((d) => d.key === quickSteps.key) : undefined;
    const keyOf = (n: string) => data.list.find((d) => d.name === n)?.key;
    const jobs: BatchJob[] = ready.map((d) => {
      const own = quickSteps.kind === 'own' || (from && from.key === d.key);
      const clean = quickSteps.kind === 'recipe' ? quickSteps.recipe.clean : from && !own ? from.steps : d.steps;
      const ops = quickSteps.kind === 'recipe' ? resolveFiles(quickSteps.recipe.steps, keyOf) : from && !own ? from.ops : d.ops;
      // edits and joins live in the page's worker: those files are written from there
      if (own && (d.result?.edits || d.ops.some((o) => !o.off && (o.op === 'join' || o.op === 'union'))))
        return { key: d.key, run: async () => ({ type: 'converted' as const, out: await runExport(d, { ...exp, onlyShown: false }, 0), skipped: [] }) };
      return { key: d.key, req: { type: 'convert', file: d.file, name: d.name, options: d.options, clean, ops, format: exp.format, write: exp.options } };
    });
    const done = new Map<string, Uint8Array>();
    // earlier results are kept when only failed files run again
    for (const q of quick) if (q.status === 'done' && q.out && !only?.includes(q.key)) done.set(q.key, q.out.bytes);
    await runBatch(
      jobs,
      poolSize(),
      (key) => setQuick((q) => q.map((x) => (x.key === key ? { ...x, status: 'working' } : x))),
      (key, r) => {
        if (r.ok) done.set(key, r.reply.out.bytes);
        setQuick((q) => q.map((x) => (x.key === key ? (r.ok ? { key, status: 'done', out: r.reply.out, skipped: r.reply.skipped } : { key, status: 'error', error: r.error }) : x)));
      },
      ctrl.signal,
    );
    setQuickBusy(false);
    if (ctrl.signal.aborted) return;
    const files = data.list.filter((d) => done.has(d.key)).map((d) => ({ name: outName(d.name, exp.format), bytes: done.get(d.key)! }));
    if (files.length === 1) save(files[0].bytes, files[0].name, formatInfo(exp.format).mime);
    else if (files.length > 1) {
      const zip: Record<string, Uint8Array> = {};
      for (const f of files) {
        let n = f.name;
        for (let k = 2; zip[n]; k++) n = f.name.replace(/(\.[^.]+)$/, ` (${k})$1`);
        zip[n] = f.bytes;
      }
      save(zipSync(zip, { level: 0 }), `converted-${exp.format}.zip`, 'application/zip');
    }
  };
  // new files or a new format make earlier quick results stale
  const quickTag = `${exp.format}:${JSON.stringify(exp.options)}:${data.list.map((d) => d.key).join(',')}:${quickSteps.kind === 'own' ? 'own' : quickSteps.kind === 'file' ? quickSteps.key : quickSteps.recipe.name}`;
  const [quickFor, setQuickFor] = useState(quickTag);
  useEffect(() => {
    if (quickFor === quickTag || quickBusy) return;
    const t = setTimeout(() => {
      setQuickFor(quickTag);
      setQuick([]);
    });
    return () => clearTimeout(t);
  }, [quickFor, quickTag, quickBusy]);

  const stop = () => {
    batchStop.current?.abort();
    data.stop();
    setWorking(false);
    setQuickBusy(false);
    flash('Stopped. Your files were opened again.');
  };

  /* ---------- layout ---------- */
  const ready = ds?.status === 'ready' && !!ds.result;
  const panelFor = (content: (d: Ds) => React.ReactNode, empty = 'Open a file first.') => (ds ? content(ds) : <p className="text-sm text-gray-500 dark:text-gray-400">{empty}</p>);

  const tabs = [
    { id: 'files', label: 'Files', icon: FileInput, content: <FilesPanel data={data} onFiles={addFiles} onText={addText} onUrl={addUrl} onSample={() => addText(SAMPLE)} /> },
    { id: 'read', label: 'Read', icon: Settings2, content: panelFor((d) => <ReadPanel key={d.key} ds={d} onChange={(o) => data.setOptions(d.key, o)} />) },
    { id: 'columns', label: 'Columns', icon: Columns3, content: panelFor((d) => (d.result ? <ColumnsPanel ds={d} onSteps={(s) => data.setSteps(d.key, s)} /> : <p className="text-sm text-gray-500">Reading…</p>)) },
    { id: 'clean', label: 'Clean', icon: Sparkles, content: panelFor((d) => <CleanPanel ds={d} onSteps={(s) => data.setSteps(d.key, s)} onUndoEdits={() => data.undoEdits(d.key)} />) },
    {
      id: 'steps',
      label: 'Steps',
      icon: ListOrdered,
      content: panelFor((d) =>
        d.result ? (
          <StepsPanel
            key={d.key}
            ds={d}
            files={data.list.filter((x) => x.key !== d.key && x.status === 'ready' && x.result).map((x) => ({ key: x.key, name: x.name, columns: x.result!.columns.map((c) => c.name) }))}
            onOps={(ops, at) => data.setOps(d.key, ops, at)}
            onClean={(st) => data.setSteps(d.key, st)}
          />
        ) : (
          <p className="text-sm text-gray-500">Reading…</p>
        ),
      ),
    },
    {
      id: 'export',
      label: 'Export',
      icon: ArrowRightLeft,
      content: (
        <>
          <ExportPanel ds={mode === 'studio' ? ds : null} state={exp} onChange={setExp} out={fresh} working={working} error={freshErr} />
          {mode === 'studio' && ready && <SendTo ds={ds!} />}
        </>
      ),
    },
    { id: 'details', label: 'Details', icon: Info, content: panelFor((d) => <DetailsPanel ds={d} />) },
  ];

  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      if (![...e.dataTransfer.types].includes('Files')) return;
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]);
    },
  };

  const emptyStage = (
    <label className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center cursor-pointer">
      <span className="w-14 h-14 rounded-[16px] bg-ft-lilac text-ft-purple grid place-items-center">
        <FileUp className="w-7 h-7" strokeWidth={1.6} />
      </span>
      <span className="text-lg font-semibold tracking-[-0.02em] text-ft-ink dark:text-white">Drop data files here</span>
      <span className="max-w-sm text-sm text-gray-500 dark:text-gray-400">CSV, TSV, JSON, JSON Lines, XML, YAML, Excel, OpenDocument, Parquet, Arrow or Feather. You can also paste data with Ctrl+V.</span>
      <span className="mt-1 flex gap-2">
        <span className={cn(toolbarPrimary, 'pointer-events-none')}>Choose files</span>
        <button
          type="button"
          className={toolbarSecondary}
          onClick={(e) => {
            e.preventDefault();
            addText(SAMPLE);
          }}
        >
          Try a sample
        </button>
      </span>
      <input
        type="file"
        multiple
        accept={ACCEPT}
        className="sr-only"
        onChange={(e) => {
          if (e.target.files?.length) addFiles([...e.target.files]);
          e.target.value = '';
        }}
      />
    </label>
  );

  const withSteps = data.list.filter((d) => d.status === 'ready' && d.ops.some((o) => !o.off));
  const failed = quick.filter((q) => q.status === 'error').map((q) => q.key);
  const quickStage = (
    <div className="absolute inset-0 overflow-auto p-4 sm:p-6">
      <div className="mx-auto max-w-3xl mb-3 flex flex-wrap items-center gap-2">
        <label htmlFor="dc-quick-steps" className="text-sm text-gray-600 dark:text-gray-400">
          Steps
        </label>
        <select
          id="dc-quick-steps"
          value={quickSteps.kind === 'own' ? 'own' : quickSteps.kind === 'file' ? `file:${quickSteps.key}` : 'recipe'}
          onChange={(e) => {
            const v = e.target.value;
            if (v === 'own') setQuickSteps({ kind: 'own' });
            else if (v.startsWith('file:')) setQuickSteps({ kind: 'file', key: v.slice(5) });
          }}
          className={cn(fieldClass, 'h-9 min-w-0 max-w-[260px] px-2.5 text-sm cursor-pointer')}
        >
          <option value="own">Each file's own</option>
          {withSteps.map((d) => (
            <option key={d.key} value={`file:${d.key}`}>
              From {d.name} for all
            </option>
          ))}
          {quickSteps.kind === 'recipe' && <option value="recipe">Recipe: {quickSteps.recipe.name}</option>}
        </select>
        <label className={cn(toolbarSecondary, 'h-9 cursor-pointer')}>
          Load recipe
          <input
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                if (f.size > 2_000_000) throw new Error('This recipe file is too big.');
                setQuickSteps({ kind: 'recipe', recipe: parseRecipe(await f.text()) });
                setQuickErr('');
              } catch (err) {
                setQuickErr(err instanceof Error ? err.message : 'This recipe could not be read.');
              }
            }}
          />
        </label>
        <span className="flex-1" />
        {!quickBusy && failed.length > 0 && (
          <button type="button" className={cn(toolbarSecondary, 'h-9')} onClick={() => void runQuick(failed)}>
            Try {failed.length === 1 ? 'the failed file' : `${failed.length} failed files`} again
          </button>
        )}
      </div>
      {quickErr && <p className="mx-auto max-w-3xl mb-3 text-[13px] text-red-700 dark:text-red-300">{quickErr}</p>}
      <ul className="mx-auto max-w-3xl space-y-2">
        {data.list.map((d) => {
          const q = quick.find((x) => x.key === d.key);
          return (
            <li key={d.key} className="rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/[0.03] px-4 py-3">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold text-ft-ink dark:text-white">{d.name}</p>
                  <p className="truncate text-[13px] text-gray-500 dark:text-gray-400">
                    {d.status === 'loading' ? 'Reading…' : d.status === 'error' ? d.error : d.source ? `${formatInfo(d.source.format).name} · ${d.source.rows.toLocaleString()} ${d.source.rows === 1 ? 'row' : 'rows'} · ${formatBytes(d.size)}` : ''}
                  </p>
                </div>
                <div className="shrink-0 text-right text-[13px]">
                  {q?.status === 'working' && <Loader2 className="w-4 h-4 animate-spin text-ft-purple" aria-label="Converting" />}
                  {q?.status === 'waiting' && <span className="text-gray-400">Waiting</span>}
                  {q?.status === 'done' && q.out && (
                    <span className="text-ft-ink dark:text-white">
                      {outName(d.name, exp.format)} · {formatBytes(q.out.bytes.length)}
                    </span>
                  )}
                  {q?.status === 'error' && <span className="text-red-600 dark:text-red-300">Not converted</span>}
                </div>
                <button type="button" onClick={() => data.remove(d.key)} aria-label={`Remove ${d.name}`} className="w-8 h-8 shrink-0 grid place-items-center rounded-full text-gray-400 hover:text-ft-ink hover:bg-ft-mist dark:hover:bg-white/10">
                  <X className="w-4 h-4" />
                </button>
              </div>
              {q?.status === 'error' && <p className="mt-2 text-[13px] text-red-700 dark:text-red-300">{q.error}</p>}
              {q?.skipped && q.skipped.length > 0 && (
                <p className="mt-2 text-[13px] text-amber-700 dark:text-amber-300">
                  {q.skipped.map((k) => `Step ${k.step} skipped: ${k.error}`).join(' · ')}
                </p>
              )}
              {q?.out && q.out.losses.length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[13px] font-medium text-amber-700 dark:text-amber-300">
                    {q.out.losses.length} {q.out.losses.length === 1 ? 'note' : 'notes'} about changed values
                  </summary>
                  <div className="mt-2">
                    <LossList losses={q.out.losses} />
                  </div>
                </details>
              )}
            </li>
          );
        })}
        <li>
          <label className="flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-gray-300 dark:border-white/20 py-4 text-sm font-semibold text-gray-600 dark:text-gray-300 cursor-pointer hover:border-ft-purple hover:text-ft-purple">
            <FileUp className="w-4 h-4" /> Add more files
            <input
              type="file"
              multiple
              accept={ACCEPT}
              className="sr-only"
              onChange={(e) => {
                if (e.target.files?.length) addFiles([...e.target.files]);
                e.target.value = '';
              }}
            />
          </label>
        </li>
      </ul>
    </div>
  );

  const outputStage = (
    <div className="absolute inset-0 overflow-auto">
      {freshErr ? (
        <p className="p-6 text-sm text-red-700 dark:text-red-300">{freshErr}</p>
      ) : !fresh || working ? (
        <p className="p-6 text-sm text-gray-500 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Converting…
        </p>
      ) : formatInfo(exp.format).binary ? (
        <div className="p-6 max-w-lg">
          <p className="text-[15px] font-semibold text-ft-ink dark:text-white">{outName(ds!.name, exp.format)}</p>
          <p className="mt-1 text-sm text-gray-500">
            {formatBytes(fresh.bytes.length)} · {fresh.rows.toLocaleString()} rows. {formatInfo(exp.format).name} files cannot be shown as text; download to open them in your app.
          </p>
          {fresh.losses.length > 0 && (
            <div className="mt-4">
              <LossList losses={fresh.losses} />
            </div>
          )}
        </div>
      ) : (
        <>
          <pre className="p-4 sm:p-5 font-mono text-[12.5px] leading-relaxed text-ft-ink dark:text-gray-100 whitespace-pre">{fresh.preview}</pre>
          {fresh.previewCut && <p className="px-5 pb-5 text-[13px] text-gray-500">Showing the first {formatBytes(PREVIEW_BYTES)} of {formatBytes(fresh.bytes.length)}. Download for the whole file.</p>}
        </>
      )}
    </div>
  );

  const showRow = (row: number) => {
    if (!ds) return;
    // profile rows are positions in the data; clear search, filters and sorting so they line up
    if (ds.view.search || ds.view.filters.length || ds.view.sort) {
      data.setView(ds.key, { filters: [], search: '' });
      setSearch('');
      flash('Search, filters and sorting were cleared to show that row.');
    }
    setShow('table');
    setJump({ row: row + 1, n: Date.now() });
  };

  let canvas: React.ReactNode;
  if (!data.list.length) canvas = emptyStage;
  else if (mode === 'quick') canvas = quickStage;
  else if (show === 'sql')
    canvas = (
      <SqlView
        data={data}
        result={sqlResult}
        setResult={setSqlResult}
        onOpen={(r) => {
          queryCount.current += 1;
          data.add([{ file: new Blob([r.bytes as BlobPart]), name: `query-${queryCount.current}.arrows` }]);
          setShow('table');
        }}
      />
    );
  else if (!ds) canvas = emptyStage;
  else if (ds.status === 'error' && !ds.source) canvas = <ErrorBox ds={ds} onRemove={() => data.remove(ds.key)} />;
  else if (!ready)
    canvas = (
      <div className="absolute inset-0 grid place-items-center text-sm text-gray-500">
        <span className="flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Reading {ds.name}…
        </span>
      </div>
    );
  else if (show === 'tree')
    canvas = (
      <div className="absolute inset-0 overflow-auto">
        {treeNow ? (
          <TreeView node={treeNow.node} />
        ) : (
          <p className="p-6 text-sm text-gray-500">{tree ? 'Loading…' : 'Select a row in the table, then open Tree to see it with all its nested values. Double-clicking a list or object cell opens it here too.'}</p>
        )}
      </div>
    );
  else if (show === 'output') canvas = outputStage;
  else if (show === 'profile')
    canvas = (
      <div className="absolute inset-0 overflow-auto">
        <ProfileView ds={ds} onRow={showRow} />
      </div>
    );
  else if (ds.result!.shown === 0)
    canvas = (
      <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-gray-500">
        {ds.result!.rows === 0 ? 'This file has no rows.' : 'No rows match your search and filters.'}
      </div>
    );
  else
    canvas = (
      <Grid
        key={ds.key}
        ds={ds}
        onView={(v) => data.setView(ds.key, v)}
        onEdit={(row, column, text) => data.edit(ds.key, row, column, text)}
        onTree={(row) => void openTree(row)}
        onNote={flash}
        jump={jump}
      />
    );

  const studioToolbar = (ready || (show === 'sql' && data.list.length > 0)) && (
    <>
      <ToolbarSegment
        label="View"
        value={show}
        onChange={(v) => {
          setShow(v);
          if (v === 'tree' && !treeNow) void openTree(tree?.row ?? 0);
        }}
        options={[
          { value: 'table', label: 'Table' },
          { value: 'tree', label: 'Tree', title: 'A row with its nested values' },
          { value: 'profile', label: 'Profile', title: 'Counts and checks for every column' },
          { value: 'sql', label: 'SQL', title: 'Query all open files with SQL' },
          { value: 'output', label: 'Output', title: 'The converted file' },
        ]}
      />
      {show === 'table' && ready && (
        <>
          <label className="relative">
            <span className="sr-only">Search rows</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" className={cn(fieldClass, 'h-10 w-28 xl:w-40 pl-9 pr-3 text-sm')} />
          </label>
          <Filters key={ds!.key} ds={ds!} onView={(v) => data.setView(ds!.key, v)} />
        </>
      )}
    </>
  );

  const formatSelect = (
    <label className="relative">
      <span className="sr-only">Save as</span>
      <select value={exp.format} onChange={(e) => setExp({ ...exp, format: e.target.value as FormatId })} className={cn(fieldClass, 'h-10 w-[132px] pl-3 pr-3 text-sm cursor-pointer')}>
        {WRITABLE.map((f) => (
          <option key={f.id} value={f.id}>
            To {f.name}
          </option>
        ))}
      </select>
    </label>
  );

  const busy = data.busy || working || quickBusy;
  const readyCount = data.list.filter((d) => d.status === 'ready').length;

  const footer = (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
      <span role="status" aria-live="polite" className="min-w-0 truncate">
        {note ||
          (mode === 'quick'
            ? quickBusy && quick.length
              ? `Converting · ${quick.filter((q) => q.status === 'done' || q.status === 'error').length} of ${quick.length} done`
              : data.list.length
              ? `${readyCount} of ${data.list.length} files ready · converted on your device, never uploaded`
              : 'Converted on your device. Your files are never uploaded.'
            : ready
              ? `${ds!.result!.shown !== ds!.result!.rows ? `${ds!.result!.shown.toLocaleString()} of ` : ''}${ds!.result!.rows.toLocaleString()} ${ds!.result!.rows === 1 ? 'row' : 'rows'} · ${ds!.result!.columns.length} ${ds!.result!.columns.length === 1 ? 'column' : 'columns'}${ds!.result!.edits ? ` · ${ds!.result!.edits} edited` : ''}${ds!.stopAt ? ` · after step ${ds!.ops.findIndex((o) => o.id === ds!.stopAt) + 1}` : ds!.ops.some((o) => !o.off) ? ` · ${ds!.ops.filter((o) => !o.off).length} steps` : ''}`
              : 'Converted on your device. Your files are never uploaded.')}
      </span>
      <span className="flex items-center gap-2">
        {busy && (
          <button type="button" onClick={stop} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-medium text-gray-600 hover:bg-ft-mist hover:text-ft-ink dark:text-gray-300 dark:hover:bg-white/10">
            <Square className="w-3.5 h-3.5" /> Stop
          </button>
        )}
        {mode === 'studio' && ready && show === 'table' && ds!.result!.shown > 50 && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const n = Math.floor(Number(jumpText));
              if (n >= 1) setJump({ row: n, n: Date.now() });
            }}
            className="flex items-center gap-1.5"
          >
            <label htmlFor="dc-jump" className="text-[13px]">
              Go to row
            </label>
            <input id="dc-jump" type="number" min={1} max={ds!.result!.shown} value={jumpText} onChange={(e) => setJumpText(e.target.value)} className="h-7 w-24 rounded-md border border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-2 text-[13px] text-ft-ink dark:text-white" />
          </form>
        )}
      </span>
    </div>
  );

  const textFormat = !formatInfo(exp.format).binary;

  return (
    <div className="w-full">
      <SEOHelmet
        title="Data Converter — CSV, JSON, Excel, Parquet, Arrow, XML and more"
        description="Open and convert CSV, TSV, JSON, JSON Lines, XML, YAML, Excel, OpenDocument, Parquet, Arrow and Feather. View large files in a fast table, clean, edit and export with every digit kept. Runs in your browser."
      />
      <div {...dropProps} className="relative">
        <Editor
          hints="info"
          fill
          aspect={16 / 10}
          tab={tab}
          onTab={setTab}
          tabs={tabs}
          toolbar={
            <>
              <ToolbarSegment
                label="Mode"
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'studio', label: 'Studio', title: 'View, clean and convert one file' },
                  { value: 'quick', label: 'Quick', title: 'Quick convert: many files to one format at once' },
                ]}
              />
              {mode === 'studio' ? studioToolbar : null}
            </>
          }
          actions={
            <>
              {formatSelect}
              {mode === 'studio' ? (
                <>
                  {textFormat && fullText && <CopyAction text={fullText} primary={false} />}
                  <button type="button" onClick={download} disabled={!ready || working} className={toolbarPrimary}>
                    {working ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4 rotate-180" />}
                    Download
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => void runQuick()} disabled={!readyCount || quickBusy} className={toolbarPrimary}>
                  {quickBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4 rotate-180" />}
                  {readyCount > 1 ? `Convert ${readyCount} files` : 'Convert'}
                </button>
              )}
            </>
          }
          canvas={canvas}
          canvasClassName="bg-white dark:bg-[#0b0b0b]"
          footer={footer}
        />
        {dragging && (
          <div className="pointer-events-none absolute inset-0 z-50 rounded-[24px] border-2 border-dashed border-ft-purple bg-ft-lilac/70 dark:bg-ft-purple/20 grid place-items-center">
            <span className="rounded-2xl bg-white dark:bg-[#151515] px-5 py-3 text-[15px] font-semibold text-ft-ink dark:text-white">Drop to open</span>
          </div>
        )}
      </div>
    </div>
  );
}
