'use client';

/*
 * Logs compared by kind of message: numbers, IDs and times become placeholders, so "User 17 logged
 * in" and "User 42 logged in" count as the same event. Shows new and missing messages, counts that
 * went up or down, level changes and changed stack traces, plus the raw line diff.
 */
import { logAnchors } from '@/lib/compare/anchors';
import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { LEVELS, type Level, type LogDiff, type LogOptions } from '@/lib/compare/logs';
import type { TextResult } from '@/lib/compare/text';
import type { Rules } from '@/lib/compare/rules';
import { summarizeLogs } from '@/lib/compare/summary';
import { ToolbarSegment } from '@/components/tools/Editor';
import { run } from '../worker/client';
import { DiffList, Empty, StatusBadge, VList, num, type Input } from './kit';
import { useJob, type Outcome } from './useJob';
import { ViewBar } from './TextView';
import { diffSection, makeReport } from './reportParts';

export interface LogSettings {
  view: 'events' | 'lines';
  levels: Level[];
  keepNumbers: boolean;
  keysText: string;
  status: 'changes' | 'all';
}

export const defaultLogSettings = (): LogSettings => ({ view: 'events', levels: [], keepNumbers: false, keysText: '', status: 'changes' });

const LEVEL_TONE: Record<Level, string> = { fatal: 'text-red-700 dark:text-red-300', error: 'text-red-600 dark:text-red-300', warn: 'text-amber-600 dark:text-amber-300', info: 'text-sky-700 dark:text-sky-300', debug: 'text-gray-500', trace: 'text-gray-400', other: 'text-gray-400' };

export const LogView = ({ a, b, s, set, rules, onOutcome }: { a: Input; b: Input; s: LogSettings; set: (p: Partial<LogSettings>) => void; rules: Rules; onOutcome: (o: Outcome | null) => void }) => {
  const both = !!a.text.trim() && !!b.text.trim();
  const opts: LogOptions = useMemo(() => ({ levels: s.levels, keepNumbers: s.keepNumbers, keys: s.keysText.split(',').map((x) => x.trim()).filter(Boolean).length ? s.keysText.split(',').map((x) => x.trim()).filter(Boolean) : undefined }), [s.levels, s.keepNumbers, s.keysText]);
  const job = useJob((signal) => (both ? run('logs', [a.text, b.text, opts], { signal }) : null), [a.text, b.text, opts]);
  const lines = useJob((signal) => (both && s.view === 'lines' ? run('text', [a.text, b.text, { rules }], { signal }) : null), [a.text, b.text, rules, s.view], 0);
  const d = job.result as LogDiff | null;
  const lt = lines.result as TextResult | null;
  const [q, setQ] = useState('');
  const rows = useMemo(() => (d ? d.rows.filter((r) => (s.status === 'all' || r.status !== 'same' || r.stackChanged || r.levelA !== r.levelB) && (!q || r.template.toLowerCase().includes(q.toLowerCase()))) : []), [d, s.status, q]);

  useEffect(() => {
    if (!d) return onOutcome(null);
    const summary = summarizeLogs(d);
    onOutcome({
      summary,
      anchors: logAnchors(d.rows),
      report: () =>
        makeReport({
          mode: 'Log comparison',
          nameA: a.name,
          nameB: b.name,
          summary,
          settings: [s.keepNumbers ? 'Numbers kept in messages' : 'Numbers, IDs and times ignored in messages', ...(s.levels.length ? [`Levels: ${s.levels.join(', ')}`] : [])],
          sections: [
            { kind: 'table', title: 'Levels', head: ['Level', a.name, b.name], rows: LEVELS.filter((l) => d.levelsA[l] || d.levelsB[l]).map((l) => [l, d.levelsA[l], d.levelsB[l]]) },
            { kind: 'table', title: 'Messages that changed', head: ['Status', 'Level', 'Message', 'Count before', 'Count after', 'First line'], rows: d.rows.filter((r) => r.status !== 'same' || r.stackChanged).map((r) => [r.stackChanged && r.status === 'same' ? 'stack changed' : r.status, r.levelA && r.levelB && r.levelA !== r.levelB ? `${r.levelA} → ${r.levelB}` : r.level, r.exampleB ?? r.exampleA ?? r.template, r.countA, r.countB, r.lineB ?? r.lineA ?? '']) },
            ...(lt ? [diffSection(lt.rows, a.name, b.name, 'Raw line changes')] : []),
          ],
        }),
      extras: [],
      footer: `${num(d.eventsA)} → ${num(d.eventsB)} events · ${num(d.newErrors)} new error ${d.newErrors === 1 ? 'message' : 'messages'}${job.ms ? ` · ${job.ms} ms` : ''}`,
      history: { settings: s, textA: a.text, textB: b.text },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, lt]);

  if (!both) return <Empty title="Paste or open two logs">Plain text logs and JSON lines both work. Times, IDs and numbers are ignored when grouping messages.</Empty>;
  if (job.error) return <Empty title="Could not compare">{job.error}</Empty>;
  if (!d) return <Empty title="Reading the logs…" />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewBar>
        <ToolbarSegment
          label="View"
          value={s.view}
          onChange={(v) => set({ view: v })}
          options={[
            { value: 'events', label: 'By message' },
            { value: 'lines', label: 'Line by line' },
          ]}
        />
        {s.view === 'events' && (
          <>
            <ToolbarSegment
              label="Show"
              value={s.status}
              onChange={(v) => set({ status: v })}
              options={[
                { value: 'changes', label: 'Differences' },
                { value: 'all', label: 'All' },
              ]}
            />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter messages" aria-label="Filter messages" className="h-8 w-44 rounded-lg border border-gray-200 bg-white px-2 text-sm dark:border-white/15 dark:bg-white/5" />
          </>
        )}
        <span className="flex-1" />
        <span className="flex flex-wrap gap-2 text-xs tabular-nums">
          {LEVELS.filter((l) => d.levelsA[l] || d.levelsB[l]).map((l) => (
            <span key={l} className={LEVEL_TONE[l]}>
              {l} {num(d.levelsA[l])}→{num(d.levelsB[l])}
            </span>
          ))}
        </span>
      </ViewBar>
      <div className="min-h-0 flex-1">
        {s.view === 'lines' ? (
          lt ? (
            <DiffList rows={lt.rows} layout="unified" context={2} ignoreCase={rules.case} label="Log lines" />
          ) : (
            <Empty title="Comparing lines…" />
          )
        ) : !rows.length ? (
          <Empty title="No differences in messages">The same kinds of messages appear the same number of times.</Empty>
        ) : (
          <VList
            label="Messages"
            items={rows}
            height={52}
            render={(r) => (
              <div className="flex h-full items-center gap-3 border-b border-gray-50 px-3 text-[13px] dark:border-white/5">
                <span className="flex w-[110px] shrink-0 flex-col items-start gap-0.5">
                  <StatusBadge status={r.status === 'same' && r.stackChanged ? 'stack' : r.status} />
                  <span className={cn('text-[11px] font-semibold uppercase', LEVEL_TONE[r.level])}>{r.levelA && r.levelB && r.levelA !== r.levelB ? `${r.levelA} → ${r.levelB}` : r.level}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-ft-ink dark:text-white" title={r.exampleB ?? r.exampleA}>
                    {r.exampleB ?? r.exampleA ?? r.template}
                  </span>
                  <span className="block truncate font-mono text-[11px] text-gray-400" title={r.template}>
                    {r.template}
                    {r.stackChanged ? ' · stack trace differs' : ''}
                  </span>
                </span>
                <span className="w-[90px] shrink-0 text-right text-xs tabular-nums text-gray-500">
                  {num(r.countA)} → {num(r.countB)}
                  <span className="block text-[11px] text-gray-400">line {r.lineB ?? r.lineA}</span>
                </span>
              </div>
            )}
          />
        )}
      </div>
    </div>
  );
};
