'use client';

/*
 * Layers tab: add text, shapes, emoji, pictures and watermarks; pick a layer; change its look,
 * position (with keyframes), when it shows, and how it moves in, loops and moves out.
 */
import React, { useRef } from 'react';
import { ArrowDown, ArrowUp, Copy, Diamond, Eye, EyeOff, ImagePlus, Shapes, Smile, Stamp, Trash2, Type, X } from 'lucide-react';
import { PanelSection, toolbarSecondary } from '@/components/tools/Editor';
import { FontPicker } from '@/components/tools/fonts';
import { Choice, Toggle } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { ColourField, SelectField, fieldClass, rowTitle } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { ENTER, LOOPS, REVEALS, layerLabel, transformAt, type EnterKind, type Key, type Layer, type LoopKind, type RevealKind, type ShapeKind } from '../core/layers';

export type AddKind = 'text' | 'shape' | 'emoji' | 'image' | 'watermark';
type Patch = Partial<Layer>;

const EMOJI = ['🎉', '❤️', '😂', '😍', '🔥', '✨', '👍', '👏', '🙌', '😎', '🤩', '😮', '🥳', '💯', '⭐', '🌈', '☀️', '🌙', '⚡', '💥', '🎈', '🎁', '🍕', '☕', '🐶', '🐱', '🦄', '🌸', '🍀', '🚀', '⚽', '🏀', '🎵', '📣', '💡', '✅', '❌', '👉', '👆', '😢'];
const SHAPES: { value: ShapeKind; label: string }[] = [
  { value: 'rect', label: 'Rectangle' },
  { value: 'ellipse', label: 'Circle' },
  { value: 'triangle', label: 'Triangle' },
  { value: 'star', label: 'Star' },
  { value: 'heart', label: 'Heart' },
  { value: 'arrow', label: 'Arrow' },
  { value: 'line', label: 'Line' },
  { value: 'ring', label: 'Ring' },
];

const s2 = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

export const LayerPanel = ({
  layers,
  selected,
  onSelect,
  onAdd,
  onImage,
  onChange,
  onTransform,
  onAddKey,
  onRemoveKey,
  onClearKeys,
  onSeek,
  onOrder,
  onDuplicate,
  onDelete,
  time,
  total,
}: {
  layers: Layer[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  onAdd: (k: AddKind) => void;
  onImage: (f: File) => void;
  onChange: (id: string, patch: Patch) => void;
  onTransform: (id: string, patch: Partial<Omit<Key, 't'>>) => void;
  onAddKey: (id: string) => void;
  onRemoveKey: (id: string, t: number) => void;
  onClearKeys: (id: string) => void;
  onSeek: (ms: number) => void;
  onOrder: (id: string, dir: 1 | -1) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  time: number;
  total: number;
}) => {
  const file = useRef<HTMLInputElement>(null);
  const l = layers.find((x) => x.id === selected) ?? null;
  const add = (icon: React.ReactNode, label: string, k: AddKind) => (
    <button type="button" onClick={() => (k === 'image' ? file.current?.click() : onAdd(k))} className="flex flex-col items-center gap-1.5 rounded-xl border-[1.5px] border-gray-200 dark:border-white/10 py-2.5 text-[12px] font-medium text-ft-ink dark:text-white hover:border-gray-900 dark:hover:border-white">
      <span className="text-ft-purple dark:text-ft-violet">{icon}</span>
      {label}
    </button>
  );

  const set = (patch: Patch) => l && onChange(l.id, patch);
  const tr = l ? transformAt(l, time) : null;
  const visibleNow = l ? time >= l.start && (l.end === null || time < l.end) : false;
  const maxS = Math.max(0.1, Math.round(total / 10) / 100);

  return (
    <>
      <PanelSection>
        <div className="grid grid-cols-5 gap-1.5">
          {add(<Type className="w-5 h-5" />, 'Text', 'text')}
          {add(<Shapes className="w-5 h-5" />, 'Shape', 'shape')}
          {add(<Smile className="w-5 h-5" />, 'Emoji', 'emoji')}
          {add(<ImagePlus className="w-5 h-5" />, 'Picture', 'image')}
          {add(<Stamp className="w-5 h-5" />, 'Mark', 'watermark')}
        </div>
        <input
          ref={file}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) onImage(f);
          }}
        />
      </PanelSection>

      {layers.length > 0 && (
        <PanelSection title="Layers" hint="The top of the list is drawn on top. Click a layer here or on the picture.">
          <ul className="space-y-1">
            {[...layers].reverse().map((x) => (
              <li key={x.id}>
                <div className={cn('flex items-center gap-1 rounded-xl border-[1.5px] pl-3 pr-1 h-10', x.id === selected ? 'border-ft-purple bg-ft-lilac/50 dark:bg-ft-purple/15' : 'border-transparent hover:bg-ft-mist dark:hover:bg-white/5')}>
                  <button type="button" onClick={() => onSelect(x.id)} className={cn('flex-1 min-w-0 text-left text-sm truncate', x.hidden ? 'text-gray-400 line-through' : 'text-ft-ink dark:text-white')}>
                    {layerLabel(x)}
                    {x.keys.length > 0 && <Diamond className="inline w-3 h-3 ml-1.5 -mt-0.5 text-ft-purple" aria-label="has keyframes" />}
                  </button>
                  <button type="button" onClick={() => onChange(x.id, { hidden: !x.hidden })} className="w-8 h-8 grid place-items-center rounded-lg text-gray-500 hover:bg-white dark:hover:bg-white/10" aria-label={x.hidden ? 'Show layer' : 'Hide layer'} title={x.hidden ? 'Show' : 'Hide'}>
                    {x.hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </PanelSection>
      )}

      {l && tr && (
        <>
          {l.kind === 'text' && (
            <PanelSection title="Text">
              <textarea value={l.text} onChange={(e) => set({ text: e.target.value })} rows={2} aria-label="Text" className={cn(fieldClass, 'py-2.5 resize-y min-h-[4.5rem]')} />
              <div className="mt-3">
                <FontPicker value={l.font} onChange={(font) => set({ font })} />
              </div>
              <div className="-mt-1">
                <RangeField id="ly-size" label="Text size" value={l.size} min={8} max={400} unit="px" onChange={(size) => set({ size })} />
                <Choice
                  label="Weight"
                  value={l.weight}
                  onChange={(weight) => set({ weight })}
                  options={[
                    { value: 400, label: 'Regular' },
                    { value: 700, label: 'Bold' },
                    { value: 900, label: 'Black' },
                  ]}
                />
                <Choice
                  label="Align"
                  value={l.align}
                  onChange={(align) => set({ align })}
                  options={[
                    { value: 'left', label: 'Left' },
                    { value: 'center', label: 'Centre' },
                    { value: 'right', label: 'Right' },
                  ]}
                />
                <div className="pt-2 space-y-1">
                  <ColourField id="ly-color" label="Colour" value={l.color} onChange={(color) => set({ color })} />
                </div>
                <RangeField id="ly-sw" label="Outline" value={l.strokeWidth} min={0} max={30} unit="px" onChange={(strokeWidth) => set({ strokeWidth })} />
                {l.strokeWidth > 0 && <ColourField id="ly-stroke" label="Outline colour" value={l.stroke} onChange={(stroke) => set({ stroke })} />}
                <Toggle label="Box behind" checked={l.box !== 'none'} onChange={(v) => set({ box: v ? '#16151f' : 'none' })} />
                {l.box !== 'none' && <ColourField id="ly-box" label="Box colour" value={l.box} onChange={(box) => set({ box })} />}
                <Toggle label="Shadow" checked={l.shadow} onChange={(shadow) => set({ shadow })} />
                <RangeField id="ly-letter" label="Letter spacing" value={l.letter} min={-10} max={60} unit="px" onChange={(letter) => set({ letter })} />
                <RangeField id="ly-line" label="Line height" value={Math.round(l.line * 100)} min={70} max={250} unit="%" onChange={(v) => set({ line: v / 100 })} />
              </div>
            </PanelSection>
          )}

          {l.kind === 'shape' && (
            <PanelSection title="Shape">
              <SelectField id="ly-shape" value={l.shape} onChange={(v) => set({ shape: v as ShapeKind })} options={SHAPES} />
              <div className="mt-1">
                <RangeField id="ly-w" label="Width" value={Math.round(l.w)} min={4} max={2000} unit="px" onChange={(w) => set({ w })} />
                <RangeField id="ly-h" label="Height" value={Math.round(l.h)} min={2} max={2000} unit="px" onChange={(h) => set({ h })} />
                {l.shape === 'rect' && <RangeField id="ly-r" label="Corners" value={l.radius} min={0} max={500} unit="px" onChange={(radius) => set({ radius })} />}
                <div className="pt-2">
                  <ColourField id="ly-fill" label="Colour" value={l.fill === 'none' ? '#5b2be0' : l.fill} onChange={(fill) => set({ fill })} />
                </div>
                {l.shape !== 'ring' && (
                  <>
                    <Toggle label="Fill" checked={l.fill !== 'none'} onChange={(v) => set({ fill: v ? '#5b2be0' : 'none', ...(v ? {} : { strokeWidth: Math.max(4, l.strokeWidth) }) })} />
                    <RangeField id="ly-ssw" label="Outline" value={l.strokeWidth} min={0} max={60} unit="px" onChange={(strokeWidth) => set({ strokeWidth })} />
                    {l.strokeWidth > 0 && <ColourField id="ly-sst" label="Outline colour" value={l.stroke} onChange={(stroke) => set({ stroke })} />}
                  </>
                )}
              </div>
            </PanelSection>
          )}

          {l.kind === 'emoji' && (
            <PanelSection title="Emoji">
              <div className="grid grid-cols-8 gap-1">
                {EMOJI.map((e) => (
                  <button key={e} type="button" onClick={() => set({ char: e })} aria-pressed={l.char === e} className={cn('h-9 rounded-lg text-xl', l.char === e ? 'bg-ft-lilac ring-1 ring-ft-purple' : 'hover:bg-ft-mist dark:hover:bg-white/10')}>
                    {e}
                  </button>
                ))}
              </div>
              <label className="mt-3 flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                Or type one
                <input value={l.char} maxLength={8} onChange={(e) => e.target.value && set({ char: e.target.value })} className={cn(fieldClass, 'h-10 w-20 text-center text-lg')} aria-label="Emoji" />
              </label>
              <div className="-mt-1">
                <RangeField id="ly-esize" label="Size" value={l.size} min={8} max={800} unit="px" onChange={(size) => set({ size })} />
              </div>
            </PanelSection>
          )}

          {l.kind === 'image' && (
            <PanelSection title="Picture">
              <RangeField id="ly-iw" label="Width" value={Math.round(l.w)} min={4} max={4000} unit="px" onChange={(w) => set({ w, h: Math.round((l.h * w) / l.w) })} hint="Height follows to keep the shape." />
            </PanelSection>
          )}

          <PanelSection
            title="Position"
            hint={l.keys.length ? 'This layer has keyframes: changes here (or dragging it) set a keyframe at the playhead.' : 'Drag the layer on the picture, or use the sliders.'}
          >
            <div className="-mt-2">
              <RangeField id="ly-x" label="Left to right" value={Math.round(tr.x * 1000) / 10} min={-50} max={150} step={0.5} unit="%" onChange={(v) => onTransform(l.id, { x: v / 100 })} />
              <RangeField id="ly-y" label="Top to bottom" value={Math.round(tr.y * 1000) / 10} min={-50} max={150} step={0.5} unit="%" onChange={(v) => onTransform(l.id, { y: v / 100 })} />
              <RangeField id="ly-s" label="Size" value={Math.round(tr.scale * 100)} min={5} max={500} unit="%" onChange={(v) => onTransform(l.id, { scale: v / 100 })} />
              <RangeField id="ly-rot" label="Turn" value={Math.round(tr.rotation)} min={-180} max={180} unit="°" onChange={(v) => onTransform(l.id, { rotation: v })} />
              <RangeField id="ly-op" label="Opacity" value={Math.round(tr.opacity * 100)} min={0} max={100} unit="%" onChange={(v) => onTransform(l.id, { opacity: v / 100 })} />
            </div>
          </PanelSection>

          <PanelSection title="Keyframes" hint="Keyframes move a layer along a path: set one, move the playhead, change the layer, set another. The layer glides between them.">
            <button type="button" className={cn(toolbarSecondary, 'w-full')} onClick={() => onAddKey(l.id)}>
              <Diamond className="w-4 h-4" /> Keyframe at {s2(time)}
            </button>
            {l.keys.length > 0 && (
              <>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {l.keys.map((k) => (
                    <li key={k.t} className={cn('inline-flex items-center rounded-full border text-[12px] tabular-nums', Math.abs(k.t - time) < 1 ? 'border-ft-purple bg-ft-lilac text-ft-ink' : 'border-gray-200 dark:border-white/15 text-gray-700 dark:text-gray-300')}>
                      <button type="button" className="pl-2.5 pr-1 h-7" onClick={() => onSeek(k.t)} title="Go to this keyframe">
                        {s2(k.t)}
                      </button>
                      <button type="button" className="pr-2 pl-0.5 h-7 text-gray-400 hover:text-red-600" onClick={() => onRemoveKey(l.id, k.t)} aria-label={`Remove keyframe at ${s2(k.t)}`}>
                        <X className="w-3 h-3" />
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => onClearKeys(l.id)} className="mt-2 text-[13px] font-medium text-gray-500 hover:text-ft-ink dark:hover:text-white">
                  Remove all keyframes
                </button>
              </>
            )}
          </PanelSection>

          <PanelSection title="When it shows">
            {!visibleNow && <p className="mb-1 text-[13px] text-amber-700 dark:text-amber-400">Not showing at the playhead ({s2(time)}).</p>}
            <div className="-mt-2">
              <RangeField id="ly-start" label="From" value={Math.round(l.start / 10) / 100} min={0} max={maxS} step={0.05} unit="s" onChange={(v) => set({ start: Math.round(v * 1000) })} />
              <Toggle label="Until the end" checked={l.end === null} onChange={(v) => set({ end: v ? null : Math.max(l.start + 100, Math.round(total)) })} />
              {l.end !== null && <RangeField id="ly-end" label="Until" value={Math.round(l.end / 10) / 100} min={0} max={maxS} step={0.05} unit="s" onChange={(v) => set({ end: Math.max(l.start + 50, Math.round(v * 1000)) })} />}
            </div>
          </PanelSection>

          <PanelSection title="Animation">
            {l.kind === 'text' && (
              <AnimRow id="ly-rev" label="Text appears" value={l.reveal.kind} ms={l.reveal.ms} options={REVEALS} onKind={(kind) => set({ reveal: { ...l.reveal, kind: kind as RevealKind } })} onMs={(ms) => set({ reveal: { ...l.reveal, ms } })} />
            )}
            <AnimRow id="ly-in" label="Comes in" value={l.enter.kind} ms={l.enter.ms} options={ENTER} onKind={(kind) => set({ enter: { ...l.enter, kind: kind as EnterKind } })} onMs={(ms) => set({ enter: { ...l.enter, ms } })} />
            <div className="py-3">
              <label htmlFor="ly-loop" className={cn(rowTitle, 'block mb-2.5 text-[15px]')}>
                Keeps moving
              </label>
              <SelectField id="ly-loop" value={l.loop.kind} onChange={(v) => set({ loop: { ...l.loop, kind: v as LoopKind } })} options={LOOPS.filter((o) => !o.text || l.kind === 'text')} />
              {l.loop.kind !== 'none' && <RangeField id="ly-loops" label="Speed" value={l.loop.speed} min={0.1} max={4} step={0.1} unit="×" onChange={(speed) => set({ loop: { ...l.loop, speed } })} hint="Times per second." />}
            </div>
            <AnimRow id="ly-out" label="Goes out" value={l.exit.kind} ms={l.exit.ms} options={ENTER} onKind={(kind) => set({ exit: { ...l.exit, kind: kind as EnterKind } })} onMs={(ms) => set({ exit: { ...l.exit, ms } })} />
          </PanelSection>

          <PanelSection>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={toolbarSecondary} onClick={() => onOrder(l.id, 1)} disabled={layers[layers.length - 1].id === l.id}>
                <ArrowUp className="w-4 h-4" /> Forward
              </button>
              <button type="button" className={toolbarSecondary} onClick={() => onOrder(l.id, -1)} disabled={layers[0].id === l.id}>
                <ArrowDown className="w-4 h-4" /> Back
              </button>
              <button type="button" className={toolbarSecondary} onClick={() => onDuplicate(l.id)}>
                <Copy className="w-4 h-4" /> Duplicate
              </button>
              <button type="button" className={toolbarSecondary} onClick={() => onDelete(l.id)}>
                <Trash2 className="w-4 h-4" /> Delete
              </button>
            </div>
          </PanelSection>
        </>
      )}
      {!l && layers.length === 0 && <p className="text-sm text-gray-500 dark:text-gray-400">Add text, a shape, an emoji or a picture. It shows on every frame, and you can animate it.</p>}
    </>
  );
};

const AnimRow = ({ id, label, value, ms, options, onKind, onMs }: { id: string; label: string; value: string; ms: number; options: { value: string; label: string }[]; onKind: (v: string) => void; onMs: (v: number) => void }) => (
  <div className="py-3">
    <label htmlFor={id} className={cn(rowTitle, 'block mb-2.5 text-[15px]')}>
      {label}
    </label>
    <SelectField id={id} value={value} onChange={onKind} options={options} />
    {value !== 'none' && <RangeField id={`${id}-ms`} label="Length" value={ms} min={100} max={5000} step={50} unit="ms" onChange={onMs} />}
  </div>
);
