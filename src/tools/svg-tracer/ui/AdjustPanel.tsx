'use client';

/* "Adjust" tab: non-destructive filters applied before tracing, each with its own reset. */
import { PanelSection } from '@/components/tools/Editor';
import { ColourField } from '@/components/tools/Studio';
import type { Preprocess } from '../core/types';
import { DEFAULT_PREPROCESS } from '../core/preprocess';
import { Choice, Note, Range, ResetButton, Toggle } from './controls';

type Keys = (keyof Preprocess)[];
const TONE: Keys = ['exposure', 'brightness', 'contrast', 'saturation', 'grayscale', 'invert'];
const CLEAN: Keys = ['denoise', 'blur', 'sharpen'];
const EFFECTS: Keys = ['posterize', 'edges'];
const ALPHA: Keys = ['alpha', 'removeBg', 'bgColor', 'bgTolerance'];

export const AdjustPanel = ({ pre, setPre, background }: { pre: Preprocess; setPre: (patch: Partial<Preprocess>) => void; background: string | null }) => {
  const changed = (keys: Keys) => keys.some((k) => JSON.stringify(pre[k]) !== JSON.stringify(DEFAULT_PREPROCESS[k]));
  const reset = (keys: Keys) => setPre(Object.fromEntries(keys.map((k) => [k, DEFAULT_PREPROCESS[k]])) as Partial<Preprocess>);
  const all = [...TONE, ...CLEAN, ...EFFECTS, ...ALPHA];
  return (
    <>
      <div className="flex items-center justify-between pb-1">
        <p className="text-sm text-gray-500 dark:text-gray-400">Applied to a copy before tracing. Your image isn&apos;t changed.</p>
      </div>
      <PanelSection title="Tone" action={<ResetButton disabled={!changed(TONE)} onClick={() => reset(TONE)} />}>
        <div className="-my-2">
          <Range id="st-exposure" label="Exposure" value={pre.exposure} min={-2} max={2} step={0.1} onChange={(v) => setPre({ exposure: v })} />
          <Range id="st-brightness" label="Brightness" value={pre.brightness} min={-100} max={100} onChange={(v) => setPre({ brightness: v })} />
          <Range id="st-contrast" label="Contrast" value={pre.contrast} min={-100} max={100} onChange={(v) => setPre({ contrast: v })} />
          <Range id="st-saturation" label="Saturation" value={pre.saturation} min={-100} max={100} onChange={(v) => setPre({ saturation: v })} why={pre.grayscale ? 'Grayscale is on' : undefined} />
          <Toggle label="Grayscale" checked={pre.grayscale} onChange={(v) => setPre({ grayscale: v })} />
          <Toggle label="Invert colours" checked={pre.invert} onChange={(v) => setPre({ invert: v })} />
        </div>
      </PanelSection>
      <PanelSection title="Clean up" action={<ResetButton disabled={!changed(CLEAN)} onClick={() => reset(CLEAN)} />}>
        <div className="-my-2">
          <Range id="st-denoise" label="Noise reduction" value={pre.denoise} min={0} max={3} onChange={(v) => setPre({ denoise: v })} hint="Median filter: removes specks and JPEG noise, keeps edges" />
          <Range id="st-blur" label="Blur" value={pre.blur} min={0} max={8} step={0.5} unit="px" onChange={(v) => setPre({ blur: v })} />
          <Range id="st-sharpen" label="Sharpen" value={pre.sharpen} min={0} max={100} onChange={(v) => setPre({ sharpen: v })} />
        </div>
      </PanelSection>
      <PanelSection title="Effects" action={<ResetButton disabled={!changed(EFFECTS)} onClick={() => reset(EFFECTS)} />}>
        <div className="-my-2">
          <Range id="st-posterize" label="Posterize" value={pre.posterize} min={0} max={16} onChange={(v) => setPre({ posterize: v === 1 ? 2 : v })} hint={pre.posterize >= 2 ? `${pre.posterize} levels per colour channel` : 'Off'} />
          <Toggle label="Edge detection" checked={pre.edges} onChange={(v) => setPre({ edges: v })} hint="Turns edges into dark lines on white; pair it with Outline or Centerline" />
        </div>
      </PanelSection>
      <PanelSection title="Transparency" action={<ResetButton disabled={!changed(ALPHA)} onClick={() => reset(ALPHA)} />}>
        <div className="-my-2">
          <Range id="st-alpha" label="Opacity" value={pre.alpha} min={0} max={100} unit="%" onChange={(v) => setPre({ alpha: v })} hint="Pixels below the alpha threshold (Trace tab) become transparent" />
          <Choice
            label="Remove background"
            value={pre.removeBg}
            onChange={(v) => setPre({ removeBg: v })}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'auto', label: 'Automatic', title: 'Finds the colour around the edge and removes it where it touches the edge, keeping the same colour inside shapes' },
              { value: 'color', label: 'Pick colour', title: 'Removes one colour everywhere' },
            ]}
          />
          {pre.removeBg === 'auto' && background && <p className="-mt-1 pb-2 text-[13px] text-gray-500 dark:text-gray-400">Background found: {background}. Areas of it that touch the edge are removed; the same colour inside shapes stays.</p>}
          {pre.removeBg === 'color' && (
            <div className="py-2">
              <ColourField id="st-bg-color" label="Colour to remove" value={pre.bgColor} onChange={(v) => setPre({ bgColor: v })} />
            </div>
          )}
          {pre.removeBg !== 'off' && <Range id="st-bg-tol" label="Tolerance" value={pre.bgTolerance} min={0} max={100} onChange={(v) => setPre({ bgTolerance: v })} />}
        </div>
      </PanelSection>
      <div className="pt-4 flex items-center justify-between gap-3">
        <ResetButton label="Reset all adjustments" disabled={!changed(all)} onClick={() => reset(all)} />
      </div>
      {pre.edges && (
        <div className="pt-3">
          <Note>Edge detection replaces the picture with its edges, so colour modes will see only grey lines.</Note>
        </div>
      )}
    </>
  );
};
