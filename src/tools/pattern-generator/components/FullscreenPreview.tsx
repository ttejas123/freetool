'use client';

import { useEffect, useMemo, useRef } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { ToolbarSegment } from '@/components/tools/Editor';
import { cn } from '@/lib/utils';
import { fullSvg, toDataUri } from '../engine/render';
import type { PatternConfig, PatternDef } from '../engine/types';

export type PreviewMode = 'full' | 'desktop' | 'mobile';

/** Sample page content so the pattern is judged as a real background. */
const SampleContent = ({ compact }: { compact?: boolean }) => (
  <div className={cn('rounded-2xl bg-white/95 dark:bg-[#0b0b0b]/95 shadow-xl text-left', compact ? 'p-5 w-[85%]' : 'p-8 w-[min(460px,80%)]')}>
    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-ft-purple">New collection</p>
    <p className={cn('mt-2 font-semibold tracking-[-0.03em] text-ft-ink dark:text-white', compact ? 'text-xl' : 'text-3xl')}>Make something people remember</p>
    <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">This is how the pattern reads behind real content.</p>
    <span className="mt-4 inline-flex h-9 items-center rounded-xl bg-ft-purple px-4 text-sm font-semibold text-white">Get started</span>
  </div>
);

export function FullscreenPreview({
  def,
  config,
  mode,
  onMode,
  onClose,
  onStep,
}: {
  def: PatternDef;
  config: PatternConfig;
  mode: PreviewMode;
  onMode: (m: PreviewMode) => void;
  onClose: () => void;
  onStep: (dir: 1 | -1) => void;
}) {
  const background = useMemo(() => `url("${toDataUri(fullSvg(def, config, null, 'fs'))}")`, [def, config]);
  const closeRef = useRef<HTMLButtonElement>(null);
  // latest callbacks, so the key handler is installed once (focus is not moved on every re-render)
  const handlers = useRef({ onClose, onStep });
  useEffect(() => {
    handlers.current = { onClose, onStep };
  }, [onClose, onStep]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handlers.current.onClose();
      if (e.key === 'ArrowRight') handlers.current.onStep(1);
      if (e.key === 'ArrowLeft') handlers.current.onStep(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);

  const frameBg = mode === 'full' ? { backgroundImage: background } : undefined;

  return (
    <div role="dialog" aria-modal="true" aria-label={`${def.name} preview`} className="fixed inset-0 z-[200] flex flex-col bg-[#111]/95" style={frameBg}>
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 sm:p-4">
        <div className="flex items-center gap-2 rounded-2xl bg-white/95 dark:bg-[#0b0b0b]/95 p-1.5 shadow-lg">
          <button type="button" onClick={() => onStep(-1)} aria-label="Previous pattern" className="w-9 h-9 rounded-xl grid place-items-center text-ft-ink dark:text-white hover:bg-ft-mist dark:hover:bg-white/10">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-1 text-sm font-semibold text-ft-ink dark:text-white">{def.name}</span>
          <button type="button" onClick={() => onStep(1)} aria-label="Next pattern" className="w-9 h-9 rounded-xl grid place-items-center text-ft-ink dark:text-white hover:bg-ft-mist dark:hover:bg-white/10">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-center gap-2 rounded-2xl bg-white/95 dark:bg-[#0b0b0b]/95 p-1.5 shadow-lg">
          <ToolbarSegment
            label="Preview frame"
            value={mode}
            onChange={onMode}
            options={[
              { value: 'full', label: 'Full screen' },
              { value: 'desktop', label: 'Desktop' },
              { value: 'mobile', label: 'Mobile' },
            ]}
          />
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close preview (Esc)" className="w-9 h-9 rounded-xl grid place-items-center text-ft-ink dark:text-white hover:bg-ft-mist dark:hover:bg-white/10">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 grid place-items-center p-4 sm:p-8">
        {mode === 'desktop' && (
          <div className="w-full max-w-5xl aspect-[16/10] max-h-full rounded-xl overflow-hidden shadow-2xl ring-1 ring-white/10 flex flex-col bg-white">
            <div className="h-9 shrink-0 flex items-center gap-2 px-3 bg-gray-100 border-b border-gray-200">
              <span className="w-3 h-3 rounded-full bg-[#ff5f57]" />
              <span className="w-3 h-3 rounded-full bg-[#febc2e]" />
              <span className="w-3 h-3 rounded-full bg-[#28c840]" />
              <span className="ml-3 h-5 flex-1 max-w-sm rounded-md bg-white text-[11px] leading-5 px-2 text-gray-400">yoursite.com</span>
            </div>
            <div className="flex-1 grid place-items-center" style={{ backgroundImage: background }}>
              <SampleContent />
            </div>
          </div>
        )}
        {mode === 'mobile' && (
          <div className="h-full max-h-[760px] aspect-[9/19] rounded-[42px] bg-[#0b0b0b] p-3 shadow-2xl ring-1 ring-white/10">
            <div className="relative h-full w-full overflow-hidden rounded-[32px] grid place-items-center" style={{ backgroundImage: background }}>
              <span className="absolute top-2 left-1/2 -translate-x-1/2 h-5 w-24 rounded-full bg-[#0b0b0b]" />
              <SampleContent compact />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
