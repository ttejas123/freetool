'use client';

import React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

/*
 * Building blocks for the two-card tool layout (first used on the Password Generator):
 *
 *   ┌ 1. Choose your settings ┐ ┌ 2. Get your result ───────┐
 *   │ rows split by thin lines│ │ dark box with the result  │
 *   │ …                       │ │ main buttons, extras      │
 *   └─────────────────────────┘ └───────────────────────────┘
 *
 * Put them inside <Workspace even steps={[settings]} result={result} />.
 */

/** Left card: white with a thin line. */
export const SettingsCard = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <section
    className={cn(
      'flex-1 flex flex-col rounded-[24px] bg-white dark:bg-[#0b0b0b] border border-gray-200/70 dark:border-white/10 p-6 md:p-8',
      className,
    )}
  >
    {children}
  </section>
);

/** Right card: soft lavender, so the result stands out. */
export const ResultCard = React.forwardRef<HTMLElement, { children: React.ReactNode; className?: string }>(
  ({ children, className }, ref) => (
    <section
      ref={ref}
      className={cn(
        'flex-1 flex flex-col rounded-[24px] bg-[#faf9ff] dark:bg-white/[0.03] border border-ft-lavender dark:border-white/10 p-6 md:p-8 scroll-mt-24',
        className,
      )}
    >
      {children}
    </section>
  ),
);
ResultCard.displayName = 'ResultCard';

/** Card title ("1. Choose your settings") with one short line under it. */
export const CardHead = ({ title, subtitle }: { title: string; subtitle: string }) => (
  <header className="mb-6 md:mb-7">
    <h2 className="text-2xl md:text-[28px] font-semibold tracking-[-0.03em] text-ft-ink dark:text-white">{title}</h2>
    <p className="mt-1.5 text-[15px] text-gray-500 dark:text-gray-400">{subtitle}</p>
  </header>
);

/** Title of one setting row. */
export const rowTitle = 'text-base font-semibold tracking-[-0.02em] text-ft-ink dark:text-white';

/** Small purple pill showing a setting's current value ("16 characters"). */
export const ValuePill = ({ children }: { children: React.ReactNode }) => (
  <span className="rounded-lg bg-ft-lilac dark:bg-ft-purple/20 px-3 py-1.5 text-sm font-medium tabular-nums text-ft-purple dark:text-ft-violet">
    {children}
  </span>
);

/** On/off switch. */
export const Switch = ({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  disabled?: boolean;
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={onChange}
    className={cn(
      'relative w-11 h-6 shrink-0 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ft-purple/40',
      checked ? 'bg-ft-purple' : 'bg-gray-200 dark:bg-white/20',
      disabled && 'cursor-not-allowed',
    )}
  >
    <span
      className={cn('absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform', checked && 'translate-x-5')}
    />
  </button>
);

export const sliderClass =
  'w-full h-1.5 rounded-full appearance-none cursor-pointer bg-transparent ' +
  '[&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-ft-purple [&::-webkit-slider-thumb]:border-[3px] [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:ring-1 [&::-webkit-slider-thumb]:ring-ft-purple/30 ' +
  '[&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-ft-purple [&::-moz-range-thumb]:border-[3px] [&::-moz-range-thumb]:border-white';

/** Slider whose track fills purple up to the thumb, with optional end labels under it. */
export const Slider = ({
  id,
  min,
  max,
  value,
  onChange,
  minLabel,
  maxLabel,
}: {
  id: string;
  min: number;
  max: number;
  value: number;
  onChange: (v: number) => void;
  minLabel?: string;
  maxLabel?: string;
}) => {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className={sliderClass}
        style={{ background: `linear-gradient(to right, var(--color-ft-purple) ${pct}%, rgb(229 231 235) ${pct}%)` }}
      />
      {(minLabel || maxLabel) && (
        <div className="mt-2.5 flex justify-between text-sm text-gray-400">
          <span>{minLabel}</span>
          <span>{maxLabel}</span>
        </div>
      )}
    </>
  );
};

/** Slider row: title + value pill on top, slider below. */
export const SliderRow = ({
  id,
  title,
  value,
  display,
  min,
  max,
  onChange,
  minLabel,
  maxLabel,
}: {
  id: string;
  title: string;
  value: number;
  /** Text in the value pill, e.g. "16 characters". */
  display: React.ReactNode;
  min: number;
  max: number;
  onChange: (v: number) => void;
  minLabel?: string;
  maxLabel?: string;
}) => (
  <div className="py-5">
    <div className="mb-4 flex items-center justify-between gap-3">
      <label htmlFor={id} className={rowTitle}>
        {title}
      </label>
      <ValuePill>{display}</ValuePill>
    </div>
    <Slider id={id} min={min} max={max} value={value} onChange={onChange} minLabel={minLabel} maxLabel={maxLabel} />
  </div>
);

/** One option in a group: soft purple when chosen, thin grey line otherwise. */
export const OptionButton = ({
  selected,
  onClick,
  children,
  label,
  className,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
  /** Accessible name when the content is only a symbol. */
  label?: string;
  className?: string;
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={selected}
    aria-label={label}
    title={label}
    className={cn(
      'h-11 rounded-xl border text-[15px] font-medium inline-flex items-center justify-center gap-2 transition-colors',
      selected
        ? 'border-ft-purple bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet dark:border-ft-violet'
        : 'border-gray-200 text-gray-700 hover:border-gray-900 hover:text-gray-900 dark:border-white/15 dark:text-gray-300 dark:hover:border-white',
      className,
    )}
  >
    {children}
  </button>
);

/** Main and secondary buttons inside the dark result box. */
export const darkPrimaryButton =
  'h-12 whitespace-nowrap rounded-xl bg-ft-purple text-white text-sm sm:text-[15px] font-semibold inline-flex items-center justify-center gap-2 [&>svg]:shrink-0 hover:bg-brand-500 disabled:opacity-50 transition-colors';
export const darkSecondaryButton =
  'h-12 whitespace-nowrap rounded-xl px-3 sm:px-6 border border-white/20 text-white text-sm sm:text-[15px] font-semibold inline-flex items-center justify-center gap-1.5 sm:gap-2 [&>svg]:shrink-0 hover:border-white disabled:opacity-50 transition-colors';

/** Small grey note at the bottom of the result card. */
export const PrivacyNote = ({ children }: { children: React.ReactNode }) => (
  <p className="mt-auto pt-7 max-w-md text-sm leading-relaxed text-gray-500 dark:text-gray-400">{children}</p>
);

/* ---------- inputs ----------
 * White box with a clear grey line, so it reads as "type here" on a white card;
 * purple line and a soft purple ring while you're in it.
 */
export const fieldClass =
  'w-full h-12 rounded-xl border-[1.5px] border-gray-300 dark:border-white/20 bg-white dark:bg-white/5 px-4 text-[15px] text-ft-ink dark:text-white placeholder:text-gray-400 transition-colors hover:border-gray-400 dark:hover:border-white/40 focus:outline-none focus:border-ft-purple focus:ring-4 focus:ring-ft-purple/15';

/** Dropdown in the field style, with a chevron. */
export const SelectField = ({
  id,
  value,
  onChange,
  options,
  className,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  className?: string;
}) => (
  <div className={cn('relative', className)}>
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={cn(fieldClass, 'appearance-none pr-10 cursor-pointer')}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
    <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
  </div>
);

/** Colour swatch + hex in the field style, with a small label above. */
export const ColourField = ({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) => (
  <label htmlFor={id} className="flex-1 min-w-0 cursor-pointer">
    {label && <span className="block mb-2 text-sm text-gray-600 dark:text-gray-400">{label}</span>}
    <span className="flex items-center gap-2.5 h-12 rounded-xl border-[1.5px] border-gray-300 dark:border-white/20 bg-white dark:bg-white/5 pl-1.5 pr-3 transition-colors hover:border-gray-400 focus-within:border-ft-purple focus-within:ring-4 focus-within:ring-ft-purple/15">
      <input
        id={id}
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-9 h-9 shrink-0 cursor-pointer rounded-lg border-0 bg-transparent p-0 focus:outline-none"
      />
      <span className="truncate text-sm font-mono uppercase text-gray-700 dark:text-gray-300">{value}</span>
    </span>
  </label>
);
