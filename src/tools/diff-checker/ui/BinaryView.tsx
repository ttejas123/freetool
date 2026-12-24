'use client';

/* Byte-by-byte comparison with a side-by-side hex viewer, changed ranges, SHA-256 and go-to-offset. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { cn } from '@/lib/utils';
import { asciiOf, hex2, isChanged, offsetReport, offsetText, parseOffset, rangeAt, type BinaryDiff } from '@/lib/compare/binary';
import { summarizeBinary } from '@/lib/compare/summary';
import { run } from '../worker/client';
import { Empty, fmtBytes, num, type Input } from './kit';
import { useJob, type Outcome } from './useJob';
import { ChangeNav, ViewBar } from './TextView';
import { makeReport } from './reportParts';

const W = 16;

export const BinaryView = ({ a, b, onOutcome }: { a: Input; b: Input; onOutcome: (o: Outcome | null) => void }) => {
  const ba = useMemo(() => a.bytes ?? (a.text ? new TextEncoder().encode(a.text) : null), [a.bytes, a.text]);
  const bb = useMemo(() => b.bytes ?? (b.text ? new TextEncoder().encode(b.text) : null), [b.bytes, b.text]);
  const both = !!ba && !!bb;
  const job = useJob((signal) => (both ? run('binary', [ba!, bb!], { signal, timeout: 180_000 }) : null), [ba, bb]);
  const d = job.result as BinaryDiff | null;
  const scroller = useRef<HTMLDivElement>(null);
  const rows = Math.ceil(Math.max(ba?.length ?? 0, bb?.length ?? 0) / W);
  const v = useVirtualizer({ count: rows, getScrollElement: () => scroller.current, estimateSize: () => 20, overscan: 30 });
  const [at, setAt] = useState(-1);
  const [goto, setGoto] = useState('');
  useEffect(() => setAt(-1), [d]);
  const go = (i: number) => {
    if (!d?.ranges[i]) return;
    setAt(i);
    v.scrollToIndex(Math.floor(d.ranges[i].start / W), { align: 'center' });
  };

  useEffect(() => {
    if (!d || !ba || !bb) return onOutcome(null);
    const summary = summarizeBinary(d);
    onOutcome({
      summary,
      report: () =>
        makeReport({
          mode: 'Binary comparison',
          nameA: a.name,
          nameB: b.name,
          summary,
          settings: [],
          sections: [
            { kind: 'pairs', title: 'Files', pairs: [['First size', `${num(d.sizeA)} bytes`], ['Second size', `${num(d.sizeB)} bytes`], ['First SHA-256', d.hashA], ['Second SHA-256', d.hashB], ['Changed bytes', num(d.changed)], ['Extra bytes', num(d.extra)]] },
            { kind: 'table', title: 'Changed ranges', head: ['Start', 'End', 'Length'], rows: d.ranges.slice(0, 5000).map((r) => [`0x${offsetText(r.start)}`, `0x${offsetText(r.end - 1)}`, r.end - r.start]) },
          ],
        }),
      extras: [{ label: 'Offset report (.txt)', name: 'byte-differences.txt', type: 'text/plain', make: () => offsetReport(d, ba, bb, [a.name, b.name]) }],
      footer: d.identical ? 'Byte-for-byte identical' : `${num(d.changed)} bytes differ in ${num(d.ranges.length)} ranges${d.extra ? ` · ${num(d.extra)} extra bytes` : ''}${job.ms ? ` · ${job.ms} ms` : ''}`,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);

  if (!both) return <Empty title="Choose two files">Any files can be compared byte by byte: firmware, images, archives, executables. Nothing is run.</Empty>;
  if (job.error) return <Empty title="Could not compare">{job.error}</Empty>;
  if (!d) return <Empty title="Comparing bytes…" />;

  const hexRow = (bytes: Uint8Array, other: Uint8Array, start: number) => {
    const out = [];
    for (let i = start; i < start + W; i++) {
      const has = i < bytes.length;
      const diff = has && (i >= other.length || isChanged(d.ranges, i) || bytes[i] !== other[i]);
      out.push(
        <span key={i} className={cn('inline-block w-[2.4ch] text-center', diff && 'rounded-sm bg-[#fde68a] text-black dark:bg-[#a16207] dark:text-white', !has && 'text-transparent')}>
          {has ? hex2(bytes[i]) : '··'}
        </span>,
      );
    }
    return out;
  };
  const asciiRow = (bytes: Uint8Array, other: Uint8Array, start: number) => {
    let s = '';
    for (let i = start; i < Math.min(start + W, bytes.length); i++) s += asciiOf(bytes[i]);
    const diff = Array.from({ length: Math.min(W, Math.max(0, bytes.length - start)) }, (_, k) => start + k >= other.length || bytes[start + k] !== other[start + k]);
    return [...s].map((ch, k) => (
      <span key={k} className={cn(diff[k] && 'bg-[#fde68a] text-black dark:bg-[#a16207] dark:text-white')}>
        {ch}
      </span>
    ));
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewBar>
        <span className="text-xs text-gray-500">
          {fmtBytes(d.sizeA)} vs {fmtBytes(d.sizeB)}
        </span>
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const o = parseOffset(goto);
            if (o !== null) v.scrollToIndex(Math.floor(o / W), { align: 'center' });
          }}
        >
          <input value={goto} onChange={(e) => setGoto(e.target.value)} placeholder="Go to offset (0x1F or 31)" aria-label="Go to offset" className="h-8 w-48 rounded-lg border border-gray-200 bg-white px-2 font-mono text-sm dark:border-white/15 dark:bg-white/5" />
        </form>
        <span className="flex-1" />
        <ChangeNav count={d.ranges.length} at={at} go={go} />
      </ViewBar>
      {d.identical ? (
        <Empty title="Identical files">
          Both files have the same {num(d.sizeA)} bytes. SHA-256 <code className="break-all font-mono text-xs">{d.hashA}</code>
        </Empty>
      ) : (
        <>
          <div className="shrink-0 border-b border-gray-100 px-3 py-1 font-mono text-[11px] text-gray-500 dark:border-white/10">
            <p className="truncate">A {d.hashA}</p>
            <p className="truncate">B {d.hashB}</p>
          </div>
          <div ref={scroller} className="min-h-0 flex-1 overflow-auto font-mono text-[12px] leading-5 text-ft-ink dark:text-white" role="table" aria-label="Hex view">
            <div style={{ height: v.getTotalSize(), position: 'relative', minWidth: 'max-content' }}>
              {v.getVirtualItems().map((it) => {
                const start = it.index * W;
                const inRange = rangeAt(d.ranges, start) >= 0 || d.ranges.some((r) => r.start < start + W && r.end > start);
                return (
                  <div key={it.key} role="row" style={{ position: 'absolute', top: 0, left: 0, height: 20, transform: `translateY(${it.start}px)` }} className={cn('flex gap-4 whitespace-pre px-3', inRange && 'bg-amber-50/60 dark:bg-amber-500/5')}>
                    <span className="text-gray-400">{offsetText(start)}</span>
                    <span>{hexRow(ba!, bb!, start)}</span>
                    <span className="w-[16ch]">{asciiRow(ba!, bb!, start)}</span>
                    <span className="text-gray-300 dark:text-gray-600">│</span>
                    <span>{hexRow(bb!, ba!, start)}</span>
                    <span className="w-[16ch]">{asciiRow(bb!, ba!, start)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
