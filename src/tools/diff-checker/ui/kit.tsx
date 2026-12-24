'use client';

/* Shared pieces of the Diff Checker: colours, file inputs, the virtualised line diff, small lists. */
import React, { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { FileUp, FolderOpen, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { foldRows, lineMarks, type Row, type Shown } from '@/lib/compare/text';
import { smallButton } from '@/components/tools/PanelControls';

export const ADD = 'bg-[#dcfce7] dark:bg-[#14532d]/50';
export const DEL = 'bg-[#fee2e2] dark:bg-[#7f1d1d]/50';
export const CHG = 'bg-[#fef9c3] dark:bg-[#713f12]/40';
export const MOVE = 'bg-[#dbeafe] dark:bg-[#1e3a8a]/40';
export const IGN = 'bg-gray-100 dark:bg-white/[0.04]';
export const ADD_MARK = 'bg-[#86efac] dark:bg-[#16a34a]/60 rounded-[3px]';
export const DEL_MARK = 'bg-[#fca5a5] dark:bg-[#dc2626]/60 rounded-[3px]';
export const addText = 'text-[#15803d] dark:text-[#4ade80]';
export const delText = 'text-[#b91c1c] dark:text-[#f87171]';

export const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : n < 1024 ** 3 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);
export const num = (n: number) => n.toLocaleString('en-US');

/* ---------------- inputs ---------------- */

/** One side of a comparison: pasted text, or a file (its bytes, and its text when it is text). */
export interface Input {
  name: string;
  text: string;
  bytes: Uint8Array | null;
  size: number;
  /** Encoding found when the file was read as text. */
  encoding?: string;
  /** Line endings found: "LF", "CRLF", "mixed". */
  eol?: string;
  /** Files of a chosen folder (with their paths), for folder and batch modes. */
  files?: File[];
}

export const emptyInput = (name: string): Input => ({ name, text: '', bytes: null, size: 0 });
export const textInput = (name: string, text: string): Input => ({ name, text, bytes: null, size: text.length });

export const eolOf = (t: string) => {
  const crlf = (t.match(/\r\n/g) ?? []).length;
  const lf = (t.match(/\n/g) ?? []).length - crlf;
  return crlf && lf ? 'mixed' : crlf ? 'CRLF' : lf ? 'LF' : '';
};

/** Largest file read into a text box. Bigger text files are still compared, just not editable. */
export const MAX_FILE = 512 * 1024 * 1024;

/** Reads a file as bytes, and as text when it looks like text (BOM, UTF-16 and Windows-1252 handled). */
export const readInput = async (f: File, asText: boolean): Promise<Input> => {
  if (f.size > MAX_FILE) throw new Error(`${f.name} is ${fmtBytes(f.size)}. Files up to ${fmtBytes(MAX_FILE)} can be compared in the browser.`);
  const bytes = new Uint8Array(await f.arrayBuffer());
  if (!asText) return { name: f.name, text: '', bytes, size: f.size };
  const { decodeText } = await import('@/lib/data/encoding');
  const d = decodeText(bytes);
  return { name: f.name, text: d.text, bytes, size: f.size, encoding: d.encoding, eol: eolOf(d.text.slice(0, 1_000_000)) };
};

/** A dashed box to drop or choose a file, showing the chosen file's name and size. */
export const FileSlot = ({
  label,
  input,
  accept,
  onFile,
  onClear,
  hint,
  folder,
  onFolder,
  className,
}: {
  label: string;
  input: Input;
  accept?: string;
  onFile: (f: File) => void;
  onClear: () => void;
  hint?: string;
  /** Also offer "Choose folder". */
  folder?: boolean;
  onFolder?: (files: File[]) => void;
  className?: string;
}) => {
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);
  const has = !!input.bytes || !!input.size;
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const files = [...e.dataTransfer.files];
        if (folder && onFolder && files.length > 1) onFolder(files);
        else if (files[0]) onFile(files[0]);
      }}
      className={cn(
        'relative flex min-h-[120px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-4 text-center transition-colors',
        over ? 'border-ft-purple bg-ft-lilac dark:bg-ft-purple/10' : has ? 'border-gray-200 bg-ft-mist/60 dark:border-white/15 dark:bg-white/[0.03]' : 'border-gray-300 hover:border-ft-purple dark:border-white/20',
        className,
      )}
    >
      <span className="text-xs font-medium uppercase tracking-[0.14em] text-gray-400">{label}</span>
      {has ? (
        <>
          <span className="max-w-full truncate text-[15px] font-semibold text-ft-ink dark:text-white" title={input.name}>
            {input.name}
          </span>
          <span className="text-xs text-gray-500">{fmtBytes(input.size)}</span>
          <button type="button" onClick={onClear} className="absolute right-2 top-2 rounded-lg p-1.5 text-gray-400 hover:bg-white hover:text-ft-ink dark:hover:bg-white/10" aria-label={`Remove ${input.name}`}>
            <X className="h-4 w-4" />
          </button>
        </>
      ) : (
        <span className="text-sm text-gray-500 dark:text-gray-400">{hint ?? 'Drop a file here'}</span>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" className={smallButton} onClick={() => fileRef.current?.click()}>
          <FileUp className="h-4 w-4" /> {has ? 'Replace' : 'Choose file'}
        </button>
        {folder && onFolder && (
          <button type="button" className={smallButton} onClick={() => dirRef.current?.click()}>
            <FolderOpen className="h-4 w-4" /> Choose folder
          </button>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept={accept}
        className="sr-only"
        aria-label={`${label}: choose a file`}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
      {folder && onFolder && (
        <input
          ref={dirRef}
          type="file"
          className="sr-only"
          aria-label={`${label}: choose a folder`}
          // non-standard but supported by every current browser
          {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
          multiple
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            if (files.length) onFolder(files);
            e.target.value = '';
          }}
        />
      )}
    </div>
  );
};

/* ---------------- line diff ---------------- */

const Marked = ({ a, b, side, ignoreCase }: { a: string; b: string; side: 'left' | 'right'; ignoreCase: boolean }) => {
  const parts = useMemo(() => lineMarks(a, b, ignoreCase), [a, b, ignoreCase]);
  if (!parts) return <>{side === 'left' ? a : b}</>;
  return (
    <>
      {parts.map((p, i) => {
        if (side === 'left' && p.added) return null;
        if (side === 'right' && p.removed) return null;
        return (
          <span key={i} className={p.removed ? DEL_MARK : p.added ? ADD_MARK : undefined}>
            {p.value}
          </span>
        );
      })}
    </>
  );
};

const Num = ({ n }: { n?: number }) => <span className="w-10 sm:w-12 shrink-0 select-none pr-2 text-right text-gray-400 tabular-nums">{n ?? ''}</span>;

const tone = (r: Row, side: 'left' | 'right') => {
  const s = r[side];
  if (!s) return 'bg-gray-50 dark:bg-white/[0.02]';
  if (r.type === 'same') return r.ignored ? IGN : '';
  if (r.move) return MOVE;
  return side === 'left' ? DEL : ADD;
};

export interface DiffListHandle {
  /** Scrolls to the row at this index of the full row list. */
  scrollToRow: (at: number) => void;
}

/**
 * Line-by-line differences, virtualised so very long files stay smooth. Long unchanged runs fold
 * to a "Show N lines" row. Changed lines show the words that differ. Moved blocks are blue, lines
 * equal only after the ignore rules are grey.
 */
/** Small marker on rows that have a note. */
const NoteMark = () => (
  <span className="pointer-events-none absolute right-1 top-0.5 z-10 rounded bg-ft-purple px-1 font-sans text-[10px] font-semibold leading-4 text-white" aria-label="Has a note">
    note
  </span>
);

export const DiffList = forwardRef<
  DiffListHandle,
  {
    rows: Row[];
    layout: 'split' | 'unified';
    context: number;
    ignoreCase?: boolean;
    wrap?: boolean;
    className?: string;
    /** Double-click on a row (its index in rows). */
    onLine?: (r: Row, at: number) => void;
    /** Rows (indices into rows) that carry a note. */
    marked?: ReadonlySet<number>;
    label?: string;
    /** Text size in px (default 12.5) and tab width in spaces (default 4). */
    fontSize?: number;
    tabSize?: number;
    /** Row (index into rows) to outline, e.g. the current search match. */
    focus?: number;
  }
>(({ rows, layout, context, ignoreCase = false, wrap = true, className, onLine, label = 'Differences', fontSize = 12.5, tabSize = 4, focus, marked }, ref) => {
  const [open, setOpen] = useState<Set<number>>(new Set());
  const shown: Shown[] = useMemo(() => foldRows(rows, context, open), [rows, context, open]);
  const scroller = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: shown.length, getScrollElement: () => scroller.current, estimateSize: () => 22, overscan: 30 });
  const indexOf = useCallback(
    (at: number) => {
      let lo = 0;
      let hi = shown.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (shown[mid].at < at) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    },
    [shown],
  );
  useImperativeHandle(ref, () => ({ scrollToRow: (at) => v.scrollToIndex(indexOf(at), { align: 'center' }) }), [v, indexOf]);
  const line = 'min-w-0 flex-1 pr-2 ' + (wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre');
  const cell = (r: Row, side: 'left' | 'right') => {
    const s = r[side];
    return s ? r.type === 'change' && r.left && r.right ? <Marked a={r.left.text} b={r.right.text} side={side} ignoreCase={ignoreCase} /> : s.text || ' ' : '';
  };
  return (
    <div ref={scroller} role="table" aria-label={label} aria-rowcount={rows.length} style={{ fontSize, tabSize }} className={cn('relative h-full overflow-auto font-mono leading-[1.6] text-ft-ink dark:text-white', className)}>
      <div style={{ height: v.getTotalSize(), position: 'relative', minWidth: wrap ? undefined : 'max-content' }}>
        {v.getVirtualItems().map((it) => {
          const s = shown[it.index];
          const style: React.CSSProperties = { position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${it.start}px)` };
          if (s.kind === 'fold')
            return (
              <div key={it.key} data-index={it.index} ref={v.measureElement} style={style} role="row">
                <button
                  type="button"
                  onClick={() => setOpen((o) => new Set(o).add(s.at))}
                  className="my-0.5 w-full rounded-md bg-ft-lilac/60 py-1 text-center font-sans text-xs text-ft-purple hover:bg-ft-lilac dark:bg-white/5 dark:text-ft-violet"
                >
                  ⋯ {num(s.count)} unchanged {s.count === 1 ? 'line' : 'lines'}. Show
                </button>
              </div>
            );
          const r = s.row;
          if (s.at === focus) Object.assign(style, { outline: '2px solid #7c3aed', outlineOffset: -2, borderRadius: 4 });
          if (layout === 'split')
            return (
              <div key={it.key} data-index={it.index} ref={v.measureElement} style={style} role="row" className="grid grid-cols-2 gap-1" onDoubleClick={() => onLine?.(r, s.at)} title={onLine && r.type !== 'same' ? 'Double-click to add a note' : undefined}>
                {marked?.has(s.at) && <NoteMark />}
                {(['left', 'right'] as const).map((side) => (
                  <div key={side} role="cell" className={cn('flex min-w-0 rounded-sm', tone(r, side))}>
                    <Num n={r[side]?.n} />
                    <span className={line}>{cell(r, side)}</span>
                  </div>
                ))}
              </div>
            );
          const one = (sign: string, side: 'left' | 'right', k: string) => (
            <div key={k} role="cell" className={cn('flex min-w-0 rounded-sm', r.type === 'same' ? (r.ignored ? IGN : '') : r.move ? MOVE : side === 'left' ? DEL : ADD)}>
              <Num n={r.left?.n && side === 'left' ? r.left.n : undefined} />
              <Num n={r.right?.n && side === 'right' ? r.right.n : undefined} />
              <span className="w-4 shrink-0 select-none text-gray-400" aria-hidden="true">
                {sign}
              </span>
              <span className={line}>{cell(r, side)}</span>
            </div>
          );
          return (
            <div key={it.key} data-index={it.index} ref={v.measureElement} style={style} role="row" onDoubleClick={() => onLine?.(r, s.at)} title={onLine && r.type !== 'same' ? 'Double-click to add a note' : undefined}>
              {marked?.has(s.at) && <NoteMark />}
              {r.type === 'same' ? (
                <div role="cell" className={cn('flex min-w-0 rounded-sm', r.ignored ? IGN : '')}>
                  <Num n={r.left?.n} />
                  <Num n={r.right?.n} />
                  <span className="w-4 shrink-0" />
                  <span className={line}>{r.right?.text || ' '}</span>
                </div>
              ) : r.type === 'del' ? (
                one('−', 'left', 'd')
              ) : r.type === 'add' ? (
                one('+', 'right', 'a')
              ) : (
                <>
                  {one('−', 'left', 'd')}
                  {one('+', 'right', 'a')}
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
});
DiffList.displayName = 'DiffList';

/** Small coloured count chips: +3 −2 ~1. */
export const Counts = ({ added, removed, changed, className }: { added: number; removed: number; changed?: number; className?: string }) => (
  <span className={cn('inline-flex items-center gap-2 text-xs font-medium tabular-nums', className)}>
    <span className={addText}>+{num(added)}</span>
    <span className={delText}>−{num(removed)}</span>
    {changed !== undefined && <span className="text-amber-600 dark:text-amber-300">~{num(changed)}</span>}
  </span>
);

/** A badge for a change status. */
export const StatusBadge = ({ status }: { status: string }) => {
  const c =
    status === 'added' || status === 'add' || status === 'more'
      ? 'bg-[#dcfce7] text-[#166534] dark:bg-[#14532d]/60 dark:text-[#86efac]'
      : status === 'removed' || status === 'del' || status === 'fewer'
        ? 'bg-[#fee2e2] text-[#991b1b] dark:bg-[#7f1d1d]/60 dark:text-[#fca5a5]'
        : status === 'same'
          ? 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300'
          : status === 'moved' || status === 'renamed'
            ? 'bg-[#dbeafe] text-[#1e40af] dark:bg-[#1e3a8a]/60 dark:text-[#93c5fd]'
            : 'bg-[#fef9c3] text-[#854d0e] dark:bg-[#713f12]/60 dark:text-[#fde68a]';
  return <span className={cn('inline-block shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold capitalize', c)}>{status}</span>;
};

/** A virtualised list of fixed-height rows. */
export function VList<T>({ items, height = 32, render, className, label }: { items: T[]; height?: number; render: (x: T, i: number) => React.ReactNode; className?: string; label?: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: items.length, getScrollElement: () => scroller.current, estimateSize: () => height, overscan: 20 });
  return (
    <div ref={scroller} className={cn('relative h-full overflow-auto', className)} role="list" aria-label={label}>
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((it) => (
          <div key={it.key} role="listitem" style={{ position: 'absolute', top: 0, left: 0, right: 0, height, transform: `translateY(${it.start}px)` }}>
            {render(items[it.index], it.index)}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A centred message for empty or waiting states. */
export const Empty = ({ title, children }: { title: string; children?: React.ReactNode }) => (
  <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
    <p className="text-[15px] font-semibold text-ft-ink dark:text-white">{title}</p>
    {children && <div className="max-w-md text-sm text-gray-500 dark:text-gray-400">{children}</div>}
  </div>
);

/** Saves bytes as a file. */
export const saveBytes = (bytes: Uint8Array | Blob, name: string, type = 'application/octet-stream') => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
};
