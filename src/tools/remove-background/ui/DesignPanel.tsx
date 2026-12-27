'use client';

/*
 * "Design" tab (phase 2): looks, background, canvas size and position, shadow, outline and
 * subject colour. Every change shows on the canvas in the Design view.
 */
import { ImageUp, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { ColourField } from '@/components/tools/Studio';
import { Choice, Range, ResetButton, Toggle, smallButton } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import { CANVASES, DESIGN_LOOKS, type BgKind, type Design, type ShadowKind } from '../core/design';

const SWATCHES = ['#ffffff', '#f4f4f5', '#111111', '#e9e3ff', '#d4fbb6', '#ffc8e8', '#bfe3ff', '#fff3c4', '#ffd6c2', '#5b2be0'];
const GRADIENTS: [string, string, number][] = [
  ['#f6f4ff', '#d9ccff', 180],
  ['#ffb199', '#ff6aa9', 160],
  ['#a1c4fd', '#c2e9fb', 180],
  ['#d4fbb6', '#7ee8c8', 135],
  ['#fbc2eb', '#a6c1ee', 135],
  ['#2b2b2b', '#0b0b0b', 180],
];

const lookStyle = (p: Partial<Design>): React.CSSProperties =>
  p.bg === 'colour'
    ? { background: p.colour }
    : p.bg === 'gradient'
      ? { background: `linear-gradient(${p.angle ?? 135}deg, ${p.colour}, ${p.colour2})` }
      : p.bg === 'blur'
        ? { background: 'radial-gradient(circle at 30% 30%, #c9d6c3, #6f8a7a)', filter: 'saturate(0.9)' }
        : { backgroundColor: '#fff', backgroundImage: 'repeating-conic-gradient(#e4e2ec 0% 25%, #fff 0% 50%)', backgroundSize: '10px 10px' };

export const DesignPanel = ({
  d,
  set,
  onReset,
  disabled,
  bgImage,
  onPickBgImage,
  onClearBgImage,
  bgLoading,
  palette,
}: {
  d: Design;
  set: (patch: Partial<Design>, tag?: string) => void;
  onReset: () => void;
  disabled: boolean;
  bgImage: string | null;
  onPickBgImage: () => void;
  onClearBgImage: () => void;
  bgLoading: boolean;
  /** Colours sent from the Colour Palette tool, shown first. */
  palette?: string[];
}) => {
  const fixed = d.canvas !== 'original' && d.canvas !== 'fit';
  const offset = d.shadow === 'drop' || d.shadow === 'soft';
  return (
    <div className={cn(disabled && 'opacity-50 pointer-events-none')} aria-disabled={disabled}>
      {disabled && <p className="pb-3 text-sm text-gray-500 dark:text-gray-400">Remove a background first, then design the picture here.</p>}

      <PanelSection title="Looks" hint="One tap sets the background and shadow. Change anything after." action={<ResetButton onClick={onReset} label="Reset" />}>
        <div className="grid grid-cols-4 gap-2">
          {DESIGN_LOOKS.map((l) => (
            <button key={l.id} type="button" onClick={() => set(l.patch)} className="group text-center">
              <span className="relative block aspect-square rounded-xl ring-1 ring-black/10 dark:ring-white/15 group-hover:ring-2 group-hover:ring-ft-purple overflow-hidden" style={lookStyle(l.patch)}>
                {/* a little subject so the look reads */}
                <span
                  className="absolute left-1/2 top-[22%] -translate-x-1/2 w-[46%] h-[58%] rounded-t-full rounded-b-lg bg-ft-ink/85"
                  style={{
                    boxShadow: l.patch.outline ? `0 0 0 3px ${l.patch.outlineColour}` : undefined,
                    filter: l.patch.shadow && l.patch.shadow !== 'none' ? `drop-shadow(0 ${l.patch.shadow === 'contact' ? 2 : 4}px 4px ${l.patch.shadowColour === '#ffffff' ? 'rgba(255,255,255,.6)' : 'rgba(0,0,0,.35)'})` : undefined,
                  }}
                />
              </span>
              <span className="mt-1 block text-[11px] leading-tight text-gray-600 dark:text-gray-300 truncate">{l.label}</span>
            </button>
          ))}
        </div>
      </PanelSection>

      <PanelSection title="Background">
        <div className="-my-2">
          <Choice<BgKind>
            value={d.bg}
            onChange={(v) => (v === 'image' && !bgImage ? onPickBgImage() : set({ bg: v }))}
            cols={3}
            options={[
              { value: 'none', label: 'None', title: 'See-through (transparent)' },
              { value: 'colour', label: 'Colour' },
              { value: 'gradient', label: 'Fade', title: 'Gradient' },
              { value: 'blur', label: 'Blur', title: 'Your photo, blurred' },
              { value: 'image', label: 'Image', title: 'A picture of your own' },
            ]}
          />
        </div>
        {d.bg === 'colour' && (
          <>
            <div className="mt-2 grid grid-cols-5 gap-2">
              {[...(palette ?? []), ...SWATCHES.filter((c) => !palette?.includes(c))].slice(0, Math.max(10, palette?.length ?? 0)).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => set({ colour: c })}
                  aria-label={`Background ${c}`}
                  aria-pressed={d.colour === c}
                  className={cn('aspect-square rounded-lg ring-1 ring-black/10 dark:ring-white/15', d.colour === c && 'ring-2 ring-ft-purple ring-offset-2 dark:ring-offset-[#0b0b0b]')}
                  style={{ background: c }}
                />
              ))}
            </div>
            <div className="mt-3">
              <ColourField id="rb-bg" label="Any colour" value={d.colour} onChange={(v) => set({ colour: v }, 'bgc')} />
            </div>
          </>
        )}
        {d.bg === 'gradient' && (
          <>
            <div className="mt-2 grid grid-cols-6 gap-2">
              {GRADIENTS.map(([a, b, angle]) => (
                <button
                  key={a + b}
                  type="button"
                  onClick={() => set({ colour: a, colour2: b, angle })}
                  aria-label={`Gradient ${a} to ${b}`}
                  className={cn('aspect-square rounded-lg ring-1 ring-black/10 dark:ring-white/15', d.colour === a && d.colour2 === b && 'ring-2 ring-ft-purple ring-offset-2 dark:ring-offset-[#0b0b0b]')}
                  style={{ background: `linear-gradient(${angle}deg, ${a}, ${b})` }}
                />
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <ColourField id="rb-g1" label="From" value={d.colour} onChange={(v) => set({ colour: v }, 'g1')} />
              <ColourField id="rb-g2" label="To" value={d.colour2} onChange={(v) => set({ colour2: v }, 'g2')} />
            </div>
            <Range id="rb-angle" label="Direction" value={d.angle} min={0} max={360} step={5} unit="°" onChange={(v) => set({ angle: v }, 'angle')} />
          </>
        )}
        {d.bg === 'image' && (
          <div className="mt-2 flex items-center gap-3">
            {bgImage ? <img src={bgImage} alt="" className="w-16 h-16 rounded-lg object-cover ring-1 ring-black/10" /> : <span className="w-16 h-16 rounded-lg bg-ft-mist dark:bg-white/5" />}
            <div className="flex gap-2">
              <button type="button" onClick={onPickBgImage} className={smallButton} disabled={bgLoading}>
                {bgLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageUp className="w-4 h-4" />} {bgImage ? 'Change' : 'Choose'}
              </button>
              {bgImage && (
                <button type="button" onClick={onClearBgImage} className={smallButton} aria-label="Remove background picture">
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}
        {(d.bg === 'blur' || d.bg === 'image') && (
          <>
            <Range id="rb-bgblur" label="Blur" value={d.bgBlur} min={0} max={100} unit="%" onChange={(v) => set({ bgBlur: v }, 'bgblur')} />
            <Range id="rb-bgdim" label="Darken" value={d.bgDim} min={0} max={80} unit="%" onChange={(v) => set({ bgDim: v }, 'bgdim')} />
          </>
        )}
      </PanelSection>

      <PanelSection title="Size" hint="Drag the subject on the canvas to move it. Pinch or Ctrl+scroll to resize.">
        <div className="grid grid-cols-3 gap-1.5">
          {CANVASES.map((c) => (
            <button
              key={c.id}
              type="button"
              title={c.hint}
              aria-pressed={d.canvas === c.id}
              onClick={() => set({ canvas: c.id, offsetX: 0, offsetY: 0, scale: 100 })}
              className={cn(
                'h-10 rounded-lg border px-1.5 text-[12px] font-medium leading-tight transition-colors',
                d.canvas === c.id ? 'border-ft-purple bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet' : 'border-gray-200 text-gray-700 hover:border-gray-900 dark:border-white/15 dark:text-gray-300 dark:hover:border-white',
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
        {d.canvas === 'custom' && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {(['customW', 'customH'] as const).map((k) => (
              <label key={k} className="block">
                <span className="block mb-1 text-[12px] font-medium text-gray-500">{k === 'customW' ? 'Width' : 'Height'} (px)</span>
                <input
                  type="number"
                  min={16}
                  max={8000}
                  value={d[k]}
                  onChange={(e) => set({ [k]: Math.min(8000, Math.max(16, Number(e.target.value) || 16)) }, k)}
                  className="w-full h-10 rounded-lg border-[1.5px] border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-3 text-sm tabular-nums text-ft-ink dark:text-white focus:outline-none focus:border-ft-purple"
                />
              </label>
            ))}
          </div>
        )}
        <div className="-mb-2 mt-1">
          {d.canvas !== 'original' && <Range id="rb-pad" label="Space around" value={d.padding} min={0} max={40} unit="%" onChange={(v) => set({ padding: v }, 'pad')} />}
          {fixed && (
            <Choice
              label="Place"
              value={d.align}
              onChange={(v) => set({ align: v, offsetY: 0 })}
              options={[
                { value: 'center', label: 'Middle' },
                { value: 'bottom', label: 'On the floor', title: 'Sits on the bottom edge, like a product' },
              ]}
            />
          )}
          <Range id="rb-scale" label="Subject size" value={d.scale} min={20} max={200} unit="%" onChange={(v) => set({ scale: v }, 'scale')} />
        </div>
        {(d.offsetX !== 0 || d.offsetY !== 0 || d.scale !== 100) && (
          <button type="button" onClick={() => set({ offsetX: 0, offsetY: 0, scale: 100 })} className={cn(smallButton, 'mt-3')}>
            <RotateCcw className="w-4 h-4" /> Centre again
          </button>
        )}
      </PanelSection>

      <PanelSection title="Shadow">
        <div className="-my-2">
          <Choice<ShadowKind>
            value={d.shadow}
            onChange={(v) => set({ shadow: v, ...(v === 'glow' && d.shadowColour === '#000000' ? { shadowColour: '#ffffff' } : v !== 'glow' && d.shadowColour === '#ffffff' ? { shadowColour: '#000000' } : {}) })}
            cols={5}
            options={[
              { value: 'none', label: 'None' },
              { value: 'drop', label: 'Drop', title: 'A shadow behind, offset' },
              { value: 'soft', label: 'Soft', title: 'A wide, gentle shadow' },
              { value: 'contact', label: 'Floor', title: 'Where the subject touches the ground' },
              { value: 'glow', label: 'Glow', title: 'Light around the subject' },
            ]}
          />
          {d.shadow !== 'none' && (
            <>
              <Range id="rb-sop" label="Strength" value={d.shadowOpacity} min={0} max={100} unit="%" onChange={(v) => set({ shadowOpacity: v }, 'sop')} />
              <Range id="rb-sblur" label="Softness" value={d.shadowBlur} min={0} max={100} unit="%" onChange={(v) => set({ shadowBlur: v }, 'sblur')} />
              {offset && (
                <>
                  <Range id="rb-sx" label="Left / right" value={d.shadowX} min={-100} max={100} onChange={(v) => set({ shadowX: v }, 'sx')} />
                  <Range id="rb-sy" label="Up / down" value={d.shadowY} min={-100} max={100} onChange={(v) => set({ shadowY: v }, 'sy')} />
                </>
              )}
              <div className="py-3">
                <ColourField id="rb-scol" label="Colour" value={d.shadowColour} onChange={(v) => set({ shadowColour: v }, 'scol')} />
              </div>
            </>
          )}
        </div>
      </PanelSection>

      <PanelSection title="Outline" hint="A sticker-style edge around the subject.">
        <div className="-my-2">
          <Range id="rb-outline" label="Width" value={d.outline} min={0} max={100} unit="%" onChange={(v) => set({ outline: v }, 'outline')} />
          {d.outline > 0 && (
            <div className="py-3">
              <ColourField id="rb-ocol" label="Colour" value={d.outlineColour} onChange={(v) => set({ outlineColour: v }, 'ocol')} />
            </div>
          )}
        </div>
      </PanelSection>

      <PanelSection
        title="Subject"
        action={<ResetButton disabled={!d.brightness && !d.contrast && !d.saturation && !d.warmth && !d.flip} onClick={() => set({ brightness: 0, contrast: 0, saturation: 0, warmth: 0, flip: false })} />}
      >
        <div className="-my-2">
          <Range id="rb-bright" label="Brightness" value={d.brightness} min={-100} max={100} onChange={(v) => set({ brightness: v }, 'bright')} />
          <Range id="rb-contrast" label="Contrast" value={d.contrast} min={-100} max={100} onChange={(v) => set({ contrast: v }, 'contrast')} />
          <Range id="rb-sat" label="Colour" value={d.saturation} min={-100} max={100} onChange={(v) => set({ saturation: v }, 'sat')} hint="−100 turns the subject black and white." />
          <Range id="rb-warm" label="Warmth" value={d.warmth} min={-100} max={100} onChange={(v) => set({ warmth: v }, 'warm')} />
          <Toggle label="Mirror" checked={d.flip} onChange={(v) => set({ flip: v })} />
        </div>
      </PanelSection>
    </div>
  );
};
