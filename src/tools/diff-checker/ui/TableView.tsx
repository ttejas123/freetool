'use client';

/*
 * CSV, TSV and spreadsheets: rows matched by key columns (or by position), cells compared as text,
 * numbers or dates, formulas and cached results compared separately, number formats on request.
 * Values are what the file saved: formulas are not recalculated.
 */
import { tableAnchors } from '@/lib/compare/anchors';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { cn } from '@/lib/utils';
import type { OpResult, Src } from '@/lib/compare/ops';
import { defaultTableOptions, type Cell, type TableDiff, type TableOptions, type TableRow } from '@/lib/compare/table';
import { summarizeTable } from '@/lib/compare/summary';
import { ToolbarSegment } from '@/components/tools/Editor';
import { run } from '../worker/client';
import { ADD, CHG, DEL, Empty, StatusBadge, num, type Input } from './kit';
import { useJob, type Outcome } from './useJob';
import { ViewBar } from './TextView';
import { makeReport } from './reportParts';

export interface TableSettings extends TableOptions {
  keysText: string;
  ignoreColumnsText: string;
  delimiter: string;
  only: 'all' | 'changed';
  sheet: number;
}

export const defaultTableSettings = (): TableSettings => ({ ...defaultTableOptions(), keysText: '', ignoreColumnsText: '', delimiter: '', only: 'changed', sheet: 0 });

const srcOf = (x: Input): Src => (x.bytes && !/\.(?:csv|tsv|tab|txt)$/i.test(x.name) ? { name: x.name, bytes: x.bytes } : { name: x.name || 'data.csv', text: x.text });

const cellText = (c: Cell | undefined, kind: string) => (!c ? '' : kind === 'formula' && c.f !== undefined ? `=${c.f}` : kind === 'format' ? (c.z ?? 'General') : (c.w ?? c.v));

type R = OpResult<'tables'>;

const COL_W = 150;

const Grid = ({ d, only, header }: { d: TableDiff; only: 'all' | 'changed'; header: boolean }) => {
  const rows = useMemo(() => (only === 'changed' ? d.rows.filter((r) => r.type !== 'same' || r.moved) : d.rows), [d, only]);
  const scroller = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current, estimateSize: () => 30, overscan: 20 });
  const cols = d.columns;
  const width = 120 + cols.length * COL_W;
  const val = (r: TableRow, k: number) => {
    const col = cols[k];
    const ca = r.a !== undefined && col.a !== undefined ? d.dataA[r.a]?.[col.a] : undefined;
    const cb = r.b !== undefined && col.b !== undefined ? d.dataB[r.b]?.[col.b] : undefined;
    const ch = r.changes.filter((c) => c.col === k);
    if (r.type === 'del') return <span className="truncate">{ca?.w ?? ca?.v ?? ''}</span>;
    if (!ch.length) return <span className={cn('truncate', col.a === undefined && 'text-[#15803d]', col.b === undefined && 'text-gray-400 line-through')}>{(cb ?? ca)?.w ?? (cb ?? ca)?.v ?? ''}</span>;
    const c = ch[0];
    return (
      <span className="flex min-w-0 flex-col leading-tight" title={ch.map((x) => `${x.kind}: ${cellText(x.from, x.kind)} → ${cellText(x.to, x.kind)}`).join('\n')}>
        <span className="truncate text-[11px] text-[#b91c1c] line-through dark:text-[#f87171]">{cellText(c.from, c.kind)}</span>
        <span className="truncate font-medium text-[#15803d] dark:text-[#4ade80]">
          {c.kind === 'format' ? `format ${cellText(c.to, c.kind)}` : cellText(c.to, c.kind)}
        </span>
      </span>
    );
  };
  return (
    <div ref={scroller} className="h-full overflow-auto text-[13px]" role="table" aria-label="Table differences" aria-rowcount={rows.length}>
      <div style={{ width, minWidth: '100%' }}>
        <div className="sticky top-0 z-10 flex border-b border-gray-200 bg-white text-xs font-semibold text-gray-600 dark:border-white/10 dark:bg-[#141414] dark:text-gray-300" role="row">
          <span className="w-[120px] shrink-0 px-2 py-1.5">Row</span>
          {cols.map((c, k) => (
            <span key={k} role="columnheader" className={cn('shrink-0 truncate px-2 py-1.5', c.a === undefined && 'bg-[#dcfce7] dark:bg-[#14532d]/50', c.b === undefined && 'bg-[#fee2e2] dark:bg-[#7f1d1d]/50')} style={{ width: COL_W }} title={c.a === undefined ? 'New column' : c.b === undefined ? 'Removed column' : c.name}>
              {header ? c.name : `Column ${k + 1}`}
            </span>
          ))}
        </div>
        <div style={{ height: v.getTotalSize(), position: 'relative' }}>
          {v.getVirtualItems().map((it) => {
            const r = rows[it.index];
            return (
              <div key={it.key} role="row" style={{ position: 'absolute', top: 0, left: 0, height: 30, transform: `translateY(${it.start}px)` }} className={cn('flex items-center border-b border-gray-50 dark:border-white/5', r.type === 'add' && ADD, r.type === 'del' && DEL)}>
                <span className="flex w-[120px] shrink-0 items-center gap-1 px-2 text-xs text-gray-500">
                  <StatusBadge status={r.type === 'add' ? 'added' : r.type === 'del' ? 'removed' : r.type === 'change' ? 'changed' : r.moved ? 'moved' : 'same'} />
                  <span className="truncate tabular-nums" title={r.key ? `Key ${r.key}` : undefined}>
                    {r.a !== undefined ? r.a + 1 + (header ? 1 : 0) : '–'}→{r.b !== undefined ? r.b + 1 + (header ? 1 : 0) : '–'}
                  </span>
                </span>
                {cols.map((_, k) => (
                  <span key={k} role="cell" className={cn('flex h-full shrink-0 items-center px-2', r.changes.some((c) => c.col === k) && CHG)} style={{ width: COL_W }}>
                    {val(r, k)}
                  </span>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export const TableView = ({ a, b, s, set, onOutcome }: { a: Input; b: Input; s: TableSettings; set: (p: Partial<TableSettings>) => void; onOutcome: (o: Outcome | null) => void }) => {
  const ready = (x: Input) => !!x.bytes || !!x.text.trim();
  const both = ready(a) && ready(b);
  const opts = useMemo(
    () => ({
      header: s.header,
      keys: s.keysText.split(',').map((x) => x.trim()).filter(Boolean),
      columns: s.columns,
      compare: s.compare,
      formats: s.formats,
      trim: s.trim,
      ignoreCase: s.ignoreCase,
      numbers: s.numbers,
      dates: s.dates,
      tolerance: s.tolerance,
      ignoreColumns: s.ignoreColumnsText.split(',').map((x) => x.trim()).filter(Boolean),
      delimiter: s.delimiter,
    }),
    [s.header, s.keysText, s.columns, s.compare, s.formats, s.trim, s.ignoreCase, s.numbers, s.dates, s.tolerance, s.ignoreColumnsText, s.delimiter],
  );
  const job = useJob((signal) => (both ? run('tables', [srcOf(a), srcOf(b), opts], { signal, timeout: 120_000 }) : null), [a, b, opts], 300);
  const r = job.result as R | null;
  const [sheet, setSheet] = useState(0);
  useEffect(() => setSheet(0), [r]);
  const cur = r?.diffs[sheet];

  useEffect(() => {
    if (!r) return onOutcome(null);
    const matchedA = new Set(r.matches.filter((m) => m.a !== undefined && m.b !== undefined).map((m) => m.a));
    const matchedB = new Set(r.matches.filter((m) => m.a !== undefined && m.b !== undefined).map((m) => m.b));
    const sheets = { removed: r.sheetsA.filter((_, i) => !matchedA.has(i)).map((x) => x.name), added: r.sheetsB.filter((_, i) => !matchedB.has(i)).map((x) => x.name) };
    const summary = summarizeTable(r.diffs.map((d) => d.diff.stats), r.sheetsA.length > 1 || r.sheetsB.length > 1 ? sheets : undefined, opts.keys.length > 0);
    const t = r.diffs.reduce((n, d) => n + d.diff.stats.rowsAdded + d.diff.stats.rowsRemoved + d.diff.stats.rowsChanged, 0);
    const settings = [opts.keys.length ? `Rows matched by ${opts.keys.join(' + ')}` : 'Rows matched by position', `Compared: ${opts.compare}`, ...(opts.ignoreColumns.length ? [`Ignored columns: ${opts.ignoreColumns.join(', ')}`] : []), ...(opts.tolerance ? [`Numbers within ${opts.tolerance}`] : []), ...(opts.dates ? ['Dates compared as dates'] : [])];
    onOutcome({
      summary,
      anchors: tableAnchors(r.diffs),
      report: () =>
        makeReport({
          mode: 'Table comparison',
          nameA: a.name,
          nameB: b.name,
          summary,
          settings,
          sections: [
            { kind: 'table', title: 'Sheets', head: ['Sheet', 'Rows added', 'Rows removed', 'Rows changed', 'Cells changed', 'Formulas changed'], rows: r.diffs.map((d) => [d.a === d.b ? d.a : `${d.a} → ${d.b}`, d.diff.stats.rowsAdded, d.diff.stats.rowsRemoved, d.diff.stats.rowsChanged, d.diff.stats.cellsChanged, d.diff.stats.formulasChanged]) },
            ...(sheets.added.length || sheets.removed.length ? [{ kind: 'pairs' as const, title: 'Sheets added or removed', pairs: [...sheets.added.map((x) => ['Added', x] as [string, string]), ...sheets.removed.map((x) => ['Removed', x] as [string, string])] }] : []),
            { kind: 'text', title: 'Every change (CSV)', text: r.csv.split('\n').slice(0, 2000).join('\n') },
          ],
        }),
      extras: [
        { label: 'Changes (CSV)', name: 'table-changes.csv', type: 'text/csv', make: () => r.csv },
        { label: 'Changes (JSON)', name: 'table-changes.json', type: 'application/json', make: () => r.json },
        { label: 'Annotated workbook (.xlsx)', name: 'comparison.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', make: () => run('tableXlsx', [srcOf(a), srcOf(b), opts, `${a.name} vs ${b.name}`], { timeout: 120_000 }) },
      ],
      footer: t ? `${num(t)} rows differ across ${r.diffs.length} ${r.diffs.length === 1 ? 'sheet' : 'sheets'}${job.ms ? ` · ${job.ms} ms` : ''}` : 'The tables hold the same data',
      history: { settings: s, textA: a.bytes ? undefined : a.text, textB: b.bytes ? undefined : b.text },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r]);

  if (!both) return <Empty title="Add two tables">Paste CSV, or open CSV, TSV, Excel (.xlsx, .xls) or OpenDocument files. Set key columns in the panel to match rows by ID.</Empty>;
  if (job.error) return <Empty title="Could not compare">{job.error}</Empty>;
  if (!r) return <Empty title="Reading and comparing…" />;
  if (!r.diffs.length) return <Empty title="No sheets to compare">No sheet names match. The first file has {r.sheetsA.map((x) => x.name).join(', ')}; the second has {r.sheetsB.map((x) => x.name).join(', ')}.</Empty>;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewBar>
        {r.diffs.length > 1 && (
          <select aria-label="Sheet" value={sheet} onChange={(e) => setSheet(+e.target.value)} className="h-8 max-w-[220px] rounded-lg border border-gray-200 bg-white px-2 text-sm dark:border-white/15 dark:bg-white/5">
            {r.diffs.map((d, i) => (
              <option key={i} value={i}>
                {d.a === d.b ? d.a : `${d.a} ↔ ${d.b}`} ({num(d.diff.stats.rowsAdded + d.diff.stats.rowsRemoved + d.diff.stats.rowsChanged)})
              </option>
            ))}
          </select>
        )}
        <ToolbarSegment
          label="Rows"
          value={s.only}
          onChange={(o) => set({ only: o })}
          options={[
            { value: 'changed', label: 'Changed rows' },
            { value: 'all', label: 'All rows' },
          ]}
        />
        <span className="flex-1" />
        {cur && (
          <span className="text-xs tabular-nums text-gray-500">
            +{num(cur.diff.stats.rowsAdded)} −{num(cur.diff.stats.rowsRemoved)} ~{num(cur.diff.stats.rowsChanged)} rows · {num(cur.diff.stats.cellsChanged)} cells
            {cur.diff.stats.colsAdded + cur.diff.stats.colsRemoved ? ` · columns +${cur.diff.stats.colsAdded} −${cur.diff.stats.colsRemoved}` : ''}
          </span>
        )}
      </ViewBar>
      {cur && (cur.diff.keyProblems.length > 0 || cur.diff.duplicates.length > 0) && (
        <div className="shrink-0 border-b border-gray-100 bg-amber-50/60 px-3 py-1.5 text-xs text-amber-800 dark:border-white/10 dark:bg-amber-500/10 dark:text-amber-200">
          {cur.diff.keyProblems.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
          {cur.diff.duplicates.length > 0 && (
            <p>
              {num(cur.diff.duplicates.length)} keys appear more than once (e.g. “{cur.diff.duplicates[0].key}” on the {cur.diff.duplicates[0].side}); they are paired in order.
            </p>
          )}
        </div>
      )}
      <div className="min-h-0 flex-1">{cur && (cur.diff.equal ? <Empty title="No differences">This sheet holds the same data in both files.</Empty> : <Grid d={cur.diff} only={s.only} header={s.header} />)}</div>
    </div>
  );
};
