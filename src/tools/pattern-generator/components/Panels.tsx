'use client';

import { ClipboardCopy, Code2, Dices, Download, FileCode2, FileDown, Grid2x2, Link2, RotateCcw, Shuffle } from 'lucide-react';
import { PanelSection, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { ColourField, OptionButton, Switch, fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { clampExport, MAX_EXPORT } from '../engine/export';
import { PALETTES } from '../engine/palettes';
import { LIMITS, type NumericKey } from '../engine/render';
import type { PatternConfig, PatternDef } from '../engine/types';
import { LockButton, RangeField } from './RangeField';

type Update = (patch: Partial<PatternConfig>) => void;

const ToggleRow = ({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: () => void }) => (
  <div className="flex items-start justify-between gap-4 py-3">
    <div>
      <p className="text-[15px] font-semibold tracking-[-0.02em] text-ft-ink dark:text-white">{label}</p>
      {hint && <p className="mt-0.5 text-[13px] text-gray-500 dark:text-gray-400">{hint}</p>}
    </div>
    <Switch checked={checked} onChange={onChange} label={label} />
  </div>
);

/** Settings that can be locked so "Inspire me" leaves them alone (as in the original Adjust panel). */
export type LockKey = 'size' | 'rotation' | 'stroke' | 'density' | 'spacing' | 'offset' | 'colors';
export type Locks = Record<LockKey, boolean>;
export const NO_LOCKS: Locks = { size: false, rotation: false, stroke: false, density: false, spacing: false, offset: false, colors: false };
const LOCK_OF: Partial<Record<NumericKey, LockKey>> = {
  size: 'size',
  rotation: 'rotation',
  stroke: 'stroke',
  density: 'density',
  spacingX: 'spacing',
  spacingY: 'spacing',
  offsetX: 'offset',
  offsetY: 'offset',
};

/** A RangeField bound to one numeric config key, with its lock when lockable. */
const Field = ({
  k,
  label,
  unit,
  config,
  update,
  disabled,
  hint,
  locks,
  onLock,
}: {
  k: NumericKey;
  label: string;
  unit?: string;
  config: PatternConfig;
  update: Update;
  disabled?: boolean;
  hint?: string;
  locks?: Locks;
  onLock?: (k: LockKey) => void;
}) => {
  const lockKey = LOCK_OF[k];
  return (
    <RangeField
      id={`pg-${k}`}
      label={label}
      unit={unit}
      value={config[k]}
      min={LIMITS[k].min}
      max={LIMITS[k].max}
      step={LIMITS[k].step}
      onChange={(v) => update({ [k]: v })}
      disabled={disabled}
      hint={hint}
      locked={lockKey && locks ? locks[lockKey] : undefined}
      onLock={lockKey && onLock ? () => onLock(lockKey) : undefined}
    />
  );
};

export function CustomizePanel({
  def,
  config,
  update,
  onRandomize,
  onReset,
  keepSettings,
  onKeepSettings,
  locks,
  onLock,
}: {
  def: PatternDef;
  config: PatternConfig;
  update: Update;
  onRandomize: () => void;
  onReset: () => void;
  keepSettings: boolean;
  onKeepSettings: () => void;
  locks: Locks;
  onLock: (k: LockKey) => void;
}) {
  const has = (o: 'stroke' | 'density' | 'spacing') => def.options.includes(o);
  return (
    <>
      <div className="grid grid-cols-2 gap-2 pb-2">
        <button type="button" onClick={onRandomize} className={toolbarSecondary}>
          <Dices className="w-4 h-4" />
          Randomise
        </button>
        <button type="button" onClick={onReset} className={toolbarSecondary}>
          <RotateCcw className="w-4 h-4" />
          Reset
        </button>
      </div>
      <PanelSection title="Size and rotation">
        <Field locks={locks} onLock={onLock} k="size" label="Pattern size" unit="%" config={config} update={update} />
        <Field locks={locks} onLock={onLock} k="rotation" label="Rotation" unit="°" config={config} update={update} />
      </PanelSection>
      <PanelSection title="Shape">
        <Field locks={locks} onLock={onLock} k="stroke" label="Stroke width" unit="px" config={config} update={update} disabled={!has('stroke')} hint={has('stroke') ? undefined : 'This pattern is made of filled shapes.'} />
        <Field locks={locks} onLock={onLock} k="density" label="Shape density" unit="%" config={config} update={update} disabled={!has('density')} hint={has('density') ? undefined : 'This pattern has a fixed layout.'} />
      </PanelSection>
      <PanelSection title="Spacing" hint={has('spacing') ? 'Extra room between repeats.' : 'This pattern interlocks, so it has no spacing.'}>
        <Field locks={locks} onLock={onLock} k="spacingX" label="Horizontal" unit="px" config={config} update={update} disabled={!has('spacing')} />
        <Field locks={locks} onLock={onLock} k="spacingY" label="Vertical" unit="px" config={config} update={update} disabled={!has('spacing')} />
      </PanelSection>
      <PanelSection title="Offset" hint="Shifts the pattern inside the picture.">
        <Field locks={locks} onLock={onLock} k="offsetX" label="Horizontal" unit="%" config={config} update={update} />
        <Field locks={locks} onLock={onLock} k="offsetY" label="Vertical" unit="%" config={config} update={update} />
      </PanelSection>
      <PanelSection>
        <p className="pb-1 text-[13px] text-gray-500 dark:text-gray-400">Locked settings stay the same when you press Inspire me or Randomise.</p>
        <ToggleRow label="Keep settings between patterns" hint="Off: each pattern opens with its own colours and defaults." checked={keepSettings} onChange={onKeepSettings} />
      </PanelSection>
    </>
  );
}

export function ColoursPanel({
  def,
  config,
  update,
  onShuffle,
  onResetColours,
  locked,
  onLock,
}: {
  def: PatternDef;
  config: PatternConfig;
  update: Update;
  onShuffle: () => void;
  onResetColours: () => void;
  locked: boolean;
  onLock: () => void;
}) {
  const setColour = (i: number, v: string) => update({ colors: config.colors.map((c, j) => (j === i ? v : c)) });
  return (
    <>
      <div className="grid grid-cols-2 gap-2 pb-2">
        <button type="button" onClick={onShuffle} className={toolbarSecondary}>
          <Shuffle className="w-4 h-4" />
          Shuffle
        </button>
        <button type="button" onClick={onResetColours} className={toolbarSecondary}>
          <RotateCcw className="w-4 h-4" />
          Defaults
        </button>
      </div>
      <PanelSection title="Background">
        <ColourField id="pg-bg" label="" value={config.background} onChange={(v) => update({ background: v })} />
        <Field k="bgOpacity" label="Opacity" unit="%" config={config} update={update} disabled={config.transparent} />
        <ToggleRow label="Transparent background" hint="Exports SVG and PNG without a background." checked={config.transparent} onChange={() => update({ transparent: !config.transparent })} />
      </PanelSection>
      <PanelSection
        title={def.slots === 1 ? 'Pattern colour' : 'Pattern colours'}
        hint={def.slots > 1 ? `This pattern uses ${def.slots} colours.` : undefined}
        action={<LockButton locked={locked} onLock={onLock} label="colours" />}
      >
        <div className="grid gap-3">
          {config.colors.slice(0, def.slots).map((c, i) => (
            <ColourField key={i} id={`pg-colour-${i}`} label={def.slots > 1 ? `Colour ${i + 1}` : ''} value={c} onChange={(v) => setColour(i, v)} />
          ))}
        </div>
        <Field k="opacity" label="Opacity" unit="%" config={config} update={update} />
        <ToggleRow label="Invert" hint="Swap the background with the first colour." checked={config.invert} onChange={() => update({ invert: !config.invert })} />
      </PanelSection>
      <PanelSection title="Palettes">
        <div className="grid grid-cols-2 gap-2">
          {PALETTES.map((p) => {
            const on = p.colors[0] === config.background && p.colors.slice(1).every((c, i) => c === config.colors[i]);
            return (
              <button
                key={p.name}
                type="button"
                onClick={() => update({ background: p.colors[0], colors: [...p.colors.slice(1), config.colors[4] ?? '#000000'] })}
                aria-pressed={on}
                className={cn(
                  'rounded-xl border-[1.5px] p-1.5 text-left transition-colors',
                  on ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
                )}
              >
                <span className="flex h-7 overflow-hidden rounded-lg">
                  {p.colors.map((c, i) => (
                    <span key={i} className="flex-1" style={{ background: c }} />
                  ))}
                </span>
                <span className="block px-1 pt-1 text-[13px] font-medium text-gray-700 dark:text-gray-300">{p.name}</span>
              </button>
            );
          })}
        </div>
      </PanelSection>
    </>
  );
}

export const EXPORT_SIZES = [
  { label: 'Square', w: 1080, h: 1080 },
  { label: 'HD', w: 1920, h: 1080 },
  { label: '4K', w: 3840, h: 2160 },
  { label: 'Banner', w: 1500, h: 500 },
  { label: 'Phone', w: 1080, h: 1920 },
  { label: 'A4', w: 2480, h: 3508 },
];

export type ExportAction = 'tile' | 'svg' | 'png' | 'copy-svg' | 'copy-css' | 'copy-uri' | 'copy-react';

export function ExportPanel({
  config,
  update,
  size,
  onSize,
  onExport,
  busy,
  tileSize,
}: {
  config: PatternConfig;
  update: Update;
  size: { w: number; h: number };
  onSize: (s: { w: number; h: number }) => void;
  onExport: (a: ExportAction) => void;
  busy: boolean;
  tileSize: { w: number; h: number };
}) {
  return (
    <>
      <PanelSection title="Picture size" hint="For the full-size SVG and the PNG. CSS and React fill their element.">
        <div className="grid grid-cols-2 gap-3">
          {(['w', 'h'] as const).map((d) => (
            <label key={d} className="block">
              <span className="block mb-2 text-sm text-gray-600 dark:text-gray-400">{d === 'w' ? 'Width' : 'Height'} (px)</span>
              <input
                type="number"
                min={16}
                max={MAX_EXPORT}
                value={size[d]}
                onChange={(e) => onSize({ ...size, [d]: clampExport(Number(e.target.value)) })}
                className={fieldClass}
              />
            </label>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {EXPORT_SIZES.map((s) => (
            <OptionButton key={s.label} selected={size.w === s.w && size.h === s.h} onClick={() => onSize({ w: s.w, h: s.h })} className="px-0 text-[13px]" label={`${s.label}: ${s.w}×${s.h}`}>
              {s.label}
            </OptionButton>
          ))}
        </div>
        <ToggleRow label="Transparent background" checked={config.transparent} onChange={() => update({ transparent: !config.transparent })} />
      </PanelSection>
      <PanelSection title="Download">
        <div className="grid gap-2">
          <button type="button" onClick={() => onExport('png')} disabled={busy} className={toolbarPrimary}>
            <Download className="w-4 h-4" />
            PNG · {size.w}×{size.h}
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => onExport('svg')} className={toolbarSecondary}>
              <FileDown className="w-4 h-4" />
              Full SVG
            </button>
            <button type="button" onClick={() => onExport('tile')} className={toolbarSecondary} title={`One repeat, ${tileSize.w}×${tileSize.h} px, unrotated`}>
              <Grid2x2 className="w-4 h-4" />
              SVG tile
            </button>
          </div>
          <p className="text-[13px] text-gray-500 dark:text-gray-400">
            The tile is one {tileSize.w}×{tileSize.h} px repeat without rotation. Use it with any tiling tool.
          </p>
        </div>
      </PanelSection>
      <PanelSection title="Copy code">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => onExport('copy-css')} className={toolbarSecondary}>
            <ClipboardCopy className="w-4 h-4" />
            CSS
          </button>
          <button type="button" onClick={() => onExport('copy-svg')} className={toolbarSecondary}>
            <FileCode2 className="w-4 h-4" />
            SVG markup
          </button>
          <button type="button" onClick={() => onExport('copy-uri')} className={toolbarSecondary}>
            <Link2 className="w-4 h-4" />
            Data URI
          </button>
          <button type="button" onClick={() => onExport('copy-react')} className={toolbarSecondary}>
            <Code2 className="w-4 h-4" />
            React
          </button>
        </div>
      </PanelSection>
    </>
  );
}
