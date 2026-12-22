'use client';

/*
 * The colour picker on the stage. Two pickers:
 *   OKLCH: lightness (up) × colourfulness (right) at one hue, with the edges of the sRGB and
 *          Display P3 gamuts drawn; the P3-only area is striped. Drawn in P3 on P3 screens.
 *   HSV:   the classic saturation × brightness square.
 * Plus a hue bar and an opacity bar. Arrow keys move the marker (Shift = bigger steps).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { cssColor } from '../engine/format';
import { inGamut, maxChroma, toGamut } from '../engine/gamut';
import { color, convert, type Color } from '../engine/spaces';

export type PickerMode = 'oklch' | 'hsv';
const CMAX = 0.37;
const RES = 200;

const wideScreen = () => typeof window !== 'undefined' && window.matchMedia?.('(color-gamut: p3)').matches;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/** A pointer-draggable area that reports positions 0–1. */
const useDrag = (onPos: (x: number, y: number) => void) => {
  const active = useRef(false);
  const at = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    onPos(clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height));
  };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      active.current = true;
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      at(e);
    },
    onPointerMove: (e: React.PointerEvent) => active.current && at(e),
    onPointerUp: () => {
      active.current = false;
    },
  };
};

export const Picker = ({ value, onChange, mode, onMode }: { value: Color; onChange: (c: Color) => void; mode: PickerMode; onMode: (m: PickerMode) => void }) => {
  const plane = useRef<HTMLCanvasElement>(null);
  const hueBar = useRef<HTMLCanvasElement>(null);
  const [p3] = useState(wideScreen);
  const [L, C, Hraw] = convert(value, 'oklch').coords;
  const [hsvH, hsvS, hsvV] = convert(toGamut(value, 'srgb'), 'hsv').coords;
  // a grey has no hue: keep showing the hue last used
  const [memo, setMemo] = useState({ oklch: Number.isNaN(Hraw) ? 260 : Hraw, hsv: Number.isNaN(hsvH) ? 0 : hsvH });
  const H = !Number.isNaN(Hraw) && C > 0.002 ? Hraw : memo.oklch;
  const HH = !Number.isNaN(hsvH) && hsvS > 0.5 ? hsvH : memo.hsv;
  const alpha = value.alpha;

  // gamut edges per row (OKLCH mode)
  const edges = useMemo(() => {
    if (mode !== 'oklch') return null;
    const rows = 60;
    return Array.from({ length: rows + 1 }, (_, i) => {
      const l = 1 - i / rows;
      return { l, s: maxChroma(l, H, 'srgb'), p: maxChroma(l, H, 'display-p3') };
    });
  }, [mode, H]);

  // paint the plane
  useEffect(() => {
    const c = plane.current;
    if (!c) return;
    const ctx = (p3 ? c.getContext('2d', { colorSpace: 'display-p3' }) : null) ?? c.getContext('2d')!;
    const img = p3 ? ctx.createImageData(RES, RES, { colorSpace: 'display-p3' }) : ctx.createImageData(RES, RES);
    const d = img.data;
    const target = p3 ? 'display-p3' : 'srgb';
    for (let y = 0; y < RES; y++) {
      for (let x = 0; x < RES; x++) {
        const i = (y * RES + x) * 4;
        let rgb: number[];
        let stripe = false;
        let outside = false;
        if (mode === 'oklch') {
          const col = color('oklch', [1 - y / (RES - 1), (x / (RES - 1)) * CMAX, H]);
          const inS = inGamut(col, 'srgb');
          const inP = inS || inGamut(col, 'display-p3');
          outside = !inP;
          stripe = !inS && inP && ((x + y) >> 2) % 3 === 0;
          rgb = outside ? [0, 0, 0] : convert(p3 ? col : toGamut(col, 'srgb'), target).coords;
        } else {
          const col = color('hsv', [HH, (x / (RES - 1)) * 100, (1 - y / (RES - 1)) * 100]);
          rgb = convert(col, target).coords;
        }
        if (outside) {
          d[i] = d[i + 1] = d[i + 2] = 236;
        } else {
          d[i] = clamp(rgb[0]) * 255;
          d[i + 1] = clamp(rgb[1]) * 255;
          d[i + 2] = clamp(rgb[2]) * 255;
          if (stripe) {
            d[i] = d[i] * 0.75 + 64;
            d[i + 1] = d[i + 1] * 0.75 + 64;
            d[i + 2] = d[i + 2] * 0.75 + 64;
          }
        }
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [mode, H, HH, p3]);

  // paint the hue bar
  useEffect(() => {
    const c = hueBar.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const w = c.width;
    for (let x = 0; x < w; x++) {
      const h = (x / (w - 1)) * 360;
      const col = mode === 'oklch' ? color('oklch', [clamp(L, 0.45, 0.85), Math.max(0.1, Math.min(C, 0.2)), h]) : color('hsv', [h, 100, 100]);
      ctx.fillStyle = cssColor(toGamut(col, 'srgb'));
      ctx.fillRect(x, 0, 1, c.height);
    }
  }, [mode, L, C]);

  const set = (c: Color, hue?: number) => {
    if (hue !== undefined) setMemo(mode === 'oklch' ? { ...memo, oklch: hue } : { ...memo, hsv: hue });
    onChange({ ...c, alpha });
  };
  const planeDrag = useDrag((x, y) => {
    if (mode === 'oklch') {
      const l = 1 - y;
      const cap = maxChroma(l, H, 'display-p3');
      set(color('oklch', [l, Math.min(x * CMAX, cap), H]), H);
    } else set(convert(color('hsv', [HH, x * 100, (1 - y) * 100]), 'oklch'), HH);
  });
  const hueDrag = useDrag((x) => {
    const h = x * 360;
    if (mode === 'oklch') {
      const cap = maxChroma(L, h, 'display-p3');
      set(color('oklch', [L, Math.min(C, cap), h]), h);
    } else set(convert(color('hsv', [h, hsvS, hsvV]), 'oklch'), h);
  });
  const alphaDrag = useDrag((x) => onChange({ ...value, alpha: Math.round(x * 1000) / 1000 }));

  const mx = mode === 'oklch' ? C / CMAX : hsvS / 100;
  const my = mode === 'oklch' ? 1 - L : 1 - hsvV / 100;
  const hx = (mode === 'oklch' ? H : HH) / 360;
  const keys = (e: React.KeyboardEvent) => {
    const k = e.shiftKey ? 0.05 : 0.01;
    const dx = e.key === 'ArrowRight' ? k : e.key === 'ArrowLeft' ? -k : 0;
    const dy = e.key === 'ArrowDown' ? k : e.key === 'ArrowUp' ? -k : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    if (mode === 'oklch') set(color('oklch', [clamp(L - dy), clamp(C + dx * CMAX, 0, maxChroma(clamp(L - dy), H, 'display-p3')), H]), H);
    else set(convert(color('hsv', [HH, clamp(hsvS / 100 + dx) * 100, clamp(hsvV / 100 - dy) * 100]), 'oklch'), HH);
  };
  const pts = (key: 's' | 'p') => edges?.map((e) => `${(Math.min(e[key], CMAX) / CMAX) * 100},${(1 - e.l) * 100}`).join(' ');

  return (
    <div className="absolute inset-0 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[min(100%,calc(100vh-380px),520px)] min-w-[220px]">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div role="group" aria-label="Picker" className="inline-flex rounded-lg bg-ft-mist dark:bg-white/5 p-0.5">
            {(
              [
                ['oklch', 'OKLCH'],
                ['hsv', 'HSV'],
              ] as const
            ).map(([m, l]) => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => onMode(m)} className={cn('h-8 rounded-md px-3 text-[13px] font-medium', mode === m ? 'bg-white dark:bg-white/15 text-ft-ink dark:text-white ring-1 ring-gray-200 dark:ring-white/10' : 'text-gray-600 dark:text-gray-400')}>
                {l}
              </button>
            ))}
          </div>
          {mode === 'oklch' && (
            <span className="flex items-center gap-3 text-[12px] text-gray-500 dark:text-gray-400">
              <span className="flex items-center gap-1">
                <span className="w-4 border-t-2 border-white ring-1 ring-black/30" /> sRGB edge
              </span>
              <span className="flex items-center gap-1">
                <span className="w-4 border-t-2 border-dashed border-ft-ink dark:border-white" /> P3 edge
              </span>
            </span>
          )}
        </div>
        <div
          role="slider"
          tabIndex={0}
          aria-label={mode === 'oklch' ? 'Lightness and colourfulness' : 'Saturation and brightness'}
          aria-valuetext={mode === 'oklch' ? `Lightness ${Math.round(L * 100)}%, chroma ${C.toFixed(3)}` : `Saturation ${Math.round(hsvS)}%, brightness ${Math.round(hsvV)}%`}
          onKeyDown={keys}
          {...planeDrag}
          className="relative aspect-square w-full rounded-2xl overflow-hidden ring-1 ring-black/10 cursor-crosshair touch-none outline-none focus-visible:ring-2 focus-visible:ring-ft-purple"
        >
          <canvas ref={plane} width={RES} height={RES} className="absolute inset-0 w-full h-full" />
          {edges && (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
              <polyline points={pts('p')} fill="none" stroke="#16151f" strokeWidth="0.6" strokeDasharray="1.5 1.2" vectorEffect="non-scaling-stroke" />
              <polyline points={pts('s')} fill="none" stroke="#fff" strokeWidth="2" vectorEffect="non-scaling-stroke" />
              <polyline points={pts('s')} fill="none" stroke="#16151f" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
            </svg>
          )}
          <span aria-hidden="true" className="absolute w-5 h-5 -ml-2.5 -mt-2.5 rounded-full border-[2.5px] border-white ring-1 ring-black/40 pointer-events-none" style={{ left: `${clamp(mx) * 100}%`, top: `${clamp(my) * 100}%`, background: cssColor({ ...value, alpha: 1 }) }} />
          {mode === 'oklch' && (
            <>
              <span className="absolute left-2 top-2 text-[11px] font-medium text-black/50 pointer-events-none">Light</span>
              <span className="absolute right-2 bottom-2 text-[11px] font-medium text-black/40 pointer-events-none">More colour →</span>
            </>
          )}
        </div>
        <div role="slider" tabIndex={0} aria-label="Hue" aria-valuemin={0} aria-valuemax={360} aria-valuenow={Math.round(mode === 'oklch' ? H : HH)} onKeyDown={(e) => {
          const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (!d) return;
          e.preventDefault();
          const h = (((mode === 'oklch' ? H : HH) + d * (e.shiftKey ? 10 : 1)) % 360 + 360) % 360;
          if (mode === 'oklch') set(color('oklch', [L, Math.min(C, maxChroma(L, h, 'display-p3')), h]), h);
          else set(convert(color('hsv', [h, hsvS, hsvV]), 'oklch'), h);
        }} {...hueDrag} className="relative mt-4 h-5 rounded-full overflow-hidden ring-1 ring-black/10 cursor-pointer touch-none outline-none focus-visible:ring-2 focus-visible:ring-ft-purple">
          <canvas ref={hueBar} width={360} height={1} className="absolute inset-0 w-full h-full" />
          <span aria-hidden="true" className="absolute top-1/2 w-5 h-5 -ml-2.5 -mt-2.5 rounded-full border-[2.5px] border-white ring-1 ring-black/40 pointer-events-none" style={{ left: `${hx * 100}%` }} />
        </div>
        <div role="slider" tabIndex={0} aria-label="Opacity" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(alpha * 100)} onKeyDown={(e) => {
          const d = e.key === 'ArrowRight' ? 0.01 : e.key === 'ArrowLeft' ? -0.01 : 0;
          if (!d) return;
          e.preventDefault();
          onChange({ ...value, alpha: clamp(Math.round((alpha + d * (e.shiftKey ? 10 : 1)) * 100) / 100) });
        }} {...alphaDrag} className="relative mt-3 h-5 rounded-full overflow-hidden ring-1 ring-black/10 cursor-pointer touch-none outline-none focus-visible:ring-2 focus-visible:ring-ft-purple">
          <span aria-hidden="true" className="absolute inset-0 bg-[length:10px_10px] bg-[conic-gradient(#ddd_25%,#fff_0_50%,#ddd_0_75%,#fff_0)]" />
          <span aria-hidden="true" className="absolute inset-0" style={{ background: `linear-gradient(90deg, transparent, ${cssColor({ ...value, alpha: 1 })})` }} />
          <span aria-hidden="true" className="absolute top-1/2 w-5 h-5 -ml-2.5 -mt-2.5 rounded-full border-[2.5px] border-white ring-1 ring-black/40 pointer-events-none" style={{ left: `${alpha * 100}%` }} />
        </div>
        <div className="mt-2 flex justify-between text-[12px] text-gray-500 dark:text-gray-400">
          <span>Hue {Math.round(mode === 'oklch' ? H : HH)}°</span>
          <span>Opacity {Math.round(alpha * 100)}%</span>
        </div>
      </div>
    </div>
  );
};
