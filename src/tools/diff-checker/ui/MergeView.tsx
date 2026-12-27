'use client';

/*
 * Three-way merge: the common ancestor (base) and two edited versions. Changes made on one side
 * only merge on their own; changes to the same lines are conflicts to resolve one by one. Unresolved
 * conflicts stay in the result as standard conflict markers.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { conflictIds, mergedText, type MergeResult, type Resolution } from '@/lib/compare/merge';
import { summarizeMerge } from '@/lib/compare/summary';
import { ToolbarSegment } from '@/components/tools/Editor';
import { smallButton } from '@/components/tools/PanelControls';
import { run } from '../worker/client';
import { ADD, DEL, Empty, StatusBadge, num, type Input } from './kit';
import { useJob, type Outcome } from './useJob';
import { ChangeNav, ViewBar } from './TextView';
import { makeReport } from './reportParts';

const Lines = ({ lines, tone, empty = '(nothing)' }: { lines: string[]; tone?: string; empty?: string }) => (
  <pre className={cn('min-h-[28px] overflow-x-auto whitespace-pre-wrap break-words rounded-md px-2 py-1 font-mono text-[12.5px] leading-[1.55]', tone)}>{lines.length ? lines.join('\n') : <span className="italic text-gray-400">{empty}</span>}</pre>
);

export const MergeView = ({ base, a, b, onOutcome }: { base: Input; a: Input; b: Input; onOutcome: (o: Outcome | null) => void }) => {
  const ready = !!base.text || !!a.text || !!b.text;
  const job = useJob((signal) => (ready ? run('merge', [base.text, a.text, b.text], { signal }) : null), [base.text, a.text, b.text]);
  const r = job.result as MergeResult | null;
  const [res, setRes] = useState<Map<number, Resolution>>(new Map());
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [view, setView] = useState<'conflicts' | 'result'>('conflicts');
  const [at, setAt] = useState(-1);
  const refs = useRef(new Map<number, HTMLElement>());
  useEffect(() => {
    setRes(new Map());
    setAt(-1);
  }, [r]);
  const ids = useMemo(() => (r ? conflictIds(r) : []), [r]);
  const names = { left: a.name || 'mine', base: base.name || 'base', right: b.name || 'theirs' };
  const merged = useMemo(() => (r ? mergedText(r, res, names) : { text: '', open: 0 }), [r, res, names.left, names.base, names.right]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (id: number, p: Resolution | null) =>
    setRes((m) => {
      const n = new Map(m);
      if (p) n.set(id, p);
      else n.delete(id);
      return n;
    });
  const go = (i: number) => {
    setAt(i);
    setView('conflicts');
    refs.current.get(ids[i])?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  useEffect(() => {
    if (!r) return onOutcome(null);
    const summary = summarizeMerge(r, merged.open);
    onOutcome({
      summary,
      report: () =>
        makeReport({
          mode: 'Three-way merge',
          nameA: a.name,
          nameB: b.name,
          title: `Merge of ${a.name} and ${b.name}`,
          summary,
          settings: [`Base: ${base.name}`],
          sections: [
            { kind: 'pairs', title: 'Merge', pairs: [['Conflicts', num(r.conflicts)], ['Still open', num(merged.open)], ['Taken from first', num(r.autoLeft)], ['Taken from second', num(r.autoRight)], ['Same on both', num(r.autoBoth)]] },
            { kind: 'text', title: 'Merged result', text: merged.text },
          ],
        }),
      extras: [{ label: merged.open ? 'Merged file (with conflict markers)' : 'Merged file', name: `merged-${b.name || 'file.txt'}`, type: 'text/plain', make: () => merged.text }],
      copy: merged.text,
      footer: r.conflicts ? `${num(r.conflicts)} conflicts · ${num(merged.open)} open · ${num(r.autoLeft + r.autoRight + r.autoBoth)} merged automatically` : `No conflicts · ${num(r.autoLeft + r.autoRight + r.autoBoth)} changes merged`,
      history: { settings: {}, textA: a.text, textB: b.text },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r, merged]);

  if (!ready) return <Empty title="Add the base and two edited versions">The base is the version both edits started from. Changes on one side merge on their own; overlapping ones become conflicts you choose between.</Empty>;
  if (job.error) return <Empty title="Could not merge">{job.error}</Empty>;
  if (!r) return <Empty title="Merging…" />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewBar>
        <ToolbarSegment
          label="View"
          value={view}
          onChange={setView}
          options={[
            { value: 'conflicts', label: `Changes${r.conflicts ? ` (${r.conflicts} conflicts)` : ''}` },
            { value: 'result', label: 'Result' },
          ]}
        />
        {merged.open > 0 && (
          <>
            <button type="button" className={smallButton} onClick={() => setRes(new Map(ids.map((id) => [id, { pick: 'left' as const }])))}>
              All mine
            </button>
            <button type="button" className={smallButton} onClick={() => setRes(new Map(ids.map((id) => [id, { pick: 'right' as const }])))}>
              All theirs
            </button>
          </>
        )}
        <span className="flex-1" />
        <ChangeNav count={ids.length} at={at} go={go} />
      </ViewBar>
      <div className="min-h-0 flex-1 overflow-auto p-3">
        {view === 'result' ? (
          <pre className="whitespace-pre-wrap break-words font-mono text-[12.5px] leading-[1.55] text-ft-ink dark:text-white">{merged.text}</pre>
        ) : (
          <div className="space-y-2">
            {r.chunks.map((c, i) => {
              if (c.type === 'stable')
                return c.lines.length > 6 ? (
                  <details key={i} className="rounded-md text-xs text-gray-500">
                    <summary className="cursor-pointer px-2 py-1">{num(c.lines.length)} unchanged lines</summary>
                    <Lines lines={c.lines} />
                  </details>
                ) : (
                  <Lines key={i} lines={c.lines} tone="text-gray-500" />
                );
              if (c.type === 'auto')
                return (
                  <div key={i} className="rounded-lg border border-gray-100 p-2 dark:border-white/10">
                    <p className="mb-1 flex items-center gap-2 text-xs text-gray-500">
                      <StatusBadge status="added" /> Merged from {c.from === 'both' ? 'both (same change)' : c.from === 'left' ? names.left : names.right}
                    </p>
                    <Lines lines={c.lines} tone={ADD} empty="(lines removed)" />
                  </div>
                );
              const chosen = res.get(c.id);
              return (
                <section
                  key={i}
                  ref={(el) => {
                    if (el) refs.current.set(c.id, el);
                  }}
                  aria-label={`Conflict ${ids.indexOf(c.id) + 1}`}
                  className={cn('rounded-xl border-2 p-3', chosen ? 'border-[#86efac] dark:border-[#16a34a]/60' : 'border-[#fca5a5] dark:border-[#dc2626]/60')}
                >
                  <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-ft-ink dark:text-white">
                    Conflict {ids.indexOf(c.id) + 1}
                    {chosen && <StatusBadge status={chosen.pick === 'custom' ? 'edited' : `use ${chosen.pick}`} />}
                  </p>
                  <div className="grid gap-2 md:grid-cols-3">
                    <div>
                      <p className="mb-1 text-xs font-medium text-gray-500">{names.left}</p>
                      <Lines lines={c.left} tone={DEL} />
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-medium text-gray-500">{names.base} (base)</p>
                      <Lines lines={c.base} tone="bg-gray-50 dark:bg-white/[0.03]" />
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-medium text-gray-500">{names.right}</p>
                      <Lines lines={c.right} tone={ADD} />
                    </div>
                  </div>
                  {editing === c.id ? (
                    <div className="mt-2">
                      <textarea value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Your version of this part" className="h-28 w-full rounded-lg border border-gray-200 bg-white p-2 font-mono text-[12.5px] dark:border-white/15 dark:bg-white/5" />
                      <div className="mt-1 flex gap-2">
                        <button
                          type="button"
                          className={smallButton}
                          onClick={() => {
                            pick(c.id, { pick: 'custom', text: draft });
                            setEditing(null);
                          }}
                        >
                          Use this
                        </button>
                        <button type="button" className={smallButton} onClick={() => setEditing(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {(
                        [
                          ['left', `Use ${names.left}`],
                          ['right', `Use ${names.right}`],
                          ['left-right', 'Both, mine first'],
                          ['right-left', 'Both, theirs first'],
                          ['base', 'Keep base'],
                        ] as const
                      ).map(([p, label]) => (
                        <button key={p} type="button" aria-pressed={chosen?.pick === p} className={cn(smallButton, chosen?.pick === p && 'border-ft-purple bg-ft-lilac text-ft-purple dark:bg-ft-purple/20')} onClick={() => pick(c.id, chosen?.pick === p ? null : { pick: p })}>
                          {label}
                        </button>
                      ))}
                      <button
                        type="button"
                        className={smallButton}
                        onClick={() => {
                          setDraft((chosen?.pick === 'custom' ? chosen.text : [...c.left].join('\n')) || '');
                          setEditing(c.id);
                        }}
                      >
                        Edit…
                      </button>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
