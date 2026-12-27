'use client';

/*
 * Profile: counts worked out from every row of the data as the table shows it (after Clean and
 * Steps). Nothing is estimated: empty cells, unique values, duplicates, number summaries,
 * a histogram, the most common values, and cells that look wrong with the rows they are on.
 */
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { StatTile } from '@/components/tools/TextKit';
import type { ColumnProfile, Profile } from '@/lib/data/profile';
import { Cancelled, request } from '../worker/client';
import type { Ds } from './useDatasets';

const pct = (n: number, of: number) => (of ? `${((n / of) * 100).toFixed(n && n / of < 0.001 ? 2 : 1)}%` : '0%');

const Bars = ({ bins }: { bins: { label: string; count: number }[] }) => {
  const max = Math.max(1, ...bins.map((b) => b.count));
  return (
    <div className="flex h-16 items-end gap-[2px]" role="img" aria-label="Histogram">
      {bins.map((b, i) => (
        <span key={i} title={`${b.label}: ${b.count.toLocaleString()}`} className="flex-1 rounded-t-[3px] bg-ft-purple/70 dark:bg-ft-violet/70 min-h-[1px]" style={{ height: `${(b.count / max) * 100}%`, opacity: b.count ? 1 : 0.15 }} />
      ))}
    </div>
  );
};

const Row = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <div className="flex items-baseline justify-between gap-3 py-0.5">
    <dt className="text-gray-500 dark:text-gray-400">{k}</dt>
    <dd className="min-w-0 truncate text-right tabular-nums text-ft-ink dark:text-gray-100" title={typeof v === 'string' ? v : undefined}>
      {v}
    </dd>
  </div>
);

const ColumnCard = ({ c, onRow }: { c: ColumnProfile; onRow: (row: number) => void }) => {
  const filled = c.rows - c.empty;
  const topMax = Math.max(1, ...c.top.map((t) => t.count));
  return (
    <section className="rounded-2xl border border-gray-200 dark:border-white/10 p-4 min-w-0">
      <header className="flex items-baseline justify-between gap-3">
        <h3 className="truncate text-[15px] font-semibold text-ft-ink dark:text-white" title={c.name}>
          {c.name}
        </h3>
        <span className="shrink-0 text-[12.5px] text-gray-500 dark:text-gray-400" title={c.type}>
          {c.word}
        </span>
      </header>
      <dl className="mt-2 text-[13px]">
        <Row k="Empty" v={`${c.empty.toLocaleString()} · ${pct(c.empty, c.rows)}`} />
        <Row k="Different values" v={c.unique.toLocaleString()} />
        <Row k="Repeated" v={`${c.duplicates.toLocaleString()} rows`} />
        {c.numbers && (
          <>
            <Row k="Smallest" v={c.numbers.min} />
            <Row k="Largest" v={c.numbers.max} />
            <Row k="Average" v={c.numbers.mean} />
            <Row k="Median" v={c.numbers.median} />
            {c.numbers.std !== null && <Row k="Standard deviation" v={c.numbers.std} />}
            <Row k="Sum" v={c.numbers.sum} />
          </>
        )}
        {c.dates && (
          <>
            <Row k="Earliest" v={c.dates.min} />
            <Row k="Latest" v={c.dates.max} />
          </>
        )}
        {c.lengths && !c.numbers && <Row k="Length" v={`${c.lengths.min}–${c.lengths.max} characters`} />}
      </dl>
      {c.histogram && c.histogram.length > 1 && (
        <div className="mt-3">
          <Bars bins={c.histogram.map((b) => ({ label: `${b.from} to ${b.to}`, count: b.count }))} />
          <div className="mt-1 flex justify-between gap-2 text-[11.5px] text-gray-500 tabular-nums">
            <span className="truncate">{c.histogram[0].from}</span>
            <span className="truncate">{c.histogram[c.histogram.length - 1].to}</span>
          </div>
        </div>
      )}
      {!c.histogram && c.top.length > 0 && filled > 0 && (
        <ul className="mt-3 space-y-1">
          {c.top.slice(0, 5).map((t, i) => (
            <li key={i} className="relative overflow-hidden rounded-md px-2 py-0.5 text-[12.5px]">
              <span className="absolute inset-y-0 left-0 bg-ft-lilac dark:bg-ft-purple/25" style={{ width: `${(t.count / topMax) * 100}%` }} />
              <span className="relative flex justify-between gap-2">
                <span className="truncate text-ft-ink dark:text-gray-100">{t.value === '' ? '(empty text)' : t.value}</span>
                <span className="shrink-0 tabular-nums text-gray-500">{t.count.toLocaleString()}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {c.issues.length > 0 && (
        <div className="mt-3 space-y-2">
          {c.issues.map((x) => (
            <details key={x.kind} className="rounded-xl bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-[12.5px]">
              <summary className="cursor-pointer font-medium text-amber-800 dark:text-amber-200">
                {x.message} · {x.count.toLocaleString()}
              </summary>
              <ul className="mt-1.5 space-y-0.5">
                {x.examples.map((e, i) => (
                  <li key={i}>
                    <button type="button" onClick={() => onRow(e.row)} className="text-left text-amber-900 hover:underline dark:text-amber-100">
                      Row {(e.row + 1).toLocaleString()}: “{e.value.length > 60 ? `${e.value.slice(0, 60)}…` : e.value}”
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      )}
    </section>
  );
};

export const ProfileView = ({ ds, onRow }: { ds: Ds; onRow: (row: number) => void }) => {
  const [got, setGot] = useState<{ tag: string; profile?: Profile; error?: string } | null>(null);
  const tag = `${ds.key}:${ds.version}`;
  useEffect(() => {
    if (got?.tag === tag) return;
    let live = true;
    request<'profile'>({ type: 'profile', key: ds.key })
      .then((r) => live && setGot({ tag, profile: r.profile }))
      .catch((e) => live && !(e instanceof Cancelled) && setGot({ tag, error: e instanceof Error ? e.message : 'Could not work this out.' }));
    return () => {
      live = false;
    };
  }, [tag, ds.key, got?.tag]);

  if (got?.error) return <p className="p-6 text-sm text-red-700 dark:text-red-300">{got.error}</p>;
  const p = got?.profile;
  if (!p)
    return (
      <p className="p-6 text-sm text-gray-500 flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Counting every row…
      </p>
    );
  const issues = p.columns.reduce((n, c) => n + c.issues.length, 0);
  return (
    <div className="p-4 sm:p-5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <StatTile label="Rows" value={p.rows.toLocaleString()} />
        <StatTile label="Columns" value={p.columns.length.toLocaleString()} />
        <StatTile label="Repeated rows" value={p.duplicateRows.toLocaleString()} />
        <StatTile label="Empty cells" value={p.emptyCells.toLocaleString()} />
      </div>
      <p className="mt-3 text-[13px] text-gray-500 dark:text-gray-400">
        From all {p.rows.toLocaleString()} rows after Clean and Steps.{issues ? ` ${issues} ${issues === 1 ? 'thing' : 'things'} to check, shown in amber.` : ''}
      </p>
      <div className="mt-4 grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(250px,1fr))]">
        {p.columns.map((c, i) => (
          <ColumnCard key={`${i}:${c.name}`} c={c} onRow={onRow} />
        ))}
      </div>
    </div>
  );
};
