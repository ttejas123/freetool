'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Bookmark, Loader2, Play, Square, Trash2 } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { Note } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import { toolbarPrimary } from '@/components/tools/Editor';
import { QUERY_ENGINES, type QueryEngine } from '@/lib/devdata/query/engines';
import { isStruct, type Value } from '@/lib/devdata/value';
import { pointerAppend, toJsonPath } from '@/lib/devdata/json/pointer';
import type { Studio } from '../../useJsonStudio';
import { run } from '../../worker/client';
import { Label, Row, Select, TextArea, download, smallButton, errMsg } from '../bits';
import { toast } from '@/store/toastStore';

const SAVED = 'ft-json-saved-queries';

type Saved = { engine: QueryEngine; query: string; name: string };

const readSaved = (): Saved[] => {
  try {
    const v = JSON.parse(localStorage.getItem(SAVED) || '[]');
    return Array.isArray(v) ? v.filter((x) => x && typeof x.query === 'string' && typeof x.engine === 'string').slice(0, 50) : [];
  } catch {
    return [];
  }
};

/** Paths in the document for autocomplete, in the engine's own syntax. */
const suggestions = (doc: Value | undefined, engine: QueryEngine): string[] => {
  if (doc === undefined) return [];
  const out = new Set<string>();
  const walk = (v: Value, segs: (string | number)[], depth: number) => {
    if (out.size > 1500 || depth > 6) return;
    if (Array.isArray(v)) {
      // list items share a shape: suggest the wildcard form from the first few
      v.slice(0, 3).forEach((x) => walk(x, [...segs, -1], depth + 1));
    } else if (isStruct(v))
      for (const k of Object.keys(v)) {
        const next = [...segs, k];
        out.add(render(next, engine));
        walk(v[k], next, depth + 1);
      }
  };
  walk(doc, [], 0);
  return [...out].filter(Boolean);
};

const render = (segs: (string | number)[], engine: QueryEngine): string => {
  if (engine === 'jsonpath') return toJsonPath(segs.map((s) => (s === -1 ? 0 : s))).replace(/\[0\]/g, '[*]');
  if (engine === 'pointer') return segs.reduce<string>((p, s) => pointerAppend(p, s === -1 ? 0 : s), '');
  if (engine === 'sql') return typeof segs[segs.length - 1] === 'string' && segs.length <= 2 ? String(segs[segs.length - 1]) : '';
  const id = (s: string) => (/^[A-Za-z_][\w]*$/.test(s) ? s : engine === 'jsonata' ? `\`${s}\`` : `"${s}"`);
  return segs.map((s, i) => (s === -1 ? (engine === 'jmespath' ? '[*]' : '') : `${i ? '.' : ''}${id(String(s))}`)).join('').replace(/^\./, '');
};

export const QueryPanel = ({ s }: { s: Studio }) => {
  const [engine, setEngine] = useState<QueryEngine>('jsonpath');
  const info = QUERY_ENGINES.find((e) => e.id === engine)!;
  const [query, setQuery] = useState(info.examples[0]?.query ?? '');
  const [history, setHistory] = useState<{ engine: QueryEngine; query: string }[]>([]);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [last, setLast] = useState<{ count: number; ms: number; pointers?: string[]; notes: string[] } | null>(null);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);

  useEffect(() => {
    // saved queries are kept only on this device, and only those the person saves
     
    setSaved(readSaved());
  }, []);

  const hints = useMemo(() => suggestions(s.doc, engine), [s.doc, engine]);

  const exec = async () => {
    if (s.doc === undefined) return setError('There is no valid document to query.');
    if (!query.trim()) return;
    setError('');
    setRunning(true);
    try {
      const r = await run('query', [engine, query, s.doc, { maxResults: 100_000 }], { timeout: 20_000 });
      setLast({ count: r.count, ms: r.ms, pointers: r.pointers, notes: r.notes });
      setHistory((h) => [{ engine, query }, ...h.filter((x) => x.query !== query || x.engine !== engine)].slice(0, 30));
      const value: Value = r.single ? (r.values[0] ?? null) : r.values;
      const text = await run('stringify', [value, { indent: 2 }]);
      s.showResult({
        title: r.single ? `${info.name} result` : `${r.count.toLocaleString()} ${r.count === 1 ? 'match' : 'matches'} · ${Math.round(r.ms)} ms`,
        text,
        language: 'json',
        filename: 'query-result.json',
        notes: r.notes,
        applyLabel: 'Open as document',
        onApply: () => s.setText(text),
      });
    } catch (e) {
      setError(errMsg(e));
      setLast(null);
    } finally {
      setRunning(false);
    }
  };

  const exportCsv = async () => {
    if (s.result?.text === undefined) return;
    try {
      const parsed = await run('parse', [s.result.text, { mode: 'json' }]);
      if (!parsed.ok) throw new Error('The result is not JSON');
      const v = Array.isArray(parsed.value) ? parsed.value : [parsed.value!];
      const out = await run('fromJson', [v, 'csv', { formulaGuard: true }]);
      download(out.text ?? '', 'query-result.csv', 'text/csv;charset=utf-8');
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const save = () => {
    const name = query.replace(/\s+/g, ' ').slice(0, 40);
    const next = [{ engine, query, name }, ...saved.filter((x) => x.query !== query || x.engine !== engine)].slice(0, 50);
    setSaved(next);
    localStorage.setItem(SAVED, JSON.stringify(next));
    toast.success('Query saved on this device');
  };

  const removeSaved = (i: number) => {
    const next = saved.filter((_, j) => j !== i);
    setSaved(next);
    localStorage.setItem(SAVED, JSON.stringify(next));
  };

  return (
    <>
      <PanelSection title="Query">
        <div className="space-y-3">
          <Select
            id="q-engine"
            label="Query language"
            value={engine}
            onChange={(v) => {
              setEngine(v);
              setQuery(QUERY_ENGINES.find((e) => e.id === v)!.examples[0]?.query ?? '');
              setLast(null);
              setError('');
            }}
            options={QUERY_ENGINES.map((e) => ({ value: e.id, label: e.name }))}
          />
          <div>
            <Label htmlFor="q-text" hint={info.note}>
              Expression
            </Label>
            {engine === 'sql' ? (
              <TextArea id="q-text" value={query} onChange={setQuery} rows={4} placeholder={info.placeholder} />
            ) : (
              <>
                <input
                  id="q-text"
                  list="q-hints"
                  value={query}
                  spellCheck={false}
                  placeholder={info.placeholder}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void exec()}
                  className="w-full h-10 rounded-xl border-[1.5px] border-gray-300 dark:border-white/20 bg-white dark:bg-white/5 px-3 font-mono text-[13px] text-ft-ink dark:text-white outline-none focus:border-ft-purple focus:ring-4 focus:ring-ft-purple/15"
                />
                <datalist id="q-hints">
                  {hints.slice(0, 500).map((h) => (
                    <option key={h} value={h} />
                  ))}
                </datalist>
              </>
            )}
          </div>
          <Row>
            {running ? (
              <button type="button" className={cn(toolbarPrimary, 'h-9')} onClick={() => s.cancel()}>
                <Square className="w-4 h-4" /> Stop
              </button>
            ) : (
              <button type="button" className={cn(toolbarPrimary, 'h-9')} disabled={s.doc === undefined} onClick={() => void exec()} title="Run (Enter)">
                <Play className="w-4 h-4" /> Run
              </button>
            )}
            <button type="button" className={smallButton} disabled={!query.trim()} onClick={save}>
              <Bookmark className="w-4 h-4" /> Save
            </button>
            {running && <Loader2 className="w-4 h-4 animate-spin text-ft-purple" />}
          </Row>
          {error && <Note tone="error">{error}</Note>}
          {last && (
            <div className="space-y-2">
              <p className="text-[13px] text-gray-600 dark:text-gray-300">
                {last.count.toLocaleString()} {last.count === 1 ? 'result' : 'results'} in {Math.max(1, Math.round(last.ms))} ms
              </p>
              {last.pointers && last.pointers.length > 0 && (
                <ul className="max-h-40 overflow-y-auto rounded-lg border border-gray-100 dark:border-white/10 text-[12px] font-mono divide-y divide-gray-100 dark:divide-white/5">
                  {last.pointers.slice(0, 200).map((p, i) => (
                    <li key={i}>
                      <button type="button" className="w-full text-left px-2 py-1 hover:bg-ft-mist dark:hover:bg-white/5 truncate" onClick={() => void s.locate(p)} title="Show in the tree and the text">
                        {p || '/'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <Row>
                <button type="button" className={smallButton} onClick={() => s.result?.text && download(s.result.text, 'query-result.json', 'application/json')}>
                  Download JSON
                </button>
                <button type="button" className={smallButton} onClick={() => void exportCsv()}>
                  Download CSV
                </button>
              </Row>
            </div>
          )}
        </div>
      </PanelSection>

      <PanelSection title="Examples">
        <div className="flex flex-wrap gap-1.5">
          {info.examples.map((ex) => (
            <button key={ex.label} type="button" onClick={() => setQuery(ex.query)} className="rounded-full border border-gray-200 dark:border-white/15 px-3 py-1 text-[12.5px] hover:border-gray-900 dark:hover:border-white" title={ex.query}>
              {ex.label}
            </button>
          ))}
        </div>
        <a href={info.docs} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-[13px] text-ft-purple dark:text-ft-violet hover:underline">
          {info.name} reference ↗
        </a>
      </PanelSection>

      {(history.length > 0 || saved.length > 0) && (
        <PanelSection title="History" hint="This session's queries. Saved queries stay on this device.">
          {saved.length > 0 && (
            <ul className="mb-3 space-y-1">
              {saved.map((q, i) => (
                <li key={i} className="flex items-center gap-1">
                  <button
                    type="button"
                    className="flex-1 min-w-0 text-left rounded-lg px-2 py-1.5 text-[12.5px] hover:bg-ft-mist dark:hover:bg-white/5"
                    onClick={() => {
                      setEngine(q.engine);
                      setQuery(q.query);
                    }}
                  >
                    <span className="mr-1.5 text-[10.5px] font-semibold uppercase text-ft-purple dark:text-ft-violet">{q.engine}</span>
                    <span className="font-mono truncate">{q.name}</span>
                  </button>
                  <button type="button" aria-label="Remove saved query" className="p-1.5 text-gray-400 hover:text-red-600" onClick={() => removeSaved(i)}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <ul className="space-y-0.5">
            {history.map((h, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="w-full text-left rounded-lg px-2 py-1 text-[12.5px] font-mono truncate hover:bg-ft-mist dark:hover:bg-white/5"
                  onClick={() => {
                    setEngine(h.engine);
                    setQuery(h.query);
                  }}
                >
                  {h.query.replace(/\s+/g, ' ')}
                </button>
              </li>
            ))}
          </ul>
        </PanelSection>
      )}
    </>
  );
};
