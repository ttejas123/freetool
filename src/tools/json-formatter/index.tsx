'use client';

/*
 * JSON Formatter in the Canva-style editor:
 *   panels Format / Find / Convert / Details on the left,
 *   a page in the middle (your JSON, then the result: pretty, tree, minified, TypeScript, YAML or CSV),
 *   view switch and Paste / Upload in the top bar, Download and Copy on the right.
 */
import { useHandoff } from '@/lib/handoff/useHandoff';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, Braces, Check, ChevronDown, ChevronRight, Info, Search, Wand2 } from 'lucide-react';
import { FixedSizeList as List } from 'react-window';
import { SEOHelmet } from '../../components/SEOHelmet';
import { ToolChainer } from '../../components/ToolChainer';
import { useToolStore } from '../../store/toolStore';
import { trackEvent } from '../../lib/analytics';
import { Editor, PanelSection, ToolbarSegment, toolbarSecondary } from '@/components/tools/Editor';
import { Switch, fieldClass } from '@/components/tools/Studio';
import { ChoiceTile, CopyAction, DownloadAction, Page, PageOutput, PageSection, PageTextarea, StatTile, TextInputButtons, ToggleRow, saveText, usePageAspect, useWide } from '@/components/tools/TextKit';
import { cn } from '@/lib/utils';
import { SAMPLE, childPath, formatBytes, formatJson, minifyJson, parseJson, query, repairJson, stats, toCsv, toTypeScript, toYaml, type Indent, type Json } from './utils';

type View = 'pretty' | 'tree' | 'min' | 'ts' | 'yaml' | 'csv';
const VIEW_FILE: Record<View, [string, string, string]> = {
  pretty: ['json', 'application/json', 'Formatted JSON'],
  tree: ['json', 'application/json', 'Tree'],
  min: ['json', 'application/json', 'Minified JSON'],
  ts: ['ts', 'text/plain', 'TypeScript types'],
  yaml: ['yaml', 'text/yaml', 'YAML'],
  csv: ['csv', 'text/csv', 'CSV'],
};

/* ---------- colour for the pretty view (skipped for very large text) ---------- */

const TOKEN = /("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
const Highlighted = ({ text }: { text: string }) => {
  const parts = useMemo(() => {
    if (text.length > 300_000) return null;
    const out: React.ReactNode[] = [];
    let last = 0;
    let k = 0;
    for (const m of text.matchAll(TOKEN)) {
      if (m.index! > last) out.push(text.slice(last, m.index));
      const [all, str, colon, bool] = m;
      const cls = str ? (colon ? 'text-ft-purple dark:text-ft-violet' : 'text-[#0f7b4b] dark:text-ft-lime') : bool ? 'text-[#c2410c] dark:text-ft-orange' : all === 'null' ? 'text-gray-400' : 'text-[#1d4ed8] dark:text-ft-sky';
      out.push(
        <span key={k++} className={cls}>
          {str ?? all}
        </span>,
      );
      if (colon) out.push(colon);
      last = m.index! + all.length;
    }
    out.push(text.slice(last));
    return out;
  }, [text]);
  return <pre className="flex-1 min-h-0 overflow-auto font-mono text-[13px] sm:text-sm leading-relaxed text-ft-ink dark:text-white whitespace-pre">{parts ?? text}</pre>;
};

/* ---------- tree ---------- */

interface Row {
  path: string;
  depth: number;
  key: string | null;
  kind: 'open' | 'close' | 'leaf';
  value: Json;
  count?: number;
  bracket?: '{' | '[';
}

const buildRows = (v: Json, collapsed: Set<string>): Row[] => {
  const rows: Row[] = [];
  const walk = (x: Json, path: string, depth: number, key: string | null) => {
    if (x && typeof x === 'object') {
      const arr = Array.isArray(x);
      const entries: [string | number, Json][] = arr ? x.map((y, i) => [i, y]) : Object.entries(x);
      rows.push({ path, depth, key, kind: 'open', value: x, count: entries.length, bracket: arr ? '[' : '{' });
      if (collapsed.has(path) || !entries.length) return;
      for (const [k, y] of entries) walk(y, childPath(path, k), depth + 1, arr ? null : String(k));
      rows.push({ path, depth, key: null, kind: 'close', value: x, bracket: arr ? '[' : '{' });
    } else rows.push({ path, depth, key, kind: 'leaf', value: x });
  };
  walk(v, '', 0, null);
  return rows;
};

const leafText = (v: Json) => (typeof v === 'string' ? JSON.stringify(v) : String(v));
const leafClass = (v: Json) =>
  typeof v === 'string' ? 'text-[#0f7b4b] dark:text-ft-lime' : typeof v === 'number' ? 'text-[#1d4ed8] dark:text-ft-sky' : typeof v === 'boolean' ? 'text-[#c2410c] dark:text-ft-orange' : 'text-gray-400';

const Tree = ({ value, onPath }: { value: Json; onPath: (p: string) => void }) => {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const rows = useMemo(() => buildRows(value, collapsed), [value, collapsed]);
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const toggle = (p: string) =>
    setCollapsed((s) => {
      const n = new Set(s);
      if (n.has(p)) n.delete(p);
      else n.add(p);
      return n;
    });
  const allPaths = () => {
    const s = new Set<string>();
    const walk = (x: Json, p: string) => {
      if (x && typeof x === 'object') {
        if (p) s.add(p);
        if (Array.isArray(x)) x.forEach((y, i) => walk(y, childPath(p, i)));
        else for (const [k, y] of Object.entries(x)) walk(y, childPath(p, k));
      }
    };
    walk(value, '');
    return s;
  };
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex gap-1.5 pb-2">
        <button type="button" onClick={() => setCollapsed(new Set())} className="rounded-full border border-gray-200 dark:border-white/15 px-2.5 py-0.5 text-xs text-gray-600 dark:text-gray-300 hover:border-gray-900">
          Open all
        </button>
        <button type="button" onClick={() => setCollapsed(allPaths())} className="rounded-full border border-gray-200 dark:border-white/15 px-2.5 py-0.5 text-xs text-gray-600 dark:text-gray-300 hover:border-gray-900">
          Close all
        </button>
      </div>
      <div ref={boxRef} className="flex-1 min-h-0 font-mono text-[13px]">
        {size.h > 0 && (
          <List height={size.h} width={size.w} itemCount={rows.length} itemSize={24} itemData={rows}>
            {({ index, style, data }: { index: number; style: React.CSSProperties; data: Row[] }) => {
              const r = data[index];
              const pad = { paddingLeft: r.depth * 16 };
              const isClosed = r.kind === 'open' && collapsed.has(r.path);
              return (
                <div style={{ ...style, ...pad }} className="flex items-center gap-1 whitespace-nowrap pr-2 hover:bg-ft-mist/70 dark:hover:bg-white/5 rounded">
                  {r.kind === 'open' && r.count ? (
                    <button type="button" onClick={() => toggle(r.path)} aria-label={isClosed ? 'Open' : 'Close'} className="w-4 h-4 grid place-items-center text-gray-400 hover:text-ft-ink">
                      {isClosed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  ) : (
                    <span className="w-4" />
                  )}
                  {r.key !== null && (
                    <button type="button" onClick={() => onPath(r.path)} title={`Copy path: ${r.path}`} className="text-ft-purple dark:text-ft-violet hover:underline">
                      {JSON.stringify(r.key)}
                    </button>
                  )}
                  {r.key !== null && <span className="text-gray-400">:</span>}
                  {r.kind === 'leaf' && <span className={leafClass(r.value)}>{leafText(r.value)}</span>}
                  {r.kind === 'open' && (
                    <span className="text-gray-500">
                      {r.bracket}
                      {(isClosed || !r.count) && (
                        <>
                          {r.count ? ' … ' : ''}
                          {r.bracket === '{' ? '}' : ']'}
                          {r.count ? <span className="ml-1.5 text-gray-400 font-sans text-xs">{r.count} {r.bracket === '{' ? (r.count === 1 ? 'key' : 'keys') : r.count === 1 ? 'item' : 'items'}</span> : null}
                        </>
                      )}
                    </span>
                  )}
                  {r.kind === 'close' && <span className="text-gray-500">{r.bracket === '{' ? '}' : ']'}</span>}
                </div>
              );
            }}
          </List>
        )}
      </div>
    </div>
  );
};

/* ---------- page ---------- */

export default function JsonFormatter() {
  const currentInput = useToolStore((s) => s.currentInput);
  const sourceToolId = useToolStore((s) => s.sourceToolId);
  const setInputGlobal = useToolStore((s) => s.setInput);
  const setSourceToolGlobal = useToolStore((s) => s.setSourceTool);
  const setOutputGlobal = useToolStore((s) => s.setOutput);

  const [input, setInput] = useState('');
  useHandoff('json-formatter', (h) => {
    if (h.text) setInput(h.text);
  });
  const [text, setText] = useState(''); // debounced
  const [view, setView] = useState<View>('pretty');
  const [indent, setIndent] = useState<Indent>('2');
  const [sorted, setSorted] = useState(false);
  const [search, setSearch] = useState('');
  const [path, setPath] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const aspect = usePageAspect(1.45, 0.62);
  const wide = useWide();

  const flash = (m: string) => {
    setNote(m);
    window.setTimeout(() => setNote((n) => (n === m ? null : n)), 1800);
  };

  // a hand-off from another tool ("Use output in…") lands here once
  useEffect(() => {
    if (currentInput && sourceToolId === 'json-formatter') {
      const t = window.setTimeout(() => setInput(currentInput), 0);
      setInputGlobal(null);
      setSourceToolGlobal(null);
      return () => window.clearTimeout(t);
    }
  }, [currentInput, sourceToolId, setInputGlobal, setSourceToolGlobal]);

  useEffect(() => {
    const t = window.setTimeout(() => setText(input), input.length > 200_000 ? 400 : 150);
    return () => window.clearTimeout(t);
  }, [input]);

  const parsed = useMemo(() => (text.trim() ? parseJson(text) : null), [text]);
  const value = parsed && !parsed.error ? parsed.value : null;
  const valid = !!parsed && !parsed.error;
  const fixed = useMemo(() => {
    if (!parsed?.error) return null;
    const r = repairJson(text);
    return parseJson(r).error ? null : r;
  }, [parsed, text]);

  const output = useMemo(() => {
    if (!valid) return { text: '', error: null as string | null };
    try {
      if (view === 'pretty' || view === 'tree') return { text: formatJson(value, indent, sorted), error: null };
      if (view === 'min') return { text: minifyJson(value, sorted), error: null };
      if (view === 'ts') return { text: toTypeScript(sorted ? JSON.parse(formatJson(value, '2', true)) : value), error: null };
      if (view === 'yaml') return { text: toYaml(sorted ? JSON.parse(formatJson(value, '2', true)) : value), error: null };
      return { text: toCsv(value), error: null };
    } catch (e) {
      return { text: '', error: e instanceof Error ? e.message : 'Couldn’t convert this JSON' };
    }
  }, [valid, value, view, indent, sorted]);

  const info = useMemo(() => (valid ? stats(value) : null), [valid, value]);
  const minSize = useMemo(() => (valid ? new Blob([JSON.stringify(value)]).size : 0), [valid, value]);
  const inSize = useMemo(() => new Blob([text]).size, [text]);

  // the formatted result is what "Use output in…" passes on
  useEffect(() => {
    setOutputGlobal(valid ? formatJson(value, indent, sorted) : null);
  }, [valid, value, indent, sorted, setOutputGlobal]);
  const tracked = useRef(false);
  useEffect(() => {
    if (valid && !tracked.current) {
      tracked.current = true;
      trackEvent('tool_used', { tool: 'json-formatter', input_size: text.length });
    }
  }, [valid, text.length]);

  const queryResult = useMemo(() => {
    if (!valid || !path.trim()) return null;
    try {
      return { values: query(value, path), error: null };
    } catch (e) {
      return { values: [], error: e instanceof Error ? e.message : 'Can’t read that path' };
    }
  }, [valid, value, path]);

  const matches = useMemo(() => {
    if (!valid || !search.trim()) return null;
    const term = search.toLowerCase();
    const out: { path: string; value: Json }[] = [];
    const walk = (x: Json, p: string) => {
      if (out.length >= 500) return;
      if (x && typeof x === 'object') {
        if (Array.isArray(x)) x.forEach((y, i) => walk(y, childPath(p, i)));
        else
          for (const [k, y] of Object.entries(x)) {
            const cp = childPath(p, k);
            if (k.toLowerCase().includes(term) && (y === null || typeof y !== 'object')) out.push({ path: cp, value: y });
            else walk(y, cp);
          }
      } else if (String(x).toLowerCase().includes(term)) out.push({ path: p || '(root)', value: x });
    };
    walk(value, '');
    return out;
  }, [valid, value, search]);

  const copyPath = async (p: string) => {
    try {
      await navigator.clipboard.writeText(p);
      flash(`Copied ${p}`);
    } catch {
      flash(p);
    }
  };

  const applyFix = () => {
    if (!fixed) return;
    setInput(formatJson(JSON.parse(fixed), indent, false));
    flash('Fixed');
  };
  const tidyInput = () => valid && setInput(formatJson(value, indent, sorted));

  /* ---------- panels ---------- */

  const formatPanel = (
    <>
      <PanelSection title="Indent">
        <ToolbarSegment
          label="Indent"
          value={indent}
          onChange={setIndent}
          options={[
            { value: '2', label: '2 spaces' },
            { value: '4', label: '4 spaces' },
            { value: 'tab', label: 'Tab' },
          ]}
        />
      </PanelSection>
      <PanelSection>
        <ToggleRow title="Sort keys A–Z" hint="Handy for comparing two files">
          <Switch checked={sorted} onChange={() => setSorted(!sorted)} label="Sort keys A–Z" />
        </ToggleRow>
      </PanelSection>
      <PanelSection title="Your JSON">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={tidyInput} disabled={!valid} className={cn(toolbarSecondary, 'w-full')}>
            Tidy it up
          </button>
          <button type="button" onClick={() => valid && setInput(minifyJson(value, sorted))} disabled={!valid} className={cn(toolbarSecondary, 'w-full')}>
            Make it small
          </button>
          <button type="button" onClick={() => valid && setInput(JSON.stringify(JSON.stringify(value)))} disabled={!valid} className={cn(toolbarSecondary, 'w-full')} title="Wrap the JSON in quotes, for code or another JSON value">
            To a string
          </button>
          <button
            type="button"
            onClick={() => {
              try {
                const inner = JSON.parse(input);
                if (typeof inner === 'string') setInput(formatJson(JSON.parse(inner), indent, sorted));
                else flash('That isn’t JSON inside a string');
              } catch {
                flash('That isn’t JSON inside a string');
              }
            }}
            disabled={!input.trim()}
            className={cn(toolbarSecondary, 'w-full')}
            title="Read JSON that was saved inside a string"
          >
            From a string
          </button>
        </div>
      </PanelSection>
      {parsed?.error && (
        <PanelSection title="Fix">
          <p className="text-sm text-gray-600 dark:text-gray-300">
            Line {parsed.error.line}, column {parsed.error.column}: {parsed.error.message}.
          </p>
          {fixed ? (
            <button type="button" onClick={applyFix} className="mt-3 h-11 w-full rounded-xl bg-ft-purple text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-ft-purple/90">
              <Wand2 className="w-4 h-4" /> Fix it for me
            </button>
          ) : (
            <p className="mt-2 text-sm text-gray-500">This one needs a hand edit. The arrow on the page shows where.</p>
          )}
        </PanelSection>
      )}
    </>
  );

  const findPanel = (
    <>
      <PanelSection title="Search" hint="Finds keys and values anywhere in the JSON.">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="name, 220, true…" aria-label="Search" className={cn(fieldClass, 'pl-9')} />
        </div>
        {matches && <p className="mt-2 text-sm text-gray-500">{matches.length >= 500 ? '500+ matches (showing 500)' : `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}`} on the page</p>}
      </PanelSection>
      <PanelSection title="Pick values" hint="Write a path like menu[0].name. Use [*] for every item: menu[*].price.">
        <input value={path} onChange={(e) => setPath(e.target.value)} placeholder="menu[*].name" aria-label="Path" className={cn(fieldClass, 'font-mono text-sm')} spellCheck={false} />
        {queryResult?.error && <p className="mt-2 text-sm text-[#be123c]">{queryResult.error}</p>}
        {queryResult && !queryResult.error && (
          <>
            <p className="mt-2 text-sm text-gray-500">{queryResult.values.length ? `${queryResult.values.length} found` : 'Nothing at that path'}</p>
            {queryResult.values.length > 0 && (
              <pre className="mt-2 max-h-56 overflow-auto rounded-xl bg-ft-mist dark:bg-white/5 p-3 font-mono text-[12px] text-ft-ink dark:text-white">{JSON.stringify(queryResult.values.length === 1 ? queryResult.values[0] : queryResult.values, null, 2)}</pre>
            )}
            {queryResult.values.length > 0 && (
              <div className="mt-2">
                <CopyAction text={JSON.stringify(queryResult.values.length === 1 ? queryResult.values[0] : queryResult.values, null, 2)} label="Copy values" primary={false} />
              </div>
            )}
          </>
        )}
      </PanelSection>
      <p className="pt-3 text-sm text-gray-500 dark:text-gray-400">In Tree view, click any key to copy its path.</p>
    </>
  );

  const convertPanel = (
    <PanelSection title="Turn it into">
      <div className="grid gap-2">
        <ChoiceTile selected={view === 'pretty'} onClick={() => setView('pretty')} title="Formatted JSON" hint="Easy to read, with colours" />
        <ChoiceTile selected={view === 'ts'} onClick={() => setView('ts')} title="TypeScript types" hint="Interfaces for your code; missing keys become optional" />
        <ChoiceTile selected={view === 'yaml'} onClick={() => setView('yaml')} title="YAML" hint="For config files" />
        <ChoiceTile selected={view === 'csv'} onClick={() => setView('csv')} title="CSV" hint="A list of objects becomes a table for Excel or Sheets" />
      </div>
    </PanelSection>
  );

  const detailsPanel = info ? (
    <PanelSection>
      <div className="grid grid-cols-2 gap-2">
        <StatTile label="Size" value={formatBytes(inSize)} />
        <StatTile label="Minified" value={formatBytes(minSize)} />
        <StatTile label="Keys" value={info.keys.toLocaleString()} />
        <StatTile label="Levels deep" value={info.depth} />
        <StatTile label="Objects" value={info.objects.toLocaleString()} />
        <StatTile label="Lists" value={info.arrays.toLocaleString()} />
        <StatTile label="Text values" value={info.strings.toLocaleString()} />
        <StatTile label="Numbers" value={info.numbers.toLocaleString()} />
      </div>
    </PanelSection>
  ) : (
    <p className="text-sm text-gray-500 dark:text-gray-400">Paste valid JSON to see its details.</p>
  );

  /* ---------- page ---------- */

  const resultLabel = parsed?.error ? `Problem on line ${parsed.error.line}` : VIEW_FILE[view][2];
  const page = (
    <Page onFile={(f) => f.text().then(setInput)}>
      <div className={cn('flex-1 min-h-0 flex', wide ? 'flex-row' : 'flex-col')}>
        <PageSection label="Your JSON" htmlFor="json-input" className={wide ? 'basis-1/2' : ''}>
          <PageTextarea id="json-input" ref={boxRef} value={input} onChange={setInput} mono placeholder={'Paste JSON here, or drop a .json file.\n\nAlmost-JSON is fine too: single quotes, comments and trailing commas can be fixed.'} />
        </PageSection>
        <PageSection
          label={resultLabel}
          accent={!parsed?.error}
          tint
          divider
          className={wide ? 'basis-1/2 border-t-0 border-l border-dashed border-gray-200 dark:border-white/10' : ''}
          action={
            parsed?.error && fixed ? (
              <button type="button" onClick={applyFix} className="inline-flex items-center gap-1 rounded-full bg-ft-purple px-3 py-1 text-xs font-semibold text-white">
                <Wand2 className="w-3.5 h-3.5" /> Fix it
              </button>
            ) : null
          }
        >
          {parsed?.error ? (
            <div className="flex-1 min-h-0 overflow-auto">
              <p className="text-[15px] font-medium text-[#be123c] dark:text-ft-pink">{parsed.error.message}</p>
              <pre className="mt-3 overflow-x-auto rounded-xl bg-white dark:bg-black/30 p-3 font-mono text-[13px] text-ft-ink dark:text-white">{parsed.error.snippet}</pre>
              <p className="mt-3 text-sm text-gray-500">{fixed ? 'Press Fix it to repair quotes, commas and comments for you.' : 'Fix this by hand, then the result shows here.'}</p>
            </div>
          ) : !valid ? (
            <PageOutput value="" placeholder="The result shows here as you type." mono />
          ) : matches ? (
            <ul className="flex-1 min-h-0 overflow-auto font-mono text-[13px] space-y-0.5">
              {matches.map((m) => (
                <li key={m.path} className="flex items-baseline gap-2 rounded px-1 hover:bg-white dark:hover:bg-white/5">
                  <button type="button" onClick={() => copyPath(m.path)} className="text-ft-purple dark:text-ft-violet hover:underline shrink-0" title="Copy path">
                    {m.path}
                  </button>
                  <span className={cn('truncate', leafClass(m.value))}>{leafText(m.value)}</span>
                </li>
              ))}
              {!matches.length && <li className="font-sans text-gray-400">No matches for “{search}”.</li>}
            </ul>
          ) : view === 'tree' ? (
            <Tree value={value} onPath={copyPath} />
          ) : view === 'pretty' ? (
            <Highlighted text={output.text} />
          ) : (
            <PageOutput value={output.text} error={output.error} mono />
          )}
        </PageSection>
      </div>
    </Page>
  );

  const [ext, mime] = VIEW_FILE[view];
  return (
    <div className="w-full">
      <SEOHelmet title="JSON Formatter, Validator and Fixer — Tree View, Search, TypeScript and CSV" description="Format, validate and fix JSON with the exact line of any error. Explore it as a tree, search and pick values by path, and turn it into TypeScript types, YAML or CSV." />
      <Editor
        hints="info"
        tabs={[
          { id: 'format', label: 'Format', icon: Braces, content: formatPanel },
          { id: 'find', label: 'Find', icon: Search, content: findPanel },
          { id: 'convert', label: 'Convert', icon: ArrowRightLeft, content: convertPanel },
          { id: 'details', label: 'Details', icon: Info, content: detailsPanel },
        ]}
        aspect={aspect}
        toolbar={
          <>
            <ToolbarSegment
              label="View"
              value={view}
              onChange={setView}
              options={[
                { value: 'pretty', label: 'Pretty' },
                { value: 'tree', label: 'Tree' },
                { value: 'min', label: 'Mini', title: 'Minified: no spaces' },
                ...(view === 'ts' || view === 'yaml' || view === 'csv' ? [{ value: view, label: view === 'ts' ? 'TS' : view.toUpperCase() }] : []),
              ]}
            />
            <TextInputButtons value={input} onChange={setInput} sample={SAMPLE} accept=".json,.txt,application/json,text/*" onNote={flash} focusRef={boxRef} />
            {note && (
              <span className="hidden sm:inline-flex items-center gap-1 text-sm font-medium text-ft-purple dark:text-ft-violet" role="status">
                <Check className="w-4 h-4" /> {note}
              </span>
            )}
          </>
        }
        actions={
          <>
            <DownloadAction onClick={() => saveText(output.text, `data.${ext}`, mime)} disabled={!output.text} />
            <CopyAction text={output.text} />
          </>
        }
        canvas={page}
        footer={
          parsed?.error ? (
            <span className="text-[#be123c] dark:text-ft-pink">Not valid JSON: line {parsed.error.line}, column {parsed.error.column}</span>
          ) : valid && info ? (
            <span className="inline-flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 text-[#0f7b4b]" /> Valid JSON · {formatBytes(inSize)} · {info.keys.toLocaleString()} keys · {info.depth} levels deep
            </span>
          ) : (
            'Checked on your device. Nothing is uploaded.'
          )
        }
      />
      <ToolChainer currentToolId="json-formatter" />
    </div>
  );
}
