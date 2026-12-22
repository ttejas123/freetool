'use client';

/*
 * SQL: every open file is a table in DuckDB, running in this tab's worker. DuckDB is locked down
 * before any query (no file system, no network, no extensions, settings locked), so a query can
 * only read the open files. Results can be opened as a new file to look through and export.
 */
import React, { Suspense, useEffect, useRef, useState } from 'react';
import { History, Loader2, Play } from 'lucide-react';
import { toolbarPrimary } from '@/components/tools/Editor';
import { smallButton } from '@/components/tools/PanelControls';
import { fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { tableName } from '@/lib/data/sql';
import { Cancelled, request } from '../worker/client';
import type { ColumnInfo } from '../worker/protocol';
import type { Datasets } from './useDatasets';

const Monaco = React.lazy(() => import('@monaco-editor/react'));

const HISTORY = 'ft-data-sql-history';
const readHistory = (): string[] => {
  try {
    const h = JSON.parse(localStorage.getItem(HISTORY) || '[]');
    return Array.isArray(h) ? h.filter((x) => typeof x === 'string').slice(0, 30) : [];
  } catch {
    return [];
  }
};

const quote = (n: string) => (/^[a-z_][a-z0-9_]*$/.test(n) ? n : `"${n.replace(/"/g, '""')}"`);

export interface SqlResult {
  sql: string;
  bytes: Uint8Array;
  rows: number;
  columns: ColumnInfo[];
  cells: (string | null)[][];
  ms: number;
}

type Monacoish = {
  languages: {
    registerCompletionItemProvider: (lang: string, p: unknown) => { dispose: () => void };
    CompletionItemKind: { Field: number; Struct: number; Keyword: number };
  };
  KeyMod: { CtrlCmd: number };
  KeyCode: { Enter: number };
};
type EditorLike = { addCommand: (k: number, f: () => void) => void; getValue: () => string };

export const SqlView = ({ data, onOpen, result, setResult }: { data: Datasets; onOpen: (r: SqlResult) => void; result: SqlResult | null; setResult: (r: SqlResult | null) => void }) => {
  const ready = data.list.filter((d) => d.status === 'ready' && d.result);
  const taken = new Set<string>();
  const tables = ready.map((d) => ({ key: d.key, file: d.name, name: tableName(d.name, taken), columns: d.result!.columns }));
  const first = tables[0];
  const [sql, setSql] = useState(() => (first ? `SELECT *\nFROM ${first.name}\nLIMIT 100` : 'SELECT 42 AS answer'));
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [dark, setDark] = useState(false);
  const schema = useRef(tables);
  const runRef = useRef<() => void>(() => undefined);
  const provider = useRef<{ dispose: () => void } | null>(null);

  useEffect(() => {
    schema.current = tables;
  });
  useEffect(() => {
    const t = setTimeout(() => {
      setHistory(readHistory());
      setDark(document.documentElement.classList.contains('dark'));
    });
    return () => {
      clearTimeout(t);
      provider.current?.dispose();
    };
  }, []);

  const run = async (text = sql) => {
    const q = text.trim();
    if (!q || running) return;
    setRunning(true);
    setError('');
    try {
      const r = await data.track(request<'sqlResult'>({ type: 'sql', sql: q, tables: schema.current.map((t) => ({ key: t.key, name: t.name })) }));
      setResult({ sql: q, bytes: r.bytes, rows: r.rows, columns: r.columns, cells: r.cells, ms: r.ms });
      const h = [q, ...readHistory().filter((x) => x !== q)].slice(0, 30);
      try {
        localStorage.setItem(HISTORY, JSON.stringify(h));
      } catch {
        /* private mode: history is just not kept */
      }
      setHistory(h);
    } catch (e) {
      if (e instanceof Cancelled) setError('Stopped.');
      else setError(e instanceof Error ? e.message : 'The query did not run.');
    } finally {
      setRunning(false);
    }
  };
  useEffect(() => {
    runRef.current = () => void run();
  });

  const mount = (editor: EditorLike, monaco: Monacoish) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => runRef.current());
    provider.current?.dispose();
    provider.current = monaco.languages.registerCompletionItemProvider('sql', {
      triggerCharacters: ['.', ' ', '"'],
      provideCompletionItems: (model: { getWordUntilPosition: (p: unknown) => { startColumn: number; endColumn: number }; getLineContent: (n: number) => string }, position: { lineNumber: number; column: number }) => {
        const word = model.getWordUntilPosition(position);
        const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn };
        const before = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
        const dot = before.match(/("?)([A-Za-z0-9_]+)\1\.\w*$/);
        const K = monaco.languages.CompletionItemKind;
        const ts = schema.current;
        if (dot) {
          const t = ts.find((x) => x.name === dot[2]);
          if (t) return { suggestions: t.columns.map((c) => ({ label: c.name, kind: K.Field, insertText: quote(c.name), detail: c.type, range })) };
        }
        return {
          suggestions: [
            ...ts.map((t) => ({ label: t.name, kind: K.Struct, insertText: t.name, detail: t.file, range })),
            ...ts.flatMap((t) => t.columns.map((c) => ({ label: c.name, kind: K.Field, insertText: quote(c.name), detail: `${t.name} · ${c.type}`, range }))),
            ...['SELECT', 'FROM', 'WHERE', 'GROUP BY', 'ORDER BY', 'HAVING', 'LIMIT', 'JOIN', 'LEFT JOIN', 'ON', 'AS', 'DISTINCT', 'COUNT(*)', 'SUM', 'AVG', 'MIN', 'MAX', 'UNION ALL', 'WITH', 'CASE WHEN'].map((k) => ({ label: k, kind: K.Keyword, insertText: k, range })),
          ],
        };
      },
    });
  };

  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="h-[42%] min-h-[140px] border-b border-gray-200 dark:border-white/10">
        <Suspense fallback={<p className="p-4 text-sm text-gray-500">Loading the editor…</p>}>
          <Monaco
            height="100%"
            language="sql"
            theme={dark ? 'vs-dark' : 'light'}
            value={sql}
            onChange={(v) => setSql(v ?? '')}
            onMount={(e, m) => mount(e as unknown as EditorLike, m as unknown as Monacoish)}
            options={{ minimap: { enabled: false }, fontSize: 13.5, automaticLayout: true, scrollBeyondLastLine: false, padding: { top: 12 }, lineNumbers: 'on', wordWrap: 'on', quickSuggestions: true }}
          />
        </Suspense>
      </div>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-gray-200 dark:border-white/10">
        <button type="button" onClick={() => void run()} disabled={running} className={cn(toolbarPrimary, 'h-9')} title="Run (Ctrl or ⌘ + Enter)">
          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          Run
        </button>
        {history.length > 0 && (
          <label className="relative">
            <span className="sr-only">Earlier queries</span>
            <History className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <select
              value=""
              onChange={(e) => e.target.value && setSql(e.target.value)}
              className={cn(fieldClass, 'h-9 w-[150px] pl-8 pr-2 text-[13px] cursor-pointer')}
            >
              <option value="">History</option>
              {history.map((h, i) => (
                <option key={i} value={h}>
                  {h.replace(/\s+/g, ' ').slice(0, 80)}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-gray-500 dark:text-gray-400" title={tables.map((t) => `${t.name} = ${t.file}`).join('\n')}>
          {tables.length ? `Tables: ${tables.map((t) => t.name).join(', ')}` : 'Open a file to query it.'}
        </span>
        {result && (
          <button type="button" className={cn(smallButton, 'h-9')} onClick={() => onOpen(result)}>
            Open result as a file
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {error ? (
          <p role="alert" className="p-4 font-mono text-[12.5px] whitespace-pre-wrap text-red-700 dark:text-red-300">
            {error}
          </p>
        ) : running && !result ? (
          <p className="p-4 text-sm text-gray-500 flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Running…{data.list.length ? ' The first query loads DuckDB (about 35 MB, once).' : ''}
          </p>
        ) : result ? (
          <>
            <p className="px-4 pt-3 text-[12.5px] text-gray-500 dark:text-gray-400">
              {result.rows.toLocaleString()} {result.rows === 1 ? 'row' : 'rows'} · {result.columns.length} columns · {result.ms.toLocaleString()} ms
              {result.rows > result.cells.length ? ` · showing the first ${result.cells.length}` : ''}
            </p>
            <table className="mt-2 min-w-full border-collapse text-[13px]">
              <thead className="sticky top-0 bg-white dark:bg-[#0b0b0b]">
                <tr>
                  {result.columns.map((c, i) => (
                    <th key={i} className={cn('border-b border-gray-200 dark:border-white/10 px-3 py-1.5 text-left font-semibold text-ft-ink dark:text-white whitespace-nowrap', c.numeric && 'text-right')} title={c.type}>
                      {c.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.cells.map((row, r) => (
                  <tr key={r} className="odd:bg-ft-mist/40 dark:odd:bg-white/[0.02]">
                    {row.map((v, i) => (
                      <td key={i} className={cn('px-3 py-1 whitespace-nowrap max-w-[320px] truncate text-ft-ink dark:text-gray-100', result.columns[i]?.numeric && 'text-right tabular-nums', v === null && 'text-gray-300 dark:text-gray-600')}>
                        {v ?? '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <p className="p-4 text-[13px] text-gray-500 dark:text-gray-400">
            Each open file is a table, after its Clean and Steps. Queries run in your browser with DuckDB and cannot reach the internet or your files.
          </p>
        )}
      </div>
    </div>
  );
};
