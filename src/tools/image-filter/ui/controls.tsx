'use client';

/*
 * Panels of the image filter editor: the selected filter's settings, light/colour/detail sliders,
 * histogram, tone curves, levels, colour balance and gradient map. All controlled components.
 */
import React, { useRef, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { InfoTip, PanelSection } from '@/components/tools/Editor';
import { Choice, ResetButton, Toggle } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { ColourField, SelectField, rowTitle } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { DEFAULT_ADJUST, curveLut, type Adjustments, type Balance, type CurvePoint, type Curves, type GradientMap, type Histogram, type Levels } from '../engine/adjust';
import { type FilterDef, type ParamDef, type ParamValue, type Params } from '../engine/types';

/* ---------- one filter parameter ---------- */

export const ParamField = ({ def, value, onChange, id }: { def: ParamDef; value: ParamValue; onChange: (v: ParamValue) => void; id: string }) => {
  if (def.type === 'range')
    return (
      <RangeField
        id={id}
        label={def.label}
        value={Number(value)}
        min={def.min}
        max={def.max}
        step={def.step ?? 1}
        // "px" sizes are relative to a 1000 px photo, so a bare number is less misleading
        unit={def.unit === 'px' ? '' : def.unit}
        hint={def.hint}
        onChange={onChange}
      />
    );
  if (def.type === 'toggle') return <Toggle label={def.label} checked={Boolean(value)} onChange={onChange} hint={def.hint} />;
  if (def.type === 'color')
    return (
      <div className="py-2.5">
        <ColourField id={id} label={def.label} value={String(value)} onChange={onChange} />
      </div>
    );
  return def.options.length <= 3 ? (
    <Choice label={def.label} value={String(value)} options={def.options} onChange={onChange} />
  ) : (
    <div className="py-3">
      <label htmlFor={id} className={cn(rowTitle, 'block mb-2.5 text-[15px]')}>
        {def.label}
      </label>
      <SelectField id={id} value={String(value)} options={def.options} onChange={onChange} />
    </div>
  );
};

/** Right-hand panel: the chosen filter's own controls. */
export const FilterSettings = ({
  filter,
  params,
  amount,
  onParam,
  onAmount,
  onReset,
  onRemove,
}: {
  filter: FilterDef;
  params: Params;
  amount: number;
  onParam: (key: string, v: ParamValue) => void;
  onAmount: (v: number) => void;
  onReset: () => void;
  onRemove: () => void;
}) => (
  <div>
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <h2 className="flex items-center gap-1 text-lg font-semibold tracking-[-0.03em] text-ft-ink dark:text-white">
          <span className="truncate">{filter.name}</span>
          <InfoTip text={filter.description} label={`About ${filter.name}`} />
        </h2>
      </div>
      <div className="flex shrink-0">
        <button type="button" onClick={onReset} title="Reset this filter" aria-label="Reset this filter" className="w-8 h-8 grid place-items-center rounded-full text-gray-400 hover:text-ft-ink hover:bg-ft-mist dark:hover:text-white dark:hover:bg-white/10">
          <RotateCcw className="w-4 h-4" />
        </button>
        <button type="button" onClick={onRemove} title="Delete this layer" aria-label="Delete this layer" className="w-8 h-8 grid place-items-center rounded-full text-gray-400 hover:text-ft-ink hover:bg-ft-mist dark:hover:text-white dark:hover:bg-white/10">
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
    <div className="mt-1 border-b border-gray-100 dark:border-white/10 pb-1">
      <RangeField id="fx-amount" label="Intensity" value={amount} min={0} max={100} unit="%" onChange={onAmount} hint="How strongly the filter works on the layers below it." />
    </div>
    <div className="pt-1">
      {filter.params.map((p) => (
        <ParamField key={p.key} id={`fx-${filter.id}-${p.key}`} def={p} value={params[p.key] ?? p.default} onChange={(v) => onParam(p.key, v)} />
      ))}
    </div>
  </div>
);

/* ---------- light, colour, detail ---------- */

type Group = 'light' | 'colour' | 'detail';
const SLIDERS: Record<Group, { key: string; label: string; min: number; max: number; hint: string }[]> = {
  light: [
    { key: 'exposure', label: 'Exposure', min: -100, max: 100, hint: 'Like opening or closing the camera: brightens or darkens everything, up to two stops.' },
    { key: 'brightness', label: 'Brightness', min: -100, max: 100, hint: 'Lifts or lowers all tones evenly.' },
    { key: 'contrast', label: 'Contrast', min: -100, max: 100, hint: 'Pushes darks and lights apart, or brings them together.' },
    { key: 'highlights', label: 'Highlights', min: -100, max: 100, hint: 'Only the bright parts. Pull down to recover a bright sky.' },
    { key: 'shadows', label: 'Shadows', min: -100, max: 100, hint: 'Only the dark parts. Push up to see detail in shade.' },
    { key: 'whites', label: 'White point', min: -100, max: 100, hint: 'Where pure white starts. Raise to make whites cleaner.' },
    { key: 'blacks', label: 'Black point', min: -100, max: 100, hint: 'Where pure black starts. Raise for a lifted, matte look.' },
    { key: 'gamma', label: 'Gamma', min: -100, max: 100, hint: 'Brightens or darkens the middle tones, keeping black and white.' },
  ],
  colour: [
    { key: 'temperature', label: 'Temperature', min: -100, max: 100, hint: 'Left is cooler and bluer, right is warmer and more golden.' },
    { key: 'tint', label: 'Tint', min: -100, max: 100, hint: 'Left adds green, right adds magenta. Fixes odd indoor light.' },
    { key: 'vibrance', label: 'Vibrance', min: -100, max: 100, hint: 'Boosts dull colours more than strong ones, so skin stays natural.' },
    { key: 'saturation', label: 'Saturation', min: -100, max: 100, hint: 'All colours stronger or weaker. All the way left is black and white.' },
    { key: 'hue', label: 'Hue', min: -180, max: 180, hint: 'Turns every colour around the colour wheel.' },
  ],
  detail: [
    { key: 'clarity', label: 'Clarity', min: -100, max: 100, hint: 'Local contrast in the mid-tones: crisp texture, or a soft glow when negative.' },
    { key: 'sharpness', label: 'Sharpness', min: 0, max: 100, hint: 'Crisper fine edges.' },
    { key: 'noise', label: 'Noise reduction', min: 0, max: 100, hint: 'Smooths grain while keeping edges.' },
  ],
};
const TITLES: Record<Group, string> = { light: 'Light', colour: 'Colour', detail: 'Detail' };

export const AdjustPanel = ({ adjust, onChange }: { adjust: Adjustments; onChange: (a: Adjustments) => void }) => (
  <>
    {(Object.keys(SLIDERS) as Group[]).map((g) => {
      const values = adjust[g] as unknown as Record<string, number>;
      const changed = Object.values(values).some((v) => v !== 0);
      return (
        <PanelSection key={g} title={TITLES[g]} action={<ResetButton disabled={!changed} onClick={() => onChange({ ...adjust, [g]: DEFAULT_ADJUST[g] })} />}>
          <div className="-mt-2">
            {SLIDERS[g].map((s) => (
              <RangeField key={s.key} id={`adj-${s.key}`} label={s.label} value={values[s.key]} min={s.min} max={s.max} hint={s.hint} onChange={(v) => onChange({ ...adjust, [g]: { ...values, [s.key]: v } })} />
            ))}
          </div>
        </PanelSection>
      );
    })}
  </>
);

/* ---------- histogram ---------- */

const histPath = (h: Uint32Array, max: number, W: number, H: number) => {
  let d = `M0 ${H}`;
  for (let i = 0; i < 256; i++) d += ` L${((i / 255) * W).toFixed(1)} ${(H - Math.min(1, h[i] / max) * H).toFixed(1)}`;
  return d + ` L${W} ${H} Z`;
};

export const HistogramView = ({ hist, className, mode = 'rgb' }: { hist: Histogram | null; className?: string; mode?: 'rgb' | 'r' | 'g' | 'b' }) => {
  const W = 256;
  const H = 100;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Histogram of the edited photo" className={cn('w-full h-24 rounded-xl bg-ft-mist dark:bg-white/5', className)}>
      {hist && (
        <>
          {(mode === 'rgb' || mode === 'r') && <path d={histPath(hist.r, hist.max, W, H)} fill="#ef4444" fillOpacity={mode === 'rgb' ? 0.35 : 0.6} />}
          {(mode === 'rgb' || mode === 'g') && <path d={histPath(hist.g, hist.max, W, H)} fill="#22c55e" fillOpacity={mode === 'rgb' ? 0.35 : 0.6} />}
          {(mode === 'rgb' || mode === 'b') && <path d={histPath(hist.b, hist.max, W, H)} fill="#3b82f6" fillOpacity={mode === 'rgb' ? 0.35 : 0.6} />}
          {mode === 'rgb' && <path d={histPath(hist.l, hist.max, W, H)} fill="none" stroke="currentColor" strokeOpacity={0.5} strokeWidth={1} vectorEffect="non-scaling-stroke" className="text-ft-ink dark:text-white" />}
        </>
      )}
    </svg>
  );
};

/* ---------- curves ---------- */

type Ch = keyof Curves;
const CH_LABEL: Record<Ch, string> = { rgb: 'RGB', r: 'Red', g: 'Green', b: 'Blue' };
const CH_STROKE: Record<Ch, string> = { rgb: 'currentColor', r: '#ef4444', g: '#16a34a', b: '#2563eb' };
const CURVE_PRESETS: { label: string; pts: CurvePoint[] }[] = [
  { label: 'Soft contrast', pts: [[0, 0], [64, 52], [192, 204], [255, 255]] },
  { label: 'Strong contrast', pts: [[0, 0], [64, 38], [192, 220], [255, 255]] },
  { label: 'Faded', pts: [[0, 40], [128, 132], [255, 235]] },
  { label: 'Brighter', pts: [[0, 0], [110, 150], [255, 255]] },
  { label: 'Darker', pts: [[0, 0], [150, 110], [255, 255]] },
];
const isLinear = (c: CurvePoint[]) => c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 255 && c[1][1] === 255;

export const CurvesEditor = ({ curves, hist, onChange }: { curves: Curves; hist: Histogram | null; onChange: (c: Curves) => void }) => {
  const [ch, setCh] = useState<Ch>('rgb');
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef<number | null>(null);
  const pts = curves[ch];
  const lut = curveLut(pts);
  const set = (next: CurvePoint[]) => onChange({ ...curves, [ch]: next });

  const toCurve = (e: React.PointerEvent): CurvePoint => {
    const r = svg.current!.getBoundingClientRect();
    return [Math.round(Math.min(255, Math.max(0, ((e.clientX - r.left) / r.width) * 255))), Math.round(Math.min(255, Math.max(0, 255 - ((e.clientY - r.top) / r.height) * 255)))];
  };
  /** Moves point i, kept between its neighbours so the curve never folds back. */
  const move = (list: CurvePoint[], i: number, [x, y]: CurvePoint): CurvePoint[] => {
    const lo = i === 0 ? 0 : list[i - 1][0] + 1;
    const hi = i === list.length - 1 ? 255 : list[i + 1][0] - 1;
    const next = list.slice();
    next[i] = [Math.min(hi, Math.max(lo, x)), y];
    return next;
  };
  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    const p = toCurve(e);
    // grab a nearby point, otherwise add one on the curve under the pointer
    let i = pts.findIndex((q) => Math.abs(q[0] - p[0]) < 10 && Math.abs(q[1] - p[1]) < 16);
    let list = pts;
    if (i < 0) {
      if (pts.length >= 12) return;
      list = [...pts, [p[0], lut[p[0]]] as CurvePoint].sort((a, b) => a[0] - b[0]);
      i = list.findIndex((q) => q[0] === p[0]);
      set(list);
    }
    dragging.current = i;
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const drag = (e: React.PointerEvent) => {
    if (dragging.current === null) return;
    set(move(pts, dragging.current, toCurve(e)));
  };
  const up = () => (dragging.current = null);
  const removePoint = (i: number) => {
    if (i === 0 || i === pts.length - 1) return;
    set(pts.filter((_, k) => k !== i));
  };

  let path = '';
  for (let x = 0; x <= 255; x += 3) path += `${x ? 'L' : 'M'}${x} ${255 - lut[x]} `;
  path += `L255 ${255 - lut[255]}`;

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-3">
        <div role="group" aria-label="Curve channel" className="inline-flex rounded-xl bg-ft-mist dark:bg-white/5 p-1">
          {(Object.keys(CH_LABEL) as Ch[]).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={ch === c}
              onClick={() => setCh(c)}
              className={cn('h-7 rounded-lg px-2.5 text-[13px] font-medium transition-colors', ch === c ? 'bg-white dark:bg-white/15 text-ft-ink dark:text-white ring-1 ring-gray-200 dark:ring-white/10' : 'text-gray-600 dark:text-gray-400')}
            >
              {CH_LABEL[c]}
              {!isLinear(curves[c]) && <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-ft-purple align-middle" aria-label="changed" />}
            </button>
          ))}
        </div>
        <ResetButton disabled={isLinear(pts)} onClick={() => set([[0, 0], [255, 255]])} />
      </div>
      <div className="relative aspect-square rounded-xl bg-ft-mist dark:bg-white/5 overflow-hidden text-ft-ink dark:text-white">
        <HistogramView hist={hist} mode={ch} className="absolute inset-0 h-full opacity-60 bg-transparent dark:bg-transparent rounded-none" />
        <svg
          ref={svg}
          viewBox="0 0 255 255"
          className="absolute inset-0 w-full h-full touch-none cursor-crosshair"
          onPointerDown={down}
          onPointerMove={drag}
          onPointerUp={up}
          onPointerCancel={up}
          role="application"
          aria-label={`${CH_LABEL[ch]} curve. Click to add a point, drag to move it, double-click a point to remove it.`}
        >
          {[64, 128, 192].map((v) => (
            <g key={v} stroke="currentColor" strokeOpacity={0.1} strokeWidth={1} vectorEffect="non-scaling-stroke">
              <line x1={v} y1={0} x2={v} y2={255} vectorEffect="non-scaling-stroke" />
              <line x1={0} y1={v} x2={255} y2={v} vectorEffect="non-scaling-stroke" />
            </g>
          ))}
          <line x1={0} y1={255} x2={255} y2={0} stroke="currentColor" strokeOpacity={0.2} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
          <path d={path} fill="none" stroke={CH_STROKE[ch]} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          {pts.map(([x, y], i) => (
            <circle
              key={i}
              cx={x}
              cy={255 - y}
              r={5}
              tabIndex={0}
              role="slider"
              aria-label={`Point ${i + 1}: in ${x}, out ${y}`}
              aria-valuenow={y}
              aria-valuemin={0}
              aria-valuemax={255}
              fill="white"
              stroke={ch === 'rgb' ? '#5b2be0' : CH_STROKE[ch]}
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
              className="focus:outline-none focus-visible:stroke-[4px] cursor-grab"
              onDoubleClick={() => removePoint(i)}
              onKeyDown={(e) => {
                const step = e.shiftKey ? 10 : 1;
                const d: Record<string, CurvePoint> = { ArrowUp: [x, Math.min(255, y + step)], ArrowDown: [x, Math.max(0, y - step)], ArrowLeft: [x - step, y], ArrowRight: [x + step, y] };
                if (d[e.key]) {
                  e.preventDefault();
                  set(move(pts, i, d[e.key]));
                } else if (e.key === 'Delete' || e.key === 'Backspace') {
                  e.preventDefault();
                  e.stopPropagation();
                  removePoint(i);
                }
              }}
            />
          ))}
        </svg>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {CURVE_PRESETS.map((p) => (
          <button key={p.label} type="button" onClick={() => set(p.pts)} className="h-8 rounded-full border border-gray-200 dark:border-white/15 px-3 text-[13px] font-medium text-gray-700 dark:text-gray-300 hover:border-gray-900 dark:hover:border-white transition-colors">
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
};

/* ---------- levels ---------- */

export const LevelsPanel = ({ levels, onChange }: { levels: Levels; onChange: (l: Levels) => void }) => {
  const set = (k: keyof Levels, v: number) => {
    const n = { ...levels, [k]: v };
    // keep black below white
    if (k === 'inBlack') n.inBlack = Math.min(v, levels.inWhite - 2);
    if (k === 'inWhite') n.inWhite = Math.max(v, levels.inBlack + 2);
    onChange(n);
  };
  return (
    <div className="-mt-2">
      <RangeField id="lv-in-black" label="Input black" value={levels.inBlack} min={0} max={253} onChange={(v) => set('inBlack', v)} hint="Everything darker than this becomes black." />
      <RangeField id="lv-gamma" label="Mid-tones" value={levels.gamma} min={0.1} max={4} step={0.01} onChange={(v) => set('gamma', v)} hint="Above 1 brightens the middle tones, below 1 darkens them." />
      <RangeField id="lv-in-white" label="Input white" value={levels.inWhite} min={2} max={255} onChange={(v) => set('inWhite', v)} hint="Everything brighter than this becomes white." />
      <RangeField id="lv-out-black" label="Output black" value={levels.outBlack} min={0} max={255} onChange={(v) => set('outBlack', v)} hint="The darkest tone in the result. Raise for a faded look." />
      <RangeField id="lv-out-white" label="Output white" value={levels.outWhite} min={0} max={255} onChange={(v) => set('outWhite', v)} hint="The brightest tone in the result." />
    </div>
  );
};

/* ---------- colour balance ---------- */

type Range3 = 'shadows' | 'midtones' | 'highlights';
export const BalancePanel = ({ balance, onChange }: { balance: Balance; onChange: (b: Balance) => void }) => {
  const [range, setRange] = useState<Range3>('midtones');
  const v = balance[range];
  const set = (i: number, n: number) => {
    const next = [...v] as [number, number, number];
    next[i] = n;
    onChange({ ...balance, [range]: next });
  };
  return (
    <div>
      <Choice<Range3>
        value={range}
        onChange={setRange}
        options={[
          { value: 'shadows', label: 'Shadows' },
          { value: 'midtones', label: 'Mid-tones' },
          { value: 'highlights', label: 'Highlights' },
        ]}
      />
      <RangeField id="cb-r" label="Cyan ↔ Red" value={v[0]} min={-100} max={100} onChange={(n) => set(0, n)} />
      <RangeField id="cb-g" label="Magenta ↔ Green" value={v[1]} min={-100} max={100} onChange={(n) => set(1, n)} />
      <RangeField id="cb-b" label="Yellow ↔ Blue" value={v[2]} min={-100} max={100} onChange={(n) => set(2, n)} />
      <Toggle label="Keep brightness" checked={balance.preserve} onChange={(p) => onChange({ ...balance, preserve: p })} hint="Changes only the colour, not how light or dark each part is." />
    </div>
  );
};

/* ---------- gradient map ---------- */

const GRADIENTS: { label: string; stops: string[] }[] = [
  { label: 'Sunset', stops: ['#1b1340', '#c2366b', '#ffe8a3'] },
  { label: 'Ocean', stops: ['#03111f', '#0f6c8c', '#bff3ef'] },
  { label: 'Forest', stops: ['#0d1a0f', '#3f7a3a', '#e9f5c8'] },
  { label: 'Neon', stops: ['#120024', '#ff2fa0', '#38f9ff'] },
  { label: 'Sepia', stops: ['#20140b', '#8a5a33', '#f6e7c8'] },
  { label: 'Mono blue', stops: ['#0b1030', '#f4f6ff'] },
];
const toStops = (cols: string[]) => cols.map((color, i) => ({ pos: cols.length === 1 ? 0 : i / (cols.length - 1), color }));
const css = (g: GradientMap['stops']) => `linear-gradient(to right, ${[...g].sort((a, b) => a.pos - b.pos).map((s) => `${s.color} ${Math.round(s.pos * 100)}%`).join(', ')})`;

export const GradientPanel = ({ gradient, onChange }: { gradient: GradientMap; onChange: (g: GradientMap) => void }) => {
  const set = (p: Partial<GradientMap>) => onChange({ ...gradient, ...p });
  return (
    <div>
      <Toggle label="Use a gradient map" checked={gradient.on} onChange={(on) => set({ on })} hint="Repaints the photo by brightness: dark parts take the left colour, light parts the right." />
      <div className={cn(!gradient.on && 'opacity-50')}>
        <div className="mt-1 h-8 rounded-lg ring-1 ring-black/5" style={{ background: css(gradient.stops) }} aria-hidden="true" />
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {GRADIENTS.map((g) => (
            <button key={g.label} type="button" onClick={() => set({ on: true, stops: toStops(g.stops) })} className="rounded-lg border border-gray-200 dark:border-white/15 p-1 text-[12px] font-medium text-gray-700 dark:text-gray-300 hover:border-gray-900 dark:hover:border-white transition-colors">
              <span className="block h-4 rounded" style={{ background: css(toStops(g.stops)) }} />
              <span className="block mt-1 truncate">{g.label}</span>
            </button>
          ))}
        </div>
        <div className="mt-3 space-y-1">
          {gradient.stops.map((s, i) => (
            <div key={i} className="flex items-end gap-2">
              <ColourField id={`gm-c-${i}`} label={i === 0 ? 'Darks' : i === gradient.stops.length - 1 ? 'Lights' : 'Middle'} value={s.color} onChange={(color) => set({ on: true, stops: gradient.stops.map((q, k) => (k === i ? { ...q, color } : q)) })} />
              {gradient.stops.length > 2 && (
                <button type="button" onClick={() => set({ stops: gradient.stops.filter((_, k) => k !== i) })} aria-label="Remove colour" className="mb-2 w-8 h-8 grid place-items-center rounded-full text-gray-400 hover:text-ft-ink hover:bg-ft-mist dark:hover:text-white dark:hover:bg-white/10">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
        {gradient.stops.length < 5 && (
          <button
            type="button"
            onClick={() => {
              // add a middle colour, then spread all stops evenly
              const st = [...gradient.stops];
              st.splice(st.length - 1, 0, { pos: 0.5, color: '#888888' });
              set({ on: true, stops: st.map((q, k) => ({ ...q, pos: k / (st.length - 1) })) });
            }}
            className="mt-2 h-8 rounded-full border border-dashed border-gray-300 dark:border-white/20 px-3 text-[13px] font-medium text-gray-600 dark:text-gray-300 hover:border-gray-900 dark:hover:border-white"
          >
            Add a colour
          </button>
        )}
        <RangeField id="gm-amount" label="Amount" value={gradient.amount} min={0} max={100} unit="%" onChange={(amount) => set({ amount })} />
      </div>
    </div>
  );
};
