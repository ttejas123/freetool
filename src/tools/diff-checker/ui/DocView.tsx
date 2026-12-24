'use client';

/*
 * Word, OpenDocument, RTF, Markdown and HTML documents compared paragraph by paragraph: reworded,
 * added, removed and moved paragraphs, formatting changes on the same text, table cells, links,
 * images, headers, footers, notes and document properties. A PDF beside a Word file compares text.
 * This reads what the files say; it is not Word's own rendering or its tracked changes.
 */
import { useEffect, useMemo } from 'react';
import { cn } from '@/lib/utils';
import type { OpResult, Src } from '@/lib/compare/ops';
import { inlineDiff, type TextResult } from '@/lib/compare/text';
import type { BlockChange } from '@/lib/compare/document';
import { summarizeDocs } from '@/lib/compare/summary';
import { ToolbarSegment } from '@/components/tools/Editor';
import { run } from '../worker/client';
import { ADD, ADD_MARK, DEL, DEL_MARK, DiffList, Empty, MOVE, StatusBadge, num, type Input } from './kit';
import { useJob, type Outcome } from './useJob';
import { ViewBar } from './TextView';
import { diffSection, makeReport } from './reportParts';

export interface DocSettings {
  view: 'redline' | 'side' | 'props';
  only: boolean;
  formatting: boolean;
}

export const defaultDocSettings = (): DocSettings => ({ view: 'redline', only: true, formatting: true });

const srcOf = (x: Input): Src => (x.bytes ? { name: x.name, bytes: x.bytes } : { name: x.name || 'document.md', text: x.text });

const Words = ({ a, b }: { a: string; b: string }) => {
  const parts = useMemo(() => (a.length + b.length < 20_000 ? inlineDiff(a, b, 'words') : null), [a, b]);
  if (!parts) return <span>{b}</span>;
  return (
    <>
      {parts.map((p, i) =>
        p.added ? (
          <ins key={i} className={cn(ADD_MARK, 'px-0.5 no-underline')}>
            {p.value}
          </ins>
        ) : p.removed ? (
          <del key={i} className={cn(DEL_MARK, 'px-0.5')}>
            {p.value}
          </del>
        ) : (
          <span key={i}>{p.value}</span>
        ),
      )}
    </>
  );
};

const label = (c: BlockChange) => {
  const blk = c.b ?? c.a!;
  return `${blk.part !== 'body' ? `${blk.part} · ` : ''}${blk.kind === 'heading' ? `heading ${blk.level ?? ''}` : blk.kind}`;
};

const Block = ({ c }: { c: BlockChange }) => {
  const blk = c.b ?? c.a!;
  const text = blk.kind === 'heading' ? 'text-[17px] font-semibold' : 'text-[15px]';
  return (
    <div className={cn('rounded-lg px-3 py-2', c.type === 'added' && ADD, c.type === 'removed' && DEL, c.type === 'moved' && MOVE)}>
      <p className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
        <StatusBadge status={c.type === 'changed' ? 'reworded' : c.type} />
        <span>{label(c)}</span>
        {c.move ? <span>move #{c.move}</span> : null}
      </p>
      {c.type === 'changed' && c.a && c.b && !c.cells ? (
        <p className={cn('whitespace-pre-wrap break-words leading-relaxed text-ft-ink dark:text-white', text)}>
          <Words a={c.a.text} b={c.b.text} />
        </p>
      ) : c.cells ? (
        <table className="text-[13px]">
          <tbody>
            {c.cells.slice(0, 200).map(([r, col, from, to], i) => (
              <tr key={i}>
                <td className="pr-3 text-gray-500">
                  row {r + 1}, column {col + 1}
                </td>
                <td className="pr-3 text-[#b91c1c] line-through dark:text-[#f87171]">{from || '(empty)'}</td>
                <td className="text-[#15803d] dark:text-[#4ade80]">{to || '(empty)'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className={cn('whitespace-pre-wrap break-words leading-relaxed text-ft-ink dark:text-white', text, c.type === 'removed' && 'line-through decoration-[#dc2626]/50')}>{blk.text || (blk.images.length ? `[${blk.images.length} image${blk.images.length > 1 ? 's' : ''}]` : '')}</p>
      )}
      {c.notes.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-[12px] text-amber-700 dark:text-amber-300">
          {c.notes.map((n, i) => (
            <li key={i}>• {n}</li>
          ))}
        </ul>
      )}
    </div>
  );
};

type R = OpResult<'docs'>;

export const DocView = ({ a, b, s, set, onOutcome }: { a: Input; b: Input; s: DocSettings; set: (p: Partial<DocSettings>) => void; onOutcome: (o: Outcome | null) => void }) => {
  const ready = (x: Input) => !!x.bytes || !!x.text.trim();
  const both = ready(a) && ready(b);
  const job = useJob((signal) => (both ? run('docs', [srcOf(a), srcOf(b)], { signal, timeout: 120_000 }) : null), [a, b], 200);
  const r = job.result as R | null;
  const side = useJob((signal) => (r && s.view === 'side' ? run('text', [r.textA, r.textB, {}], { signal }) : null), [r, s.view], 0);
  const changes = useMemo(() => (r ? r.diff.changes.filter((c) => (!s.only || c.type !== 'same') && (s.formatting || c.type !== 'formatting')) : []), [r, s.only, s.formatting]);

  useEffect(() => {
    if (!r) return onOutcome(null);
    const summary = summarizeDocs(r.diff);
    onOutcome({
      summary,
      report: () =>
        makeReport({
          mode: 'Document comparison',
          nameA: a.name,
          nameB: b.name,
          summary,
          settings: [...r.a.warnings, ...r.b.warnings].slice(0, 6),
          sections: [
            { kind: 'table', title: 'Changes', head: ['Change', 'Where', 'Before', 'After', 'Notes'], rows: r.diff.changes.filter((c) => c.type !== 'same').map((c) => [c.type, label(c), c.a?.text ?? '', c.b?.text ?? '', [...c.notes, ...(c.cells ?? []).map(([row, col, f, t]) => `r${row + 1}c${col + 1}: ${f} → ${t}`)].join('; ')]) },
            ...(r.diff.meta.some((m) => m.a !== m.b) ? [{ kind: 'table' as const, title: 'Document properties', head: ['Property', 'Before', 'After'], rows: r.diff.meta.filter((m) => m.a !== m.b).map((m) => [m.name, m.a, m.b]) }] : []),
            ...(side.result ? [diffSection((side.result as TextResult).rows, a.name, b.name, 'Text')] : []),
          ],
        }),
      extras: [
        { label: 'Text of the first document', name: `${a.name.replace(/\.[^.]+$/, '')}.txt`, type: 'text/plain', make: () => r.textA },
        { label: 'Text of the second document', name: `${b.name.replace(/\.[^.]+$/, '')}.txt`, type: 'text/plain', make: () => r.textB },
      ],
      footer: r.diff.equal ? 'Same text, structure and formatting' : `${num(r.diff.counts.changed)} reworded, ${num(r.diff.counts.added)} added, ${num(r.diff.counts.removed)} removed, ${num(r.diff.counts.moved)} moved, ${num(r.diff.counts.formatting)} formatting${job.ms ? ` · ${job.ms} ms` : ''}`,
      history: { settings: s, textA: a.bytes ? undefined : a.text, textB: b.bytes ? undefined : b.text },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r, side.result]);

  if (!both) return <Empty title="Add two documents">Word (.docx), OpenDocument (.odt), RTF, Markdown, HTML or text. A PDF can be compared with a Word file by its text. Paste Markdown to try it.</Empty>;
  if (job.error) return <Empty title="Could not read a document">{job.error}</Empty>;
  if (!r) return <Empty title="Reading the documents…" />;
  const warnings = [...new Set([...r.a.warnings, ...r.b.warnings])];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewBar>
        <ToolbarSegment
          label="View"
          value={s.view}
          onChange={(v) => set({ view: v })}
          options={[
            { value: 'redline', label: 'Redline' },
            { value: 'side', label: 'Side by side' },
            { value: 'props', label: 'Properties' },
          ]}
        />
        {s.view === 'redline' && (
          <ToolbarSegment
            label="Show"
            value={s.only ? 'changes' : 'all'}
            onChange={(v) => set({ only: v === 'changes' })}
            options={[
              { value: 'changes', label: 'Changes' },
              { value: 'all', label: 'Whole document' },
            ]}
          />
        )}
      </ViewBar>
      {warnings.length > 0 && (
        <div className="shrink-0 border-b border-gray-100 bg-amber-50/60 px-3 py-1.5 text-xs text-amber-800 dark:border-white/10 dark:bg-amber-500/10 dark:text-amber-200">
          {warnings.slice(0, 4).map((w, i) => (
            <p key={i}>{w}</p>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        {s.view === 'side' ? (
          side.result ? <DiffList rows={(side.result as TextResult).rows} layout="split" context={2} label="Document text" /> : <Empty title="Comparing text…" />
        ) : s.view === 'props' ? (
          <table className="m-3 text-[13px]">
            <tbody>
              {r.diff.meta.length ? (
                r.diff.meta.map((m) => (
                  <tr key={m.name} className="border-t border-gray-100 align-top dark:border-white/10">
                    <th className="py-1.5 pr-4 text-left font-medium text-gray-500">{m.name}</th>
                    <td className={cn('py-1.5 pr-4', m.a !== m.b && 'text-[#b91c1c] dark:text-[#f87171]')}>{m.a || '—'}</td>
                    <td className={cn('py-1.5', m.a !== m.b && 'text-[#15803d] dark:text-[#4ade80]')}>{m.b || '—'}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="text-gray-500">No document properties.</td>
                </tr>
              )}
            </tbody>
          </table>
        ) : r.diff.equal ? (
          <Empty title="No differences">The documents have the same text, structure and formatting.</Empty>
        ) : (
          <div className="mx-auto max-w-3xl space-y-1.5 p-4">
            {changes.slice(0, 3000).map((c, i) => (c.type === 'same' ? <p key={i} className="whitespace-pre-wrap px-3 py-1 text-[15px] text-gray-600 dark:text-gray-300">{c.b?.text}</p> : <Block key={i} c={c} />))}
            {changes.length > 3000 && <p className="text-sm text-gray-500">{num(changes.length - 3000)} more changes are in the report.</p>}
          </div>
        )}
      </div>
    </div>
  );
};
