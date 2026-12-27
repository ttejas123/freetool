'use client';

/*
 * Accessibility: a contrast matrix for the whole palette, a pair checker with WCAG 2 results,
 * the smallest change that passes, colour vision simulation (also as a filter over the whole
 * canvas), and colours that become hard to tell apart.
 */
import React, { useMemo, useState } from 'react';
import { PanelSection, toolbarPrimary } from '@/components/tools/Editor';
import { Choice, Note } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { cn } from '@/lib/utils';
import { TARGETS, confusable, contrastMatrix, fixContrast, grade, targetRatio, type Target } from '../engine/a11y';
import { contrast } from '../engine/contrast';
import { VISIONS, simulate, svgMatrix, type Vision } from '../engine/cvd';
import { describeDelta } from '../engine/difference';
import { cssColor, toHex } from '../engine/format';
import type { Color } from '../engine/spaces';
import type { Swatch } from './PaletteStrip';

export interface AccessState {
  view: 'matrix' | 'vision';
  vision: Vision;
  severity: number;
  textId: string | null;
  bgId: string | null;
  target: Target;
  side: 'text' | 'background';
  limit: number;
}
export const useAccess = () => {
  const [s, setS] = useState<AccessState>({ view: 'matrix', vision: 'normal', severity: 100, textId: null, bgId: null, target: 'aa', side: 'text', limit: 8 });
  return { s, set: (p: Partial<AccessState>) => setS((x) => ({ ...x, ...p })) };
};
export type Access = ReturnType<typeof useAccess>;

/** Hidden SVG filter that shows the canvas as seen with a colour vision deficiency. */
export const CvdFilter = ({ vision, severity }: { vision: Vision; severity: number }) =>
  vision === 'normal' ? null : (
    <svg width="0" height="0" className="absolute" aria-hidden="true">
      <filter id="ft-cvd" colorInterpolationFilters="linearRGB">
        <feColorMatrix type="matrix" values={svgMatrix(vision, severity / 100)} />
      </filter>
    </svg>
  );

/* ---------- stage ---------- */

export const AccessStage = ({ ac, swatches, names, onPair }: { ac: Access; swatches: Swatch[]; names: string[]; onPair: (text: string, bg: string) => void }) => {
  const colors = swatches.map((s) => s.color);
  const m = useMemo(() => contrastMatrix(colors), [colors]);
  const pairs = useMemo(() => VISIONS.filter((v) => v.id !== 'normal').map((v) => ({ v, list: confusable(colors, v.id, ac.s.limit) })), [colors, ac.s.limit]);
  const n = swatches.length;
  return (
    <div className="absolute inset-0 overflow-auto bg-ft-mist/70 dark:bg-white/[0.03] p-3 sm:p-6">
      <div className="mb-3 inline-flex rounded-lg bg-white dark:bg-[#1a1a1f] p-0.5 ring-1 ring-black/10">
        {(
          [
            ['matrix', 'Contrast grid'],
            ['vision', 'Colour vision'],
          ] as const
        ).map(([v, l]) => (
          <button key={v} type="button" aria-pressed={ac.s.view === v} onClick={() => ac.set({ view: v })} className={cn('h-8 rounded-md px-3 text-[13px] font-medium', ac.s.view === v ? 'bg-ft-lilac text-ft-purple dark:bg-ft-purple/25 dark:text-white' : 'text-gray-600 dark:text-gray-300')}>
            {l}
          </button>
        ))}
      </div>
      {ac.s.view === 'matrix' ? (
        <div className="rounded-xl bg-white dark:bg-[#141418] p-3 ring-1 ring-black/5 overflow-auto">
          <table className="border-separate border-spacing-1" style={{ minWidth: 80 + n * 64 }}>
            <thead>
              <tr>
                <th className="text-left text-[11px] font-medium text-gray-500 dark:text-gray-400 w-20">Text ↓ / Background →</th>
                {swatches.map((s, j) => (
                  <th key={s.id} className="p-0">
                    <span className="block h-5 rounded ring-1 ring-black/10" style={{ background: cssColor(s.color) }} title={names[j]} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {swatches.map((fg, i) => (
                <tr key={fg.id}>
                  <th className="p-0 pr-1">
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-ft-ink dark:text-white">
                      <span className="w-4 h-4 shrink-0 rounded ring-1 ring-black/10" style={{ background: cssColor(fg.color) }} />
                      <span className="truncate max-w-[3.5rem]">{names[i]}</span>
                    </span>
                  </th>
                  {swatches.map((bg, j) => {
                    const r = m[i][j];
                    const on = ac.s.textId === fg.id && ac.s.bgId === bg.id;
                    return (
                      <td key={bg.id} className="p-0">
                        {i === j ? (
                          <span className="block h-14 rounded-md bg-gray-50 dark:bg-white/5" />
                        ) : (
                          <button type="button" onClick={() => onPair(fg.id, bg.id)} aria-pressed={on} aria-label={`${toHex(fg.color)} on ${toHex(bg.color)}: ${r.toFixed(2)} to 1, ${grade(r)}`} className={cn('w-full h-14 rounded-md flex flex-col items-center justify-center gap-0.5 ring-1 ring-black/5', r < 3 && 'opacity-60', on && 'ring-2 ring-ft-purple')} style={{ background: cssColor(bg.color), color: cssColor(fg.color) }}>
                            <span className="text-[15px] font-bold leading-none">Aa</span>
                            <span className="rounded bg-white/90 px-1 text-[10px] font-semibold tabular-nums text-ft-ink">{r.toFixed(1)}</span>
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[12px] text-gray-500 dark:text-gray-400">WCAG 2: 4.5 for body text (AA), 7 enhanced (AAA), 3 for large text and for icons and borders. Faded cells are below 3. Click a cell to check and fix it.</p>
        </div>
      ) : (
        <div className="rounded-xl bg-white dark:bg-[#141418] p-3 sm:p-4 ring-1 ring-black/5 space-y-3">
          {VISIONS.map((v) => (
            <div key={v.id}>
              <p className="mb-1 text-[13px] font-medium text-ft-ink dark:text-white">
                {v.name}
                {v.note && <span className="font-normal text-gray-500 dark:text-gray-400"> · {v.note}</span>}
              </p>
              <div className="flex h-12 rounded-lg overflow-hidden ring-1 ring-black/5">
                {colors.map((c, i) => (
                  <span key={i} className="flex-1" style={{ background: cssColor(simulate(c, v.id, ac.s.severity / 100)) }} title={toHex(simulate(c, v.id, ac.s.severity / 100))} />
                ))}
              </div>
              {v.id !== 'normal' && (
                <p className="mt-1 text-[12px] text-gray-500 dark:text-gray-400">
                  {(() => {
                    const list = pairs.find((p) => p.v.id === v.id)!.list;
                    return list.length ? `Hard to tell apart: ${list.map((p) => `${names[p.a]} and ${names[p.b]}`).join(', ')}.` : 'No pairs become hard to tell apart.';
                  })()}
                </p>
              )}
            </div>
          ))}
          <p className="text-[12px] text-gray-500 dark:text-gray-400">Simulation: Machado, Oliveira and Fernandes (2009). It is a model; real colour vision varies.</p>
        </div>
      )}
    </div>
  );
};

/* ---------- panel ---------- */

const SwatchRow = ({ swatches, value, onChange, label }: { swatches: Swatch[]; value: string; onChange: (id: string) => void; label: string }) => (
  <div className="mb-3">
    <p className="mb-1.5 text-[13px] text-gray-500 dark:text-gray-400">{label}</p>
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {swatches.map((s) => (
        <button key={s.id} type="button" aria-pressed={value === s.id} aria-label={`${label}: ${toHex(s.color)}`} onClick={() => onChange(s.id)} className={cn('w-8 h-8 rounded-md ring-1 ring-black/10', value === s.id && 'ring-2 ring-ft-purple ring-offset-2 ring-offset-white dark:ring-offset-[#0b0b0b]')} style={{ background: cssColor(s.color) }} />
      ))}
    </div>
  </div>
);

export const AccessPanel = ({ ac, swatches, names, textId, bgId, onApply }: { ac: Access; swatches: Swatch[]; names: string[]; textId: string; bgId: string; onApply: (id: string, c: Color) => void }) => {
  const { s, set } = ac;
  const fg = swatches.find((x) => x.id === textId)!;
  const bg = swatches.find((x) => x.id === bgId)!;
  const r = contrast(fg.color, bg.color);
  const fix = s.side === 'text' ? fixContrast(fg.color, bg.color, targetRatio(s.target), 'text') : fixContrast(bg.color, fg.color, targetRatio(s.target), 'background');
  const changed = s.side === 'text' ? fg : bg;
  const confused = useMemo(() => (s.vision === 'normal' ? [] : confusable(swatches.map((x) => x.color), s.vision, s.limit, s.severity / 100)), [swatches, s.vision, s.limit, s.severity]);

  return (
    <>
      <PanelSection title="Check a pair">
        <SwatchRow label="Text" swatches={swatches} value={textId} onChange={(id) => set({ textId: id })} />
        <SwatchRow label="Background" swatches={swatches} value={bgId} onChange={(id) => set({ bgId: id })} />
        <div className="rounded-xl border border-gray-200 dark:border-white/10 overflow-hidden">
          <div className="px-4 py-3" style={{ background: cssColor(bg.color), color: cssColor(fg.color) }}>
            <p className="text-[18px] font-bold leading-tight">Large heading</p>
            <p className="text-[14px]">Body text looks like this.</p>
          </div>
          <div className="px-4 py-3">
            <p className="text-2xl font-semibold tracking-[-0.03em] text-ft-ink dark:text-white tabular-nums">{r.toFixed(2)}:1</p>
            <ul className="mt-2 space-y-1">
              {TARGETS.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="text-gray-600 dark:text-gray-300">
                    {t.label} <span className="text-gray-400">· {t.use}</span>
                  </span>
                  <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold', r >= t.ratio ? 'bg-ft-lime text-[#2f5d12]' : 'bg-ft-pink text-[#9d174d]')}>
                    {r >= t.ratio ? 'Pass' : 'Fail'} · {t.ratio}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </PanelSection>

      <PanelSection title="Fix it" hint="Finds the closest colour that passes: only lightness changes, the hue stays.">
        <Choice value={s.target} options={TARGETS.map((t) => ({ value: t.id, label: t.label, title: `${t.use}: ${t.ratio}:1` }))} cols={2} onChange={(target) => set({ target })} />
        <Choice
          label="Change"
          value={s.side}
          options={[
            { value: 'text', label: 'Text colour' },
            { value: 'background', label: 'Background' },
          ]}
          onChange={(side) => set({ side })}
        />
        {!fix ? (
          <Note tone="warn">No lightness of this colour reaches {targetRatio(s.target)}:1 here. Try changing the other colour.</Note>
        ) : fix.delta === 0 ? (
          <p className="text-sm text-gray-600 dark:text-gray-300">This pair already passes.</p>
        ) : (
          <div className="flex items-center gap-3">
            <span className="flex">
              <span className="w-9 h-9 rounded-l-lg" style={{ background: cssColor(changed.color) }} title="Now" />
              <span className="w-9 h-9 rounded-r-lg" style={{ background: cssColor(fix.color) }} title="Suggested" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-mono text-[13px] font-semibold text-ft-ink dark:text-white">{toHex(fix.color).toUpperCase()}</span>
              <span className="block text-[12px] text-gray-500 dark:text-gray-400">
                {fix.direction === 'lighter' ? 'Lighter' : 'Darker'}, {fix.ratio.toFixed(2)}:1 · {describeDelta(fix.delta).toLowerCase()} (ΔE {fix.delta.toFixed(1)})
              </span>
            </span>
            <button type="button" onClick={() => onApply(changed.id, fix.color)} className={cn(toolbarPrimary, 'h-9 px-3')}>
              Apply
            </button>
          </div>
        )}
      </PanelSection>

      <PanelSection title="See it as" hint="Shows the whole canvas, previews included, as seen with a colour vision deficiency.">
        <Choice value={s.vision} options={VISIONS.map((v) => ({ value: v.id, label: { normal: 'Typical', protan: 'Protan', deutan: 'Deutan', tritan: 'Tritan', achroma: 'No colour' }[v.id], title: v.note || v.name }))} cols={3} onChange={(vision) => set({ vision })} />
        {s.vision !== 'normal' && <RangeField id="ac-sev" label="Strength" value={s.severity} min={10} max={100} step={10} unit="%" hint="Lower values model the milder forms (anomalous trichromacy)." onChange={(severity) => set({ severity })} />}
        {s.vision !== 'normal' && (
          <>
            <RangeField id="ac-lim" label="Too alike below" value={s.limit} min={3} max={20} unit=" ΔE" hint="Pairs closer than this (CIEDE2000) under the simulation, but not with typical vision." onChange={(limit) => set({ limit })} />
            <p className="text-[13px] text-gray-600 dark:text-gray-300">{confused.length ? `Hard to tell apart: ${confused.map((p) => `${names[p.a]} and ${names[p.b]}`).join(', ')}. Use a lightness difference, labels or patterns as well.` : 'No pairs become hard to tell apart.'}</p>
          </>
        )}
      </PanelSection>

      <PanelSection>
        <Note>Passing contrast checks does not by itself make a design accessible. Also check text size, focus states, and that colour is never the only way information is shown.</Note>
      </PanelSection>
    </>
  );
};
