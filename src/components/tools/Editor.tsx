'use client';

import type { LucideIcon } from 'lucide-react';
import { PixelatedIcon } from '@/components/home/StudioSections';
import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { rowTitle } from './Studio';

/*
 * Canva-style editor shell for design tools.
 *
 *   Desktop                                   Phone
 *   ┌──┬────────────┬───────────────────────┐ ┌──────────────────┐
 *   │Aa│ Text     × │ ┌───────────────────┐ │ │ ┌──────────────┐ │
 *   │◧ │ controls   │ │      canvas       │ │ │ │    canvas    │ │
 *   │🎨│ for this   │ │   (fits the area) │ │ │ └──────────────┘ │
 *   │⟋ │ tab only   │ └───────────────────┘ │ │ note             │
 *   │  │            │                       │ │ toolbar  [Save]  │
 *   │  │            │ note  toolbar [Save]  │ │ Aa ◧ 🎨 ⟋  tabs │
 *   └──┴────────────┴───────────────────────┘ └──────────────────┘
 *
 * One panel is open at a time. Clicking the open tab again closes it so the canvas gets more room.
 */

/** A tab's icon in the site's pixel style: a dark tile with a pixel icon, tilted and lit when open (like the home page). */
const TabMark = ({ icon, on }: { icon: LucideIcon; on: boolean }) => (
  <span
    className={cn(
      'w-9 h-9 rounded-[10px] bg-[#232323] grid place-items-center transition-transform duration-300',
      on ? '-rotate-6 scale-105 text-ft-lime' : 'text-white/80 group-hover:-rotate-3',
    )}
    aria-hidden="true"
  >
    <PixelatedIcon icon={icon} className="w-5 h-5" />
  </span>
);

export interface EditorTab {
  id: string;
  label: string;
  icon: LucideIcon;
  content: React.ReactNode;
}

/** Keeps a box of the given shape as large as possible inside its parent. */
const useFit = (aspect: number) => {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      // desktop: the stage has a fixed height, so fit inside it; phone: fit the width, at most 60% of the screen tall
      const desktop = window.innerWidth >= 1024;
      const maxH = desktop ? r.height : window.innerHeight * 0.6;
      if (!maxH) return;
      const w = Math.min(r.width, maxH * aspect);
      setSize({ w: Math.floor(w), h: Math.floor(w / aspect) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [aspect]);
  return { ref, size };
};

/** True on large screens, where the panel sits beside the canvas. */
const useDesktop = () => {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return desktop;
};

/** How panel hints show: as text under the title, or behind a small info icon. */
const HintMode = React.createContext<'text' | 'info'>('text');
export const useHintMode = () => React.useContext(HintMode);

/** A small ⓘ that shows its text on hover, focus or tap. */
export const InfoTip = ({ text, label = 'More info' }: { text: React.ReactNode; label?: string }) => {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const show = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    // keep the bubble on screen: start near the icon, slide left when it would overflow
    setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left - 12, window.innerWidth - 248)) });
  };
  const hide = () => setPos(null);
  useEffect(() => {
    if (!pos) return;
    window.addEventListener('scroll', hide, true);
    return () => window.removeEventListener('scroll', hide, true);
  }, [pos]);
  return (
    <span className="inline-flex align-middle" onMouseEnter={show} onMouseLeave={hide}>
      <button
        ref={btn}
        type="button"
        aria-label={label}
        aria-expanded={!!pos}
        onClick={() => (pos ? hide() : show())}
        onFocus={show}
        onBlur={hide}
        className="w-5 h-5 grid place-items-center rounded-full text-gray-400 hover:text-ft-ink focus-visible:text-ft-ink dark:hover:text-white"
      >
        <Info className="w-3.5 h-3.5" strokeWidth={2} />
      </button>
      {pos && (
        <span role="tooltip" style={{ position: 'fixed', top: pos.top, left: pos.left }} className="z-50 w-60 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-[#1a1a1a] px-3 py-2 text-[13px] font-normal leading-snug text-gray-600 dark:text-gray-300">
          {text}
        </span>
      )}
    </span>
  );
};

export const Editor = ({
  tabs,
  toolbar,
  actions,
  aspect,
  canvas,
  canvasClassName,
  footer,
  defaultTab,
  fill,
  hints = 'text',
  side,
  sideLabel = 'Settings',
  tab,
  onTab,
  rail = 'side',
}: {
  tabs: EditorTab[];
  /** Desktop: 'side' (default) is an icon column on the left; 'top' is a tab bar across the top, with the open panel still on the left. */
  rail?: 'side' | 'top';
  /** 'info' puts every panel hint behind a small ⓘ instead of showing the text. */
  hints?: 'text' | 'info';
  /** Optional right-hand panel (desktop) shown under the canvas on phones, e.g. settings of the selected item. */
  side?: React.ReactNode;
  sideLabel?: string;
  /** The canvas fills the whole stage (for tools with their own zoom and pan); `aspect` is then ignored. */
  fill?: boolean;
  /** Tools in the bottom bar, on the right before the actions (picture size, replay…). Menus in it should open upwards. */
  toolbar?: React.ReactNode;
  /** Far right of the bottom bar (download buttons). */
  actions?: React.ReactNode;
  /** Width / height of the picture. */
  aspect: number;
  /** Fills the fitted picture box; position it absolutely (inset-0). */
  canvas: React.ReactNode;
  canvasClassName?: string;
  footer?: React.ReactNode;
  defaultTab?: string;
  /** Optional: control which panel is open (null = closed). */
  tab?: string | null;
  onTab?: (id: string | null) => void;
}) => {
  const [own, setOwn] = useState<string | null>(defaultTab ?? tabs[0]?.id ?? null);
  const open = tab !== undefined ? tab : own;
  const setOpen = (id: string | null) => {
    if (tab === undefined) setOwn(id);
    onTab?.(id);
  };
  const active = tabs.find((t) => t.id === open);
  const { ref, size } = useFit(aspect);
  const desktop = useDesktop();

  return (
    <HintMode.Provider value={hints}>
    <div data-editor className={cn('rounded-[24px] bg-white dark:bg-[#0b0b0b] border border-gray-200 dark:border-white/10 overflow-hidden lg:h-[clamp(620px,calc(100vh-150px),920px)] flex flex-col', rail === 'side' && 'lg:flex-row')}>
      {/* tab bar across the top (desktop) */}
      {rail === 'top' && (
        <nav aria-label="Editor panels" className="hidden lg:flex items-center gap-1 shrink-0 border-b border-gray-100 dark:border-white/10 px-3 py-2 overflow-x-auto">
          {tabs.map((t) => {
            const on = open === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setOpen(on ? null : t.id)}
                aria-pressed={on}
                className={cn(
                  'group shrink-0 rounded-[12px] pl-2 pr-3.5 py-1.5 flex items-center gap-2 text-[13px] font-medium transition-colors',
                  on ? 'bg-ft-lilac text-ft-ink dark:bg-ft-purple/20 dark:text-white' : 'text-gray-600 dark:text-gray-400 hover:bg-ft-mist dark:hover:bg-white/5 hover:text-ft-ink dark:hover:text-white',
                )}
              >
                <TabMark icon={t.icon} on={on} />
                {t.label}
              </button>
            );
          })}
        </nav>
      )}
      <div className={rail === 'top' ? 'flex-1 min-h-0 flex flex-col lg:flex-row' : 'contents'}>
      {/* icon bar (desktop) */}
      <nav aria-label="Editor panels" className={cn('hidden flex-col items-center gap-1 w-[84px] shrink-0 border-r border-gray-100 dark:border-white/10 py-3 overflow-y-auto', rail === 'side' && 'lg:flex')}>
        {tabs.map((t) => {
          const on = open === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setOpen(on ? null : t.id)}
              aria-pressed={on}
              className={cn(
                'group w-[68px] rounded-[14px] py-2.5 flex flex-col items-center gap-1.5 text-[11px] font-medium transition-colors',
                on ? 'bg-ft-lilac text-ft-ink dark:bg-ft-purple/20 dark:text-white' : 'text-gray-600 dark:text-gray-400 hover:bg-ft-mist dark:hover:bg-white/5 hover:text-ft-ink dark:hover:text-white',
              )}
            >
              <TabMark icon={t.icon} on={on} />
              {t.label}
            </button>
          );
        })}
      </nav>

      {/* panel (desktop) */}
      {active && desktop && (
        <aside className="hidden lg:flex flex-col w-[340px] shrink-0 border-r border-gray-100 dark:border-white/10 min-h-0">
          <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-3">
            <h2 className="text-xl font-semibold tracking-[-0.03em] text-ft-ink dark:text-white">{active.label}</h2>
            <button
              type="button"
              onClick={() => setOpen(null)}
              aria-label="Close panel"
              className="w-8 h-8 rounded-full grid place-items-center text-gray-400 hover:text-ft-ink hover:bg-ft-mist dark:hover:text-white dark:hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-6">{active.content}</div>
        </aside>
      )}

      {/* stage */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        {fill ? (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className={cn('relative h-[62vh] min-h-[320px] lg:h-auto lg:min-h-0 lg:flex-1 overflow-hidden', canvasClassName)}>{canvas}</div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 bg-ft-mist/70 dark:bg-white/[0.03] p-4 sm:p-6 lg:p-10 flex flex-col">
            <div ref={ref} className="flex-1 min-h-[220px] lg:min-h-0 grid place-items-center">
              <div
                className={cn('relative overflow-hidden rounded-[6px] ring-1 ring-black/5', canvasClassName)}
                style={size.w ? { width: size.w, height: size.h } : { width: '100%', aspectRatio: String(aspect) }}
              >
                {canvas}
              </div>
            </div>
          </div>
        )}
        {/* bottom bar: the note or status on the left; the toolbar, then the actions, on the right */}
        {(footer || toolbar || actions) && (
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 sm:px-4 py-2.5 border-t border-gray-100 dark:border-white/10">
            {/* a 15rem basis makes the tools wrap onto their own line on narrow screens instead of squeezing the note */}
            <div className="flex-1 basis-60 min-w-0 text-[13px] text-gray-500 dark:text-gray-400">{footer}</div>
            {(toolbar || actions) && (
              <div className="flex flex-wrap items-center justify-end gap-2 min-w-0">
                {toolbar}
                {actions && <div className="flex items-center gap-2">{actions}</div>}
              </div>
            )}
          </div>
        )}
      </div>

      {/* right panel (desktop) */}
      {side && desktop && (
        <aside aria-label={sideLabel} className="hidden lg:flex flex-col w-[300px] shrink-0 border-l border-gray-100 dark:border-white/10 min-h-0">
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">{side}</div>
        </aside>
      )}

      {/* tabs + panel (phone and tablet) */}
      <div className="lg:hidden border-t border-gray-100 dark:border-white/10">
        {side && !desktop && (
          <section aria-label={sideLabel} className="px-4 sm:px-6 py-3 border-b border-gray-100 dark:border-white/10">
            {side}
          </section>
        )}
        <nav aria-label="Editor panels" className="flex gap-1 overflow-x-auto px-2 py-2">
          {tabs.map((t) => {
            const on = open === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setOpen(t.id)}
                aria-pressed={on}
                className={cn(
                  'group min-w-[54px] flex-1 rounded-[14px] py-2 flex flex-col items-center gap-1 text-[11px] font-medium transition-colors',
                  on ? 'bg-ft-lilac text-ft-ink dark:bg-ft-purple/20 dark:text-white' : 'text-gray-600 dark:text-gray-400',
                )}
              >
                <TabMark icon={t.icon} on={on} />
                {t.label}
              </button>
            );
          })}
        </nav>
        {active && !desktop && <div className="px-4 sm:px-6 pb-6 pt-2">{active.content}</div>}
      </div>
      </div>
    </div>
    </HintMode.Provider>
  );
};

/** A titled group inside a panel; groups are split by thin lines. */
export const PanelSection = ({
  title,
  hint,
  action,
  children,
}: {
  title?: string;
  hint?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) => {
  const mode = React.useContext(HintMode);
  const tip = mode === 'info' && !!title && !!hint;
  return (
    <section className="py-5 first:pt-1 border-b border-gray-100 dark:border-white/10 last:border-b-0">
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            {title && (
              <h3 className={cn(rowTitle, 'flex items-center gap-1')}>
                {title}
                {tip && <InfoTip text={hint} label={`About ${title}`} />}
              </h3>
            )}
            {hint && !tip && <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">{hint}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
};

/** Small segmented control for the top bar. */
export const ToolbarSegment = <T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; title?: string }[];
  label: string;
}) => (
  <div role="group" aria-label={label} className="inline-flex rounded-xl bg-ft-mist dark:bg-white/5 p-1">
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        onClick={() => onChange(o.value)}
        aria-pressed={value === o.value}
        title={o.title}
        className={cn(
          'h-8 rounded-lg px-2 sm:px-3 text-sm font-medium transition-colors',
          value === o.value ? 'bg-white dark:bg-white/15 text-ft-ink dark:text-white ring-1 ring-gray-200 dark:ring-white/10' : 'text-gray-600 dark:text-gray-400 hover:text-ft-ink dark:hover:text-white',
        )}
      >
        {o.label}
      </button>
    ))}
  </div>
);

/** Buttons for the top bar. */
export const toolbarPrimary =
  'h-10 whitespace-nowrap rounded-xl bg-ft-purple px-4 text-sm font-semibold text-white inline-flex items-center justify-center gap-2 [&>svg]:shrink-0 hover:bg-brand-700 disabled:opacity-50 transition-colors';
export const toolbarSecondary =
  'h-10 whitespace-nowrap rounded-xl border-[1.5px] border-gray-200 dark:border-white/15 px-3.5 text-sm font-semibold text-ft-ink dark:text-white inline-flex items-center justify-center gap-2 [&>svg]:shrink-0 hover:border-gray-900 dark:hover:border-white disabled:opacity-50 transition-colors';

/** Empty-stage picker for tools that start from a file: click, drop, or paste. Fills the canvas box. */
export const StageDropZone = ({
  onFile,
  accept = 'image/*',
  title = 'Drop an image here',
  hint = 'or click to choose one. PNG, JPG or WEBP. You can also paste with Ctrl+V.',
  button = true,
}: {
  onFile: (file: File) => void;
  accept?: string;
  title?: string;
  hint?: string;
  /** Show the "Choose image" button (hide it when the panel already has Upload). */
  button?: boolean;
}) => {
  const [over, setOver] = useState(false);
  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) onFile(f);
      }}
      className={cn(
        'absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center cursor-pointer rounded-[6px] border-2 border-dashed transition-colors',
        over ? 'border-ft-purple bg-ft-lilac' : 'border-gray-300 bg-white hover:border-ft-purple hover:bg-ft-lilac/50 dark:border-white/20 dark:bg-white/5',
      )}
    >
      <span className="w-14 h-14 rounded-[16px] bg-ft-lilac text-ft-purple grid place-items-center">
        <ImagePlus className="w-7 h-7" strokeWidth={1.6} />
      </span>
      <span className="text-lg font-semibold tracking-[-0.02em] text-ft-ink dark:text-white">{title}</span>
      <span className="max-w-xs text-sm text-gray-500 dark:text-gray-400">{hint}</span>
      {button && <span className={cn(toolbarPrimary, 'mt-1 pointer-events-none')}>Choose image</span>}
      <input
        type="file"
        accept={accept}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
    </label>
  );
};
