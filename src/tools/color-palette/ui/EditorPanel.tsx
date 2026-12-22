'use client';

/* Colour editor panel: type any colour, channel sliders for every space, opacity, gamut and accuracy notes. */
import React, { useEffect, useState } from 'react';
import { PanelSection, toolbarSecondary } from '@/components/tools/Editor';
import { RangeField } from '@/components/tools/RangeField';
import { SelectField, fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { deltaE2000 } from '../engine/difference';
import { formatColor, toHex } from '../engine/format';
import { gamutOf, toGamut } from '../engine/gamut';
import { parseColor } from '../engine/parse';
import { color, convert, type Color, type Coords, type Space } from '../engine/spaces';

type Channel = { label: string; min: number; max: number; step: number; unit?: string; scale?: number };
const SLIDERS: { id: string; label: string; space: Space; srgb?: boolean; channels: Channel[] }[] = [
  { id: 'oklch', label: 'OKLCH (even steps for the eye)', space: 'oklch', channels: [{ label: 'Lightness', min: 0, max: 100, step: 0.1, unit: '%', scale: 100 }, { label: 'Chroma', min: 0, max: 0.37, step: 0.001 }, { label: 'Hue', min: 0, max: 360, step: 0.5, unit: '°' }] },
  { id: 'hsl', label: 'HSL', space: 'hsl', srgb: true, channels: [{ label: 'Hue', min: 0, max: 360, step: 1, unit: '°' }, { label: 'Saturation', min: 0, max: 100, step: 0.5, unit: '%' }, { label: 'Lightness', min: 0, max: 100, step: 0.5, unit: '%' }] },
  { id: 'rgb', label: 'RGB', space: 'srgb', srgb: true, channels: [{ label: 'Red', min: 0, max: 255, step: 1, scale: 255 }, { label: 'Green', min: 0, max: 255, step: 1, scale: 255 }, { label: 'Blue', min: 0, max: 255, step: 1, scale: 255 }] },
  { id: 'hsv', label: 'HSV / HSB', space: 'hsv', srgb: true, channels: [{ label: 'Hue', min: 0, max: 360, step: 1, unit: '°' }, { label: 'Saturation', min: 0, max: 100, step: 0.5, unit: '%' }, { label: 'Brightness', min: 0, max: 100, step: 0.5, unit: '%' }] },
  { id: 'hwb', label: 'HWB', space: 'hwb', srgb: true, channels: [{ label: 'Hue', min: 0, max: 360, step: 1, unit: '°' }, { label: 'Whiteness', min: 0, max: 100, step: 0.5, unit: '%' }, { label: 'Blackness', min: 0, max: 100, step: 0.5, unit: '%' }] },
  { id: 'lab', label: 'CIELAB', space: 'lab', channels: [{ label: 'Lightness', min: 0, max: 100, step: 0.1 }, { label: 'a (green–red)', min: -125, max: 125, step: 0.1 }, { label: 'b (blue–yellow)', min: -125, max: 125, step: 0.1 }] },
  { id: 'lch', label: 'LCH', space: 'lch', channels: [{ label: 'Lightness', min: 0, max: 100, step: 0.1 }, { label: 'Chroma', min: 0, max: 150, step: 0.1 }, { label: 'Hue', min: 0, max: 360, step: 0.5, unit: '°' }] },
  { id: 'oklab', label: 'OKLab', space: 'oklab', channels: [{ label: 'Lightness', min: 0, max: 100, step: 0.1, unit: '%', scale: 100 }, { label: 'a (green–red)', min: -0.4, max: 0.4, step: 0.001 }, { label: 'b (blue–yellow)', min: -0.4, max: 0.4, step: 0.001 }] },
  { id: 'p3', label: 'Display P3', space: 'display-p3', channels: [{ label: 'Red', min: 0, max: 100, step: 0.1, unit: '%', scale: 100 }, { label: 'Green', min: 0, max: 100, step: 0.1, unit: '%', scale: 100 }, { label: 'Blue', min: 0, max: 100, step: 0.1, unit: '%', scale: 100 }] },
];

const round = (v: number, step: number) => {
  const d = Math.max(0, -Math.floor(Math.log10(step)));
  return Number.isNaN(v) ? 0 : Math.round(v * 10 ** d) / 10 ** d;
};

export const EditorPanel = ({ value, onChange }: { value: Color; onChange: (c: Color) => void }) => {
  const [text, setText] = useState(formatColor(value, 'hex'));
  const [bad, setBad] = useState(false);
  const [sliders, setSliders] = useState('oklch');
  const hex = toHex(value);
  useEffect(() => {
    // show the new colour in the text box when it changes elsewhere
    const t = setTimeout(() => {
      setText(hex);
      setBad(false);
    }, 0);
    return () => clearTimeout(t);
  }, [hex]);

  const commit = () => {
    const c = parseColor(text);
    if (!c) return setBad(true);
    setBad(false);
    onChange(convert(c, 'oklch'));
  };
  const def = SLIDERS.find((s) => s.id === sliders)!;
  const source = def.srgb ? toGamut(value, 'srgb') : value;
  const coords = convert(source, def.space).coords;
  const setChannel = (i: number, v: number) => {
    const next = [...coords] as Coords;
    next[i] = v / (def.channels[i].scale ?? 1);
    // a grey's hue is "none": use the slider value
    next.forEach((x, k) => {
      if (Number.isNaN(x)) next[k] = 0;
    });
    onChange(convert(color(def.space, next, value.alpha), 'oklch'));
  };
  const gamut = gamutOf(value);
  const mapped = toGamut(value, 'srgb');

  return (
    <>
      <PanelSection title="Type or paste a colour" hint="Any CSS colour: #5b2be0, rgb(), hsl(), hwb(), lab(), lch(), oklab(), oklch(), color(display-p3 …), a colour name, or hsv() / cmyk().">
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setBad(false);
          }}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
          onBlur={commit}
          spellCheck={false}
          aria-label="Colour"
          aria-invalid={bad}
          className={cn(fieldClass, 'h-11 font-mono text-[14px]', bad && 'ring-2 ring-red-500/60 border-red-400')}
        />
        {bad && <p className="mt-1.5 text-[13px] text-red-600">That is not a colour this tool can read.</p>}
      </PanelSection>

      <PanelSection title="Sliders">
        <SelectField id="ed-space" value={sliders} onChange={setSliders} options={SLIDERS.map((s) => ({ value: s.id, label: s.label }))} />
        <div className="mt-1">
          {def.channels.map((ch, i) => (
            <RangeField key={`${def.id}-${i}`} id={`ed-${def.id}-${i}`} label={ch.label} value={round(coords[i] * (ch.scale ?? 1), ch.step)} min={ch.min} max={ch.max} step={ch.step} unit={ch.unit} onChange={(v) => setChannel(i, v)} />
          ))}
          <RangeField id="ed-alpha" label="Opacity" value={Math.round(value.alpha * 100)} min={0} max={100} unit="%" onChange={(v) => onChange({ ...value, alpha: v / 100 })} />
        </div>
        {def.srgb && gamut !== 'srgb' && <p className="text-[13px] text-amber-700 dark:text-amber-400">These sliders show the colour mapped into sRGB. Moving them gives an sRGB colour.</p>}
      </PanelSection>

      <PanelSection title="Screens" hint="sRGB fits every screen. Display P3 is the wider gamut of most phones and newer laptops.">
        {gamut === 'srgb' ? (
          <p className="text-sm text-gray-600 dark:text-gray-300">This colour fits sRGB, so every screen shows it.</p>
        ) : (
          <>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {gamut === 'display-p3' ? 'Outside sRGB, inside Display P3.' : 'Outside Display P3 as well.'} On sRGB screens it shows as {toHex(mapped).toUpperCase()} (difference ΔE {deltaE2000(value, mapped).toFixed(1)}).
            </p>
            <button type="button" className={cn(toolbarSecondary, 'mt-2 w-full')} onClick={() => onChange(convert(mapped, 'oklch'))}>
              Map into sRGB
            </button>
          </>
        )}
      </PanelSection>

      <PanelSection title="About accuracy">
        <ul className="space-y-1.5 text-[13px] text-gray-600 dark:text-gray-400 list-disc pl-4">
          <li>Conversions follow CSS Color 4. Lab and LCH use the D50 white point, as in CSS; OKLab and OKLCH use D65.</li>
          <li>CMYK is a simple formula. Real print colours depend on paper and ink: use your printer’s ICC profile for professional work.</li>
          <li>Screens differ. For exact brand colours, check them on a calibrated display.</li>
        </ul>
      </PanelSection>
    </>
  );
};
