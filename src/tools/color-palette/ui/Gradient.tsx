'use client';

/*
 * Gradient studio: linear, radial, conic and mesh-style gradients with draggable stops, centre and
 * mesh points, interpolation space, presets, seeded random gradients, animation preview, and
 * CSS / SVG / PNG export. The preview uses the exact CSS that is exported.
 */
import React, { useRef, useState } from 'react';
import { ArrowLeftRight, Check, Code2, Dices, Download, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { PanelSection, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Choice } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { ColourField, SelectField } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { toHex } from '../engine/format';
import { DEFAULT_GRADIENT, GRADIENT_PRESETS, colorAt, gradId, gradientCss, gradientRule, gradientSvg, paintGradient, randomGradient, sortedStops, type Animation, type Gradient, type GradientKind } from '../engine/gradient';
import type { HueMode, MixSpace } from '../engine/mix';
import { parseColor } from '../engine/parse';
import { newSeed } from '../engine/random';
import { convert, type Color } from '../engine/spaces';
import { copyText } from './ColorDetails';

const SIZES = [
  { value: '1920x1080', label: '1920×1080' },
  { value: '1080x1080', label: '1080×1080' },
  { value: '1080x1920', label: '1080×1920' },
  { value: '3840x2160', label: '4K' },
];

export const useGradient = () => {
  const [g, setG] = useState<Gradient>(DEFAULT_GRADIENT);
  const [sel, setSel] = useState<string | null>(DEFAULT_GRADIENT.stops[0].id);
  const [anim, setAnim] = useState<Animation>('none');
  const [seconds, setSeconds] = useState(8);
  const [playing, setPlaying] = useState(true);
  const [size, setSize] = useState('1920x1080');
  const [seed, setSeed] = useState('');
  return { g, set: (p: Partial<Gradient>) => setG((x) => ({ ...x, ...p })), replace: setG, sel, setSel, anim, setAnim, seconds, setSeconds, playing, setPlaying, size, setSize, seed, setSeed };
};
export type GradientStudio = ReturnType<typeof useGradient>;

const pct = (v: number) => Math.round(Math.min(100, Math.max(0, v)) * 10) / 10;

/* ---------- stage ---------- */

export const GradientStage = ({ gs }: { gs: GradientStudio }) => {
  const { g, sel, setSel, set } = gs;
  const box = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<{ kind: 'stop' | 'point' | 'centre'; id: string } | null>(null);
  const moving = useRef(false);
  const rule = gradientRule(g, '.ft-gp', gs.anim, gs.seconds);
  const stripCss = gradientCss({ ...g, kind: 'linear', angle: 90 }).fallback;

  const rel = (el: HTMLElement | null, e: React.PointerEvent) => {
    const r = el!.getBoundingClientRect();
    return { x: pct(((e.clientX - r.left) / r.width) * 100), y: pct(((e.clientY - r.top) / r.height) * 100) };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    moving.current = true;
    if (d.kind === 'stop') {
      const { x } = rel(bar.current, e);
      set({ stops: g.stops.map((s) => (s.id === d.id ? { ...s, pos: x } : s)) });
    } else {
      const p = rel(box.current, e);
      if (d.kind === 'centre') set({ cx: p.x, cy: p.y });
      else set({ mesh: g.mesh.map((m) => (m.id === d.id ? { ...m, x: p.x, y: p.y } : m)) });
    }
  };
  const start = (kind: 'stop' | 'point' | 'centre', id: string) => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { kind, id };
    moving.current = false;
    if (kind !== 'centre') setSel(id);
  };
  const end = () => {
    drag.current = null;
  };
  const nudge = (id: string, kind: 'stop' | 'point') => (e: React.KeyboardEvent) => {
    const k = e.shiftKey ? 5 : 1;
    const dx = e.key === 'ArrowRight' ? k : e.key === 'ArrowLeft' ? -k : 0;
    const dy = e.key === 'ArrowDown' ? k : e.key === 'ArrowUp' ? -k : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    if (kind === 'stop') set({ stops: g.stops.map((s) => (s.id === id ? { ...s, pos: pct(s.pos + dx) } : s)) });
    else set({ mesh: g.mesh.map((m) => (m.id === id ? { ...m, x: pct(m.x + dx), y: pct(m.y + dy) } : m)) });
  };

  return (
    <div className="absolute inset-0 bg-ft-mist/70 dark:bg-white/[0.03] flex flex-col p-3 sm:p-6 gap-3">
      <style>{rule}</style>
      <div ref={box} className="relative flex-1 min-h-0 rounded-xl overflow-hidden ring-1 ring-black/5" onPointerMove={move} onPointerUp={end}>
        <span aria-hidden="true" className="absolute inset-0 bg-[length:16px_16px] bg-[conic-gradient(#e5e5e5_25%,#fff_0_50%,#e5e5e5_0_75%,#fff_0)]" />
        <div className="ft-gp absolute inset-0" style={{ animationPlayState: gs.playing ? 'running' : 'paused' }} />
        {(g.kind === 'radial' || g.kind === 'conic') && (
          <span role="slider" tabIndex={0} aria-label="Centre" aria-valuetext={`${g.cx}%, ${g.cy}%`} onPointerDown={start('centre', 'c')} onKeyDown={(e) => {
            const k = e.shiftKey ? 5 : 1;
            const dx = e.key === 'ArrowRight' ? k : e.key === 'ArrowLeft' ? -k : 0;
            const dy = e.key === 'ArrowDown' ? k : e.key === 'ArrowUp' ? -k : 0;
            if (!dx && !dy) return;
            e.preventDefault();
            set({ cx: pct(g.cx + dx), cy: pct(g.cy + dy) });
          }} className="absolute w-6 h-6 -ml-3 -mt-3 rounded-full border-[3px] border-white ring-1 ring-black/40 bg-white/30 cursor-move touch-none" style={{ left: `${g.cx}%`, top: `${g.cy}%` }} title="Drag to move the centre" />
        )}
        {g.kind === 'mesh' &&
          g.mesh.map((m) => (
            <span key={m.id} role="slider" tabIndex={0} aria-label={`Colour spot ${toHex(m.color)}`} aria-valuetext={`${m.x}%, ${m.y}%`} onPointerDown={start('point', m.id)} onKeyDown={nudge(m.id, 'point')} onClick={() => setSel(m.id)} className={cn('absolute w-7 h-7 -ml-3.5 -mt-3.5 rounded-full border-[3px] cursor-move touch-none ring-1 ring-black/40', sel === m.id ? 'border-ft-purple' : 'border-white')} style={{ left: `${m.x}%`, top: `${m.y}%`, background: toHex(m.color) }} />
          ))}
        {gs.anim !== 'none' && (
          <button type="button" onClick={() => gs.setPlaying(!gs.playing)} className="absolute right-3 top-3 h-9 rounded-lg bg-white/95 dark:bg-[#1a1a1f]/95 px-3 text-[13px] font-medium text-ft-ink dark:text-white ring-1 ring-black/10 inline-flex items-center gap-1.5">
            {gs.playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {gs.playing ? 'Pause' : 'Play'}
          </button>
        )}
      </div>
      {g.kind !== 'mesh' && (
        <div
          ref={bar}
          className="relative h-9 mx-3 rounded-lg ring-1 ring-black/10 cursor-copy touch-none"
          style={{ backgroundImage: `${stripCss}, conic-gradient(#e5e5e5 25%, #fff 0 50%, #e5e5e5 0 75%, #fff 0)`, backgroundSize: 'auto, 12px 12px' }}
          onPointerMove={move}
          onPointerUp={end}
          onClick={(e) => {
            if (moving.current) return;
            const { x } = rel(bar.current, e as unknown as React.PointerEvent);
            const id = gradId();
            set({ stops: [...g.stops, { id, color: colorAt(g, x), pos: x }] });
            setSel(id);
          }}
          title="Click to add a colour stop"
        >
          {g.stops.map((s) => (
            <span
              key={s.id}
              role="slider"
              tabIndex={0}
              aria-label={`Stop ${toHex(s.color)}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(s.pos)}
              onPointerDown={start('stop', s.id)}
              onKeyDown={nudge(s.id, 'stop')}
              onClick={(e) => e.stopPropagation()}
              className={cn('absolute top-1/2 w-5 h-11 -ml-2.5 -mt-[22px] rounded-md border-[3px] cursor-ew-resize touch-none ring-1 ring-black/40', sel === s.id ? 'border-ft-purple' : 'border-white')}
              style={{ left: `${s.pos}%`, background: toHex(s.color) }}
            />
          ))}
        </div>
      )}
    </div>
  );
};

/* ---------- panel ---------- */

const KINDS: { value: GradientKind; label: string }[] = [
  { value: 'linear', label: 'Linear' },
  { value: 'radial', label: 'Radial' },
  { value: 'conic', label: 'Conic' },
  { value: 'mesh', label: 'Mesh' },
];
const SPACES: { value: MixSpace; label: string }[] = [
  { value: 'oklch', label: 'OKLCH (vivid)' },
  { value: 'oklab', label: 'OKLab (smooth)' },
  { value: 'lch', label: 'LCH' },
  { value: 'lab', label: 'Lab' },
  { value: 'srgb', label: 'sRGB (classic)' },
  { value: 'srgb-linear', label: 'Linear sRGB' },
  { value: 'hsl', label: 'HSL' },
  { value: 'display-p3', label: 'Display P3' },
];
const download = (blob: Blob, name: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

export const GradientPanel = ({ gs, palette }: { gs: GradientStudio; palette: Color[] }) => {
  const { g, set, sel, setSel } = gs;
  const [copied, setCopied] = useState<string | null>(null);
  const stop = g.stops.find((s) => s.id === sel) ?? null;
  const point = g.mesh.find((m) => m.id === sel) ?? null;
  const polar = g.space === 'oklch' || g.space === 'lch' || g.space === 'hsl';
  const [W, H] = gs.size.split('x').map(Number);
  const svg = gradientSvg(g, W, H);
  const css = gradientRule(g, '.gradient', gs.anim, gs.seconds);

  const flash = async (key: string, text: string) => {
    if (await copyText(text)) {
      setCopied(key);
      setTimeout(() => setCopied(null), 1400);
    }
  };
  const setColor = (hex: string, which: 'stop' | 'point' | 'base') => {
    const c = parseColor(hex);
    if (!c) return;
    const ok = convert(c, 'oklch');
    if (which === 'stop' && stop) set({ stops: g.stops.map((s) => (s.id === stop.id ? { ...s, color: { ...ok, alpha: s.color.alpha } } : s)) });
    if (which === 'point' && point) set({ mesh: g.mesh.map((m) => (m.id === point.id ? { ...m, color: { ...ok, alpha: m.color.alpha } } : m)) });
    if (which === 'base') set({ base: ok });
  };
  const fromPalette = () => {
    const list = palette.slice(0, 8);
    if (g.kind === 'mesh') {
      const [base, ...rest] = list;
      set({ base, mesh: rest.map((color, i) => ({ id: gradId(), color, x: Math.round(15 + ((i * 37) % 70)), y: Math.round(15 + ((i * 53) % 70)), size: 60 })) });
    } else set({ stops: list.map((color, i) => ({ id: gradId(), color, pos: (i / Math.max(1, list.length - 1)) * 100 })) });
  };
  const savePng = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    paintGradient(ctx, g, W, H);
    c.toBlob((b) => b && download(b, `gradient-${W}x${H}.png`), 'image/png');
  };

  return (
    <>
      <PanelSection title="Type">
        <Choice value={g.kind} options={KINDS} onChange={(kind) => set({ kind })} />
      </PanelSection>

      {g.kind !== 'mesh' ? (
        <PanelSection title="Colour stops" hint="Click the bar under the gradient to add a stop. Drag stops to move them.">
          <div className="flex flex-wrap items-center gap-1.5">
            {sortedStops(g).map((s) => (
              <button key={s.id} type="button" onClick={() => setSel(s.id)} aria-pressed={sel === s.id} aria-label={`Stop at ${Math.round(s.pos)}%`} className={cn('w-8 h-8 rounded-md ring-1 ring-black/10', sel === s.id && 'ring-2 ring-ft-purple ring-offset-2 ring-offset-white dark:ring-offset-[#0b0b0b]')} style={{ background: toHex(s.color) }} />
            ))}
            <button type="button" onClick={() => set({ stops: g.stops.map((s) => ({ ...s, pos: 100 - s.pos })) })} className="ml-auto w-8 h-8 grid place-items-center rounded-md text-gray-500 hover:bg-ft-mist" aria-label="Reverse" title="Reverse">
              <ArrowLeftRight className="w-4 h-4" />
            </button>
          </div>
          {stop && (
            <div className="mt-3">
              <div className="flex items-end gap-2">
                <ColourField id="gr-stop" label="Colour" value={toHex(stop.color, false)} onChange={(v) => setColor(v, 'stop')} />
                <button type="button" disabled={g.stops.length <= 2} onClick={() => {
                  const rest = g.stops.filter((s) => s.id !== stop.id);
                  set({ stops: rest });
                  setSel(rest[0].id);
                }} className={cn(toolbarSecondary, 'h-12 w-12 px-0')} aria-label="Delete stop">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <RangeField id="gr-pos" label="Position" value={Math.round(stop.pos)} min={0} max={100} unit="%" onChange={(pos) => set({ stops: g.stops.map((s) => (s.id === stop.id ? { ...s, pos } : s)) })} />
              <RangeField id="gr-alpha" label="Opacity" value={Math.round(stop.color.alpha * 100)} min={0} max={100} unit="%" onChange={(v) => set({ stops: g.stops.map((s) => (s.id === stop.id ? { ...s, color: { ...s.color, alpha: v / 100 } } : s)) })} />
            </div>
          )}
          <button type="button" onClick={fromPalette} className={cn(toolbarSecondary, 'mt-2 w-full')}>
            Use my palette
          </button>
        </PanelSection>
      ) : (
        <PanelSection title="Colour spots" hint="Drag the spots on the canvas. Each spot fades out over its size.">
          <div className="flex flex-wrap items-center gap-1.5">
            {g.mesh.map((m) => (
              <button key={m.id} type="button" onClick={() => setSel(m.id)} aria-pressed={sel === m.id} aria-label={`Spot ${toHex(m.color)}`} className={cn('w-8 h-8 rounded-full ring-1 ring-black/10', sel === m.id && 'ring-2 ring-ft-purple ring-offset-2 ring-offset-white dark:ring-offset-[#0b0b0b]')} style={{ background: toHex(m.color) }} />
            ))}
            {g.mesh.length < 8 && (
              <button type="button" onClick={() => {
                const id = gradId();
                set({ mesh: [...g.mesh, { id, color: palette[g.mesh.length % palette.length], x: 50, y: 50, size: 55 }] });
                setSel(id);
              }} className="w-8 h-8 rounded-full border-[1.5px] border-dashed border-gray-300 grid place-items-center text-gray-500" aria-label="Add a spot">
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>
          {point && (
            <div className="mt-3">
              <div className="flex items-end gap-2">
                <ColourField id="gr-pt" label="Colour" value={toHex(point.color, false)} onChange={(v) => setColor(v, 'point')} />
                <button type="button" disabled={g.mesh.length <= 1} onClick={() => set({ mesh: g.mesh.filter((m) => m.id !== point.id) })} className={cn(toolbarSecondary, 'h-12 w-12 px-0')} aria-label="Delete spot">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <RangeField id="gr-size" label="Size" value={point.size} min={10} max={100} unit="%" onChange={(size) => set({ mesh: g.mesh.map((m) => (m.id === point.id ? { ...m, size } : m)) })} />
              <RangeField id="gr-palpha" label="Opacity" value={Math.round(point.color.alpha * 100)} min={0} max={100} unit="%" onChange={(v) => set({ mesh: g.mesh.map((m) => (m.id === point.id ? { ...m, color: { ...m.color, alpha: v / 100 } } : m)) })} />
            </div>
          )}
          <div className="mt-2">
            <ColourField id="gr-base" label="Base colour" value={toHex(g.base, false)} onChange={(v) => setColor(v, 'base')} />
          </div>
          <button type="button" onClick={fromPalette} className={cn(toolbarSecondary, 'mt-3 w-full')}>
            Use my palette
          </button>
        </PanelSection>
      )}

      <PanelSection title="Shape">
        {(g.kind === 'linear' || g.kind === 'conic') && <RangeField id="gr-angle" label={g.kind === 'linear' ? 'Angle' : 'Start angle'} value={Math.round(g.angle)} min={0} max={360} unit="°" onChange={(angle) => set({ angle })} />}
        {(g.kind === 'radial' || g.kind === 'conic') && (
          <>
            <RangeField id="gr-cx" label="Centre across" value={Math.round(g.cx)} min={0} max={100} unit="%" onChange={(cx) => set({ cx })} />
            <RangeField id="gr-cy" label="Centre down" value={Math.round(g.cy)} min={0} max={100} unit="%" onChange={(cy) => set({ cy })} />
          </>
        )}
        {g.kind === 'radial' && (
          <Choice
            value={g.shape}
            options={[
              { value: 'circle', label: 'Circle' },
              { value: 'ellipse', label: 'Ellipse' },
            ]}
            onChange={(shape) => set({ shape })}
          />
        )}
        {g.kind === 'mesh' && <p className="text-[13px] text-gray-500 dark:text-gray-400">Move the spots on the canvas to shape the mesh.</p>}
      </PanelSection>

      {g.kind !== 'mesh' && (
        <PanelSection title="Blending" hint="The colour space the in-between colours are mixed in. OKLCH keeps colours vivid; sRGB is the classic CSS look and can turn greyish in the middle.">
          <SelectField id="gr-space" value={g.space} onChange={(v) => set({ space: v as MixSpace })} options={SPACES} />
          {polar && (
            <div className="mt-2">
              <SelectField
                id="gr-hue"
                value={g.hue}
                onChange={(v) => set({ hue: v as HueMode })}
                options={[
                  { value: 'shorter', label: 'Short way round the wheel' },
                  { value: 'longer', label: 'Long way round (rainbow)' },
                  { value: 'increasing', label: 'Hue going up' },
                  { value: 'decreasing', label: 'Hue going down' },
                ]}
              />
            </div>
          )}
        </PanelSection>
      )}

      <PanelSection title="Ideas">
        <div className="grid grid-cols-3 gap-2">
          {GRADIENT_PRESETS.map((p) => {
            const pg = p.g();
            return (
              <button key={p.name} type="button" onClick={() => {
                gs.replace(pg);
                setSel(pg.kind === 'mesh' ? pg.mesh[0].id : pg.stops[0].id);
              }} className="rounded-xl overflow-hidden border-[1.5px] border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white text-left">
                <span className="block h-12" style={{ backgroundImage: gradientCss(pg).fallback }} />
                <span className="block px-2 py-1 text-[12px] font-medium text-gray-700 dark:text-gray-300 truncate">{p.name}</span>
              </button>
            );
          })}
        </div>
        <button type="button" onClick={() => {
          const s = newSeed();
          const rg = randomGradient(s);
          gs.setSeed(s);
          gs.replace(rg);
          setSel(rg.kind === 'mesh' ? rg.mesh[0].id : rg.stops[0].id);
        }} className={cn(toolbarSecondary, 'mt-3 w-full')}>
          <Dices className="w-4 h-4" /> Random
        </button>
        {gs.seed && <p className="mt-1.5 text-[12px] text-gray-500 dark:text-gray-400">Seed {gs.seed}</p>}
      </PanelSection>

      <PanelSection title="Animation" hint="Previewed live; the CSS includes the keyframes and turns motion off for people who ask for reduced motion.">
        <Choice
          value={gs.anim}
          options={[
            { value: 'none', label: 'None' },
            { value: 'rotate', label: 'Rotate', title: 'Turns the angle (linear and conic)' },
            { value: 'pan', label: 'Pan', title: 'Slides the gradient back and forth' },
          ]}
          onChange={(a) => gs.setAnim(a === 'rotate' && g.kind !== 'linear' && g.kind !== 'conic' ? 'pan' : a)}
        />
        {gs.anim === 'rotate' && g.kind !== 'linear' && g.kind !== 'conic' && <p className="text-[13px] text-gray-500">Rotate works with linear and conic gradients.</p>}
        {gs.anim !== 'none' && <RangeField id="gr-sec" label="Length" value={gs.seconds} min={2} max={30} unit="s" onChange={gs.setSeconds} />}
      </PanelSection>

      <PanelSection title="Export">
        <button type="button" onClick={() => void flash('css', css)} className={cn(toolbarSecondary, 'w-full')}>
          {copied === 'css' ? <Check className="w-4 h-4" /> : <Code2 className="w-4 h-4" />}
          {copied === 'css' ? 'Copied' : 'Copy CSS'}
        </button>
        <pre className="mt-2 max-h-40 overflow-auto rounded-xl bg-[#23222a] p-3 text-[11px] leading-relaxed text-white/90">{css}</pre>
        <p className="mt-1.5 text-[12px] text-gray-500 dark:text-gray-400">The first line works in every browser; the second uses the chosen blending where supported.</p>
        <div className="mt-3">
          <Choice label="Picture size" value={gs.size} options={SIZES} cols={4} onChange={gs.setSize} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={savePng} className={cn(toolbarPrimary, 'h-10 px-3')}>
            <Download className="w-4 h-4" /> PNG
          </button>
          <button type="button" disabled={!svg} onClick={() => svg && download(new Blob([svg], { type: 'image/svg+xml' }), `gradient-${W}x${H}.svg`)} className={toolbarSecondary} title={svg ? 'Download SVG' : 'SVG has no conic gradients'}>
            <Download className="w-4 h-4" /> SVG
          </button>
        </div>
        {svg ? (
          <button type="button" onClick={() => void flash('svg', svg)} className={cn(toolbarSecondary, 'mt-2 w-full')}>
            {copied === 'svg' ? <Check className="w-4 h-4" /> : <Code2 className="w-4 h-4" />}
            {copied === 'svg' ? 'Copied' : 'Copy SVG'}
          </button>
        ) : (
          <p className="mt-2 text-[12px] text-gray-500 dark:text-gray-400">SVG has no conic gradients, so use PNG or CSS for this one.</p>
        )}
      </PanelSection>
    </>
  );
};
