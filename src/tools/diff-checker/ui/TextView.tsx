'use client';

/*
 * Text and code differences: line view (side by side or one column, folded, virtualised) or flowing
 * word / letter / sentence / paragraph view. For code there is also Monaco's diff editor (syntax
 * colours, minimap) and a list of the functions, classes and imports that changed.
 */
import { textAnchorAt, textAnchors, textRowsWith } from '@/lib/compare/anchors';
import type { NoteAnchor } from '@/lib/compare/projects';
import React, { Component, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { changeBlocks, inlineDiff, type Granularity, type Part, type TextResult } from '@/lib/compare/text';
import { activeRuleNames, type Rules } from '@/lib/compare/rules';
import { langById, type CodeChanges } from '@/lib/compare/code';
import { summarizeCode, summarizeText } from '@/lib/compare/summary';
import { ToolbarSegment } from '@/components/tools/Editor';
import { run } from '../worker/client';
import { ADD_MARK, DEL_MARK, DiffList, Empty, StatusBadge, num, type DiffListHandle, type Input } from './kit';
import { useJob, type Outcome } from './useJob';
import { diffSection, makeReport } from './reportParts';

const DiffEditor = React.lazy(() => import('@monaco-editor/react').then((m) => ({ default: m.DiffEditor })));

class Fallback extends Component<{ fallback: React.ReactNode; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export interface TextSettings {
  granularity: Granularity;
  layout: 'split' | 'unified';
  context: number;
  wrap: boolean;
  /** Code: Monaco's editor or the line list. */
  engine: 'list' | 'monaco';
  lang: string;
  /** Text size in px and tab width in spaces for the line list. */
  fontSize: number;
  tabSize: number;
}

export const defaultTextSettings = (): TextSettings => ({ granularity: 'lines', layout: 'split', context: 3, wrap: true, engine: 'list', lang: 'auto', fontSize: 12.5, tabSize: 4 });

const Flow = ({ parts }: { parts: Part[] }) => (
  <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ft-ink dark:text-white">
    {parts.map((p, i) =>
      p.added ? (
        <ins key={i} className={cn(ADD_MARK, 'px-0.5 no-underline')}>
          {p.value}
        </ins>
      ) : p.removed ? (
        <del key={i} className={cn(DEL_MARK, 'px-0.5 decoration-[#dc2626]/60')}>
          {p.value}
        </del>
      ) : (
        <span key={i}>{p.value}</span>
      ),
    )}
  </p>
);

/** Previous / next change buttons with "3 of 12". Keys: Alt+↓ / Alt+↑, or ] and [ when not typing. */
export const ChangeNav = ({ count, at, go }: { count: number; at: number; go: (i: number) => void }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(?:INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName) || (e.target as HTMLElement)?.isContentEditable;
      if ((e.altKey && e.key === 'ArrowDown') || (!typing && e.key === ']')) {
        e.preventDefault();
        go(Math.min(count - 1, at + 1));
      } else if ((e.altKey && e.key === 'ArrowUp') || (!typing && e.key === '[')) {
        e.preventDefault();
        go(Math.max(0, at - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [count, at, go]);
  if (!count) return null;
  const btn = 'h-8 w-8 grid place-items-center rounded-lg text-gray-600 hover:bg-ft-mist hover:text-ft-ink disabled:opacity-40 dark:text-gray-300 dark:hover:bg-white/10';
  return (
    <span className="inline-flex items-center gap-1">
      <button type="button" className={btn} onClick={() => go(Math.max(0, at - 1))} disabled={at <= 0} aria-label="Previous change (Alt+Up)" title="Previous change (Alt+↑)">
        <ChevronUp className="h-4 w-4" />
      </button>
      <span className="min-w-[64px] text-center text-xs tabular-nums text-gray-500" aria-live="polite">
        {at >= 0 ? `${num(at + 1)} of ${num(count)}` : `${num(count)} changes`}
      </span>
      <button type="button" className={btn} onClick={() => go(Math.min(count - 1, at + 1))} disabled={at >= count - 1} aria-label="Next change (Alt+Down)" title="Next change (Alt+↓)">
        <ChevronDown className="h-4 w-4" />
      </button>
    </span>
  );
};

/** A slim bar at the top of a result with controls. */
export const ViewBar = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <div className={cn('flex shrink-0 flex-wrap items-center gap-2 border-b border-gray-100 px-3 py-2 dark:border-white/10', className)}>{children}</div>
);

const SymbolList = ({ c }: { c: CodeChanges }) => {
  const changed = c.symbols;
  if (!changed.length && !c.importsAdded.length && !c.importsRemoved.length) return null;
  return (
    <div className="max-h-[30%] shrink-0 overflow-auto border-b border-gray-100 px-3 py-2 text-[13px] dark:border-white/10">
      <p className="mb-1 font-semibold text-ft-ink dark:text-white">
        What changed in the code <span className="font-normal text-gray-500">({c.method === 'syntax' ? 'from a syntax parse' : 'found by patterns'})</span>
      </p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {changed.map((s, i) => (
          <li key={i} className="flex items-center gap-1.5">
            <StatusBadge status={s.change === 'modified' ? 'changed' : s.change} />
            <span className="text-gray-500">{s.kind}</span>
            <code className="font-mono text-ft-ink dark:text-white">{s.name}</code>
            {s.lineB ?? s.lineA ? <span className="text-gray-400">line {s.lineB ?? s.lineA}</span> : null}
          </li>
        ))}
        {c.importsAdded.map((x) => (
          <li key={`ia${x}`} className="flex items-center gap-1.5">
            <StatusBadge status="added" /> <span className="text-gray-500">import</span> <code className="font-mono">{x}</code>
          </li>
        ))}
        {c.importsRemoved.map((x) => (
          <li key={`ir${x}`} className="flex items-center gap-1.5">
            <StatusBadge status="removed" /> <span className="text-gray-500">import</span> <code className="font-mono">{x}</code>
          </li>
        ))}
      </ul>
    </div>
  );
};

export const TextView = ({
  a,
  b,
  rules,
  code,
  s,
  set,
  lang,
  onOutcome,
  noted,
  onNote,
}: {
  a: Input;
  b: Input;
  rules: Rules;
  code: boolean;
  s: TextSettings;
  set: (p: Partial<TextSettings>) => void;
  /** Resolved language id (code mode). */
  lang: string;
  onOutcome: (o: Outcome | null) => void;
  /** Anchor keys that have notes, to mark their rows. */
  noted?: ReadonlySet<string>;
  /** Double-click on a changed row: write a note about its change. */
  onNote?: (a: NoteAnchor) => void;
}) => {
  const has = a.text.length > 0 || b.text.length > 0;
  const job = useJob(
    (signal) => (has ? (code ? run('code', [a.text, b.text, { rules, lang }], { signal }) : run('text', [a.text, b.text, { rules }], { signal }).then((text) => ({ text, changes: null as CodeChanges | null }))) : null),
    [a.text, b.text, rules, code, lang],
    a.text.length + b.text.length > 200_000 ? 400 : 150,
  );
  const r = job.result as { text: TextResult; changes: CodeChanges | null } | null;
  const blocks = useMemo(() => (r ? changeBlocks(r.text.rows) : []), [r]);
  const marked = useMemo(() => (r && noted ? textRowsWith(r.text.rows, noted) : undefined), [r, noted]);
  const noteAt = (_: unknown, at: number) => {
    const anchor = r && textAnchorAt(r.text.rows, at);
    if (anchor) onNote?.(anchor);
  };
  const [at, setAt] = useState(-1);
  const list = useRef<DiffListHandle>(null);
  useEffect(() => setAt(-1), [r]);
  const go = (i: number) => {
    setAt(i);
    if (blocks[i] !== undefined) list.current?.scrollToRow(blocks[i]);
  };

  // find in the result: rows whose text on either side contains the query (any case)
  const [query, setQuery] = useState('');
  const [hit, setHit] = useState(-1);
  const hits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!r || !q) return [];
    const out: number[] = [];
    r.text.rows.forEach((row, i) => {
      if (row.left?.text.toLowerCase().includes(q) || row.right?.text.toLowerCase().includes(q)) out.push(i);
    });
    return out;
  }, [r, query]);
  const jump = (i: number) => {
    if (!hits.length) return;
    const k = (i + hits.length) % hits.length;
    setHit(k);
    // the list unfolds everything while searching, so wait a frame for it to lay out
    requestAnimationFrame(() => list.current?.scrollToRow(hits[k]));
  };

  const flow = useMemo(() => {
    if (!r || s.granularity === 'lines') return null;
    try {
      return { parts: inlineDiff(a.text, b.text, s.granularity, { ignoreCase: rules.case, ignoreSpace: rules.whitespace }), error: null };
    } catch (e) {
      return { parts: [], error: (e as Error).message };
    }
  }, [r, s.granularity, a.text, b.text, rules.case, rules.whitespace]);

  useEffect(() => {
    if (!r) return onOutcome(null);
    const summary = code ? summarizeCode(r.text, r.changes) : summarizeText(r.text);
    const st = r.text.stats;
    const settings = activeRuleNames(rules).map((x) => `Ignored: ${x}`);
    onOutcome({
      summary,
      anchors: textAnchors(r.text.rows),
      report: () =>
        makeReport({
          mode: code ? `Code comparison (${langById(lang).name})` : 'Text comparison',
          nameA: a.name,
          nameB: b.name,
          summary,
          settings,
          sections: [
            { kind: 'pairs', title: 'Numbers', pairs: [['Unchanged', `${st.similarity}%`], ['Added lines', num(st.added)], ['Removed lines', num(st.removed)], ['Changed lines', num(st.changed)], ['Moved lines', num(st.moved)], ['Equal after rules', num(st.ignored)]] },
            ...(r.changes?.symbols.length ? [{ kind: 'table' as const, title: 'Functions and classes', head: ['Change', 'Kind', 'Name', 'Line'], rows: r.changes.symbols.map((x) => [x.change, x.kind, x.name, x.lineB ?? x.lineA ?? '']) }] : []),
            diffSection(r.text.rows, a.name, b.name),
          ],
        }),
      extras: [
        { label: 'Unified diff (.diff)', name: `${a.name.replace(/\.[^.]+$/, '')}.diff`, type: 'text/x-diff', make: () => run('patch', [a.text, b.text, { nameA: a.name, nameB: b.name }]) },
        { label: 'Git patch (.patch)', name: `${b.name.replace(/\.[^.]+$/, '')}.patch`, type: 'text/x-patch', make: () => run('patch', [a.text, b.text, { nameA: a.name, nameB: b.name, git: true }]) },
      ],
      footer: st.exact ? 'The texts are identical' : st.identical ? 'Same after your ignore rules' : `${st.similarity}% the same · ${num(st.changed)} changed, ${num(st.added)} added, ${num(st.removed)} removed${st.moved ? `, ${num(st.moved)} moved` : ''} lines${job.ms ? ` · ${job.ms} ms` : ''}`,
      history: { settings: { rules, s }, textA: a.text, textB: b.text },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r]);

  if (!has) return <Empty title="Paste or open two versions">Changes show here as soon as both sides have text. Use Sample to try it.</Empty>;
  if (job.error) return <Empty title="Could not compare">{job.error}</Empty>;
  if (!r) return <Empty title="Comparing…" />;
  const st = r.text.stats;
  const monaco = code && s.engine === 'monaco';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewBar>
        <ToolbarSegment
          label="Compare by"
          value={s.granularity}
          onChange={(g) => set({ granularity: g })}
          options={[
            { value: 'lines', label: 'Lines' },
            { value: 'words', label: 'Words' },
            { value: 'chars', label: 'Letters' },
            ...(code ? [] : [{ value: 'sentences' as const, label: 'Sentences' }]),
          ]}
        />
        {s.granularity === 'lines' && !monaco && (
          <ToolbarSegment
            label="Layout"
            value={s.layout}
            onChange={(l) => set({ layout: l })}
            options={[
              { value: 'split', label: 'Side by side' },
              { value: 'unified', label: 'Inline' },
            ]}
          />
        )}
        {code && s.granularity === 'lines' && (
          <ToolbarSegment
            label="Viewer"
            value={s.engine}
            onChange={(e) => set({ engine: e })}
            options={[
              { value: 'list', label: 'Fast' },
              { value: 'monaco', label: 'Editor', title: "Monaco's diff editor with syntax colours (loads its code from a CDN; your text stays here)" },
            ]}
          />
        )}
        <span className="flex-1" />
        {r.text.partial && <span className="text-xs text-amber-600">Compared in large blocks (very different texts)</span>}
        {s.granularity === 'lines' && !monaco && (
          <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 px-2 dark:border-white/15">
            <Search className="h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHit(-1);
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                jump(hit < 0 ? 0 : e.shiftKey ? hit - 1 : hit + 1);
              }}
              placeholder="Find"
              aria-label="Find in the comparison (Enter for next, Shift+Enter for previous)"
              className="w-28 bg-transparent text-[13px] outline-none"
            />
            {query.trim() && <span className="text-xs tabular-nums text-gray-500" aria-live="polite">{hits.length ? `${hit < 0 ? '–' : hit + 1}/${num(hits.length)}` : '0'}</span>}
          </label>
        )}
        {s.granularity === 'lines' && !monaco && <ChangeNav count={blocks.length} at={at} go={go} />}
      </ViewBar>
      {code && r.changes && <SymbolList c={r.changes} />}
      <div className="min-h-0 flex-1">
        {st.exact ? (
          <Empty title="No differences">The two texts are identical, character for character.</Empty>
        ) : st.identical && s.granularity === 'lines' ? (
          <Empty title="No differences after your rules">{num(st.ignored)} lines differ only in ways you chose to ignore ({activeRuleNames(rules).join(', ')}). Turn rules off to see them.</Empty>
        ) : s.granularity !== 'lines' ? (
          <div className="h-full overflow-auto p-4">{flow?.error ? <p className="text-sm text-amber-700">{flow.error}</p> : <Flow parts={flow?.parts ?? []} />}</div>
        ) : monaco ? (
          <Fallback fallback={<DiffList ref={list} rows={r.text.rows} layout={s.layout} context={s.context} ignoreCase={rules.case} wrap={s.wrap} fontSize={s.fontSize} tabSize={s.tabSize} marked={marked} onLine={onNote && noteAt} />}>
            <Suspense fallback={<Empty title="Loading the editor…" />}>
              <DiffEditor
                original={a.text}
                modified={b.text}
                language={langById(lang).monaco}
                theme={typeof document !== 'undefined' && document.documentElement.classList.contains('dark') ? 'vs-dark' : 'light'}
                options={{ readOnly: true, originalEditable: false, renderSideBySide: s.layout === 'split', ignoreTrimWhitespace: rules.whitespace || rules.trailing, wordWrap: s.wrap ? 'on' : 'off', minimap: { enabled: true }, renderOverviewRuler: true, scrollBeyondLastLine: false, automaticLayout: true, fontSize: Math.round(s.fontSize + 0.5), tabSize: s.tabSize }}
              />
            </Suspense>
          </Fallback>
        ) : (
          <DiffList ref={list} rows={r.text.rows} layout={s.layout} context={hits.length ? -1 : s.context} ignoreCase={rules.case} wrap={s.wrap} fontSize={s.fontSize} tabSize={s.tabSize} focus={hit >= 0 ? hits[hit] : undefined} marked={marked} onLine={onNote && noteAt} />
        )}
      </div>
    </div>
  );
};
