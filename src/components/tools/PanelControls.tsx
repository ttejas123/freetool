'use client';

/* Small building blocks for editor panels (SVG Tracer, Background Remover), in the site's editor style. */
import type React from 'react';
import { RotateCcw } from 'lucide-react';
import { RangeField } from '@/components/tools/RangeField';
import { Switch, rowTitle } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { InfoTip, useHintMode } from '@/components/tools/Editor';

/** Slider + number. When `why` is set the control is disabled and the reason is shown under it. */
export const Range = ({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
  why,
  hint,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
  why?: string;
  hint?: string;
}) => <RangeField id={id} label={label} value={value} min={min} max={max} step={step} unit={unit} onChange={onChange} disabled={!!why} hint={why ? `Not used: ${why}.` : hint} />;

export const Toggle = ({ label, checked, onChange, why, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; why?: string; hint?: string }) => {
  const text = why ? `Not used: ${why}.` : hint;
  const tip = useHintMode() === 'info' && !!text;
  return (
    <div className={cn('py-3', why && 'opacity-45')}>
      <div className="flex items-center justify-between gap-4">
        <span className="flex items-center gap-1 min-w-0">
          <span className={cn(rowTitle, 'text-[15px]')}>{label}</span>
          {tip && <InfoTip text={text} label={`About ${label}`} />}
        </span>
        <Switch checked={checked} onChange={() => onChange(!checked)} label={label} disabled={!!why} />
      </div>
      {text && !tip && <p className="mt-1.5 text-[13px] text-gray-500 dark:text-gray-400">{text}</p>}
    </div>
  );
};

/** Row of choices; the selected one is highlighted. */
export const Choice = <T extends string | number>({
  label,
  value,
  options,
  onChange,
  why,
  cols,
}: {
  label?: string;
  value: T;
  options: { value: T; label: string; title?: string }[];
  onChange: (v: T) => void;
  why?: string;
  cols?: number;
}) => {
  const tip = useHintMode() === 'info' && !!why && !!label;
  return (
  <div className={cn('py-3', why && 'opacity-45')}>
    {label && (
      <p className={cn(rowTitle, 'mb-2.5 text-[15px] flex items-center gap-1')}>
        {label}
        {tip && <InfoTip text={`Not used: ${why}.`} label={`About ${label}`} />}
      </p>
    )}
    <div role="group" aria-label={label} className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${cols ?? options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          disabled={!!why}
          title={o.title}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-9 truncate rounded-lg border px-2 text-sm font-medium transition-colors disabled:cursor-not-allowed',
            value === o.value
              ? 'border-ft-purple bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet dark:border-ft-violet'
              : 'border-gray-200 text-gray-700 hover:border-gray-900 dark:border-white/15 dark:text-gray-300 dark:hover:border-white',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
    {why && !tip && <p className="mt-1.5 text-[13px] text-gray-500 dark:text-gray-400">Not used: {why}.</p>}
  </div>
  );
};

/** "Reset" link for a panel section. */
export const ResetButton = ({ onClick, disabled, label = 'Reset' }: { onClick: () => void; disabled?: boolean; label?: string }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className="inline-flex items-center gap-1 rounded-lg px-2 h-7 text-[13px] font-medium text-gray-500 hover:text-ft-ink hover:bg-ft-mist dark:hover:text-white dark:hover:bg-white/10 disabled:opacity-40 disabled:pointer-events-none transition-colors"
  >
    <RotateCcw className="w-3.5 h-3.5" />
    {label}
  </button>
);

export const smallButton =
  'h-9 rounded-lg border-[1.5px] border-gray-200 dark:border-white/15 px-3 text-sm font-semibold text-ft-ink dark:text-white inline-flex items-center justify-center gap-1.5 [&>svg]:shrink-0 hover:border-gray-900 dark:hover:border-white disabled:opacity-45 disabled:pointer-events-none transition-colors';

export const Note = ({ children, tone = 'info' }: { children: React.ReactNode; tone?: 'info' | 'warn' | 'error' }) => (
  <p
    className={cn(
      'rounded-xl px-3 py-2.5 text-[13px] leading-relaxed',
      tone === 'error' ? 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300' : tone === 'warn' ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200' : 'bg-ft-mist text-gray-600 dark:bg-white/5 dark:text-gray-300',
    )}
    role={tone === 'error' ? 'alert' : undefined}
  >
    {children}
  </p>
);
