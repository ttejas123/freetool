'use client';

import { memo, useState } from 'react';
import { Lock, LockOpen } from 'lucide-react';
import { rowTitle, sliderClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { InfoTip, useHintMode } from '@/components/tools/Editor';

/** Lock toggle (as in the original Adjust panel): locked settings are kept by "Inspire me". */
export const LockButton = ({ locked, onLock, label }: { locked: boolean; onLock: () => void; label: string }) => (
  <button
    type="button"
    onClick={onLock}
    aria-pressed={locked}
    aria-label={`${locked ? 'Unlock' : 'Lock'} ${label}`}
    title={locked ? 'Locked: Inspire me keeps this' : 'Lock it so Inspire me keeps this'}
    className={cn(
      'w-7 h-7 shrink-0 rounded-lg grid place-items-center transition-colors',
      locked ? 'bg-ft-purple text-white' : 'bg-ft-mist dark:bg-white/5 text-gray-500 hover:text-ft-ink dark:hover:text-white',
    )}
  >
    {locked ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5" />}
  </button>
);

/**
 * Slider with a typed numeric input (used by the Pattern Generator and the SVG Tracer).
 * The input accepts free typing and commits (clamped) on blur or Enter.
 */
export const RangeField = memo(function RangeField({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
  disabled,
  hint,
  locked,
  onLock,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
  disabled?: boolean;
  hint?: string;
  /** With onLock: shows a lock; locked values are kept by "Inspire me". */
  locked?: boolean;
  onLock?: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const tip = useHintMode() === 'info' && !!hint;
  const pct = ((value - min) / (max - min)) * 100;
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft);
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, Math.round(n / step) * step)));
    setDraft(null);
  };
  return (
    <div className={cn('py-3', disabled && 'opacity-45')}>
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <span className="flex items-center gap-2.5 min-w-0">
          {onLock && <LockButton locked={!!locked} onLock={onLock} label={label} />}
          <label htmlFor={id} className={cn(rowTitle, 'text-[15px] truncate')}>
            {label}
          </label>
          {tip && <InfoTip text={hint} label={`About ${label}`} />}
        </span>
        <span className="flex items-center gap-1.5">
          <input
            type="number"
            inputMode="decimal"
            aria-label={`${label} value`}
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            value={draft ?? String(value)}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') setDraft(null);
            }}
            className="w-17 h-8 rounded-lg border-[1.5px] border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-2 text-right text-sm font-medium tabular-nums text-ft-ink dark:text-white focus:outline-none focus:border-ft-purple focus:ring-2 focus:ring-ft-purple/15 disabled:cursor-not-allowed"
          />
          {unit && <span className="w-4 text-sm text-gray-500 dark:text-gray-400">{unit}</span>}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className={cn(sliderClass, 'disabled:cursor-not-allowed')}
        style={{ background: `linear-gradient(to right, var(--color-ft-purple) ${pct}%, rgb(229 231 235) ${pct}%)` }}
      />
      {hint && !tip && <p className="mt-2 text-[13px] text-gray-500 dark:text-gray-400">{hint}</p>}
    </div>
  );
});
