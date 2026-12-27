'use client';

/*
 * JSON Studio: one workspace behind every JSON route (formatter, viewer, compare, schema,
 * query, code, transform, converter). Each route opens it with its own panel and view, so the
 * tools share one engine, one editor and one undo history instead of being copies.
 *
 *   ┌ panels ┬──────────────── stage (fills the screen) ───────────────────┐
 *   │ Format │ toolbar: undo · format · find · layout           actions    │
 *   │ Query  │ ┌─ editor (raw text) ──────┬─ Formatted│Tree│Table│Graph│Result ┐
 *   │ Schema │ │ Monaco, markers, folding │                                 │
 *   │ …      │ └──────────────────────────┴─────────────────────────────────┘
 *   └────────┴ status: valid · size · dialect · busy/stop ───────────────────┘
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Braces,
  Code2,
  Columns2,
  FileJson,
  FolderOpen,
  GitCompare,
  Loader2,
  PanelLeft,
  PanelRight,
  Redo2,
  Search,
  ShieldCheck,
  Square,
  Undo2,
  WandSparkles,
  WrapText,
} from 'lucide-react';
import { Editor, toolbarSecondary, type EditorTab } from '@/components/tools/Editor';
import { cn } from '@/lib/utils';
import { useHandoff } from '@/lib/handoff/useHandoff';
import { useToolStore } from '@/store/toolStore';
import { convFormatFromName, CONV_FORMATS } from '@/lib/devdata/convert';
import { formatBytes } from '@/lib/devdata/json/stats';
import { useJsonStudio, stringifyOptions, type View } from './useJsonStudio';
import { run } from './worker/client';
import { CodeEditor } from './ui/CodeEditor';
import { TreeView } from './ui/TreeView';
import { TableView } from './ui/TableView';
import { GraphView } from './ui/GraphView';
import { ResultPane } from './ui/ResultPane';
import { FormatPanel } from './ui/panels/FormatPanel';
import { QueryPanel } from './ui/panels/QueryPanel';
import { SchemaPanel } from './ui/panels/SchemaPanel';
import { ComparePanel } from './ui/panels/ComparePanel';
import { TransformPanel } from './ui/panels/TransformPanel';
import { CodePanel } from './ui/panels/CodePanel';
import { ConvertPanel } from './ui/panels/ConvertPanel';
import { StatsPanel } from './ui/panels/StatsPanel';
import { FilePanel } from './ui/panels/FilePanel';
import { SAMPLES } from './samples';
import { toast } from '@/store/toastStore';
import { errMsg } from './ui/bits';

export type PanelId = 'format' | 'query' | 'schema' | 'compare' | 'transform' | 'code' | 'convert' | 'stats' | 'file';

const VIEWS: { id: View; label: string }[] = [
  { id: 'tree', label: 'Tree' },
  { id: 'table', label: 'Table' },
  { id: 'graph', label: 'Graph' },
  { id: 'formatted', label: 'Formatted' },
  { id: 'result', label: 'Result' },
];

type Layout = 'split' | 'editor' | 'view';

export interface JsonStudioProps {
  panel?: PanelId;
  view?: View;
  codeTarget?: string;
}

export default function JsonStudio({ panel = 'format', view: initialView = 'tree', codeTarget }: JsonStudioProps) {
  const s = useJsonStudio('');
  const [layout, setLayout] = useState<Layout>('split');
  const [split, setSplit] = useState(0.5);
  const [wrap, setWrap] = useState(false);
  const [formatted, setFormatted] = useState('');
  const [schemaText, setSchemaText] = useState('');
  const [editorSchema, setEditorSchema] = useState<unknown>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  // first view of this route
  useEffect(() => {
    s.setView(initialView);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // hand-offs: from another tool's "Open in…" (IndexedDB) or the tool chainer (store)
  useHandoff('json-formatter', (h) => {
    if (h.text) s.setText(h.text);
  });
  const currentInput = useToolStore((x) => x.currentInput);
  const sourceToolId = useToolStore((x) => x.sourceToolId);
  const setInputGlobal = useToolStore((x) => x.setInput);
  const setSourceToolGlobal = useToolStore((x) => x.setSourceTool);
  const setOutputGlobal = useToolStore((x) => x.setOutput);
  useEffect(() => {
    if (currentInput && sourceToolId === 'json-formatter') {
      s.setText(currentInput);
      setInputGlobal(null);
      setSourceToolGlobal(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentInput, sourceToolId]);
  useEffect(() => {
    setOutputGlobal(s.parsed?.ok ? s.text : null);
  }, [s.parsed?.ok, s.text, setOutputGlobal]);

  // the formatted view follows the document and the format settings
  useEffect(() => {
    if (s.view !== 'formatted' || s.doc === undefined) return;
    let live = true;
    void run('stringify', [s.doc, stringifyOptions(s.fmt.indent === 0 ? { ...s.fmt, indent: 2 } : s.fmt)])
      .then((t) => live && setFormatted(t))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [s.view, s.doc, s.fmt]);

  const openFile = async (f: File) => {
    if (f.size > 200 * 1024 * 1024) return toast.error('This file is larger than 200 MB.');
    const fmt = convFormatFromName(f.name);
    try {
      if (!fmt || fmt === 'json' || fmt === 'jsonl' || /\.(json5|jsonc|txt|geojson|map)$/i.test(f.name)) {
        s.setText(await f.text());
        return;
      }
      const info = CONV_FORMATS.find((x) => x.id === fmt)!;
      const input = info.binary ? new Uint8Array(await f.arrayBuffer()) : await f.text();
      const r = await run('toJson', [input, fmt, {}], { timeout: 60_000 });
      s.setText(await run('stringify', [r.value, { indent: 2 }]));
      toast.success(`Converted ${info.name} to JSON`);
      if (info.lossyIn || r.notes.length) s.setResult({ title: `Opened ${f.name}`, notes: [...(info.lossyIn ? [info.lossyIn] : []), ...r.notes], text: '' });
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const onSplitDrag = (e: React.PointerEvent) => {
    const el = stage.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const move = (ev: PointerEvent) => setSplit(Math.min(0.8, Math.max(0.2, (ev.clientX - r.left) / r.width)));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    e.preventDefault();
  };

  const tabs: EditorTab[] = useMemo(
    () => [
      { id: 'format', label: 'Format', icon: WandSparkles, content: <FormatPanel s={s} /> },
      { id: 'query', label: 'Query', icon: Search, content: <QueryPanel s={s} /> },
      { id: 'schema', label: 'Schema', icon: ShieldCheck, content: <SchemaPanel s={s} schemaText={schemaText} setSchemaText={setSchemaText} onSchema={setEditorSchema} /> },
      { id: 'compare', label: 'Compare', icon: GitCompare, content: <ComparePanel s={s} /> },
      { id: 'transform', label: 'Transform', icon: ArrowLeftRight, content: <TransformPanel s={s} /> },
      { id: 'code', label: 'Code', icon: Code2, content: <CodePanel s={s} initialTarget={codeTarget} /> },
      { id: 'convert', label: 'Convert', icon: Braces, content: <ConvertPanel s={s} /> },
      { id: 'stats', label: 'Stats', icon: BarChart3, content: <StatsPanel s={s} /> },
      { id: 'file', label: 'File', icon: FolderOpen, content: <FilePanel s={s} onPickFile={() => fileInput.current?.click()} /> },
    ],
     
    [s, schemaText, codeTarget],
  );

  const p = s.parsed;
  const tb = cn(toolbarSecondary, 'h-9 px-2.5');
  const icon = 'w-4 h-4';

  const viewBody = () => {
    if (s.view === 'result') return <ResultPane r={s.result} wrap={wrap} />;
    if (s.doc === undefined)
      return (
        <div className="absolute inset-0 grid place-items-center p-6 text-center">
          <div className="max-w-sm">
            <FileJson className="mx-auto w-10 h-10 text-ft-purple" strokeWidth={1.5} />
            <p className="mt-3 text-[15px] font-semibold text-ft-ink dark:text-white">{p && !p.ok ? 'Fix the error to see this view' : 'Paste JSON on the left, or drop a file'}</p>
            <p className="mt-1 text-[13px] text-gray-500 dark:text-gray-400">JSON, JSON5, JSON with comments and JSON Lines. YAML, XML, CSV and Excel files are converted.</p>
            {!s.text.trim() && (
              <button type="button" className={cn(tb, 'mt-4')} onClick={() => s.setText(SAMPLES[0].text)}>
                Try an example
              </button>
            )}
          </div>
        </div>
      );
    if (s.view === 'tree') return <TreeView doc={s.doc} onChange={(v, label) => void s.applyDoc(v, label)} focusRequest={s.focus} />;
    if (s.view === 'table') return <TableView doc={s.doc} onChange={(v, label) => void s.applyDoc(v, label)} />;
    if (s.view === 'graph')
      return (
        <GraphView
          doc={s.doc}
          onSelect={(ptr) => {
            s.setView('tree');
            void s.locate(ptr);
          }}
        />
      );
    return <CodeEditor value={formatted} language="json" readOnly wrap={wrap} ariaLabel="Formatted document" />;
  };

  const status = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1" aria-live="polite">
      {!s.text.trim() ? (
        <span>Empty</span>
      ) : s.parsing ? (
        <span className="inline-flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking…
        </span>
      ) : p?.ok ? (
        <span className="text-emerald-700 dark:text-emerald-300 font-medium">✓ Valid {p.mode === 'jsonl' ? 'JSON Lines' : p.mode.toUpperCase()}</span>
      ) : p ? (
        <button type="button" className="text-red-700 dark:text-red-300 font-medium hover:underline text-left" onClick={() => p.error && s.editor.current?.revealLine(p.error.line, p.error.column)}>
          ✕ Line {p.error?.line}, col {p.error?.column}: {p.error?.message}
        </button>
      ) : null}
      {p?.stats && (
        <span>
          {formatBytes(p.stats.bytes)} · {p.stats.nodes.toLocaleString()} values · depth {p.stats.maxDepth}
        </span>
      )}
      {p && p.duplicates.length > 0 && <span className="text-amber-700 dark:text-amber-300">{p.duplicates.length} duplicate keys</span>}
      {s.busy && (
        <span className="inline-flex items-center gap-2 ml-auto">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-ft-purple" /> {s.busy}…
          <button type="button" onClick={s.cancel} className="inline-flex items-center gap-1 rounded-md border border-gray-200 dark:border-white/15 px-2 py-0.5 text-[12px] hover:border-gray-900 dark:hover:border-white">
            <Square className="w-3 h-3" /> Stop
          </button>
        </span>
      )}
    </div>
  );

  return (
    <Editor
      rail="top"
      fill
      hints="info"
      aspect={1}
      tabs={tabs}
      defaultTab={panel}
      toolbar={
        <>
          <button type="button" className={tb} onClick={() => s.editor.current?.undo()} aria-label="Undo" title="Undo (Ctrl+Z)">
            <Undo2 className={icon} />
          </button>
          <button type="button" className={tb} onClick={() => s.editor.current?.redo()} aria-label="Redo" title="Redo (Ctrl+Y)">
            <Redo2 className={icon} />
          </button>
          <button
            type="button"
            className={tb}
            disabled={!p?.ok}
            title="Format with the current settings"
            onClick={() =>
              void s.job('Formatting', async () => {
                if (!p?.ok || p.value === undefined) return;
                s.setText(p.mode === 'jsonl' ? await run('toJsonl', [p.value as never]) : await run('stringify', [p.value, stringifyOptions(s.fmt.indent === 0 ? { ...s.fmt, indent: 2 } : s.fmt)]));
              })
            }
          >
            Format
          </button>
          <button type="button" className={tb} disabled={!p?.ok} title="Remove all spaces" onClick={() => void s.job('Minifying', async () => p?.ok && p.value !== undefined && s.setText(await run('stringify', [p.value, { indent: 0 }])))}>
            Minify
          </button>
          <button type="button" className={tb} onClick={() => s.editor.current?.replace()} aria-label="Find and replace" title="Find and replace (Ctrl+H)">
            <Search className={icon} />
          </button>
          <button type="button" className={cn(tb, wrap && 'border-ft-purple text-ft-purple')} onClick={() => setWrap(!wrap)} aria-pressed={wrap} aria-label="Wrap long lines" title="Wrap long lines">
            <WrapText className={icon} />
          </button>
          <span className="hidden md:inline-flex rounded-xl bg-ft-mist dark:bg-white/5 p-1" role="group" aria-label="Layout">
            {(
              [
                ['editor', PanelLeft, 'Editor only'],
                ['split', Columns2, 'Editor and view'],
                ['view', PanelRight, 'View only'],
              ] as const
            ).map(([id, I, label]) => (
              <button key={id} type="button" aria-pressed={layout === id} aria-label={label} title={label} onClick={() => setLayout(id)} className={cn('h-8 w-9 grid place-items-center rounded-lg', layout === id ? 'bg-white dark:bg-white/15 ring-1 ring-gray-200 dark:ring-white/10' : 'text-gray-500')}>
                <I className={icon} />
              </button>
            ))}
          </span>
        </>
      }
      footer={status}
      canvas={
        <div
          ref={stage}
          className="absolute inset-0 flex flex-col md:flex-row"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
              setDragOver(true);
            }
          }}
          onDragLeave={(e) => e.currentTarget === e.target && setDragOver(false)}
          onDrop={(e) => {
            const f = e.dataTransfer.files[0];
            setDragOver(false);
            if (f) {
              e.preventDefault();
              void openFile(f);
            }
          }}
        >
          <input
            ref={fileInput}
            type="file"
            className="sr-only"
            accept=".json,.json5,.jsonc,.jsonl,.ndjson,.geojson,.yaml,.yml,.xml,.toml,.csv,.tsv,.xlsx,.xls,.parquet,.msgpack,.bson,.cbor,.md,.html,.txt,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void openFile(f);
              e.target.value = '';
            }}
          />
          {layout !== 'view' && (
            <section aria-label="JSON text" className="relative min-h-[45%] md:min-h-0 flex-1 md:flex-none border-b md:border-b-0 border-gray-100 dark:border-white/10" style={layout === 'split' ? { flexBasis: `${split * 100}%` } : { flex: 1 }}>
              <CodeEditor
                ref={s.editor}
                value={s.text}
                onChange={s.onEditorChange}
                language={p?.mode === 'json5' ? 'javascript' : 'json'}
                markers={s.markers}
                schema={editorSchema ?? undefined}
                wrap={wrap}
                ariaLabel="JSON editor"
                placeholder="Paste or type JSON, or drop a file…"
              />
            </section>
          )}
          {layout === 'split' && (
            <div role="separator" aria-orientation="vertical" aria-label="Resize panes" tabIndex={0} onPointerDown={onSplitDrag} onKeyDown={(e) => (e.key === 'ArrowLeft' ? setSplit((x) => Math.max(0.2, x - 0.05)) : e.key === 'ArrowRight' ? setSplit((x) => Math.min(0.8, x + 0.05)) : null)} className="hidden md:block w-1.5 shrink-0 cursor-col-resize bg-gray-100 dark:bg-white/10 hover:bg-ft-purple/40 focus-visible:bg-ft-purple/60 outline-none" />
          )}
          {layout !== 'editor' && (
            <section aria-label="Document views" className="relative flex-1 min-h-[50%] md:min-h-0 min-w-0 flex flex-col">
              <div role="tablist" aria-label="View" className="flex items-center gap-1 overflow-x-auto px-2 py-1.5 border-b border-gray-100 dark:border-white/10">
                {VIEWS.map((v) => (
                  <button key={v.id} role="tab" type="button" aria-selected={s.view === v.id} onClick={() => s.setView(v.id)} className={cn('h-8 rounded-lg px-3 text-[13px] font-medium whitespace-nowrap', s.view === v.id ? 'bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet' : 'text-gray-600 dark:text-gray-400 hover:text-ft-ink dark:hover:text-white')}>
                    {v.label}
                    {v.id === 'result' && s.result && s.view !== 'result' && <span className="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-ft-purple align-middle" />}
                  </button>
                ))}
                {s.stale && <span className="ml-auto pr-1 text-[11.5px] text-amber-700 dark:text-amber-300 whitespace-nowrap">showing last valid version</span>}
              </div>
              <div role="tabpanel" className="relative flex-1 min-h-0">
                {viewBody()}
              </div>
            </section>
          )}
          {dragOver && (
            <div className="pointer-events-none absolute inset-2 z-20 grid place-items-center rounded-xl border-2 border-dashed border-ft-purple bg-ft-lilac/70 dark:bg-ft-purple/20 text-[15px] font-semibold text-ft-purple">
              Drop to open
            </div>
          )}
        </div>
      }
    />
  );
}
