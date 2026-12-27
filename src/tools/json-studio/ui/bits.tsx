'use client';

/* Small shared pieces for the studio panels, in the site's panel style. */
import React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fieldClass, rowTitle } from '@/components/tools/Studio';
import { smallButton } from '@/components/tools/PanelControls';
import { toast } from '@/store/toastStore';

export { smallButton };

export const compactField = cn(fieldClass, 'h-10 px-3 text-sm');

export const Label = ({ children, htmlFor, hint }: { children: React.ReactNode; htmlFor?: string; hint?: React.ReactNode }) => (
  <label htmlFor={htmlFor} className="block mb-1.5">
    <span className={cn(rowTitle, 'text-[14px]')}>{children}</span>
    {hint && <span className="block text-[12px] font-normal text-gray-500 dark:text-gray-400">{hint}</span>}
  </label>
);

export const Select = <T extends string>({
  id,
  value,
  onChange,
  options,
  groups,
  className,
  label,
}: {
  id: string;
  value: T;
  onChange: (v: T) => void;
  options?: { value: T; label: string }[];
  groups?: { label: string; options: { value: T; label: string }[] }[];
  className?: string;
  label?: string;
}) => (
  <div className={cn('relative', className)}>
    <select id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className={cn(compactField, 'appearance-none pr-9 cursor-pointer')}>
      {options?.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
      {groups?.map((g) => (
        <optgroup key={g.label} label={g.label}>
          {g.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
  </div>
);

export const TextField = ({ id, value, onChange, placeholder, mono, className, onEnter, type = 'text', label }: { id: string; value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean; className?: string; onEnter?: () => void; type?: string; label?: string }) => (
  <input
    id={id}
    type={type}
    aria-label={label}
    value={value}
    placeholder={placeholder}
    spellCheck={false}
    onChange={(e) => onChange(e.target.value)}
    onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
    className={cn(compactField, mono && 'font-mono text-[13px]', className)}
  />
);

export const TextArea = ({ id, value, onChange, placeholder, rows = 5, label }: { id: string; value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; label?: string }) => (
  <textarea
    id={id}
    aria-label={label}
    value={value}
    rows={rows}
    placeholder={placeholder}
    spellCheck={false}
    onChange={(e) => onChange(e.target.value)}
    className={cn(fieldClass, 'h-auto py-2.5 px-3 font-mono text-[12.5px] leading-relaxed resize-y')}
  />
);

export const Row = ({ children, className }: { children: React.ReactNode; className?: string }) => <div className={cn('flex flex-wrap items-center gap-2', className)}>{children}</div>;

export const Stack = ({ children, className }: { children: React.ReactNode; className?: string }) => <div className={cn('space-y-3', className)}>{children}</div>;

export const NoteList = ({ notes, tone = 'info' }: { notes: string[]; tone?: 'info' | 'warn' }) =>
  notes.length ? (
    <ul className={cn('rounded-xl px-3 py-2.5 text-[13px] leading-relaxed space-y-1', tone === 'warn' ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200' : 'bg-ft-mist text-gray-600 dark:bg-white/5 dark:text-gray-300')}>
      {notes.map((n, i) => (
        <li key={i}>• {n}</li>
      ))}
    </ul>
  ) : null;

export const copyText = async (text: string, what = 'Copied') => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(what);
  } catch {
    toast.error('Copying was blocked by the browser. Select the text and press Ctrl+C.');
  }
};

export const download = (data: string | Uint8Array, name: string, mime = 'text/plain;charset=utf-8') => {
  const blob = new Blob([typeof data === 'string' ? data : (data as BlobPart)], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** Reads a dropped or chosen file as text, or as bytes for binary formats. */
export const readFile = (f: File, binary: boolean): Promise<string | Uint8Array> =>
  binary ? f.arrayBuffer().then((b) => new Uint8Array(b)) : f.text();

export const Badge = ({ children, tone = 'gray' }: { children: React.ReactNode; tone?: 'gray' | 'red' | 'amber' | 'green' | 'purple' }) => (
  <span
    className={cn(
      'inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold',
      tone === 'red' && 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300',
      tone === 'amber' && 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200',
      tone === 'green' && 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
      tone === 'purple' && 'bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet',
      tone === 'gray' && 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300',
    )}
  >
    {children}
  </span>
);

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
