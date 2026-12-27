'use client';

/* Text-to-GIF screen and the Templates tab (starters, overlays for your frames, saved presets). */
import React, { useState } from 'react';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { PanelSection, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { FontPicker } from '@/components/tools/fonts';
import { Choice } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { ColourField, SelectField, fieldClass, rowTitle } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { OVERLAYS, STARTERS, TEXT_EFFECTS, textScene, type Preset, type Scene, type TextEffect, type TextShow, type TextToGif } from '../media/templates';

const SIZES = [
  { value: '480x480', label: 'Square' },
  { value: '640x360', label: 'Wide' },
  { value: '360x640', label: 'Tall' },
  { value: '728x90', label: 'Banner' },
];

export const TextToGifPanel = ({ onDone, onBack }: { onDone: (s: Scene) => void; onBack: () => void }) => {
  const [o, setO] = useState<TextToGif>({ text: 'Hello there!', show: 'all', effect: 'typewriter', font: 'Poppins', color: '#16151f', background: '#dff5a6', background2: '#d6ecff', backdrop: 'solid', width: 480, height: 480, pace: 1, hold: 1200 });
  const set = (p: Partial<TextToGif>) => setO((x) => ({ ...x, ...p }));
  return (
    <>
      <button type="button" onClick={onBack} className="-mt-1 mb-2 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-ft-ink dark:hover:text-white">
        <ArrowLeft className="w-4 h-4" /> Back
      </button>
      <PanelSection title="Text to GIF" hint="Type something and pick how it appears. You can change everything afterwards in Layers.">
        <textarea value={o.text} onChange={(e) => set({ text: e.target.value })} rows={3} aria-label="Your text" className={cn(fieldClass, 'py-2.5 resize-y')} />
        <Choice
          label="Show"
          value={o.show}
          onChange={(show: TextShow) => set({ show })}
          options={[
            { value: 'all', label: 'All of it' },
            { value: 'words', label: 'Word by word', title: 'One word at a time' },
            { value: 'lines', label: 'Line by line', title: 'One line at a time' },
          ]}
        />
        <div className="py-3">
          <label htmlFor="tg-fx" className={cn(rowTitle, 'block mb-2.5 text-[15px]')}>
            Effect
          </label>
          <SelectField id="tg-fx" value={o.effect} onChange={(v) => set({ effect: v as TextEffect })} options={o.show === 'all' ? TEXT_EFFECTS : TEXT_EFFECTS.filter((e) => ['pop-in', 'fade', 'slide-up', 'none'].includes(e.value))} />
        </div>
      </PanelSection>
      <PanelSection title="Look">
        <FontPicker value={o.font} onChange={(font) => set({ font })} />
        <div className="mt-3 space-y-2">
          <ColourField id="tg-color" label="Text colour" value={o.color} onChange={(color) => set({ color })} />
          <Choice
            label="Background"
            value={o.backdrop}
            onChange={(backdrop) => set({ backdrop })}
            options={[
              { value: 'solid', label: 'Colour' },
              { value: 'gradient', label: 'Gradient' },
            ]}
          />
          <ColourField id="tg-bg" label={o.backdrop === 'gradient' ? 'From' : 'Colour'} value={o.background} onChange={(background) => set({ background })} />
          {o.backdrop === 'gradient' && <ColourField id="tg-bg2" label="To" value={o.background2} onChange={(background2) => set({ background2 })} />}
        </div>
        <Choice
          label="Shape"
          value={`${o.width}x${o.height}`}
          onChange={(v) => {
            const [width, height] = v.split('x').map(Number);
            set({ width, height });
          }}
          options={SIZES}
        />
      </PanelSection>
      <PanelSection title="Timing">
        <div className="-mt-2">
          <Choice
            label="Pace"
            value={o.pace}
            onChange={(pace) => set({ pace })}
            options={[
              { value: 1.6, label: 'Slow' },
              { value: 1, label: 'Normal' },
              { value: 0.6, label: 'Fast' },
            ]}
          />
          <RangeField id="tg-hold" label="Stay at the end" value={o.hold / 1000} min={0} max={6} step={0.1} unit="s" onChange={(v) => set({ hold: Math.round(v * 1000) })} />
        </div>
      </PanelSection>
      <button type="button" className={cn(toolbarPrimary, 'w-full')} onClick={() => onDone(textScene(o))} disabled={!o.text.trim()}>
        Make it
      </button>
    </>
  );
};

const Tile = ({ icon, name, hint, onClick, disabled }: { icon: string; name: string; hint: string; onClick: () => void; disabled?: boolean }) => (
  <button type="button" onClick={onClick} disabled={disabled} className="w-full flex items-center gap-3 rounded-2xl border-[1.5px] border-gray-200 dark:border-white/10 p-2.5 text-left hover:border-gray-900 dark:hover:border-white disabled:opacity-45 disabled:pointer-events-none transition-colors">
    <span className="w-10 h-10 shrink-0 rounded-xl bg-ft-mist dark:bg-white/5 grid place-items-center text-xl" aria-hidden="true">
      {icon}
    </span>
    <span className="min-w-0">
      <span className="block text-[15px] font-semibold text-ft-ink dark:text-white">{name}</span>
      <span className="block text-[13px] text-gray-500 dark:text-gray-400 leading-snug">{hint}</span>
    </span>
  </button>
);

export const TemplatesPanel = ({
  hasFrames,
  onStart,
  onOverlay,
  onSlideshow,
  onBoomerang,
  presets,
  onSavePreset,
  onApplyPreset,
  onDeletePreset,
}: {
  hasFrames: boolean;
  onStart: (s: Scene) => void;
  onOverlay: (id: string) => void;
  onSlideshow: () => void;
  onBoomerang: () => void;
  presets: Preset[];
  onSavePreset: (name: string) => void;
  onApplyPreset: (p: Preset) => void;
  onDeletePreset: (name: string) => void;
}) => {
  const [name, setName] = useState('');
  return (
    <>
      <PanelSection title="Start new" hint={hasFrames ? 'Starting a template replaces your frames. You can undo it.' : undefined}>
        <div className="grid gap-2">
          {STARTERS.map((t) => (
            <Tile key={t.id} icon={t.icon} name={t.name} hint={t.hint} onClick={() => onStart(t.make())} />
          ))}
        </div>
      </PanelSection>
      <PanelSection title="On your frames" hint={hasFrames ? undefined : 'Add frames first.'}>
        <div className="grid gap-2">
          {OVERLAYS.map((t) => (
            <Tile key={t.id} icon={t.icon} name={t.name} hint={t.hint} onClick={() => onOverlay(t.id)} disabled={!hasFrames} />
          ))}
          <Tile icon="🖼️" name="Slideshow" hint="1.5 s per frame with soft fades between." onClick={onSlideshow} disabled={!hasFrames} />
          <Tile icon="🔁" name="Boomerang" hint="Plays forward, then backward." onClick={onBoomerang} disabled={!hasFrames} />
        </div>
      </PanelSection>
      <PanelSection title="Your presets" hint="Saves the layers, transition, timing and export settings (not the frames or pictures) in this browser, to use again.">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            onSavePreset(name.trim());
            setName('');
          }}
        >
          <input value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} placeholder="Preset name" aria-label="Preset name" className={cn(fieldClass, 'h-10 flex-1')} />
          <button type="submit" className={toolbarSecondary} disabled={!name.trim() || !hasFrames}>
            Save
          </button>
        </form>
        {presets.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {presets.map((p) => (
              <li key={p.name} className="flex items-center gap-1 rounded-xl border border-gray-200 dark:border-white/10 pl-3 pr-1 h-11">
                <span className="flex-1 min-w-0 truncate text-sm font-medium text-ft-ink dark:text-white">{p.name}</span>
                <button type="button" onClick={() => onApplyPreset(p)} disabled={!hasFrames} className="h-8 rounded-lg px-2.5 text-[13px] font-semibold text-ft-purple hover:bg-ft-lilac disabled:opacity-40">
                  Use
                </button>
                <button type="button" onClick={() => onDeletePreset(p.name)} className="w-8 h-8 grid place-items-center rounded-lg text-gray-400 hover:text-red-600 hover:bg-ft-mist" aria-label={`Delete preset ${p.name}`}>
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
