'use client';

/* Transitions tab: pick a transition for the selected frames (or all), its length and motion. */
import React, { useEffect, useRef } from 'react';
import { Ban } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { Choice, Toggle } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { cn } from '@/lib/utils';
import { DEFAULT_TRANSITION, TRANSITIONS, type Transition, type TransitionId } from '../core/transitions';
import { drawTransition } from '../media/transitions';

const TW = 96;
const TH = 60;
let samples: [OffscreenCanvas, OffscreenCanvas] | null = null;
const sampleFrames = () => {
  if (samples) return samples;
  const a = new OffscreenCanvas(TW, TH);
  const x = a.getContext('2d')!;
  x.fillStyle = '#e9e3ff';
  x.fillRect(0, 0, TW, TH);
  x.fillStyle = '#5b2be0';
  x.beginPath();
  x.arc(TW * 0.35, TH * 0.5, 15, 0, Math.PI * 2);
  x.fill();
  const b = new OffscreenCanvas(TW, TH);
  const y = b.getContext('2d')!;
  y.fillStyle = '#dff5a6';
  y.fillRect(0, 0, TW, TH);
  y.fillStyle = '#16151f';
  y.fillRect(TW * 0.55, TH * 0.28, 26, 26);
  samples = [a, b];
  return samples;
};

const Tile = ({ id, name, on, onClick }: { id: TransitionId; name: string; on: boolean; onClick: () => void }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const raf = useRef(0);
  const draw = (t: number) => {
    const c = ref.current;
    if (!c) return;
    const [a, b] = sampleFrames();
    drawTransition(c.getContext('2d')!, id, a, b, t, TW, TH);
  };
  useEffect(() => {
    draw(0.45);
    return () => cancelAnimationFrame(raf.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const play = () => {
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = ((now - t0) % 1600) / 1600;
      draw(p < 0.15 ? 0 : p > 0.85 ? 1 : (p - 0.15) / 0.7);
      raf.current = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(tick);
  };
  const stop = () => {
    cancelAnimationFrame(raf.current);
    draw(0.45);
  };
  return (
    <button type="button" onClick={onClick} onMouseEnter={play} onMouseLeave={stop} onFocus={play} onBlur={stop} aria-pressed={on} className={cn('rounded-xl border-[1.5px] p-1 text-left transition-colors', on ? 'border-ft-purple bg-ft-lilac/60 dark:bg-ft-purple/20' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white')}>
      <canvas ref={ref} width={TW} height={TH} className="block w-full rounded-lg" aria-hidden="true" />
      <span className="block px-0.5 pt-1 text-[12px] font-medium leading-tight text-ft-ink dark:text-white truncate">{name}</span>
    </button>
  );
};

export const TransitionPanel = ({
  count,
  selectedCount,
  scope,
  onScope,
  current,
  onApply,
  loopBack,
  onLoopBack,
  loopsOnce,
}: {
  count: number;
  selectedCount: number;
  scope: 'selected' | 'all';
  onScope: (s: 'selected' | 'all') => void;
  /** The transition shared by the target frames (null = none, undefined = mixed). */
  current: Transition | null | undefined;
  /** Sets (or with null removes) the transition on the target frames. */
  onApply: (t: Transition | null) => void;
  loopBack: boolean;
  onLoopBack: (v: boolean) => void;
  loopsOnce: boolean;
}) => {
  const base = current ?? DEFAULT_TRANSITION;
  return (
    <>
      <PanelSection hint="A transition makes real in-between frames from one frame to the next. It adds its length to the animation.">
        <Choice
          label="Use on"
          value={scope}
          onChange={onScope}
          options={[
            { value: 'selected', label: selectedCount ? `${selectedCount} selected` : 'Selected', title: 'The selected frames lead into the next frame with this transition' },
            { value: 'all', label: `All ${count} frames` },
          ]}
        />
        {scope === 'selected' && !selectedCount && <p className="text-[13px] text-gray-500 dark:text-gray-400">Select frames in the timeline first.</p>}
        {scope === 'all' && !loopsOnce && <Toggle label="Also from the last frame to the first" checked={loopBack} onChange={onLoopBack} hint="Smooths the jump when the GIF starts again." />}
      </PanelSection>
      <PanelSection title="Transition">
        <div className="grid grid-cols-3 gap-2">
          <button type="button" onClick={() => onApply(null)} aria-pressed={current === null} className={cn('rounded-xl border-[1.5px] p-1 text-left transition-colors', current === null ? 'border-ft-purple bg-ft-lilac/60 dark:bg-ft-purple/20' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white')}>
            <span className="grid place-items-center w-full rounded-lg bg-ft-mist dark:bg-white/5 text-gray-400" style={{ aspectRatio: `${TW} / ${TH}` }}>
              <Ban className="w-5 h-5" />
            </span>
            <span className="block px-0.5 pt-1 text-[12px] font-medium text-ft-ink dark:text-white">None</span>
          </button>
          {TRANSITIONS.map((t) => (
            <Tile key={t.id} id={t.id} name={t.name} on={current?.kind === t.id} onClick={() => onApply({ ...base, kind: t.id })} />
          ))}
        </div>
      </PanelSection>
      {current && (
        <PanelSection title="Timing">
          <div className="-mt-2">
            <RangeField id="tr-ms" label="Length" value={current.ms} min={100} max={2000} step={50} unit="ms" onChange={(v) => onApply({ ...current, ms: v })} />
            <Choice
              label="Motion"
              value={current.ease}
              onChange={(v) => onApply({ ...current, ease: v })}
              options={[
                { value: 'smooth', label: 'Smooth', title: 'Starts and ends gently' },
                { value: 'linear', label: 'Even' },
              ]}
            />
          </div>
        </PanelSection>
      )}
    </>
  );
};
