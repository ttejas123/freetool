'use client';
/* Shared pieces of the compression studio's workspaces. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronUp, ClipboardPaste, FileArchive, FileUp, Loader2, Square, X } from 'lucide-react';
import { toolbarSecondary } from '@/components/tools/Editor';
import { cn } from '@/lib/utils';
import { detectSignature } from '@/lib/pack/detect';
import { decodeToBytes, guessEncoding } from '@/lib/pack/encodings';
import { JobStopped, PackPool, pool, type RunOptions } from '../worker/client';
import type { OpArgs, OpName, OpResult } from '@/lib/pack/ops';
import { SAMPLES } from '../samples';

/* ---------------- input ---------------- */

export type Source = { kind: 'text'; text: string; name?: string } | { kind: 'file'; name: string; bytes: Uint8Array };

export const EMPTY: Source = { kind: 'text', text: '' };
const enc = new TextEncoder();
export const sourceBytes = (s: Source): Uint8Array => (s.kind === 'text' ? enc.encode(s.text) : s.bytes);
export const sourceSize = (s: Source) => (s.kind === 'text' ? enc.encode(s.text).length : s.bytes.length);
export const sourceEmpty = (s: Source) => (s.kind === 'text' ? !s.text : !s.bytes.length);
export const sourceName = (s: Source, fallback = 'input.txt') => (s.kind === 'file' ? s.name : s.name || fallback);
/** The input as text when it is valid UTF-8 (files included), else null. */
export const sourceText = (s: Source): string | null => {
  if (s.kind === 'text') return s.text;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(s.bytes);
  } catch {
    return null;
  }
};

/** What the input looks like (shown with an override where it matters). */
export const describeSource = (s: Source): string => {
  if (sourceEmpty(s)) return '';
  if (s.kind === 'file') {
    const sig = detectSignature(s.bytes.subarray(0, 4096), s.name)[0];
    if (sig && sig.confidence !== 'low') return sig.label;
  }
  const t = sourceText(s);
  if (t === null) return 'Binary data';
  const head = t.trimStart().slice(0, 2000);
  if (/^[[{]/.test(head)) {
    try {
      JSON.parse(t);
      return 'JSON';
    } catch {
      /* not JSON */
    }
  }
  if (/^<!doctype html|^<html/i.test(head)) return 'HTML';
  if (/^<\?xml|^<[a-zA-Z]/.test(head)) return /^<svg/i.test(head) ? 'SVG' : 'XML / HTML';
  const lines = head.split('\n').slice(0, 6);
  if (lines.length > 2 && lines.every((l) => l.split(',').length === lines[0].split(',').length && l.includes(','))) return 'CSV';
  if (/^---\s*$|^[a-zA-Z_][\w-]*:\s/m.test(head) && !/[{};]/.test(head.slice(0, 200))) return 'YAML or key: value text';
  if (/\b(function|const|let|import|class|def|return|public)\b/.test(head)) return 'Code';
  const tt = t.trim();
  if (tt.length >= 16 && !/\s/.test(tt)) {
    const g = guessEncoding(tt).find((e) => {
      try {
        decodeToBytes(tt, e);
        return true;
      } catch {
        return false;
      }
    });
    if (g) return `Text (looks ${g} encoded)`;
  }
  return 'Text';
};

/* ---------------- formatting ---------------- */

export const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 2 : 1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(2)} MB` : `${(n / 1073741824).toFixed(2)} GB`);
export const fmtMs = (ms: number) => (ms < 1 ? `${(ms * 1000).toFixed(0)} µs` : ms < 1000 ? `${ms.toFixed(ms < 10 ? 2 : 1)} ms` : `${(ms / 1000).toFixed(2)} s`);
export const fmtPct = (x: number) => `${x >= 0 ? '' : '+'}${Math.abs(x).toFixed(1)}%`;
export const savedPct = (out: number, inp: number) => (inp ? (1 - out / inp) * 100 : 0);

/** Downloads bytes or text. */
export const saveBytes = (data: Uint8Array | string, name: string, mime = 'application/octet-stream') => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([typeof data === 'string' ? data : new Uint8Array(data)], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

/** File name without folders or characters file systems reject. */
export const cleanName = (s: string, fallback = 'file') => {
  // eslint-disable-next-line no-control-regex -- control characters are not allowed in file names
  const c = s.replace(/^.*[\\/]/, '').replace(/[:*?"<>|\u0000-\u001f]+/g, '-').replace(/^\.+/, '').trim().slice(0, 120);
  return c || fallback;
};

/* ---------------- jobs ---------------- */

/** Runs worker jobs with busy, progress, error and stop. A newer run cancels the older one. */
export const useJob = (p?: PackPool) => {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [error, setError] = useState('');
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);
  const run = useCallback(
    async <K extends OpName>(op: K, args: OpArgs<K>, o: Omit<RunOptions, 'signal'> & { quiet?: boolean } = {}): Promise<OpResult<K> | undefined> => {
      ctl.current?.abort();
      const ac = new AbortController();
      ctl.current = ac;
      setBusy(true);
      setError('');
      setProgress(null);
      try {
        return await (p ?? pool()).run(op, args, { ...o, signal: ac.signal, onProgress: o.onProgress ?? ((done, total, label) => setProgress({ done, total, label })) });
      } catch (e) {
        if (e instanceof JobStopped && e.reason === 'cancelled') return undefined;
        if (!o.quiet) setError((e as Error).message);
        return undefined;
      } finally {
        if (ctl.current === ac) {
          setBusy(false);
          setProgress(null);
        }
      }
    },
    [p],
  );
  const stop = useCallback(() => {
    ctl.current?.abort();
    setBusy(false);
    setProgress(null);
  }, []);
  return { run, busy, progress, error, setError, stop };
};

export const StopButton = ({ busy, onStop, progress }: { busy: boolean; onStop: () => void; progress?: { done: number; total: number; label: string } | null }) =>
  busy ? (
    <button type="button" onClick={onStop} className={toolbarSecondary} aria-label="Stop">
      <Loader2 className="w-4 h-4 animate-spin" />
      <span className="hidden sm:inline">{progress?.total ? `${progress.done}/${progress.total}` : 'Working'}</span>
      <Square className="w-3.5 h-3.5" />
    </button>
  ) : null;

/* ---------------- input area ---------------- */

export const readFile = async (f: File): Promise<Source> => ({ kind: 'file', name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });

export const dropHandlers = (onFiles: (fs: File[]) => void, setOver?: (v: boolean) => void) => ({
  onDragOver: (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      setOver?.(true);
    }
  },
  onDragLeave: () => setOver?.(false),
  onDrop: (e: React.DragEvent) => {
    const fs = Array.from(e.dataTransfer.files);
    setOver?.(false);
    if (fs.length) {
      e.preventDefault();
      onFiles(fs);
    }
  },
});

export const FileCard = ({ name, size, onRemove, detail }: { name: string; size: number; onRemove?: () => void; detail?: string }) => (
  <div className="flex items-center gap-3 rounded-2xl border border-gray-200 dark:border-white/10 px-4 py-3">
    <FileArchive className="w-5 h-5 shrink-0 text-ft-purple" />
    <div className="min-w-0 flex-1">
      <p className="truncate text-[15px] font-medium text-ft-ink dark:text-white">{name}</p>
      <p className="text-xs text-gray-500">
        {fmtBytes(size)}
        {detail ? ` · ${detail}` : ''}
      </p>
    </div>
    {onRemove && (
      <button type="button" onClick={onRemove} className="rounded-full p-2 text-gray-500 hover:bg-ft-mist hover:text-ft-ink dark:hover:bg-white/10" aria-label={`Remove ${name}`}>
        <X className="w-4 h-4" />
      </button>
    )}
  </div>
);

/** The shared input: a text box, or a card for a file. Accepts dropped files. */
export const InputArea = ({ src, setSrc, label = 'Input', placeholder = 'Paste text, JSON or code, or drop a file here.', className, id = 'pack-in' }: { src: Source; setSrc: (s: Source) => void; label?: string; placeholder?: string; className?: string; id?: string }) => {
  const [over, setOver] = useState(false);
  const kind = useMemo(() => describeSource(src), [src]);
  return (
    <div className={cn('flex min-h-0 flex-col', over && 'bg-ft-lilac/50 dark:bg-ft-purple/10', className)} {...dropHandlers(async (fs) => setSrc(await readFile(fs[0])), setOver)}>
      <div className="mb-2 flex items-center justify-between gap-3 text-[12px] font-semibold uppercase tracking-[0.08em] text-gray-500">
        <label htmlFor={id}>{label}</label>
        {kind && (
          <span className="normal-case tracking-normal font-normal tabular-nums">
            {kind} · {fmtBytes(sourceSize(src))}
          </span>
        )}
      </div>
      {src.kind === 'file' ? (
        <FileCard name={src.name} size={src.bytes.length} onRemove={() => setSrc(EMPTY)} />
      ) : (
        <textarea
          id={id}
          value={src.text}
          onChange={(e) => setSrc({ kind: 'text', text: e.target.value })}
          placeholder={placeholder}
          spellCheck={false}
          className="flex-1 min-h-[120px] w-full resize-none bg-transparent font-mono text-[13px] leading-relaxed text-ft-ink dark:text-white placeholder:text-gray-300 dark:placeholder:text-gray-600 focus:outline-none"
        />
      )}
    </div>
  );
};

/** Paste / Upload / Samples / Clear for the bottom bar. */
export const InputButtons = ({ src, setSrc, onNote, multiple, onFiles, accept = '*/*' }: { src: Source; setSrc: (s: Source) => void; onNote: (m: string) => void; multiple?: boolean; onFiles?: (fs: File[]) => void; accept?: string }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState(false);
  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t) setSrc({ kind: 'text', text: t });
    } catch {
      onNote('Press Ctrl+V or ⌘V in the text box to paste');
    }
  };
  return (
    <>
      <button type="button" onClick={paste} className={toolbarSecondary} aria-label="Paste">
        <ClipboardPaste className="w-4 h-4" />
        <span className="hidden sm:inline">Paste</span>
      </button>
      <button type="button" onClick={() => fileRef.current?.click()} className={toolbarSecondary} aria-label="Upload a file">
        <FileUp className="w-4 h-4" />
        <span className="hidden sm:inline">Upload</span>
      </button>
      <input
        ref={fileRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        onChange={async (e) => {
          const fs = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (!fs.length) return;
          if (onFiles) onFiles(fs);
          else setSrc(await readFile(fs[0]));
        }}
      />
      <div className="relative">
        <button type="button" onClick={() => setMenu((m) => !m)} className={toolbarSecondary} aria-expanded={menu} aria-haspopup="menu">
          Samples <ChevronUp className="w-3.5 h-3.5" />
        </button>
        {menu && (
          <div role="menu" className="absolute bottom-full right-0 z-30 mb-2 w-64 rounded-xl border border-gray-200 bg-white p-1.5 shadow-lg dark:border-white/10 dark:bg-[#161616]">
            {SAMPLES.map((s) => (
              <button
                key={s.id}
                type="button"
                role="menuitem"
                className="block w-full rounded-lg px-3 py-2 text-left hover:bg-ft-mist dark:hover:bg-white/5"
                onClick={() => {
                  const v = s.make();
                  setSrc(typeof v === 'string' ? { kind: 'text', text: v, name: s.file } : { kind: 'file', name: s.file, bytes: v });
                  setMenu(false);
                  onNote(s.note);
                }}
              >
                <span className="block text-sm font-medium text-ft-ink dark:text-white">{s.name}</span>
                <span className="block text-xs text-gray-500">{s.note}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {!sourceEmpty(src) && (
        <button type="button" onClick={() => setSrc(EMPTY)} className={toolbarSecondary} aria-label="Clear">
          <X className="w-4 h-4" />
          <span className="hidden sm:inline">Clear</span>
        </button>
      )}
    </>
  );
};

/* ---------------- layout ---------------- */

/** Scrollable work surface for workspaces that are not a single page. */
export const Surface = ({ children, className, onFiles }: { children: React.ReactNode; className?: string; onFiles?: (fs: File[]) => void }) => (
  <div className={cn('absolute inset-0 overflow-auto bg-white dark:bg-[#141414]', className)} {...(onFiles ? dropHandlers(onFiles) : {})}>
    <div className="mx-auto max-w-[1200px] px-4 sm:px-6 py-5 space-y-5">{children}</div>
  </div>
);

export const Card = ({ title, action, children, className }: { title?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string }) => (
  <section className={cn('rounded-2xl border border-gray-200 dark:border-white/10 p-4 sm:p-5', className)}>
    {(title || action) && (
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        {title && <h3 className="text-[15px] font-semibold text-ft-ink dark:text-white">{title}</h3>}
        {action}
      </div>
    )}
    {children}
  </section>
);

export const ErrorBox = ({ children }: { children: React.ReactNode }) =>
  children ? (
    <p role="alert" className="rounded-xl bg-red-50 px-3 py-2.5 text-[14px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
      {children}
    </p>
  ) : null;

export const Empty = ({ children }: { children: React.ReactNode }) => <p className="py-10 text-center text-[15px] text-gray-400 dark:text-gray-500">{children}</p>;

export const Label = ({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) => (
  <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-medium text-gray-600 dark:text-gray-300">
    {children}
  </label>
);

export const inputClass = 'w-full h-10 rounded-lg border-[1.5px] border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-3 text-sm text-ft-ink dark:text-white focus:outline-none focus:border-ft-purple';
export const areaClass = 'w-full rounded-lg border-[1.5px] border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 p-3 font-mono text-[12.5px] leading-relaxed text-ft-ink dark:text-white focus:outline-none focus:border-ft-purple';

export const Select = <T extends string>({ id, label, value, onChange, options }: { id: string; label?: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) => (
  <div className="py-2">
    {label && <Label htmlFor={id}>{label}</Label>}
    <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)} className={cn(inputClass, 'cursor-pointer')}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  </div>
);

export const Num = ({ id, label, value, onChange, min, max, step = 1, unit }: { id: string; label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; unit?: string }) => (
  <div className="py-2">
    <Label htmlFor={id}>
      {label}
      {unit ? ` (${unit})` : ''}
    </Label>
    <input
      id={id}
      type="number"
      value={value}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        const v = Number(e.target.value);
        if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)));
      }}
      className={inputClass}
    />
  </div>
);

export const Stat = ({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) => (
  <div className="rounded-xl bg-ft-mist/70 dark:bg-white/[0.04] px-3 py-2.5" title={hint}>
    <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-500">{label}</p>
    <p className="mt-0.5 text-[16px] font-semibold tabular-nums text-ft-ink dark:text-white truncate">{value}</p>
  </div>
);

export const Pill = ({ tone = 'gray', children }: { tone?: 'gray' | 'green' | 'amber' | 'red' | 'purple'; children: React.ReactNode }) => (
  <span
    className={cn(
      'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold',
      tone === 'green' && 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
      tone === 'amber' && 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200',
      tone === 'red' && 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300',
      tone === 'purple' && 'bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet',
      tone === 'gray' && 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300',
    )}
  >
    {children}
  </span>
);

/* ---------------- table ---------------- */

export interface Column<R> {
  key: string;
  label: string;
  num?: boolean;
  value: (r: R) => number | string;
  render?: (r: R) => React.ReactNode;
}

export const DataTable = <R,>({ rows, cols, rowKey, initialSort, highlight, caption }: { rows: R[]; cols: Column<R>[]; rowKey: (r: R) => string; initialSort?: string; highlight?: (r: R) => boolean; caption?: string }) => {
  const [sort, setSort] = useState<{ key: string; asc: boolean }>({ key: initialSort ?? '', asc: true });
  const sorted = useMemo(() => {
    const c = cols.find((x) => x.key === sort.key);
    if (!c) return rows;
    return [...rows].sort((a, b) => {
      const x = c.value(a);
      const y = c.value(b);
      const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      return sort.asc ? d : -d;
    });
  }, [rows, cols, sort]);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-gray-200 dark:border-white/10">
            {cols.map((c) => (
              <th key={c.key} scope="col" className={cn('px-2 py-2 font-semibold text-gray-600 dark:text-gray-300 whitespace-nowrap', c.num ? 'text-right' : 'text-left')} aria-sort={sort.key === c.key ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
                <button type="button" className="inline-flex items-center gap-1 hover:text-ft-ink dark:hover:text-white" onClick={() => setSort((s) => ({ key: c.key, asc: s.key === c.key ? !s.asc : true }))}>
                  {c.label}
                  {sort.key === c.key && (sort.asc ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={rowKey(r)} className={cn('border-b border-gray-100 dark:border-white/5', highlight?.(r) && 'bg-ft-lilac/40 dark:bg-ft-purple/10')}>
              {cols.map((c) => (
                <td key={c.key} className={cn('px-2 py-1.5 align-top', c.num ? 'text-right tabular-nums whitespace-nowrap' : 'text-left')}>
                  {c.render ? c.render(r) : c.value(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/* ---------------- charts ---------------- */

export const Bars = ({ items, format, max }: { items: { label: string; value: number; on?: boolean; note?: string }[]; format: (v: number) => string; max?: number }) => {
  const top = max ?? Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-2">
      {items.map((i) => (
        <li key={i.label}>
          <span className="flex justify-between gap-3 text-[13px]">
            <span className={cn('truncate font-medium', i.on ? 'text-ft-purple' : 'text-ft-ink dark:text-white')}>{i.label}</span>
            <span className="tabular-nums text-gray-500 whitespace-nowrap">
              {format(i.value)}
              {i.note ? ` · ${i.note}` : ''}
            </span>
          </span>
          <span className="mt-1 block h-1.5 rounded-full bg-ft-mist dark:bg-white/10" aria-hidden>
            <span className={cn('block h-full rounded-full', i.on ? 'bg-ft-purple' : 'bg-gray-300 dark:bg-white/30')} style={{ width: `${Math.max(1.5, Math.min(100, (i.value / top) * 100))}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
};

/** Ratio (y) against speed (x, log scale) scatter. */
export const Scatter = ({ points, xLabel, yLabel }: { points: { label: string; x: number; y: number; on?: boolean }[]; xLabel: string; yLabel: string }) => {
  const W = 640;
  const H = 300;
  const P = { l: 52, r: 16, t: 12, b: 40 };
  const pts = points.filter((p) => p.x > 0 && Number.isFinite(p.y));
  if (pts.length < 2) return <Empty>Run at least two configurations to see the chart.</Empty>;
  const lx = pts.map((p) => Math.log10(p.x));
  const x0 = Math.floor(Math.min(...lx));
  const x1 = Math.ceil(Math.max(...lx)) === x0 ? x0 + 1 : Math.ceil(Math.max(...lx));
  const y1 = Math.max(...pts.map((p) => p.y)) * 1.1;
  const sx = (x: number) => P.l + ((Math.log10(x) - x0) / (x1 - x0)) * (W - P.l - P.r);
  const sy = (y: number) => H - P.b - (y / y1) * (H - P.t - P.b);
  const ticks = Array.from({ length: x1 - x0 + 1 }, (_, i) => x0 + i);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${yLabel} against ${xLabel}`}>
      <line x1={P.l} y1={H - P.b} x2={W - P.r} y2={H - P.b} className="stroke-gray-300 dark:stroke-white/20" />
      <line x1={P.l} y1={P.t} x2={P.l} y2={H - P.b} className="stroke-gray-300 dark:stroke-white/20" />
      {ticks.map((t) => (
        <g key={t}>
          <line x1={sx(10 ** t)} y1={H - P.b} x2={sx(10 ** t)} y2={H - P.b + 4} className="stroke-gray-400" />
          <text x={sx(10 ** t)} y={H - P.b + 16} textAnchor="middle" className="fill-gray-500 text-[11px]">
            {10 ** t >= 1 ? 10 ** t : (10 ** t).toFixed(-t)}
          </text>
        </g>
      ))}
      {[0, 0.25, 0.5, 0.75, 1].map((f) => (
        <text key={f} x={P.l - 6} y={sy(y1 * f) + 4} textAnchor="end" className="fill-gray-500 text-[11px]">
          {(y1 * f).toFixed(1)}
        </text>
      ))}
      <text x={(W + P.l) / 2} y={H - 6} textAnchor="middle" className="fill-gray-500 text-[11px]">
        {xLabel}
      </text>
      <text x={12} y={(H - P.b) / 2} textAnchor="middle" transform={`rotate(-90 12 ${(H - P.b) / 2})`} className="fill-gray-500 text-[11px]">
        {yLabel}
      </text>
      {pts.map((p) => (
        <g key={p.label}>
          <circle cx={sx(p.x)} cy={sy(p.y)} r={p.on ? 6 : 4.5} className={p.on ? 'fill-ft-purple' : 'fill-gray-400 dark:fill-white/50'}>
            <title>{`${p.label}: ${p.y.toFixed(2)}, ${p.x.toFixed(1)}`}</title>
          </circle>
          <text x={sx(p.x) + 7} y={sy(p.y) - 6} className="fill-gray-600 dark:fill-gray-300 text-[10.5px]">
            {p.label}
          </text>
        </g>
      ))}
    </svg>
  );
};

/* ---------------- hex viewer ---------------- */

const ROW = 16;
const LINE = 20;

/** Virtualised hex + ASCII view. Only visible rows are rendered. */
export const HexView = ({ bytes, goto, marks, height = 420 }: { bytes: Uint8Array; goto?: number; marks?: { at: number; len: number }[]; height?: number }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const rows = Math.ceil(bytes.length / ROW);
  useEffect(() => {
    if (goto !== undefined && ref.current) ref.current.scrollTop = Math.floor(goto / ROW) * LINE;
  }, [goto]);
  const marked = useMemo(() => {
    const s = new Set<number>();
    for (const m of marks ?? []) for (let i = 0; i < m.len && s.size < 200_000; i++) s.add(m.at + i);
    return s;
  }, [marks]);
  const first = Math.max(0, Math.floor(top / LINE) - 5);
  const last = Math.min(rows, first + Math.ceil(height / LINE) + 10);
  const lines: React.ReactNode[] = [];
  for (let r = first; r < last; r++) {
    const o = r * ROW;
    const cells: React.ReactNode[] = [];
    let ascii = '';
    for (let i = 0; i < ROW; i++) {
      const b = bytes[o + i];
      if (o + i >= bytes.length) {
        cells.push(<span key={i} className="inline-block w-[2.4ch]" />);
        continue;
      }
      cells.push(
        <span key={i} className={cn('inline-block w-[2.4ch]', marked.has(o + i) && 'bg-amber-200 dark:bg-amber-500/40', b === 0 && 'text-gray-300 dark:text-gray-600')}>
          {b.toString(16).padStart(2, '0')}
        </span>,
      );
      ascii += b >= 32 && b < 127 ? String.fromCharCode(b) : '·';
    }
    lines.push(
      <div key={r} className="absolute left-0 right-0 flex gap-4 whitespace-pre px-3" style={{ top: r * LINE, height: LINE }}>
        <span className="text-gray-400 select-none">{o.toString(16).padStart(8, '0')}</span>
        <span>{cells}</span>
        <span className="text-gray-500">{ascii}</span>
      </div>,
    );
  }
  return (
    <div ref={ref} onScroll={(e) => setTop((e.target as HTMLDivElement).scrollTop)} className="relative overflow-auto rounded-xl border border-gray-200 dark:border-white/10 font-mono text-[12px] leading-5 text-ft-ink dark:text-gray-200" style={{ height }} tabIndex={0} aria-label="Hex view">
      <div style={{ height: rows * LINE, position: 'relative', minWidth: '78ch' }}>{lines}</div>
    </div>
  );
};

export const Histogram = ({ counts }: { counts: number[] }) => {
  const max = Math.max(1, ...counts);
  return (
    <svg viewBox="0 0 256 80" preserveAspectRatio="none" className="h-24 w-full" role="img" aria-label="Byte value histogram">
      {counts.map((c, i) => (
        <rect key={i} x={i} y={80 - (c / max) * 80} width={1} height={(c / max) * 80} className={i >= 32 && i < 127 ? 'fill-ft-purple' : 'fill-gray-400 dark:fill-white/40'}>
          <title>{`0x${i.toString(16).padStart(2, '0')}: ${c}`}</title>
        </rect>
      ))}
    </svg>
  );
};

/* ---------------- settings that survive switching workspaces (this tab only, in memory) ---------------- */

const memo = new Map<string, unknown>();
export const useKept = <T,>(key: string, initial: T | (() => T)): [T, (v: T | ((p: T) => T)) => void] => {
  const [v, setV] = useState<T>(() => (memo.has(key) ? (memo.get(key) as T) : typeof initial === 'function' ? (initial as () => T)() : initial));
  const set = useCallback(
    (x: T | ((p: T) => T)) =>
      setV((p) => {
        const n = typeof x === 'function' ? (x as (p: T) => T)(p) : x;
        memo.set(key, n);
        return n;
      }),
    [key],
  );
  return [v, set];
};
/** Reads or sets a kept setting from another workspace (e.g. "use this dictionary in Compress"). */
export const keptGet = <T,>(key: string): T | undefined => memo.get(key) as T | undefined;
export const keptSet = (key: string, v: unknown) => void memo.set(key, v);
