'use client';

/*
 * Batch: two sets of files (folders, ZIPs or many files), paired by path and name (then by similar
 * names like report_v1 / report_v2), compared two at a time. Each pair can be opened in its own mode.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { pairFiles, runBatch, type BatchResult, type Pair } from '@/lib/compare/batch';
import { detectFile, detectPair, modeInfo, type Mode } from '@/lib/compare/detect';
import type { FileEntry } from '@/lib/compare/folder';
import type { Summary } from '@/lib/compare/summary';
import { csvCell } from '@/lib/compare/structure';
import { smallButton } from '@/components/tools/PanelControls';
import { toolbarPrimary } from '@/components/tools/Editor';
import { run } from '../worker/client';
import { Empty, StatusBadge, VList, fmtBytes, num, type Input } from './kit';
import type { Outcome } from './useJob';
import { ViewBar } from './TextView';
import { makeReport } from './reportParts';
import { entriesOf } from './FolderView';
import { decodeImage, sameSize } from './raster';

type Item = FileEntry & { name: string };

const compareOne = async (p: Pair<Item>, signal: AbortSignal): Promise<BatchResult & { mode: Mode }> => {
  const [ba, bb] = await Promise.all([p.a!.read(), p.b!.read()]);
  const mode = detectPair(detectFile(p.a!.path, ba), detectFile(p.b!.path, bb));
  const same = ba.length === bb.length && ba.every((x, i) => x === bb[i]);
  if (same) return { status: 'same', detail: 'Identical bytes', similarity: 100, mode };
  const { decodeText } = await import('@/lib/data/encoding');
  const text = (x: Uint8Array) => decodeText(x).text;
  if (mode === 'json' || mode === 'yaml' || mode === 'xml') {
    const fmt = mode === 'json' ? 'json' : mode === 'xml' ? 'xml' : /\.toml$/i.test(p.a!.path) ? 'toml' : 'yaml';
    const r = await run('struct', [text(ba), text(bb), fmt, {}], { signal });
    return r.equal ? { status: 'same', detail: 'Same meaning (formatting differs)', mode } : { status: 'different', detail: `${num(r.changes.length)} changes`, mode };
  }
  if (mode === 'table') {
    const r = await run('tables', [{ name: p.a!.path, bytes: ba }, { name: p.b!.path, bytes: bb }, {}], { signal });
    return r.changes ? { status: 'different', detail: `${num(r.changes)} cell or row changes`, mode } : { status: 'same', detail: 'Same data', mode };
  }
  if (mode === 'pdf') {
    const r = await run('pdf', [ba, bb, { maxPages: 200 }], { signal });
    const n = r.matches.filter((m) => m.status !== 'same').length;
    return n ? { status: 'different', detail: `${num(n)} pages differ`, similarity: r.text.stats.similarity, mode } : { status: 'same', detail: 'Same text on every page', mode };
  }
  if (mode === 'docx') {
    const r = await run('docs', [{ name: p.a!.path, bytes: ba }, { name: p.b!.path, bytes: bb }], { signal });
    return r.diff.equal ? { status: 'same', detail: 'Same text and formatting', mode } : { status: 'different', detail: `${num(r.diff.counts.changed + r.diff.counts.added + r.diff.counts.removed)} paragraphs differ`, mode };
  }
  if (mode === 'image') {
    const [x, y] = await Promise.all([decodeImage(ba, p.a!.path), decodeImage(bb, p.b!.path)]);
    const [ia, ib] = sameSize(x.img, y.img);
    const r = await run('pixels', [ia, ib, {}, 'highlight'], { signal });
    return r.changed ? { status: 'different', detail: `${r.percent.toFixed(2)}% of pixels differ`, similarity: Math.round(r.ssim * 100), mode } : { status: 'same', detail: 'Pixels match', mode };
  }
  if (mode === 'binary' || mode === 'folder') {
    const r = await run('binary', [ba, bb], { signal });
    return { status: r.identical ? 'same' : 'different', detail: r.identical ? 'Identical' : `${num(r.changed + r.extra)} bytes differ`, mode: 'binary' };
  }
  const r = await run('text', [text(ba), text(bb), {}], { signal });
  const st = r.stats;
  return st.identical ? { status: 'same', detail: 'Same text', similarity: 100, mode } : { status: 'different', detail: `${num(st.added)} added, ${num(st.removed)} removed, ${num(st.changed)} changed lines`, similarity: st.similarity, mode };
};

const itemsOf = (x: Input): Item[] => entriesOf(x).entries.map((e) => ({ ...e, name: e.path.split('/').pop() ?? e.path }));

export const BatchView = ({ a, b, onOutcome, onOpen }: { a: Input; b: Input; onOutcome: (o: Outcome | null) => void; onOpen: (mode: Mode, x: { name: string; bytes: Uint8Array }, y: { name: string; bytes: Uint8Array }) => void }) => {
  const ready = (x: Input) => !!x.files?.length || !!x.bytes;
  const left = useMemo(() => (ready(a) ? itemsOf(a) : []), [a]);
  const right = useMemo(() => (ready(b) ? itemsOf(b) : []), [b]);
  const [pairs, setPairs] = useState<Pair<Item>[]>([]);
  const [results, setResults] = useState<(BatchResult & { mode?: Mode })[]>([]);
  const [running, setRunning] = useState(false);
  const [pickA, setPickA] = useState<number | null>(null);
  const ctl = useRef<AbortController | null>(null);

  useEffect(() => {
    ctl.current?.abort();
    const p = pairFiles(left, right);
    setPairs(p);
    setResults(p.map(() => ({ status: 'waiting', detail: '' })));
    setRunning(false);
  }, [left, right]);

  const start = async () => {
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setRunning(true);
    setResults(pairs.map(() => ({ status: 'waiting', detail: '' })));
    await runBatch(pairs, 2, compareOne, (i, r) => setResults((old) => old.map((x, k) => (k === i ? r : x))), c.signal);
    if (!c.signal.aborted) setRunning(false);
  };

  const done = results.filter((r) => !['waiting', 'running'].includes(r.status)).length;
  const finished = pairs.length > 0 && done === pairs.length && !running;

  useEffect(() => {
    if (!finished) return onOutcome(null);
    const count = (s: string) => results.filter((r) => r.status === s).length;
    const summary: Summary = {
      headline: `${num(count('different'))} of ${num(pairs.length)} pairs differ.`,
      points: [
        ...(count('only-left') ? [{ text: `${num(count('only-left'))} files only in the first set.`, importance: 'medium' as const }] : []),
        ...(count('only-right') ? [{ text: `${num(count('only-right'))} files only in the second set.`, importance: 'medium' as const }] : []),
        ...(count('error') ? [{ text: `${num(count('error'))} pairs could not be compared.`, importance: 'high' as const }] : []),
        { text: `${num(count('same'))} pairs are the same.`, importance: 'low' as const },
      ],
    };
    const rows = pairs.map((p, i) => [p.a?.path ?? '', p.b?.path ?? '', p.by, results[i].status, results[i].detail, results[i].similarity ?? '', results[i].ms ?? '']);
    const head = ['First', 'Second', 'Paired by', 'Status', 'Result', 'Similarity %', 'Time (ms)'];
    onOutcome({
      summary,
      report: () => makeReport({ mode: 'Batch comparison', nameA: a.name, nameB: b.name, summary, settings: ['Pairs matched by path, name, then similar name'], sections: [{ kind: 'table', title: 'Pairs', head, rows }] }),
      extras: [{ label: 'Batch results (CSV)', name: 'batch-results.csv', type: 'text/csv', make: () => [head, ...rows].map((r) => r.map((c) => csvCell(String(c))).join(',')).join('\n') + '\n' }],
      footer: `${num(pairs.length)} pairs · ${num(count('different'))} differ · ${num(count('same'))} same`,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  if (!left.length || !right.length) return <Empty title="Choose two sets of files">Pick two folders or ZIP files. Files are paired by path and name (report_v1.docx with report_v2.docx), then compared two at a time.</Empty>;

  const unpairedA = pairs.map((p, i) => [p, i] as const).filter(([p]) => p.a && !p.b);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewBar>
        <button type="button" className={toolbarPrimary + ' h-8'} onClick={start} disabled={running || !pairs.length}>
          {running ? `Comparing ${num(done)} of ${num(pairs.length)}…` : done ? 'Compare again' : `Compare ${num(pairs.length)} pairs`}
        </button>
        {running && (
          <button
            type="button"
            className={smallButton}
            onClick={() => {
              ctl.current?.abort();
              setRunning(false);
            }}
          >
            Stop
          </button>
        )}
        <span className="flex-1" />
        {pickA !== null && <span className="text-xs text-ft-purple">Now choose a file from the second set to pair with {pairs[pickA]?.a?.path}</span>}
        <span className="text-xs text-gray-500">
          {num(left.length)} + {num(right.length)} files · {num(pairs.filter((p) => p.a && p.b).length)} pairs
        </span>
      </ViewBar>
      <div className="min-h-0 flex-1">
        <VList
          label="Pairs"
          items={pairs}
          height={46}
          render={(p, i) => {
            const r = results[i] ?? { status: 'waiting', detail: '' };
            return (
              <div className={cn('flex h-full items-center gap-3 border-b border-gray-50 px-3 text-[13px] dark:border-white/5', pickA === i && 'bg-ft-lilac/60')}>
                <span className="w-24 shrink-0">
                  <StatusBadge status={r.status === 'different' ? 'changed' : r.status === 'only-left' ? 'removed' : r.status === 'only-right' ? 'added' : r.status} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate" title={p.a?.path}>
                    {p.a ? p.a.path : <span className="text-gray-400">—</span>}
                    {p.a && <span className="ml-1 text-xs text-gray-400">{fmtBytes(p.a.size)}</span>}
                  </span>
                  <span className="block truncate text-gray-500" title={p.b?.path}>
                    {p.b ? `↔ ${p.b.path}` : '↔ —'} {p.by !== 'path' && p.by !== 'none' && p.a && p.b ? <span className="text-xs">({p.by === 'similar' ? 'similar name' : p.by === 'manual' ? 'paired by you' : 'same name'})</span> : null}
                  </span>
                </span>
                <span className="w-56 shrink-0 truncate text-xs text-gray-500" title={r.detail}>
                  {r.detail}
                  {r.mode && r.status !== 'waiting' ? ` · ${modeInfo(r.mode).name}` : ''}
                </span>
                <span className="w-24 shrink-0 text-right">
                  {p.a && p.b ? (
                    <button
                      type="button"
                      className={smallButton + ' h-7 px-2 text-xs'}
                      onClick={async () => {
                        const [x, y] = await Promise.all([p.a!.read(), p.b!.read()]);
                        onOpen(r.mode ?? detectPair(detectFile(p.a!.path, x), detectFile(p.b!.path, y)), { name: p.a!.name, bytes: x }, { name: p.b!.name, bytes: y });
                      }}
                    >
                      Open
                    </button>
                  ) : p.a && !p.b ? (
                    <button type="button" className={smallButton + ' h-7 px-2 text-xs'} onClick={() => setPickA(pickA === i ? null : i)} disabled={!pairs.some((q) => q.b && !q.a)}>
                      {pickA === i ? 'Cancel' : 'Pair…'}
                    </button>
                  ) : pickA !== null ? (
                    <button
                      type="button"
                      className={smallButton + ' h-7 px-2 text-xs'}
                      onClick={() => {
                        const from = pairs[pickA];
                        const next = pairs.filter((_, k) => k !== pickA && k !== i);
                        next.push({ a: from.a, b: p.b, by: 'manual' });
                        next.sort((x, y) => (x.a ?? x.b)!.path.localeCompare((y.a ?? y.b)!.path));
                        setPairs(next);
                        setResults(next.map(() => ({ status: 'waiting', detail: '' })));
                        setPickA(null);
                      }}
                    >
                      Pair here
                    </button>
                  ) : null}
                </span>
              </div>
            );
          }}
        />
      </div>
      {unpairedA.length > 0 && pickA === null && <p className="shrink-0 border-t border-gray-100 px-3 py-1.5 text-xs text-gray-500 dark:border-white/10">{num(unpairedA.length)} files have no partner. Use “Pair…” to match them by hand.</p>}
    </div>
  );
};
