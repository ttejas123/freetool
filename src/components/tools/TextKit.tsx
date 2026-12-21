'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, ClipboardPaste, Copy, Download, FileUp, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InfoTip, toolbarPrimary, toolbarSecondary, useHintMode } from './Editor';

/*
 * Pieces for text tools inside the Canva-style editor (first used by the Case Converter):
 *
 *   ┌ toolbar: [Paste] [Upload] [Clear]          [Download] [Copy] ┐
 *   │ ┌ page ───────────────────────────────────────────────────┐ │
 *   │ │ YOUR TEXT                                                │ │
 *   │ │ textarea                                                 │ │
 *   │ │ - - - - - - - - - - - - - - - - - - - - - - - - - - - - │ │
 *   │ │ RESULT                                     (small action)│ │
 *   │ │ output                                                   │ │
 *   │ └──────────────────────────────────────────────────────────┘ │
 */

/** True on large screens. Text pages use a wider box there and a taller one on phones. */
export const useWide = () => {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return wide;
};

/** Page shape for text tools: wide on desktop, tall on phones. */
export const usePageAspect = (desktop = 1.45, phone = 0.82) => (useWide() ? desktop : phone);

/** Small uppercase label at the top of a page section. */
export const PageLabel = ({ children, accent, htmlFor }: { children: React.ReactNode; accent?: boolean; htmlFor?: string }) => {
  const cls = cn('text-xs font-medium uppercase tracking-[0.14em]', accent ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-400');
  return htmlFor ? (
    <label htmlFor={htmlFor} className={cls}>
      {children}
    </label>
  ) : (
    <span className={cls}>{children}</span>
  );
};

/** Small text button for the corner of a page section ("Use as your text", "Swap"). */
export const pageAction =
  'text-xs font-medium text-gray-500 hover:text-ft-ink dark:hover:text-white disabled:opacity-40 disabled:pointer-events-none transition-colors';

/** Reads a dropped file as text. */
const dropProps = (onFile?: (f: File) => void) =>
  onFile
    ? {
        onDragOver: (e: React.DragEvent) => e.preventDefault(),
        onDrop: (e: React.DragEvent) => {
          const f = e.dataTransfer.files[0];
          if (f) {
            e.preventDefault();
            onFile(f);
          }
        },
      }
    : {};

/** The white page that fills the editor's picture box. */
export const Page = ({ children, className, onFile }: { children: React.ReactNode; className?: string; onFile?: (f: File) => void }) => (
  <div className={cn('absolute inset-0 flex flex-col bg-white dark:bg-[#141414]', className)} {...dropProps(onFile)}>
    {children}
  </div>
);

/** One part of the page. `tint` gives the soft result background; `divider` the dashed line on top. */
export const PageSection = ({
  label,
  accent,
  action,
  htmlFor,
  tint,
  divider,
  className,
  children,
}: {
  label?: React.ReactNode;
  accent?: boolean;
  action?: React.ReactNode;
  htmlFor?: string;
  tint?: boolean;
  divider?: boolean;
  className?: string;
  children: React.ReactNode;
}) => (
  <div
    className={cn(
      'flex-1 min-h-0 flex flex-col px-5 sm:px-8 pt-4 sm:pt-5 pb-4 sm:pb-5',
      divider && 'border-t border-dashed border-gray-200 dark:border-white/10',
      tint && 'bg-ft-mist/50 dark:bg-white/[0.02]',
      className,
    )}
  >
    {(label || action) && (
      <div className="mb-2 flex items-center justify-between gap-3 min-h-[18px]">
        {label ? (
          <PageLabel accent={accent} htmlFor={htmlFor}>
            {label}
          </PageLabel>
        ) : (
          <span />
        )}
        {action}
      </div>
    )}
    {children}
  </div>
);

/** Borderless textarea that fills its page section. */
export const PageTextarea = React.forwardRef<
  HTMLTextAreaElement,
  { id?: string; value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean; readOnly?: boolean; label?: string }
>(({ id, value, onChange, placeholder, mono, readOnly, label }, ref) => (
  <textarea
    id={id}
    ref={ref}
    value={value}
    readOnly={readOnly}
    onChange={(e) => onChange(e.target.value)}
    placeholder={placeholder}
    aria-label={label}
    spellCheck={false}
    className={cn(
      'flex-1 min-h-0 w-full resize-none bg-transparent leading-relaxed text-ft-ink dark:text-white placeholder:text-gray-300 dark:placeholder:text-gray-600 focus:outline-none',
      mono ? 'font-mono text-[13px] sm:text-sm' : 'text-[15px] sm:text-base',
    )}
  />
));
PageTextarea.displayName = 'PageTextarea';

/** Read-only result that scrolls; shows the placeholder in grey when empty. */
export const PageOutput = ({ value, placeholder, mono, error, label = 'Result' }: { value: string; placeholder?: string; mono?: boolean; error?: string | null; label?: string }) => (
  <div
    aria-live="polite"
    aria-label={label}
    className={cn(
      'flex-1 min-h-0 overflow-auto whitespace-pre-wrap break-words leading-relaxed select-text',
      mono ? 'font-mono text-[13px] sm:text-sm' : 'text-[15px] sm:text-base',
      error ? 'text-[#be123c] dark:text-ft-pink' : value ? 'text-ft-ink dark:text-white' : 'text-gray-300 dark:text-gray-600',
    )}
  >
    {error || value || placeholder}
  </div>
);

/* ---------- toolbar buttons ---------- */

/** Paste / Upload / Clear (or Sample when empty) for the left of the toolbar. */
export const TextInputButtons = ({
  value,
  onChange,
  sample,
  accept = '.txt,.md,.csv,.json,text/*',
  onNote,
  focusRef,
  extra,
  onFile,
}: {
  value: string;
  onChange: (v: string) => void;
  sample?: string;
  accept?: string;
  onNote?: (msg: string) => void;
  focusRef?: React.RefObject<HTMLTextAreaElement | null>;
  extra?: React.ReactNode;
  /** Takes the uploaded file itself (for binary files); otherwise its text goes into onChange. */
  onFile?: (f: File) => void;
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t) onChange(t);
    } catch {
      onNote?.('Press Ctrl+V or ⌘V in the page to paste');
      focusRef?.current?.focus();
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
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            if (onFile) onFile(f);
            else f.text().then(onChange);
          }
          e.target.value = '';
        }}
      />
      {value ? (
        <button type="button" onClick={() => onChange('')} className={toolbarSecondary} aria-label="Clear">
          <X className="w-4 h-4" />
          <span className="hidden sm:inline">Clear</span>
        </button>
      ) : sample ? (
        <button type="button" onClick={() => onChange(sample)} className={toolbarSecondary}>
          Sample
        </button>
      ) : null}
      {extra}
    </>
  );
};

/** Copy with a short "Copied" state. */
export const CopyAction = ({ text, label = 'Copy', primary = true, className }: { text: string; label?: string; primary?: boolean; className?: string }) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked */
    }
  };
  return (
    <button type="button" onClick={copy} disabled={!text} className={cn(primary ? toolbarPrimary : toolbarSecondary, className)}>
      {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
      {copied ? 'Copied' : label}
    </button>
  );
};

/** Saves text as a file. */
export const saveText = (text: string, name: string, type = 'text/plain;charset=utf-8') => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

/** Download as a file, icon-only on phones. */
export const DownloadAction = ({ onClick, disabled, label = 'Download', primary }: { onClick: () => void; disabled?: boolean; label?: string; primary?: boolean }) => (
  <button type="button" onClick={onClick} disabled={disabled} className={primary ? toolbarPrimary : toolbarSecondary} aria-label={label}>
    <Download className="w-4 h-4" />
    <span className={primary ? '' : 'hidden sm:inline'}>{label}</span>
  </button>
);

/** A grey tile with a big number and a small label, for panels. */
export const StatTile = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="rounded-xl bg-ft-mist dark:bg-white/5 px-3.5 py-3 min-w-0">
    <div className="text-xl font-semibold tabular-nums tracking-[-0.03em] text-ft-ink dark:text-white truncate">{value}</div>
    <div className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{label}</div>
  </div>
);

/** A switch row with a title and a short hint, for panels. */
export const ToggleRow = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => {
  const info = useHintMode() === 'info';
  return (
    <div className={cn('flex items-center justify-between gap-4', info ? 'py-2.5' : 'py-3.5')}>
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-[15px] font-medium text-ft-ink dark:text-white">
          {title}
          {hint && info && <InfoTip text={hint} label={`About ${title}`} />}
        </span>
        {hint && !info && <span className="block text-sm text-gray-500 dark:text-gray-400">{hint}</span>}
      </span>
      {children}
    </div>
  );
};

/** A choice tile with a title and a small hint (selected = purple ring), for panels. */
export const ChoiceTile = ({
  selected,
  onClick,
  title,
  hint,
  mono,
  className,
}: {
  selected: boolean;
  onClick: () => void;
  title: React.ReactNode;
  hint?: React.ReactNode;
  mono?: boolean;
  className?: string;
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={selected}
    className={cn(
      'rounded-xl border-[1.5px] px-3 py-2.5 text-left transition-colors min-w-0',
      selected ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
      className,
    )}
  >
    <span
      className={cn(
        'block truncate font-semibold',
        mono ? 'font-mono text-[13px]' : 'text-sm',
        selected ? 'text-ft-purple dark:text-ft-violet' : 'text-ft-ink dark:text-white',
      )}
    >
      {title}
    </span>
    {hint && <span className="block mt-0.5 text-xs text-gray-500 dark:text-gray-400 truncate">{hint}</span>}
  </button>
);
