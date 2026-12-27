'use client';

/*
 * Folders and ZIP files: every file hashed with SHA-256 (in the browser), then matched by path;
 * moved files with the same content are found as renames. Pick a file to see its differences.
 * ZIP paths that try to leave the archive are refused, and unpacking stops at the size limits.
 */
import { folderAnchors } from '@/lib/compare/anchors';
import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, File as FileIcon, Folder } from 'lucide-react';
import { cn } from '@/lib/utils';
import { buildTree, compareFolders, folderReportCsv, manifestCsv, stripCommonRoot, zipEntries, type FileEntry, type FolderDiff, type FolderItem, type TreeNode } from '@/lib/compare/folder';
import { detectFile } from '@/lib/compare/detect';
import type { TextResult } from '@/lib/compare/text';
import { summarizeFolders } from '@/lib/compare/summary';
import { ToolbarSegment } from '@/components/tools/Editor';
import { run } from '../worker/client';
import { DiffList, Empty, StatusBadge, fmtBytes, num, type Input } from './kit';
import type { Outcome } from './useJob';
import { ViewBar } from './TextView';
import { makeReport } from './reportParts';

export interface FolderSettings {
  ignoreText: string;
  includeText: string;
  only: boolean;
}

export const defaultFolderSettings = (): FolderSettings => ({ ignoreText: 'node_modules\n.git\n.DS_Store\nThumbs.db\n__pycache__\n.next\ndist\nbuild\ncoverage', includeText: '', only: true });

/** Entries of one side: a chosen folder, or a ZIP file. */
export const entriesOf = (x: Input): { entries: FileEntry[]; notes: string[] } => {
  if (x.files?.length) {
    const raw = x.files.map((f) => ({ path: (f.webkitRelativePath || f.name).replace(/\\/g, '/'), f }));
    const { paths } = stripCommonRoot(raw.map((r) => r.path));
    return { entries: raw.map((r, i) => ({ path: paths[i], size: r.f.size, modified: r.f.lastModified, read: async () => new Uint8Array(await r.f.arrayBuffer()) })), notes: [] };
  }
  if (x.bytes) {
    const z = zipEntries(x.bytes);
    return { entries: z.entries, notes: z.refused };
  }
  return { entries: [], notes: [] };
};

const TreeRow = ({ node, depth, open, toggle, sel, pick, only }: { node: TreeNode; depth: number; open: Set<string>; toggle: (p: string) => void; sel: string; pick: (it: FolderItem) => void; only: boolean }) => {
  if (only && !node.changes && node.path) return null;
  const isOpen = open.has(node.path) || depth === 0;
  if (node.item)
    return (
      <li>
        <button type="button" onClick={() => pick(node.item!)} aria-current={sel === node.item.path} className={cn('flex w-full items-center gap-2 rounded-md py-1 pr-2 text-left text-[13px]', sel === node.item.path ? 'bg-ft-lilac text-ft-purple dark:bg-ft-purple/20' : 'hover:bg-ft-mist dark:hover:bg-white/5')} style={{ paddingLeft: depth * 14 + 6 }}>
          <FileIcon className="h-3.5 w-3.5 shrink-0 text-gray-400" />
          <span className="min-w-0 flex-1 truncate" title={node.item.from ? `${node.item.from} → ${node.item.path}` : node.item.path}>
            {node.name}
          </span>
          {node.item.status !== 'same' && <StatusBadge status={node.item.status} />}
        </button>
      </li>
    );
  return (
    <li>
      {node.path && (
        <button type="button" onClick={() => toggle(node.path)} aria-expanded={isOpen} className="flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-[13px] font-medium hover:bg-ft-mist dark:hover:bg-white/5" style={{ paddingLeft: depth * 14 }}>
          <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 transition-transform', isOpen && 'rotate-90')} />
          <Folder className="h-3.5 w-3.5 shrink-0 text-gray-400" />
          <span className="min-w-0 flex-1 truncate">{node.name}</span>
          {node.changes > 0 && <span className="text-xs tabular-nums text-amber-600">{node.changes}</span>}
        </button>
      )}
      {isOpen && (
        <ul>
          {node.children.map((c) => (
            <TreeRow key={c.path + (c.item ? ':f' : ':d')} node={c} depth={node.path ? depth + 1 : depth} open={open} toggle={toggle} sel={sel} pick={pick} only={only} />
          ))}
        </ul>
      )}
    </li>
  );
};

const FileDiff = ({ it }: { it: FolderItem }) => {
  const [state, setState] = useState<{ kind: 'text'; rows: TextResult } | { kind: 'note'; text: string } | null>(null);
  useEffect(() => {
    let off = false;
    setState(null);
    (async () => {
      const [ba, bb] = await Promise.all([it.entryA?.read(), it.entryB?.read()]);
      const isText = (x?: Uint8Array) => !x || detectFile(it.path, x).text;
      if (!isText(ba) || !isText(bb)) {
        if (ba && bb) {
          const d = await run('binary', [ba, bb]);
          return !off && setState({ kind: 'note', text: d.identical ? 'Identical bytes.' : `Binary file: ${num(d.changed)} bytes differ in ${num(d.ranges.length)} ranges${d.extra ? `, ${num(d.extra)} extra bytes` : ''}. Open both files in Binary mode for the hex view.` });
        }
        return !off && setState({ kind: 'note', text: `Binary file, only in the ${ba ? 'first' : 'second'} folder.` });
      }
      const { decodeText } = await import('@/lib/data/encoding');
      const ta = ba ? decodeText(ba).text : '';
      const tb = bb ? decodeText(bb).text : '';
      const rows = await run('text', [ta, tb, {}]);
      if (!off) setState({ kind: 'text', rows });
    })().catch((e: Error) => !off && setState({ kind: 'note', text: e.message }));
    return () => {
      off = true;
    };
  }, [it]);
  if (!state) return <Empty title="Opening…" />;
  if (state.kind === 'note') return <Empty title={it.path}>{state.text}</Empty>;
  if (state.rows.stats.exact) return <Empty title="Identical">{it.status === 'renamed' ? `Moved from ${it.from} with the same content.` : 'Same content.'}</Empty>;
  return <DiffList rows={state.rows.rows} layout="split" context={3} label={`Differences in ${it.path}`} />;
};

export const FolderView = ({ a, b, s, set, onOutcome }: { a: Input; b: Input; s: FolderSettings; set: (p: Partial<FolderSettings>) => void; onOutcome: (o: Outcome | null) => void }) => {
  const ready = (x: Input) => !!x.files?.length || !!x.bytes;
  const both = ready(a) && ready(b);
  const [d, setD] = useState<FolderDiff | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [err, setErr] = useState('');
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [sel, setSel] = useState<FolderItem | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const opts = useMemo(() => ({ ignore: s.ignoreText.split('\n').map((x) => x.trim()).filter(Boolean), include: s.includeText.split('\n').map((x) => x.trim()).filter(Boolean) }), [s.ignoreText, s.includeText]);

  useEffect(() => {
    setD(null);
    setSel(null);
    setErr('');
    if (!both) return;
    const ctl = new AbortController();
    (async () => {
      const ea = entriesOf(a);
      const eb = entriesOf(b);
      setNotes([...ea.notes.map((n) => `First: ${n}`), ...eb.notes.map((n) => `Second: ${n}`)]);
      const r = await compareFolders(ea.entries, eb.entries, opts, (done, total) => setProgress([done, total]), ctl.signal);
      if (ctl.signal.aborted) return;
      setProgress(null);
      setD(r);
      // open folders that hold changes
      const o = new Set<string>();
      for (const it of r.items) if (it.status !== 'same') it.path.split('/').slice(0, -1).forEach((_, i, parts) => o.add(parts.slice(0, i + 1).join('/')));
      setOpen(o);
    })().catch((e: Error) => {
      if (!ctl.signal.aborted) {
        setErr(e.message);
        setProgress(null);
      }
    });
    return () => ctl.abort();
  }, [a, b, both, opts]);

  const tree = useMemo(() => (d ? buildTree(d.items) : null), [d]);

  useEffect(() => {
    if (!d) return onOutcome(null);
    const summary = summarizeFolders(d);
    onOutcome({
      summary,
      anchors: folderAnchors(d.items),
      report: () =>
        makeReport({
          mode: 'Folder comparison',
          nameA: a.name,
          nameB: b.name,
          summary,
          settings: [`Ignored: ${opts.ignore.join(', ') || 'nothing'}`, ...(opts.include.length ? [`Only: ${opts.include.join(', ')}`] : []), 'Files compared by SHA-256'],
          sections: [
            { kind: 'pairs', title: 'Counts', pairs: [['Same', num(d.counts.same)], ['Changed', num(d.counts.changed)], ['Added', num(d.counts.added)], ['Removed', num(d.counts.removed)], ['Renamed', num(d.counts.renamed)], ['Left out by filters', `${num(d.skippedA)} / ${num(d.skippedB)}`]] },
            { kind: 'table', title: 'Files that differ', head: ['Status', 'Path', 'From', 'Size before', 'Size after', 'SHA-256 before', 'SHA-256 after'], rows: d.items.filter((i) => i.status !== 'same').map((i) => [i.status, i.path, i.from ?? '', i.sizeA ?? '', i.sizeB ?? '', i.hashA ?? '', i.hashB ?? '']) },
          ],
        }),
      extras: [
        { label: 'File list with status (CSV)', name: 'folder-comparison.csv', type: 'text/csv', make: () => folderReportCsv(d) },
        { label: 'SHA-256 manifest, first', name: 'manifest-first.csv', type: 'text/csv', make: () => manifestCsv(d.items, 'left') },
        { label: 'SHA-256 manifest, second', name: 'manifest-second.csv', type: 'text/csv', make: () => manifestCsv(d.items, 'right') },
      ],
      footer: `${num(d.items.length)} files · ${num(d.counts.changed)} changed, ${num(d.counts.added)} added, ${num(d.counts.removed)} removed, ${num(d.counts.renamed)} renamed · ${fmtBytes(d.bytesHashed)} hashed`,
      history: { settings: s },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);

  if (!both) return <Empty title="Choose two folders or ZIP files">Every file is hashed on this device. Paths that try to leave a ZIP are refused, and unpacking stops at safe size limits.</Empty>;
  if (err) return <Empty title="Could not compare">{err}</Empty>;
  if (!d || !tree)
    return (
      <Empty title="Hashing files…">
        {progress && (
          <>
            {num(progress[0])} of {num(progress[1])}
            <progress className="mt-2 block w-48" value={progress[0]} max={progress[1]} />
          </>
        )}
      </Empty>
    );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewBar>
        <ToolbarSegment
          label="Show"
          value={s.only ? 'changed' : 'all'}
          onChange={(v) => set({ only: v === 'changed' })}
          options={[
            { value: 'changed', label: 'Differences' },
            { value: 'all', label: 'All files' },
          ]}
        />
        <span className="flex-1" />
        <span className="text-xs tabular-nums text-gray-500">
          {num(d.counts.same)} same · {num(d.counts.changed)} changed · {num(d.counts.added)} added · {num(d.counts.removed)} removed · {num(d.counts.renamed)} renamed
        </span>
      </ViewBar>
      {notes.length > 0 && (
        <div className="max-h-16 shrink-0 overflow-auto border-b border-gray-100 bg-amber-50/60 px-3 py-1 text-xs text-amber-800 dark:border-white/10 dark:bg-amber-500/10 dark:text-amber-200">
          {notes.slice(0, 20).map((n, i) => (
            <p key={i}>{n}</p>
          ))}
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <ul className="w-72 shrink-0 overflow-auto border-r border-gray-100 p-1 dark:border-white/10" aria-label="Files">
          <TreeRow
            node={tree}
            depth={0}
            open={open}
            toggle={(p) =>
              setOpen((o) => {
                const n = new Set(o);
                if (n.has(p)) n.delete(p);
                else n.add(p);
                return n;
              })
            }
            sel={sel?.path ?? ''}
            pick={setSel}
            only={s.only}
          />
        </ul>
        <div className="min-w-0 flex-1">
          {sel ? (
            <div className="flex h-full flex-col">
              <p className="shrink-0 truncate border-b border-gray-100 px-3 py-1.5 text-xs text-gray-500 dark:border-white/10">
                <StatusBadge status={sel.status} /> {sel.from ? `${sel.from} → ` : ''}
                {sel.path} · {sel.sizeA !== undefined ? fmtBytes(sel.sizeA) : '—'} → {sel.sizeB !== undefined ? fmtBytes(sel.sizeB) : '—'}
              </p>
              <div className="min-h-0 flex-1">
                <FileDiff it={sel} />
              </div>
            </div>
          ) : (
            <Empty title={d.counts.changed + d.counts.added + d.counts.removed + d.counts.renamed ? 'Pick a file' : 'The folders are identical'}>{d.counts.changed + d.counts.added + d.counts.removed ? 'Choose a file on the left to see what changed in it.' : `All ${num(d.items.length)} files have the same content.`}</Empty>
          )}
        </div>
      </div>
    </div>
  );
};
