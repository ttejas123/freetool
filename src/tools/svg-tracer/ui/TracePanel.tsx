'use client';

/* "Trace" tab: automatic settings, the 15 modes, Basic and Advanced settings, saved presets. */
import { useState } from 'react';
import { ChevronDown, Save, Sparkles, Trash2 } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import type { TraceSettings } from '../core/types';
import type { Analysis } from '../core/analyze';
import { LIMITS, MODES, modeById, unsupported, type ModeId } from '../core/modes';
import { Choice, Note, Range, ResetButton, Toggle, smallButton } from './controls';

export interface Preset {
  name: string;
  settings: TraceSettings;
}

export const TracePanel = ({
  s,
  set,
  mode,
  onMode,
  analysis,
  onAuto,
  onReset,
  presets,
  onSavePreset,
  onLoadPreset,
  onDeletePreset,
  traceSize,
}: {
  s: TraceSettings;
  set: (patch: Partial<TraceSettings>) => void;
  mode: ModeId | null;
  onMode: (id: ModeId) => void;
  analysis: Analysis | null;
  onAuto: () => void;
  onReset: () => void;
  presets: Preset[];
  onSavePreset: (name: string) => void;
  onLoadPreset: (p: Preset) => void;
  onDeletePreset: (name: string) => void;
  traceSize: { w: number; h: number } | null;
}) => {
  const [advanced, setAdvanced] = useState(false);
  const [name, setName] = useState('');
  const no = unsupported(s);
  const L = LIMITS;
  const bwLike = s.engine === 'outline' || s.engine === 'centerline' || s.colorMode === 'bw';
  const current = mode ? modeById(mode) : null;

  return (
    <>
      <PanelSection
        title="Automatic settings"
        action={
          <button type="button" onClick={onAuto} disabled={!analysis} className={cn(smallButton, 'h-8')}>
            <Sparkles className="w-4 h-4" /> Apply
          </button>
        }
      >
        {analysis ? (
          <div className="text-[13px] text-gray-600 dark:text-gray-300">
            <p>
              Suggested mode: <strong className="text-ft-ink dark:text-white">{modeById(analysis.mode)?.label}</strong>
            </p>
            <ul className="mt-1 list-disc pl-4 space-y-0.5 text-gray-500 dark:text-gray-400">
              {analysis.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <p className="mt-1.5 text-gray-400">Measured from the image&apos;s colours, edges and noise.</p>
          </div>
        ) : (
          <p className="text-[13px] text-gray-500 dark:text-gray-400">Open an image to get suggestions.</p>
        )}
      </PanelSection>

      <PanelSection title="Mode" hint={current ? current.hint : 'Custom settings'}>
        <div className="grid grid-cols-2 gap-1.5">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onMode(m.id)}
              aria-pressed={mode === m.id}
              title={m.hint}
              className={cn(
                'h-10 rounded-lg border px-2.5 text-left text-[13px] font-medium truncate transition-colors',
                mode === m.id ? 'border-ft-purple bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet dark:border-ft-violet' : 'border-gray-200 text-gray-700 hover:border-gray-900 dark:border-white/15 dark:text-gray-300 dark:hover:border-white',
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
        {mode === 'photo' && (
          <div className="mt-3">
            <Note tone="warn">Photos become thousands of small shapes: files get large and editing is slow. For a clean result, posterize first or use fewer colours.</Note>
          </div>
        )}
      </PanelSection>

      <PanelSection title="Basic" action={<ResetButton onClick={onReset} label="Reset settings" />}>
        <div className="-my-2">
          {bwLike ? (
            <>
              <Choice
                label="Threshold"
                value={s.thresholdMethod}
                onChange={(v) => set({ thresholdMethod: v })}
                options={[
                  { value: 'otsu', label: 'Automatic', title: 'Otsu: picks the cut-off that best separates ink from background' },
                  { value: 'fixed', label: 'Fixed', title: 'One brightness cut-off for the whole image' },
                  { value: 'adaptive', label: 'Adaptive', title: 'Compares each pixel with its neighbourhood; copes with shadows and uneven paper' },
                ]}
              />
              <Range id="st-threshold" label="Brightness threshold" value={s.threshold} {...L.threshold} onChange={(v) => set({ threshold: v })} why={no.threshold} />
            </>
          ) : (
            <Range id="st-colors" label="Number of colours" value={s.colors} {...L.colors} onChange={(v) => set({ colors: v })} why={no.colors} hint={s.engine === 'pixel' ? 'Pixel art keeps every exact colour up to this many' : undefined} />
          )}
          {s.engine === 'regions' && (
            <Choice
              label="Colours"
              value={s.colorMode}
              onChange={(v) => set({ colorMode: v })}
              options={[
                { value: 'color', label: 'Colour' },
                { value: 'gray', label: 'Grayscale' },
                { value: 'bw', label: 'Black & white' },
              ]}
            />
          )}
          <Range id="st-detail" label="Detail" value={s.detail} {...L.detail} unit="px" onChange={(v) => set({ detail: v })} hint={traceSize ? `Traced at ${traceSize.w}×${traceSize.h} px (longest side up to ${s.detail} px)` : 'Longest side the image is traced at'} />
          <Range id="st-smoothing" label="Curve smoothing" value={s.smoothing} {...L.smoothing} onChange={(v) => set({ smoothing: v })} why={no.smoothing} hint={s.smoothing === 0 ? 'Off: straight lines between corners' : undefined} />
          <Range id="st-minarea" label={s.engine === 'centerline' ? 'Minimum line size' : 'Minimum object area'} value={s.minArea} {...L.minArea} unit="px²" onChange={(v) => set({ minArea: v })} why={no.minArea} hint="Smaller specks are dropped" />
          {(s.engine === 'outline' || s.engine === 'centerline') && (
            <Range id="st-stroke" label="Stroke width" value={s.strokeWidth} {...L.strokeWidth} unit="px" onChange={(v) => set({ strokeWidth: v })} why={no.strokeWidth} hint={s.strokeWidth === 0 ? 'Automatic: matches the thickness of the lines' : undefined} />
          )}
          <Toggle label="Invert" checked={s.invert} onChange={(v) => set({ invert: v })} hint={bwLike ? 'Trace light lines on a dark background' : 'Write the opposite colours'} />
        </div>
      </PanelSection>

      <section className="py-4 border-b border-gray-100 dark:border-white/10">
        <button type="button" onClick={() => setAdvanced((a) => !a)} aria-expanded={advanced} className="w-full flex items-center justify-between text-base font-semibold tracking-[-0.02em] text-ft-ink dark:text-white">
          Advanced
          <ChevronDown className={cn('w-4 h-4 transition-transform', advanced && 'rotate-180')} />
        </button>
        {advanced && (
          <div className="mt-2">
            <p className="pt-2 text-[12px] font-semibold uppercase tracking-wide text-gray-400">Engine</p>
            <Choice
              value={s.engine}
              onChange={(v) => set({ engine: v, ...(v !== 'regions' ? { colorMode: 'bw' as const } : {}) })}
              cols={2}
              options={[
                { value: 'regions', label: 'Filled shapes', title: 'Shapes per colour, traced along their edges' },
                { value: 'outline', label: 'Outline', title: 'Edges of dark shapes as strokes' },
                { value: 'centerline', label: 'Centerline', title: 'One stroke down the middle of each line' },
                { value: 'pixel', label: 'Pixel grid', title: 'Exact pixel squares' },
              ]}
            />
            <p className="pt-3 text-[12px] font-semibold uppercase tracking-wide text-gray-400">Colour</p>
            <Range id="st-precision-c" label="Colour precision" value={s.colorPrecision} {...L.colorPrecision} unit="bit" onChange={(v) => set({ colorPrecision: v })} why={no.colorPrecision} hint="Lower merges near-identical shades before grouping" />
            <Range id="st-merge" label="Colour merging tolerance" value={s.colorMerge} {...L.colorMerge} onChange={(v) => set({ colorMerge: v })} why={no.colorMerge} />
            <Range id="st-alpha-t" label="Alpha threshold" value={s.alphaThreshold} {...L.alphaThreshold} onChange={(v) => set({ alphaThreshold: v })} why={no.alphaThreshold} hint="Pixels less opaque than this count as transparent" />
            <Toggle label="Preserve transparency" checked={s.transparency} onChange={(v) => set({ transparency: v })} hint={s.transparency ? 'Transparent areas stay empty' : 'Transparent areas are traced as white'} />
            <Toggle label="Leave out the background" checked={s.dropBackground} onChange={(v) => set({ dropBackground: v })} why={no.dropBackground} hint="Skips the colour that fills the image edge" />

            <p className="pt-3 text-[12px] font-semibold uppercase tracking-wide text-gray-400">Threshold</p>
            <Range id="st-window" label="Adaptive window" value={s.adaptiveWindow} {...L.adaptiveWindow} unit="px" onChange={(v) => set({ adaptiveWindow: v % 2 ? v : v + 1 })} why={no.adaptiveWindow} />
            <Range id="st-contrast-s" label="Contrast sensitivity" value={s.contrastSensitivity} {...L.contrastSensitivity} onChange={(v) => set({ contrastSensitivity: v })} why={no.contrastSensitivity} hint="How much darker than its surroundings a pixel must be" />

            <p className="pt-3 text-[12px] font-semibold uppercase tracking-wide text-gray-400">Shapes</p>
            <Range id="st-corner" label="Corner threshold" value={s.cornerThreshold} {...L.cornerThreshold} unit="°" onChange={(v) => set({ cornerThreshold: v })} why={no.cornerThreshold} hint="Turns sharper than this stay as corners" />
            <Range id="st-fit" label="Path fitting tolerance" value={s.fitTolerance} {...L.fitTolerance} unit="px" onChange={(v) => set({ fitTolerance: v })} why={no.fitTolerance} hint="How far curves may stray from the pixel edge" />
            <Range id="st-nodes" label="Node reduction" value={s.nodeReduction} {...L.nodeReduction} unit="px" onChange={(v) => set({ nodeReduction: v })} why={no.nodeReduction} />
            <Range id="st-noise" label="Noise filtering" value={s.noise} {...L.noise} onChange={(v) => set({ noise: v })} why={no.noise} hint="Majority filter passes on the colour map" />
            <Range id="st-gap" label="Gap closing" value={s.gapClose} {...L.gapClose} unit="px" onChange={(v) => set({ gapClose: v })} why={no.gapClose} />
            <Toggle label="Preserve interior holes" checked={s.holes} onChange={(v) => set({ holes: v })} why={no.holes} />
            <Choice
              label="Layers"
              value={s.layering}
              onChange={(v) => set({ layering: v })}
              why={no.layering}
              options={[
                { value: 'stacked', label: 'Stacked', title: 'Each colour also covers the ones above it: no hairline gaps' },
                { value: 'cutout', label: 'Cut-out', title: 'Each colour only its own area: easier to edit, may show hairlines' },
              ]}
            />

            <p className="pt-3 text-[12px] font-semibold uppercase tracking-wide text-gray-400">Output</p>
            <Range id="st-precision" label="Path precision" value={s.precision} {...L.precision} unit="dp" onChange={(v) => set({ precision: v })} hint="Decimal places in the path data" />
            <Range id="st-max" label="Maximum path complexity" value={s.maxNodes} {...L.maxNodes} onChange={(v) => set({ maxNodes: v })} why={no.maxNodes} hint={s.maxNodes === 0 ? 'No limit' : `Paths with more than ${s.maxNodes} nodes are simplified further`} />
            {(s.engine === 'outline' || s.engine === 'centerline') ? null : (
              <Range id="st-stroke-a" label="Stroke width" value={s.strokeWidth} {...L.strokeWidth} unit="px" onChange={(v) => set({ strokeWidth: v })} why={no.strokeWidth} />
            )}
          </div>
        )}
      </section>

      <PanelSection title="My presets" hint="Saved in this browser">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            onSavePreset(name.trim().slice(0, 40));
            setName('');
          }}
        >
          <label htmlFor="st-preset-name" className="sr-only">
            Preset name
          </label>
          <input id="st-preset-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name these settings" maxLength={40} className={cn(fieldClass, 'h-10 text-sm')} />
          <button type="submit" className={cn(smallButton, 'h-10 shrink-0')} disabled={!name.trim()}>
            <Save className="w-4 h-4" /> Save
          </button>
        </form>
        {presets.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {presets.map((p) => (
              <li key={p.name} className="flex items-center gap-2">
                <button type="button" onClick={() => onLoadPreset(p)} className={cn(smallButton, 'flex-1 justify-start truncate')} title="Use these settings">
                  {p.name}
                </button>
                <button type="button" onClick={() => onDeletePreset(p.name)} className={cn(smallButton, 'w-9 px-0')} aria-label={`Delete preset ${p.name}`} title="Delete">
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </PanelSection>
    </>
  );
};
