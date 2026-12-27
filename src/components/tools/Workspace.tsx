'use client';

import React from 'react';
import { cn } from '@/lib/utils';

/*
 * Shared step-by-step layout for tool workspaces, in the studio style.
 *
 *   ┌ 1 Add ───────────┐ ┌ 3 Result (sticky) ┐
 *   └──────────────────┘ │                   │
 *   ┌ 2 Adjust ────────┐ │                   │
 *   └──────────────────┘ └───────────────────┘
 *
 * Desktop: steps on the left, the result on the right staying in view while you scroll.
 * Phone: first step, then the result, then the remaining steps, so people see the
 * outcome right after giving their input. The result panel has an icon, not a number,
 * so the numbering reads in order on both layouts.
 */

export const Workspace = ({
  steps,
  result,
  even = false,
}: {
  steps: React.ReactNode[];
  result: React.ReactNode;
  /** Give the result as much width as the steps (when the result is the main thing to see). */
  even?: boolean;
}) => {
  // One step + result: both panels share one height. With more steps the left side is long,
  // so the result keeps its own height and stays in view while you scroll instead.
  const single = steps.length === 1;
  return (
    <div
      className={cn(
        'grid grid-cols-1 gap-3 md:gap-4',
        even ? 'lg:grid-cols-2' : 'lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]',
        single ? 'lg:items-stretch' : 'items-start',
      )}
      style={{ '--rows': steps.length } as React.CSSProperties}
    >
      <div className="lg:col-start-1 lg:row-start-1 min-w-0 flex flex-col">{steps[0]}</div>
      <div
        className={cn(
          'lg:col-start-2 lg:[grid-row:1/span_var(--rows)] min-w-0 flex flex-col',
          !single && 'lg:sticky lg:top-24 lg:self-start',
        )}
      >
        {result}
      </div>
      {steps.slice(1).map((step, i) => (
        <div key={i} className="lg:col-start-1 min-w-0">
          {step}
        </div>
      ))}
    </div>
  );
};

/** One step (numbered) or the result (with an icon): a white panel with a short heading. */
export const StepPanel = ({
  step,
  icon: Icon,
  title,
  action,
  children,
  className,
}: {
  /** Step number; leave out for the result panel and pass an icon instead. */
  step?: number;
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  /** Optional small control on the right of the heading (e.g. Reset). */
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) => (
  <section className={cn('flex-1 flex flex-col rounded-[18px] bg-white dark:bg-[#0b0b0b] p-4 md:p-7', className)}>
    <div className="mb-5 md:mb-6 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-3 text-xl md:text-2xl font-medium tracking-[-0.03em] text-gray-900 dark:text-white">
        <span
          className={cn(
            'w-7 h-7 shrink-0 rounded-full grid place-items-center text-sm font-medium tabular-nums',
            step === undefined ? 'bg-ft-purple text-white' : 'bg-ft-ink dark:bg-white text-white dark:text-ft-ink',
          )}
        >
          {step ?? (Icon ? <Icon className="w-3.5 h-3.5" /> : null)}
        </span>
        {title}
      </h2>
      {action}
    </div>
    {/* grows to fill the panel when panels share a height */}
    <div className="flex-1 flex flex-col">{children}</div>
  </section>
);

/** A soft grey group inside a step, for one kind of setting. */
export const SubPanel = ({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) => (
  <div className={cn('rounded-[14px] bg-ft-mist dark:bg-white/5 p-4 md:p-5', className)}>
    <h3 className="mb-3 text-sm font-medium text-gray-900 dark:text-white">{title}</h3>
    {children}
  </div>
);

/** Label + control. */
export const Field = ({
  label,
  htmlFor,
  value,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  /** Current value shown on the right of the label (for sliders). */
  value?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) => (
  <div className={cn('space-y-1.5', className)}>
    <div className="flex items-center justify-between gap-2">
      <label htmlFor={htmlFor} className="text-sm text-gray-600 dark:text-gray-400">
        {label}
      </label>
      {value !== undefined && <span className="text-xs tabular-nums text-gray-400">{value}</span>}
    </div>
    {children}
  </div>
);

/** Selectable option: black when chosen, white with a thin line otherwise. */
export const Choice = ({
  selected,
  onClick,
  children,
  className,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={selected}
    className={cn(
      'rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
      selected
        ? 'bg-ft-ink text-white dark:bg-white dark:text-ft-ink'
        : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:ring-gray-900 dark:bg-white/5 dark:text-gray-300 dark:ring-white/10 dark:hover:ring-white',
      className,
    )}
  >
    {children}
  </button>
);

/** Styling shared by native <select> and range inputs inside workspaces. */
export const selectClass =
  'w-full h-10 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 px-3 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-ft-purple focus:ring-2 focus:ring-ft-purple/20';
export const rangeClass = 'w-full h-1.5 rounded-full bg-gray-200 dark:bg-white/10 appearance-none cursor-pointer accent-ft-purple';

/** Colour swatch + hex value, as one control. */
export const ColorField = ({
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
  <Field label={label} htmlFor={id}>
    <div className="flex items-center gap-3 h-10 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 pl-1.5 pr-3">
      <input
        id={id}
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-7 h-7 shrink-0 cursor-pointer rounded-lg border-0 bg-transparent p-0"
      />
      <span className="text-sm font-mono text-gray-700 dark:text-gray-300">{value.toUpperCase()}</span>
    </div>
  </Field>
);
