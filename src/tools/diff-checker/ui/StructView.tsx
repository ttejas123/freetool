'use client';

/*
 * JSON, YAML, TOML, .env and XML compared by meaning: key order, spacing and quoting do not count.
 * Views: the list of changes (path, old, new, line), both documents normalised side by side, and
 * the patches (RFC 6902 JSON Patch, RFC 7386 Merge Patch).
 */
import { structAnchors } from '@/lib/compare/anchors';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { StructFormat, StructOptions } from '@/lib/compare/structure';
import type { OpResult } from '@/lib/compare/ops';
import type { TextResult } from '@/lib/compare/text';
import { summarizeStruct } from '@/lib/compare/summary';
import type { StructResult } from '@/lib/compare/structure';
import { ToolbarSegment } from '@/components/tools/Editor';
import { run } from '../worker/client';
import { DiffList, Empty, StatusBadge, VList, num, type DiffListHandle, type Input } from './kit';
import { useJob, type Outcome } from './useJob';
import { ViewBar } from './TextView';
import { makeReport } from './reportParts';

export interface StructSettings extends StructOptions {
  format: StructFormat | 'auto';
  view: 'changes' | 'side' | 'patch';
  ignoreText: string;
}

export const defaultStructSettings = (): StructSettings => ({ format: 'auto', view: 'changes', arrays: 'index', arrayKey: '', ignore: [], ignoreText: '', tolerance: undefined, ignoreCase: false, looseTypes: false, keyOrder: false, keyDocs: true, xml: { namespaces: true, trimText: true } });

const FORMAT_NAMES: Record<StructFormat, string> = { json: 'JSON', yaml: 'YAML', toml: 'TOML', env: '.env', xml: 'XML' };

type R = OpResult<'struct'>;

export const StructView = ({ a, b, s, set, format, onOutcome }: { a: Input; b: Input; s: StructSettings; set: (p: Partial<StructSettings>) => void; format: StructFormat; onOutcome: (o: Outcome | null) => void }) => {
  const both = !!a.text.trim() && !!b.text.trim();
  const opts: StructOptions = useMemo(
    () => ({
      arrays: s.arrays,
      arrayKey: s.arrayKey || undefined,
      ignore: s.ignoreText.split('\n').map((x) => x.trim()).filter(Boolean),
      tolerance: s.tolerance,
      ignoreCase: s.ignoreCase,
      looseTypes: s.looseTypes,
      keyOrder: s.keyOrder,
      keyDocs: s.keyDocs,
      xml: s.xml,
    }),
    [s.arrays, s.arrayKey, s.ignoreText, s.tolerance, s.ignoreCase, s.looseTypes, s.keyOrder, s.keyDocs, s.xml],
  );
  const job = useJob((signal) => (both ? run('struct', [a.text, b.text, format, opts], { signal }) : null), [a.text, b.text, format, opts]);
  const r = job.result as R | null;
  const side = useJob((signal) => (r && s.view === 'side' ? run('text', [r.canonA, r.canonB, {}], { signal }) : null), [r, s.view], 0);
  const sideRows = side.result as TextResult | null;
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'added' | 'removed' | 'changed' | 'type'>('all');
  const [patch, setPatch] = useState<'json' | 'merge'>('json');
  const list = useRef<DiffListHandle>(null);
  const shown = useMemo(() => {
    if (!r) return [];
    const ql = q.toLowerCase();
    return r.changes.filter((c) => (kind === 'all' || c.kind === kind) && (!ql || c.path.toLowerCase().includes(ql) || (c.from ?? '').toLowerCase().includes(ql) || (c.to ?? '').toLowerCase().includes(ql)));
  }, [r, q, kind]);

  useEffect(() => {
    if (!r) return onOutcome(null);
    const summary = summarizeStruct(r.summaryInput as unknown as StructResult);
    const label = FORMAT_NAMES[r.format];
    const settings = [
      `Format: ${label}`,
      s.arrays === 'key' ? `Lists matched by ${s.arrayKey || 'id'}` : s.arrays === 'unordered' ? 'List order ignored' : 'Lists compared by position',
      ...(opts.ignore?.length ? [`Ignored paths: ${opts.ignore.join(', ')}`] : []),
      ...(s.tolerance ? [`Numbers within ${s.tolerance} are equal`] : []),
      ...(s.ignoreCase ? ['Capitals ignored in text values'] : []),
      ...(s.looseTypes ? ['"1" equals 1'] : []),
    ];
    onOutcome({
      summary,
      anchors: structAnchors(r.changes),
      report: () =>
        makeReport({
          mode: `${label} comparison`,
          nameA: a.name,
          nameB: b.name,
          summary,
          settings,
          sections: [
            { kind: 'table', title: 'Changes', head: ['Change', 'Path', 'Old value', 'New value', 'Old line', 'New line'], rows: r.changes.map((c) => [c.kind === 'type' ? `type (${c.types})` : c.kind, c.path, c.from ?? '', c.to ?? '', c.lineA ?? '', c.lineB ?? '']) },
            ...(r.jsonPatch ? [{ kind: 'text' as const, title: 'JSON Patch (RFC 6902)', text: r.jsonPatch }] : []),
          ],
        }),
      extras: [
        { label: 'Changes (CSV)', name: 'changes.csv', type: 'text/csv', make: () => r.csv },
        { label: 'Changes (JSON)', name: 'changes.json', type: 'application/json', make: () => r.json },
        ...(r.jsonPatch ? [{ label: 'JSON Patch (RFC 6902)', name: 'patch.json', type: 'application/json-patch+json', make: () => r.jsonPatch }] : []),
        ...(r.mergePatch ? [{ label: 'Merge Patch (RFC 7386)', name: 'merge-patch.json', type: 'application/merge-patch+json', make: () => r.mergePatch }] : []),
        { label: 'Normalised first file', name: `normalised-${a.name.replace(/\.[^.]+$/, '')}.json`, type: 'application/json', make: () => r.canonA },
        { label: 'Normalised second file', name: `normalised-${b.name.replace(/\.[^.]+$/, '')}.json`, type: 'application/json', make: () => r.canonB },
      ],
      copy: r.jsonPatch,
      footer: r.equal ? `The ${label} documents mean the same` : `${num(r.counts.added)} added, ${num(r.counts.removed)} removed, ${num(r.counts.changed)} changed${r.counts.type ? `, ${num(r.counts.type)} type changes` : ''}${job.ms ? ` · ${job.ms} ms` : ''}`,
      history: { settings: s, textA: a.text, textB: b.text },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r]);

  if (!both) return <Empty title={`Paste or open two ${FORMAT_NAMES[format]} files`}>Keys are matched by name, so reordering them is not a change. Use Sample to try it.</Empty>;
  if (job.error) return <Empty title="One of the files has a problem">{job.error}</Empty>;
  if (!r) return <Empty title="Comparing…" />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewBar>
        <ToolbarSegment
          label="View"
          value={s.view}
          onChange={(v) => set({ view: v })}
          options={[
            { value: 'changes', label: `Changes (${num(r.changes.length)})` },
            { value: 'side', label: 'Side by side' },
            { value: 'patch', label: 'Patch' },
          ]}
        />
        {s.view === 'changes' && (
          <>
            <select aria-label="Show changes of kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-sm dark:border-white/15 dark:bg-white/5">
              <option value="all">All kinds</option>
              <option value="added">Added</option>
              <option value="removed">Removed</option>
              <option value="changed">Changed</option>
              <option value="type">Type changed</option>
            </select>
            <label className="relative">
              <Search className="pointer-events-none absolute left-2 top-2 h-4 w-4 text-gray-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by path or value" aria-label="Filter changes" className="h-8 w-48 rounded-lg border border-gray-200 bg-white pl-7 pr-2 text-sm dark:border-white/15 dark:bg-white/5" />
            </label>
          </>
        )}
        {s.view === 'patch' && (
          <ToolbarSegment
            label="Patch format"
            value={patch}
            onChange={setPatch}
            options={[
              { value: 'json', label: 'JSON Patch' },
              { value: 'merge', label: 'Merge Patch' },
            ]}
          />
        )}
        <span className="flex-1" />
        {r.docs[0] > 1 || r.docs[1] > 1 ? <span className="text-xs text-gray-500">{r.docs[0]} → {r.docs[1]} documents</span> : null}
        {r.truncated && <span className="text-xs text-amber-600">First {num(r.changes.length)} changes shown</span>}
      </ViewBar>
      {(r.warnings.length > 0 || (r.keyOrder.length > 0 && !s.keyOrder)) && (
        <div className="shrink-0 space-y-0.5 border-b border-gray-100 bg-amber-50/60 px-3 py-1.5 text-xs text-amber-800 dark:border-white/10 dark:bg-amber-500/10 dark:text-amber-200">
          {r.warnings.slice(0, 5).map((w, i) => (
            <p key={i}>{w}</p>
          ))}
          {r.keyOrder.length > 0 && !s.keyOrder && <p>Keys are in a different order in {num(r.keyOrder.length)} objects (not counted as changes).</p>}
        </div>
      )}
      <div className="min-h-0 flex-1">
        {r.equal && s.view === 'changes' ? (
          <Empty title="No differences">The two documents mean the same{r.keyOrder.length ? '; only the order of keys differs' : ''}.</Empty>
        ) : s.view === 'changes' ? (
          <div className="flex h-full flex-col">
            <div className="grid shrink-0 grid-cols-[90px_minmax(120px,1.2fr)_1fr_1fr_70px] gap-2 border-b border-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-500 dark:border-white/10">
              <span>Change</span>
              <span>Path</span>
              <span>Old</span>
              <span>New</span>
              <span>Line</span>
            </div>
            <VList
              label="Changes"
              items={shown}
              height={34}
              render={(c) => (
                <div className="grid h-full grid-cols-[90px_minmax(120px,1.2fr)_1fr_1fr_70px] items-center gap-2 border-b border-gray-50 px-3 text-[13px] dark:border-white/5">
                  <span title={c.types}>
                    <StatusBadge status={c.kind === 'type' ? 'type' : c.kind} />
                  </span>
                  <code className="truncate font-mono text-ft-ink dark:text-white" title={c.pointer}>
                    {c.path}
                  </code>
                  <code className={cn('truncate font-mono', c.from !== undefined && 'text-[#b91c1c] dark:text-[#f87171]')} title={c.from}>
                    {c.from ?? ''}
                  </code>
                  <code className={cn('truncate font-mono', c.to !== undefined && 'text-[#15803d] dark:text-[#4ade80]')} title={c.to}>
                    {c.to ?? ''}
                  </code>
                  <span className="text-xs tabular-nums text-gray-400">
                    {c.lineA ?? '–'}→{c.lineB ?? '–'}
                  </span>
                </div>
              )}
            />
          </div>
        ) : s.view === 'side' ? (
          sideRows ? (
            <DiffList ref={list} rows={sideRows.rows} layout="split" context={3} label="Normalised documents" />
          ) : (
            <Empty title="Preparing…" />
          )
        ) : (
          <div className="flex h-full flex-col">
            {patch === 'merge' && r.mergeLimits.length > 0 && (
              <p className="shrink-0 border-b border-gray-100 px-3 py-1.5 text-xs text-amber-700 dark:border-white/10">Merge Patch cannot say everything exactly: {r.mergeLimits.slice(0, 3).join('; ')}</p>
            )}
            <pre className="min-h-0 flex-1 overflow-auto p-3 font-mono text-[12.5px] text-ft-ink dark:text-white">{(patch === 'json' ? r.jsonPatch : r.mergePatch) || 'No changes.'}</pre>
          </div>
        )}
      </div>
    </div>
  );
};
