'use client';

/*
 * HTML compared as a document tree: elements, attributes (class order ignored), text, links,
 * images, accessibility attributes and SEO tags. The preview shows both pages in sandboxed frames
 * with scripts removed and a policy that blocks every request (remote images only if allowed).
 */
import { useEffect, useMemo, useState } from 'react';
import type { HtmlDiff } from '@/lib/compare/html';
import type { TextResult } from '@/lib/compare/text';
import { summarizeHtml } from '@/lib/compare/summary';
import { ToolbarSegment } from '@/components/tools/Editor';
import { Switch } from '@/components/tools/Studio';
import { run } from '../worker/client';
import { DiffList, Empty, StatusBadge, VList, num, type Input } from './kit';
import { useJob, type Outcome } from './useJob';
import { ViewBar } from './TextView';
import { diffSection, makeReport } from './reportParts';

export interface HtmlSettings {
  view: 'changes' | 'preview' | 'source' | 'seo';
  remoteImages: boolean;
}

export const defaultHtmlSettings = (): HtmlSettings => ({ view: 'changes', remoteImages: false });

const Frame = ({ html, title }: { html: string; title: string }) => (
  // sandbox with no permissions: no scripts, no forms, no same-origin access, no top navigation
  <iframe title={title} sandbox="" referrerPolicy="no-referrer" srcDoc={html} className="h-full w-full rounded-lg border border-gray-200 bg-white dark:border-white/10" />
);

export const HtmlView = ({ a, b, s, set, onOutcome }: { a: Input; b: Input; s: HtmlSettings; set: (p: Partial<HtmlSettings>) => void; onOutcome: (o: Outcome | null) => void }) => {
  const both = !!a.text.trim() && !!b.text.trim();
  const job = useJob((signal) => (both ? run('html', [a.text, b.text, { remoteImages: s.remoteImages }], { signal }) : null), [a.text, b.text, s.remoteImages]);
  const src = useJob((signal) => (both && s.view === 'source' ? run('text', [a.text, b.text, {}], { signal }) : null), [a.text, b.text, s.view], 0);
  const r = job.result as { diff: HtmlDiff; previewA: string; previewB: string } | null;
  const [kind, setKind] = useState('all');
  const changes = useMemo(() => (r ? r.diff.changes.filter((c) => kind === 'all' || c.kind === kind) : []), [r, kind]);

  useEffect(() => {
    if (!r) return onOutcome(null);
    const summary = summarizeHtml(r.diff);
    onOutcome({
      summary,
      report: () =>
        makeReport({
          mode: 'HTML comparison',
          nameA: a.name,
          nameB: b.name,
          summary,
          settings: ['Class order ignored', 'Scripts were not run'],
          sections: [
            ...(r.diff.seo.length ? [{ kind: 'table' as const, title: 'SEO and sharing tags', head: ['Tag', 'Before', 'After'], rows: r.diff.seo.map((x) => [x.name, x.from ?? '', x.to ?? '']) }] : []),
            { kind: 'table', title: 'Changes', head: ['Kind', 'Where', 'Name', 'Before', 'After', 'Lines'], rows: r.diff.changes.map((c) => [c.kind, c.path, c.name ?? '', c.from ?? '', c.to ?? '', `${c.lineA ?? '–'} → ${c.lineB ?? '–'}`]) },
            ...(src.result ? [diffSection((src.result as TextResult).rows, a.name, b.name, 'Source lines')] : []),
          ],
        }),
      extras: [],
      footer: r.diff.changes.length ? `${num(r.diff.changes.length)} differences in the page${job.ms ? ` · ${job.ms} ms` : ''}` : 'Same structure and content',
      history: { settings: s, textA: a.text, textB: b.text },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r, src.result]);

  if (!both) return <Empty title="Paste or open two HTML pages">Scripts are never run. The preview is sandboxed and makes no network requests.</Empty>;
  if (job.error) return <Empty title="Could not compare">{job.error}</Empty>;
  if (!r) return <Empty title="Comparing…" />;
  const kinds = Object.entries(r.diff.counts).filter(([, n]) => n > 0);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewBar>
        <ToolbarSegment
          label="View"
          value={s.view}
          onChange={(v) => set({ view: v })}
          options={[
            { value: 'changes', label: `Changes (${num(r.diff.changes.length)})` },
            { value: 'seo', label: `SEO (${r.diff.seo.length})` },
            { value: 'preview', label: 'Preview' },
            { value: 'source', label: 'Source' },
          ]}
        />
        {s.view === 'changes' && kinds.length > 1 && (
          <select aria-label="Kind of change" value={kind} onChange={(e) => setKind(e.target.value)} className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-sm capitalize dark:border-white/15 dark:bg-white/5">
            <option value="all">All kinds</option>
            {kinds.map(([k, n]) => (
              <option key={k} value={k}>
                {k} ({n})
              </option>
            ))}
          </select>
        )}
        {s.view === 'preview' && (
          <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
            <Switch checked={s.remoteImages} onChange={() => set({ remoteImages: !s.remoteImages })} label="Load remote images" />
            Remote images
          </label>
        )}
      </ViewBar>
      <div className="min-h-0 flex-1">
        {s.view === 'preview' ? (
          <div className="grid h-full grid-cols-1 gap-2 p-2 md:grid-cols-2">
            <Frame html={r.previewA} title={`Preview of ${a.name}`} />
            <Frame html={r.previewB} title={`Preview of ${b.name}`} />
          </div>
        ) : s.view === 'source' ? (
          src.result ? <DiffList rows={(src.result as TextResult).rows} layout="split" context={3} label="Source lines" /> : <Empty title="Comparing source…" />
        ) : s.view === 'seo' ? (
          r.diff.seo.length ? (
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-xs text-gray-500">
                  <th className="px-3 py-2">Tag</th>
                  <th className="px-3 py-2">Before</th>
                  <th className="px-3 py-2">After</th>
                </tr>
              </thead>
              <tbody>
                {r.diff.seo.map((x, i) => (
                  <tr key={i} className="border-t border-gray-100 align-top dark:border-white/10">
                    <td className="px-3 py-2 font-mono">{x.name}</td>
                    <td className="px-3 py-2 text-[#b91c1c] dark:text-[#f87171]">{x.from ?? '—'}</td>
                    <td className="px-3 py-2 text-[#15803d] dark:text-[#4ade80]">{x.to ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty title="SEO tags are the same">Title, description, canonical, robots, Open Graph and Twitter tags match.</Empty>
          )
        ) : !changes.length ? (
          <Empty title="No differences">The two pages have the same structure and content.</Empty>
        ) : (
          <VList
            label="Changes"
            items={changes}
            height={48}
            render={(c) => (
              <div className="flex h-full items-center gap-3 border-b border-gray-50 px-3 text-[13px] dark:border-white/5">
                <span className="w-[120px] shrink-0">
                  <StatusBadge status={c.kind === 'element added' ? 'added' : c.kind === 'element removed' ? 'removed' : c.kind} />
                </span>
                <span className="min-w-0 flex-1">
                  <code className="block truncate font-mono text-xs text-gray-500" title={c.path}>
                    {c.path}
                    {c.name ? ` @${c.name}` : ''}
                  </code>
                  <span className="block truncate">
                    {c.from !== undefined && <span className="text-[#b91c1c] line-through dark:text-[#f87171]">{c.from}</span>} {c.to !== undefined && <span className="text-[#15803d] dark:text-[#4ade80]">{c.to}</span>}
                  </span>
                </span>
                <span className="w-[70px] shrink-0 text-right text-xs tabular-nums text-gray-400">
                  {c.lineA ?? '–'}→{c.lineB ?? '–'}
                </span>
              </div>
            )}
          />
        )}
      </div>
    </div>
  );
};
