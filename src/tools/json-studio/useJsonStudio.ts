'use client';

/*
 * The studio's state. The text in the editor is the source of truth; it is parsed in the worker
 * (debounced, stale answers dropped) into a typed document that the tree, table, graph and
 * every panel read. Edits made in a view become new text through the editor, so one undo
 * history covers typing, tree edits, transforms and repairs alike.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Value } from '@/lib/devdata/value';
import type { Duplicate, Issue, JsonMode } from '@/lib/devdata/json/parse';
import { parseDocument } from '@/lib/devdata/json/parse';
import type { DocStats } from '@/lib/devdata/json/stats';
import type { StringifyOptions } from '@/lib/devdata/json/stringify';
import type { EditorHandle, Marker } from './ui/CodeEditor';
import { run, stopAll } from './worker/client';
import { toast } from '@/store/toastStore';

export type DocMode = 'auto' | JsonMode | 'jsonl';
export type View = 'formatted' | 'tree' | 'table' | 'graph' | 'result';

export interface FormatSettings {
  indent: 2 | 4 | 'tab' | 0 | 1 | 3 | 8;
  sortKeys: false | true | 'natural';
  ascii: boolean;
  bigAsText: boolean;
  inlineArrays: number;
  json5Out: boolean;
}

export const defaultFormat: FormatSettings = { indent: 2, sortKeys: false, ascii: false, bigAsText: false, inlineArrays: 0, json5Out: false };

export const stringifyOptions = (f: FormatSettings): StringifyOptions => ({ indent: f.indent, sortKeys: f.sortKeys, ascii: f.ascii, bigAsText: f.bigAsText, inlineArrays: f.inlineArrays, json5: f.json5Out });

export interface ParseState {
  ok: boolean;
  value: Value | undefined;
  error: Issue | null;
  warnings: Issue[];
  duplicates: Duplicate[];
  stats: DocStats | null;
  exactNumbers: number;
  mode: JsonMode | 'jsonl';
  /** JSONL: lines that failed. */
  lineErrors: { line: number; message: string }[];
  ms: number;
  bytes: number;
}

export interface ResultView {
  title: string;
  text?: string;
  bytes?: Uint8Array;
  language?: string;
  filename?: string;
  mime?: string;
  notes?: string[];
  /** A result that can replace the document (e.g. a transform preview). */
  applyLabel?: string;
  onApply?: () => void;
  /** Custom rendering (diff list, validation report). */
  node?: React.ReactNode;
}

/** JSON Lines? Judged from the first 64 KB only, so typing in a huge document stays fast. */
const quickJsonl = (text: string): boolean => {
  const head = text.slice(0, 65536);
  const lines = head.split(/\r?\n/);
  if (text.length > head.length) lines.pop(); // the last line may be cut
  const full = lines.filter((l) => l.trim()).slice(0, 10);
  return full.length > 1 && full.every((l) => /^\s*[[{"\d-tfn]/.test(l) && parseDocument(l).ok);
};

/** The parse mode; "auto" JSON dialects are told apart in the worker. */
const effectiveMode = (text: string, m: DocMode): JsonMode | 'jsonl' | 'auto' => (m !== 'auto' ? m : quickJsonl(text) ? 'jsonl' : 'auto');

export const useJsonStudio = (initial = '') => {
  const [text, setTextRaw] = useState(initial);
  const [mode, setMode] = useState<DocMode>('auto');
  const [fmt, setFmt] = useState<FormatSettings>(defaultFormat);
  const [parsed, setParsed] = useState<ParseState | null>(null);
  const [parsing, setParsing] = useState(false);
  const [view, setView] = useState<View>('tree');
  const [result, setResultRaw] = useState<ResultView | null>(null);
  const [focus, setFocus] = useState<{ ptr: string; n: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const editor = useRef<EditorHandle>(null);
  const version = useRef(0);
  const textRef = useRef(text);
  textRef.current = text;

  const docMode = useMemo(() => effectiveMode(text, mode), [text, mode]);

  // parse after typing settles (longer pause for big documents)
  useEffect(() => {
    const v = ++version.current;
    if (!text.trim()) {
      setParsed(null);
      setParsing(false);
      return;
    }
    setParsing(true);
    const delay = text.length > 2_000_000 ? 600 : text.length > 200_000 ? 300 : 120;
    const t = setTimeout(async () => {
      const started = performance.now();
      try {
        if (docMode === 'jsonl') {
          const r = await run('parseJsonl', [text], { timeout: 60_000 });
          if (v !== version.current) return;
          const values = r.values as Value[];
          const stats = values.length ? await run('stats', [values, text]) : null;
          if (v !== version.current) return;
          setParsed({
            ok: r.errors.length === 0,
            value: values,
            error: r.errors.length ? { message: `Line ${r.errors[0].line}: ${r.errors[0].message}`, line: r.errors[0].line, column: 1, offset: 0, length: 1, severity: 'error' } : null,
            warnings: [],
            duplicates: [],
            stats,
            exactNumbers: 0,
            mode: 'jsonl',
            lineErrors: r.errors.map((e) => ({ line: e.line, message: e.message })),
            ms: performance.now() - started,
            bytes: text.length,
          });
        } else {
          const r = await run('parse', [text, { mode: docMode, stats: true }], { timeout: 60_000 });
          if (v !== version.current) return;
          setParsed({ ok: r.ok, value: r.value, error: r.error, warnings: r.warnings, duplicates: r.duplicates, stats: r.stats, exactNumbers: r.exactNumbers, mode: r.mode, lineErrors: [], ms: performance.now() - started, bytes: text.length });
        }
      } catch (e) {
        if (v !== version.current) return;
        setParsed({ ok: false, value: undefined, error: { message: (e as Error).message, line: 1, column: 1, offset: 0, length: 1, severity: 'error' }, warnings: [], duplicates: [], stats: null, exactNumbers: 0, mode: docMode === 'auto' ? 'json' : docMode, lineErrors: [], ms: 0, bytes: text.length });
      } finally {
        if (v === version.current) setParsing(false);
      }
    }, delay);
    return () => clearTimeout(t);
  }, [text, docMode]);

  /** The last good document stays visible while the text is being fixed. */
  const lastGood = useRef<Value | undefined>(undefined);
  if (parsed?.ok && parsed.value !== undefined) lastGood.current = parsed.value;
  if (!text.trim()) lastGood.current = undefined;
  const doc = parsed?.ok ? parsed.value : lastGood.current;
  const stale = !!parsed && !parsed.ok && lastGood.current !== undefined;

  const markers = useMemo<Marker[]>(() => {
    if (!parsed) return [];
    const m: Marker[] = [];
    if (parsed.error) m.push({ line: parsed.error.line, column: parsed.error.column, length: parsed.error.length, message: parsed.error.message, severity: 'error' });
    for (const w of parsed.warnings) m.push({ line: w.line, column: w.column, length: w.length, message: w.message, severity: 'warning' });
    for (const d of parsed.duplicates) m.push({ line: d.line, column: d.column, length: d.key.length + 2, message: `Duplicate key "${d.key}": the last one wins in most parsers`, severity: 'warning' });
    for (const e of parsed.lineErrors.slice(1, 200)) m.push({ line: e.line, column: 1, length: 200, message: e.message, severity: 'error' });
    return m;
  }, [parsed]);

  /** Typing in the editor. */
  const onEditorChange = useCallback((t: string) => setTextRaw(t), []);

  /** Replaces the text as an undoable step (through the editor when it is there). */
  const replaceText = useCallback((t: string) => {
    if (editor.current) editor.current.setText(t);
    else setTextRaw(t);
    // Monaco calls onChange itself; the plain editor calls it through setText as well
  }, []);

  /** A view or panel changed the document. */
  const applyDoc = useCallback(
    async (next: Value, label?: string) => {
      try {
        const out = docMode === 'jsonl' && Array.isArray(next) ? await run('toJsonl', [next]) : await run('stringify', [next, stringifyOptions(fmt.indent === 0 ? { ...fmt, indent: 2 } : fmt)]);
        replaceText(out);
        if (label) toast.success(label);
      } catch (e) {
        toast.error((e as Error).message);
      }
    },
    [docMode, fmt, replaceText],
  );

  const showResult = useCallback((r: ResultView) => {
    setResultRaw(r);
    setView('result');
  }, []);

  /** Runs a job with a busy label; errors become a toast and are returned as null. */
  const job = useCallback(async <T>(label: string, fn: () => Promise<T>): Promise<T | null> => {
    setBusy(label);
    try {
      return await fn();
    } catch (e) {
      toast.error((e as Error).message);
      return null;
    } finally {
      setBusy(null);
    }
  }, []);

  const cancel = useCallback(() => {
    stopAll('cancelled');
    setBusy(null);
  }, []);

  /** Shows a node: selects it in the tree and the text. */
  const locate = useCallback(
    async (ptr: string) => {
      setFocus((f) => ({ ptr, n: (f?.n ?? 0) + 1 }));
      if (docMode === 'jsonl') {
        const line = Number(ptr.split('/')[1]);
        if (Number.isInteger(line)) editor.current?.revealLine(line + 1);
        return;
      }
      try {
        const r = await run('parse', [textRef.current, { mode: docMode, positions: true }]);
        if (!r.ok) return;
        const pos = r.positions?.get(ptr);
        if (pos) editor.current?.reveal(pos.key ?? pos.value, pos.end - (pos.key ?? pos.value));
      } catch {
        /* the tree still shows it */
      }
    },
    [docMode],
  );

  return {
    text,
    setText: replaceText,
    onEditorChange,
    mode,
    setMode,
    docMode,
    fmt,
    setFmt,
    parsed,
    parsing,
    doc,
    stale,
    markers,
    view,
    setView,
    result,
    setResult: setResultRaw,
    showResult,
    focus,
    locate,
    applyDoc,
    editor,
    busy,
    job,
    cancel,
  };
};

export type Studio = ReturnType<typeof useJsonStudio>;
