'use client';

/* Shades and tints: 50–950 scales for every palette colour (plus neutral and semantic scales), tints, shades, tones, saturation, lightness and steps between two colours. */
import React, { useMemo, useState } from 'react';
import { Check, Code2 } from 'lucide-react';
import { PanelSection, toolbarSecondary } from '@/components/tools/Editor';
import { Choice, Toggle } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { SelectField } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { bestText, BLACK, WHITE } from '../engine/contrast';
import { cssColor, formatColor, toHex } from '../engine/format';
import type { Gamut } from '../engine/gamut';
import type { HueMode, MixSpace } from '../engine/mix';
import { betweenScale, darkVariant, neutralScale, semanticScale, simpleScale, tonalScale, type Scale, type Semantic, type SimpleScale } from '../engine/scales';
import type { Color } from '../engine/spaces';
import { ContrastRow, copyText } from './ColorDetails';
import type { Swatch } from './PaletteStrip';

export type ShadeKind = 'steps' | SimpleScale | 'between';
export interface ShadeState {
  kind: ShadeKind;
  n: number;
  anchor: boolean;
  hueShift: number;
  chroma: number;
  gamut: Gamut;
  neutral: boolean;
  tint: number;
  semantic: boolean;
  harmony: number;
  theme: 'light' | 'dark';
  otherId: string | null;
  space: MixSpace;
  hue: HueMode;
}
const DEFAULT: ShadeState = { kind: 'steps', n: 9, anchor: true, hueShift: 0, chroma: 100, gamut: 'srgb', neutral: true, tint: 30, semantic: false, harmony: 0, theme: 'light', otherId: null, space: 'oklab', hue: 'shorter' };

export interface ShadeRow {
  key: string;
  name: string;
  scale: Scale;
}
export interface ShadeCell {
  row: string;
  i: number;
}

export const useShades = () => {
  const [s, setS] = useState<ShadeState>(DEFAULT);
  const [cell, setCell] = useState<ShadeCell | null>(null);
  return { s, set: (p: Partial<ShadeState>) => setS((x) => ({ ...x, ...p })), cell, setCell };
};
export type Shades = ReturnType<typeof useShades>;

/** A CSS-friendly name: "Primary" → "primary", "near royalblue" → "royalblue". */
export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/^near /, '')
    .replace(/ · .*/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'color';
export const uniqueNames = (names: string[]) => {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const k = seen.get(n) ?? 0;
    seen.set(n, k + 1);
    return k ? `${n}-${k + 1}` : n;
  });
};

export const buildRows = (s: ShadeState, swatches: Swatch[], names: string[], selected: Swatch, brand: Color): ShadeRow[] => {
  const theme = (x: Scale) => (s.theme === 'dark' ? darkVariant(x, s.gamut) : x);
  if (s.kind === 'between') {
    const other = swatches.find((x) => x.id === s.otherId && x.id !== selected.id) ?? swatches.find((x) => x.id !== selected.id) ?? selected;
    return [{ key: 'between', name: 'between', scale: betweenScale(selected.color, other.color, s.n, s.space, s.hue, s.gamut) }];
  }
  const rows: ShadeRow[] = swatches.map((sw, i) => ({
    key: sw.id,
    name: names[i],
    scale: s.kind === 'steps' ? theme(tonalScale(sw.color, { anchor: s.anchor, hueShift: s.hueShift, chroma: s.chroma / 100, gamut: s.gamut })) : simpleScale(sw.color, s.kind as SimpleScale, s.n, s.gamut),
  }));
  if (s.kind === 'steps') {
    if (s.neutral) rows.push({ key: 'neutral', name: 'neutral', scale: theme(neutralScale(brand, s.tint / 100, s.gamut)) });
    if (s.semantic) (['success', 'warning', 'error', 'info'] as Semantic[]).forEach((k) => rows.push({ key: k, name: k, scale: theme(semanticScale(k, brand, s.harmony / 100, s.gamut)) }));
  }
  return rows;
};

/* ---------- stage ---------- */

export const ShadesStage = ({ rows, cell, onCell }: { rows: ShadeRow[]; cell: ShadeCell | null; onCell: (c: ShadeCell) => void }) => {
  const names = rows[0]?.scale.names ?? [];
  return (
    <div className="absolute inset-0 overflow-auto bg-ft-mist/70 dark:bg-white/[0.03] p-3 sm:p-6">
      <div className="min-w-[640px] rounded-xl bg-white dark:bg-[#141418] p-3 sm:p-4 ring-1 ring-black/5">
        <div className="flex items-center gap-1 pl-[7.5rem] pb-1.5">
          {names.map((n) => (
            <span key={String(n)} className="flex-1 text-center text-[11px] font-medium text-gray-500 dark:text-gray-400">
              {n}
            </span>
          ))}
        </div>
        <div className="space-y-1.5">
          {rows.map((r) => (
            <div key={r.key} className="flex items-center gap-1">
              <span className="w-[7rem] mr-2 shrink-0 truncate text-[13px] font-medium text-ft-ink dark:text-white" title={r.name}>
                {r.name}
              </span>
              {r.scale.colors.map((c, i) => {
                const on = cell?.row === r.key && cell.i === i;
                const light = bestText(c) === WHITE;
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => onCell({ row: r.key, i })}
                    aria-pressed={on}
                    aria-label={`${r.name} ${r.scale.names[i]}: ${toHex(c)}`}
                    className={cn('relative flex-1 h-12 rounded-md flex items-end justify-center pb-1 font-mono text-[10px] transition-transform', on ? 'ring-2 ring-ft-purple ring-offset-2 ring-offset-white dark:ring-offset-[#141418] z-10' : 'hover:scale-[1.04]', light ? 'text-white/85' : 'text-black/60')}
                    style={{ background: cssColor(c) }}
                  >
                    {r.scale.anchor === i && <span aria-hidden="true" className={cn('absolute top-1 w-1.5 h-1.5 rounded-full', light ? 'bg-white' : 'bg-black/70')} title="Your colour" />}
                    <span className="hidden xl:inline">{toHex(c, false).slice(1).toUpperCase()}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <p className="mt-3 text-[12px] text-gray-500 dark:text-gray-400">A dot marks your own colour. Click a shade to see and use it.</p>
      </div>
    </div>
  );
};

/* ---------- panel ---------- */

const KINDS: { value: ShadeKind; label: string; title: string }[] = [
  { value: 'steps', label: '50–950', title: 'Eleven steps from palest (50) to deepest (950), as in Tailwind' },
  { value: 'tints', label: 'Tints', title: 'Mixed with white' },
  { value: 'shades', label: 'Shades', title: 'Mixed with black' },
  { value: 'tones', label: 'Tones', title: 'Mixed with grey: less colour, same lightness' },
  { value: 'saturation', label: 'Saturation', title: 'From grey to the most colourful the screen can show' },
  { value: 'lightness', label: 'Lightness', title: 'Even lightness steps with the same colour' },
  { value: 'between', label: 'Between', title: 'Even steps between the selected colour and another' },
];

type ExportFormat = 'css' | 'tw3' | 'tw4' | 'json';
export const scaleExport = (rows: ShadeRow[], f: ExportFormat) => {
  const v = (c: Color) => cssColor(c);
  if (f === 'css') return ':root {\n' + rows.map((r) => r.scale.colors.map((c, i) => `  --${r.name}-${r.scale.names[i]}: ${v(c)};`).join('\n')).join('\n\n') + '\n}';
  if (f === 'tw4') return '@theme {\n' + rows.map((r) => r.scale.colors.map((c, i) => `  --color-${r.name}-${r.scale.names[i]}: ${formatColor(c, 'oklch')};`).join('\n')).join('\n\n') + '\n}';
  if (f === 'tw3') return '// tailwind.config.js → theme.extend.colors\ncolors: {\n' + rows.map((r) => `  '${r.name}': {\n` + r.scale.colors.map((c, i) => `    ${r.scale.names[i]}: '${v(c)}',`).join('\n') + '\n  },').join('\n') + '\n}';
  return JSON.stringify(Object.fromEntries(rows.map((r) => [r.name, Object.fromEntries(r.scale.colors.map((c, i) => [String(r.scale.names[i]), v(c)]))])), null, 2);
};

export const ShadesPanel = ({ sh, rows, swatches, selected, onAdd, onReplace }: { sh: Shades; rows: ShadeRow[]; swatches: Swatch[]; selected: Swatch; onAdd: (c: Color) => void; onReplace: (c: Color) => void }) => {
  const { s, set, cell } = sh;
  const [fmt, setFmt] = useState<ExportFormat>('css');
  const [copied, setCopied] = useState<string | null>(null);
  const picked = useMemo(() => {
    const r = rows.find((x) => x.key === cell?.row);
    return r && cell && r.scale.colors[cell.i] ? { color: r.scale.colors[cell.i], name: `${r.name}-${r.scale.names[cell.i]}` } : null;
  }, [rows, cell]);
  const flash = async (key: string, text: string) => {
    if (await copyText(text)) {
      setCopied(key);
      setTimeout(() => setCopied(null), 1400);
    }
  };
  const text = scaleExport(rows, fmt);

  return (
    <>
      <PanelSection title="Kind" hint="Scales use OKLCH, so each step looks evenly lighter or darker.">
        <Choice value={s.kind} options={KINDS} cols={4} onChange={(kind) => set({ kind })} />
      </PanelSection>

      <PanelSection title="Settings">
        {s.kind === 'steps' ? (
          <>
            <Toggle label="Keep my exact colour" checked={s.anchor} onChange={(anchor) => set({ anchor })} hint="Your colour becomes the nearest step; the other steps fit around it." />
            <RangeField id="sh-hue" label="Hue shift" value={s.hueShift} min={-40} max={40} unit="°" hint="Turns the hue a little from dark to light steps, like warm highlights and cool shadows." onChange={(hueShift) => set({ hueShift })} />
            <RangeField id="sh-chroma" label="Colourfulness" value={s.chroma} min={30} max={150} unit="%" onChange={(chroma) => set({ chroma })} />
            <Choice
              label="Theme"
              value={s.theme}
              options={[
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark', title: '50 is the darkest step, for dark themes' },
              ]}
              onChange={(theme) => set({ theme })}
            />
            <Toggle label="Neutral scale" checked={s.neutral} onChange={(neutral) => set({ neutral })} hint="Greys with a touch of your main colour, for text, borders and backgrounds." />
            {s.neutral && <RangeField id="sh-tint" label="Neutral tint" value={s.tint} min={0} max={100} unit="%" onChange={(tint) => set({ tint })} />}
            <Toggle label="Success, warning, error, info" checked={s.semantic} onChange={(semantic) => set({ semantic })} />
            {s.semantic && <RangeField id="sh-harm" label="Match my colours" value={s.harmony} min={0} max={100} unit="%" hint="Turns the status hues up to 15° towards your main colour, keeping their meaning." onChange={(harmony) => set({ harmony })} />}
          </>
        ) : (
          <RangeField id="sh-n" label="Steps" value={s.n} min={3} max={15} onChange={(n) => set({ n })} />
        )}
        {s.kind === 'between' && (
          <div className="mt-2">
            <p className="mb-1.5 text-[14px] text-gray-600 dark:text-gray-300">From the selected colour to</p>
            <div className="flex flex-wrap gap-1.5">
              {swatches
                .filter((x) => x.id !== selected.id)
                .map((x) => {
                  const on = (s.otherId ?? swatches.find((y) => y.id !== selected.id)?.id) === x.id;
                  return <button key={x.id} type="button" onClick={() => set({ otherId: x.id })} aria-pressed={on} aria-label={toHex(x.color)} className={cn('w-8 h-8 rounded-md ring-1 ring-black/10', on && 'ring-2 ring-ft-purple ring-offset-2')} style={{ background: toHex(x.color) }} />;
                })}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <SelectField
                id="sh-space"
                value={s.space}
                onChange={(v) => set({ space: v as MixSpace })}
                options={[
                  { value: 'oklab', label: 'OKLab (even)' },
                  { value: 'oklch', label: 'OKLCH' },
                  { value: 'lab', label: 'Lab' },
                  { value: 'lch', label: 'LCH' },
                  { value: 'srgb', label: 'sRGB' },
                  { value: 'srgb-linear', label: 'Linear sRGB' },
                  { value: 'hsl', label: 'HSL' },
                ]}
              />
              <SelectField
                id="sh-huemode"
                value={s.hue}
                onChange={(v) => set({ hue: v as HueMode })}
                options={[
                  { value: 'shorter', label: 'Short way round' },
                  { value: 'longer', label: 'Long way round' },
                  { value: 'increasing', label: 'Hue up' },
                  { value: 'decreasing', label: 'Hue down' },
                ]}
              />
            </div>
          </div>
        )}
        <Choice
          label="Screens"
          value={s.gamut}
          options={[
            { value: 'srgb', label: 'Every screen', title: 'sRGB' },
            { value: 'display-p3', label: 'Wide (P3)', title: 'Lets steps use the extra colour of P3 screens' },
          ]}
          onChange={(gamut) => set({ gamut })}
        />
      </PanelSection>

      <PanelSection title="Selected shade">
        {picked ? (
          <>
            <div className="flex items-center gap-3">
              <span className="w-11 h-11 rounded-xl ring-1 ring-black/10" style={{ background: cssColor(picked.color) }} />
              <span className="min-w-0">
                <span className="block text-[13px] text-gray-500 dark:text-gray-400">{picked.name}</span>
                <span className="block font-mono text-sm font-semibold text-ft-ink dark:text-white truncate">{toHex(picked.color).toUpperCase()}</span>
              </span>
              <button type="button" onClick={() => void flash('one', toHex(picked.color))} className="ml-auto w-9 h-9 grid place-items-center rounded-lg text-gray-500 hover:bg-ft-mist" aria-label="Copy HEX">
                {copied === 'one' ? <Check className="w-4 h-4" /> : <Code2 className="w-4 h-4" />}
              </button>
            </div>
            <ContrastRow fg={picked.color} bg={WHITE} label="On white" />
            <ContrastRow fg={picked.color} bg={BLACK} label="On black" />
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => onAdd(picked.color)} className={toolbarSecondary}>
                Add to palette
              </button>
              <button type="button" onClick={() => onReplace(picked.color)} className={toolbarSecondary}>
                Replace selected
              </button>
            </div>
          </>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">Click a shade on the canvas.</p>
        )}
      </PanelSection>

      <PanelSection title="Copy the scales">
        <Choice
          value={fmt}
          options={[
            { value: 'css', label: 'CSS' },
            { value: 'tw3', label: 'Tailwind 3', title: 'colors object for tailwind.config.js' },
            { value: 'tw4', label: 'Tailwind 4', title: '@theme variables in OKLCH' },
            { value: 'json', label: 'JSON' },
          ]}
          onChange={setFmt}
        />
        <button type="button" onClick={() => void flash('all', text)} className={cn(toolbarSecondary, 'w-full')}>
          {copied === 'all' ? <Check className="w-4 h-4" /> : <Code2 className="w-4 h-4" />}
          {copied === 'all' ? 'Copied' : 'Copy'}
        </button>
        <pre className="mt-3 max-h-48 overflow-auto rounded-xl bg-[#23222a] p-4 text-[12px] leading-relaxed text-white/90">{text}</pre>
      </PanelSection>
    </>
  );
};
