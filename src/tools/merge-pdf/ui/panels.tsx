'use client';

/* The editor's panels: Files, Pages, Header & footer, Watermark, Contents and Output. */
import React, { useRef, useState } from 'react';
import { ArrowDownAZ, ArrowUpAZ, Copy, Eye, EyeOff, FilePlus2, GripVertical, ImagePlus, Lock, RotateCcw, RotateCw, Scissors, SquarePlus, Trash2, Type, X } from 'lucide-react';
import { PanelSection, toolbarSecondary } from '@/components/tools/Editor';
import { Choice, Note, Toggle } from '@/components/tools/PanelControls';
import { ColourField, SelectField, fieldClass, rowTitle } from '@/components/tools/Studio';
import { RangeField } from '@/components/tools/RangeField';
import { cn } from '@/lib/utils';
import { NUMBER_FORMATS } from '../engine/defaults';
import type { Mode, Pick } from '../engine/order';
import { unsupportedChars } from '../engine/stamp';
import type { Align, Contents, Corner, FontId, ImagePages, Output, Stamps, Typo, Watermark } from '../engine/types';

export interface Src {
  id: string;
  name: string;
  kind: 'pdf' | 'image';
  size: number;
  pages: number;
  pick: Pick;
  range: string;
  reverse: boolean;
  /** Encrypted: pages are added as images. */
  locked: boolean;
  needsPassword: boolean;
  wrongPassword?: boolean;
  error?: string;
  width?: number;
  height?: number;
  url?: string;
  mime?: string;
}

export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

const Field = ({ id, label, value, onChange, placeholder, type = 'text', hint }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string; hint?: string }) => (
  <div className="py-2.5">
    <label htmlFor={id} className={cn(rowTitle, 'mb-2 block text-[15px]')}>
      {label}
    </label>
    <input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={cn(fieldClass, 'h-11')} autoComplete={type === 'password' ? 'new-password' : 'off'} spellCheck={type === 'text'} />
    {hint && <p className="mt-1.5 text-[12.5px] leading-snug text-gray-500 dark:text-gray-400">{hint}</p>}
  </div>
);

const PasswordField = ({ id, label, value, onChange, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string }) => {
  const [show, setShow] = useState(false);
  return (
    <div className="py-2.5">
      <label htmlFor={id} className={cn(rowTitle, 'mb-2 block text-[15px]')}>
        {label}
      </label>
      <div className="relative">
        <input id={id} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} className={cn(fieldClass, 'h-11 pr-11')} autoComplete="new-password" spellCheck={false} />
        <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid h-8 w-8 place-items-center rounded-full text-gray-400 hover:text-ft-ink dark:hover:text-white">
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {hint && <p className="mt-1.5 text-[12.5px] leading-snug text-gray-500 dark:text-gray-400">{hint}</p>}
    </div>
  );
};

/** Warns about characters the built-in fonts cannot draw. */
const FontWarning = ({ font, text }: { font: FontId; text: string }) => {
  if (font === 'custom') return null;
  const bad = unsupportedChars(text);
  if (!bad.length) return null;
  return <Note tone="warn">The built-in fonts cannot draw {bad.slice(0, 6).join(' ')}. Choose “Your font” below and add a font that has them.</Note>;
};

/* ---------- Files ---------- */

export const FilesPanel = ({
  sources,
  mode,
  onMode,
  onAdd,
  onPatch,
  onRemove,
  onMove,
  onSort,
  onPassword,
  imagePages,
  onImagePages,
}: {
  sources: Src[];
  mode: Mode;
  onMode: (m: Mode) => void;
  onAdd: () => void;
  onPatch: (id: string, patch: Partial<Src>) => void;
  onRemove: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onSort: (dir: 1 | -1) => void;
  onPassword: (id: string, pw: string) => void;
  imagePages: ImagePages;
  onImagePages: (p: ImagePages) => void;
}) => {
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const rows = useRef<(HTMLLIElement | null)[]>([]);
  const [pw, setPw] = useState<Record<string, string>>({});
  const hasImages = sources.some((s) => s.kind === 'image');
  return (
    <>
      <button type="button" onClick={onAdd} className={cn(toolbarSecondary, 'w-full')}>
        <FilePlus2 className="h-4 w-4" />
        Add PDFs or images
      </button>
      {sources.length > 0 && (
        <>
          <ol aria-label="Files, in merge order" className="mt-4 grid gap-2">
            {sources.map((s, i) => (
              <li
                key={s.id}
                ref={(el) => {
                  rows.current[i] = el;
                }}
                className={cn('rounded-xl border-[1.5px] border-gray-200 dark:border-white/10 bg-white dark:bg-[#111] p-2 pl-1', drag?.from === i && 'border-ft-purple', drag && drag.over === i && drag.from !== i && 'ring-2 ring-ft-purple/30')}
              >
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={`Move ${s.name}. Use the up and down arrow keys.`}
                    title="Drag to reorder"
                    className="grid h-8 w-7 shrink-0 cursor-grab place-items-center text-gray-400 hover:text-ft-ink dark:hover:text-white touch-none"
                    onPointerDown={(e) => {
                      (e.currentTarget as Element).setPointerCapture(e.pointerId);
                      setDrag({ from: i, over: i });
                    }}
                    onPointerMove={(e) => {
                      if (!drag) return;
                      let over = drag.over;
                      rows.current.slice(0, sources.length).forEach((r, k) => {
                        const b = r?.getBoundingClientRect();
                        if (b && e.clientY > b.top && e.clientY < b.bottom) over = k;
                      });
                      if (over !== drag.over) setDrag({ ...drag, over });
                    }}
                    onPointerUp={() => {
                      if (drag && drag.over !== drag.from) onMove(drag.from, drag.over);
                      setDrag(null);
                    }}
                    onPointerCancel={() => setDrag(null)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowUp' && i > 0) {
                        e.preventDefault();
                        onMove(i, i - 1);
                      } else if (e.key === 'ArrowDown' && i < sources.length - 1) {
                        e.preventDefault();
                        onMove(i, i + 1);
                      }
                    }}
                  >
                    <GripVertical className="h-4 w-4" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1 truncate text-[14px] font-medium text-ft-ink dark:text-white" title={s.name}>
                      {s.locked && <Lock className="h-3.5 w-3.5 shrink-0 text-gray-500" aria-label="Encrypted" />}
                      <span className="truncate">{s.name}</span>
                    </p>
                    <p className="text-[12px] text-gray-500 dark:text-gray-400">
                      {s.kind === 'image' ? `Image · ${s.width}×${s.height}` : s.needsPassword ? 'Needs a password' : `${s.pages} page${s.pages === 1 ? '' : 's'}`} · {bytes(s.size)}
                    </p>
                  </div>
                  <button type="button" onClick={() => onRemove(s.id)} aria-label={`Remove ${s.name}`} title="Remove" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-gray-400 hover:bg-ft-mist hover:text-ft-ink dark:hover:bg-white/10 dark:hover:text-white">
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {s.needsPassword && (
                  <form
                    className="mt-2 flex gap-2 pl-8"
                    onSubmit={(e) => {
                      e.preventDefault();
                      onPassword(s.id, pw[s.id] ?? '');
                    }}
                  >
                    <input type="password" value={pw[s.id] ?? ''} onChange={(e) => setPw({ ...pw, [s.id]: e.target.value })} placeholder="Password" aria-label={`Password for ${s.name}`} className={cn(fieldClass, 'h-10 min-w-0 flex-1')} autoComplete="off" />
                    <button type="submit" className={cn(toolbarSecondary, 'h-10 shrink-0')}>
                      Open
                    </button>
                  </form>
                )}
                {s.wrongPassword && <p className="mt-1.5 pl-8 text-[12.5px] text-red-600 dark:text-red-300">That password is not right.</p>}
                {s.locked && !s.needsPassword && <p className="mt-1.5 pl-8 text-[12.5px] leading-snug text-gray-500 dark:text-gray-400">Encrypted: its pages are added as images. They look the same, but their text cannot be selected and their links are lost.</p>}
                {s.error && <p className="mt-1.5 pl-8 text-[12.5px] text-red-600 dark:text-red-300">{s.error}</p>}
                {s.kind === 'pdf' && !s.needsPassword && s.pages > 1 && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 pl-8">
                    <SelectField
                      id={`pick-${s.id}`}
                      value={s.pick}
                      onChange={(v) => onPatch(s.id, { pick: v as Pick })}
                      options={[
                        { value: 'all', label: 'All pages' },
                        { value: 'odd', label: 'Odd pages' },
                        { value: 'even', label: 'Even pages' },
                        { value: 'range', label: 'Choose pages' },
                      ]}
                      className="h-10 w-[150px]"
                    />
                    {mode === 'interleave' && (
                      <label className="flex items-center gap-1.5 text-[13px] text-gray-600 dark:text-gray-300">
                        <input type="checkbox" checked={s.reverse} onChange={(e) => onPatch(s.id, { reverse: e.target.checked })} className="h-4 w-4 accent-[#5b2be0]" />
                        Last page first
                      </label>
                    )}
                    {s.pick === 'range' && (
                      <input value={s.range} onChange={(e) => onPatch(s.id, { range: e.target.value })} placeholder="e.g. 1-3, 5, 8-" aria-label={`Pages of ${s.name}`} className={cn(fieldClass, 'h-10 w-full')} />
                    )}
                  </div>
                )}
              </li>
            ))}
          </ol>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => onSort(1)} className={toolbarSecondary} title="Sort files by name, A to Z">
              <ArrowDownAZ className="h-4 w-4" />
              Name A–Z
            </button>
            <button type="button" onClick={() => onSort(-1)} className={toolbarSecondary} title="Sort files by name, Z to A">
              <ArrowUpAZ className="h-4 w-4" />
              Name Z–A
            </button>
          </div>
          <div className="mt-2">
            <Choice
              label="Merge"
              value={mode}
              onChange={onMode}
              cols={2}
              options={[
                { value: 'sequential', label: 'One after another', title: 'All pages of the first file, then the next file' },
                { value: 'interleave', label: 'Interleave', title: 'One page from each file in turn: great for scanned fronts and backs' },
              ]}
            />
            <p className="text-[12.5px] leading-snug text-gray-500 dark:text-gray-400">Changing these settings rebuilds the page order. Undo brings back your page changes.</p>
          </div>
          {hasImages && (
            <PanelSection title="Image pages" hint="How pictures you add become pages.">
              <Choice
                value={imagePages.size}
                onChange={(size) => onImagePages({ ...imagePages, size })}
                cols={3}
                options={[
                  { value: 'a4', label: 'A4' },
                  { value: 'letter', label: 'Letter' },
                  { value: 'image', label: 'Picture size', title: 'The page is the size of the picture at 96 pixels per inch' },
                ]}
              />
              <RangeField id="img-margin" label="Margin" value={imagePages.margin} min={0} max={72} unit="pt" onChange={(margin) => onImagePages({ ...imagePages, margin })} />
            </PanelSection>
          )}
        </>
      )}
    </>
  );
};

/* ---------- Pages ---------- */

export const PagesPanel = ({
  count,
  selected,
  onSelect,
  onRotate,
  onDuplicate,
  onDelete,
  onBlank,
  blankSize,
  onBlankSize,
  onSection,
  sectionHere,
  size,
  onSize,
}: {
  count: number;
  selected: number;
  onSelect: (how: 'all' | 'none' | 'odd' | 'even' | 'invert') => void;
  onRotate: (d: number) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onBlank: () => void;
  blankSize: 'same' | 'a4' | 'letter';
  onBlankSize: (v: 'same' | 'a4' | 'letter') => void;
  onSection: () => void;
  sectionHere: boolean;
  size: number;
  onSize: (v: number) => void;
}) => (
  <>
    <PanelSection title="Select" hint="Click a page to select it. Shift+click selects a run, Ctrl or ⌘+click adds one more. Drag selected pages to move them, or press Alt with ← →.">
      <p className="mb-2.5 text-[13px] text-gray-600 dark:text-gray-300" aria-live="polite">
        {selected ? `${selected} of ${count} selected` : `${count} pages`}
      </p>
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ['all', 'All'],
            ['odd', 'Odd'],
            ['even', 'Even'],
            ['invert', 'Invert'],
            ['none', 'None'],
          ] as const
        ).map(([v, l]) => (
          <button key={v} type="button" onClick={() => onSelect(v)} className={cn(toolbarSecondary, 'h-10 px-2')}>
            {l}
          </button>
        ))}
      </div>
    </PanelSection>
    <PanelSection title="Change selected">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={!selected} onClick={() => onRotate(-90)} className={toolbarSecondary}>
          <RotateCcw className="h-4 w-4" />
          Turn left
        </button>
        <button type="button" disabled={!selected} onClick={() => onRotate(90)} className={toolbarSecondary}>
          <RotateCw className="h-4 w-4" />
          Turn right
        </button>
        <button type="button" disabled={!selected} onClick={onDuplicate} className={toolbarSecondary}>
          <Copy className="h-4 w-4" />
          Duplicate
        </button>
        <button type="button" disabled={!selected} onClick={onDelete} className={toolbarSecondary}>
          <Trash2 className="h-4 w-4" />
          Delete
        </button>
      </div>
      <button type="button" disabled={!selected} onClick={onSection} className={cn(toolbarSecondary, 'mt-2 w-full')}>
        <Scissors className="h-4 w-4" />
        {sectionHere ? 'Remove the section here' : 'Start a section here'}
      </button>
    </PanelSection>
    <PanelSection title="Blank page" hint="Added after the selected pages, or at the end.">
      <Choice
        value={blankSize}
        onChange={onBlankSize}
        cols={3}
        options={[
          { value: 'same', label: 'Same size', title: 'The size of the page before it' },
          { value: 'a4', label: 'A4' },
          { value: 'letter', label: 'Letter' },
        ]}
      />
      <button type="button" onClick={onBlank} className={cn(toolbarSecondary, 'w-full')}>
        <SquarePlus className="h-4 w-4" />
        Add a blank page
      </button>
    </PanelSection>
    <PanelSection title="View">
      <RangeField id="thumb-size" label="Page size" value={size} min={90} max={260} unit="px" onChange={onSize} />
    </PanelSection>
  </>
);

/* ---------- shared typography ---------- */

const FONTS: { value: FontId; label: string }[] = [
  { value: 'helvetica', label: 'Helvetica' },
  { value: 'times', label: 'Times' },
  { value: 'courier', label: 'Courier' },
  { value: 'custom', label: 'Your font' },
];

const TypoFields = ({ id, typo, onChange, font, onFont, min = 6, max = 48 }: { id: string; typo: Typo; onChange: (t: Typo) => void; font: string | null; onFont: (f: File) => void; min?: number; max?: number }) => {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <div className="flex items-center justify-between gap-3 py-2.5">
        <label htmlFor={`${id}-font`} className={cn(rowTitle, 'text-[15px]')}>
          Font
        </label>
        <SelectField id={`${id}-font`} value={typo.font} onChange={(v) => onChange({ ...typo, font: v as FontId })} options={FONTS} className="w-40" />
      </div>
      {typo.font === 'custom' ? (
        <>
          <button type="button" onClick={() => ref.current?.click()} className={cn(toolbarSecondary, 'w-full')}>
            <Type className="h-4 w-4" />
            {font ? `Font: ${font}` : 'Choose a .ttf or .otf font'}
          </button>
          <input
            ref={ref}
            type="file"
            accept=".ttf,.otf,font/ttf,font/otf"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFont(f);
              e.target.value = '';
            }}
          />
          <p className="mt-1.5 text-[12.5px] leading-snug text-gray-500 dark:text-gray-400">For other alphabets and symbols. Only the letters you use are put in the PDF. Make sure the font’s licence allows embedding.</p>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-2 py-1">
          <Toggle label="Bold" checked={typo.bold} onChange={(bold) => onChange({ ...typo, bold })} />
          <Toggle label="Italic" checked={typo.italic} onChange={(italic) => onChange({ ...typo, italic })} />
        </div>
      )}
      <RangeField id={`${id}-size`} label="Size" value={typo.size} min={min} max={max} unit="pt" onChange={(size) => onChange({ ...typo, size })} />
      <ColourField id={`${id}-colour`} label="Colour" value={typo.color} onChange={(color) => onChange({ ...typo, color })} />
    </>
  );
};

/* ---------- Header & footer ---------- */

const ALIGN: { value: Align; label: string }[] = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Centre' },
  { value: 'right', label: 'Right' },
];
const CORNERS: { value: Corner; label: string }[] = [
  { value: 'top-left', label: 'Top left' },
  { value: 'top-center', label: 'Top' },
  { value: 'top-right', label: 'Top right' },
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-center', label: 'Bottom' },
  { value: 'bottom-right', label: 'Bottom right' },
];
const TOKENS = 'Use {page}, {pages}, {file}, {section}, {title} and {date} to fill in the page number, page count, file name, section, title and today’s date.';

export const StampPanel = ({ stamps, onChange, font, onFont }: { stamps: Stamps; onChange: (s: Stamps) => void; font: string | null; onFont: (f: File) => void }) => {
  const set = <K extends keyof Stamps>(k: K, v: Stamps[K]) => onChange({ ...stamps, [k]: v });
  return (
    <>
      <PanelSection title="Header" hint={TOKENS}>
        <Toggle label="Show a header" checked={stamps.header.on} onChange={(on) => set('header', { ...stamps.header, on })} />
        {stamps.header.on && (
          <>
            <input value={stamps.header.text} onChange={(e) => set('header', { ...stamps.header, text: e.target.value })} aria-label="Header text" className={cn(fieldClass, 'h-11')} />
            <FontWarning font={stamps.typo.font} text={stamps.header.text} />
            <Choice value={stamps.header.align} onChange={(align) => set('header', { ...stamps.header, align })} options={ALIGN} cols={3} />
          </>
        )}
      </PanelSection>
      <PanelSection title="Footer" hint={TOKENS}>
        <Toggle label="Show a footer" checked={stamps.footer.on} onChange={(on) => set('footer', { ...stamps.footer, on })} />
        {stamps.footer.on && (
          <>
            <input value={stamps.footer.text} onChange={(e) => set('footer', { ...stamps.footer, text: e.target.value })} aria-label="Footer text" className={cn(fieldClass, 'h-11')} />
            <FontWarning font={stamps.typo.font} text={stamps.footer.text} />
            <Choice value={stamps.footer.align} onChange={(align) => set('footer', { ...stamps.footer, align })} options={ALIGN} cols={3} />
          </>
        )}
      </PanelSection>
      <PanelSection title="Page numbers">
        <Toggle label="Number the pages" checked={stamps.numbers.on} onChange={(on) => set('numbers', { ...stamps.numbers, on })} />
        {stamps.numbers.on && (
          <>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <label htmlFor="num-format" className={cn(rowTitle, 'text-[15px]')}>
                Style
              </label>
              <SelectField id="num-format" value={stamps.numbers.format} onChange={(format) => set('numbers', { ...stamps.numbers, format })} options={NUMBER_FORMATS} className="w-40" />
            </div>
            <Choice label="Where" value={stamps.numbers.position} onChange={(position) => set('numbers', { ...stamps.numbers, position })} options={CORNERS} cols={3} />
            <RangeField id="num-start" label="Start at" value={stamps.numbers.start} min={0} max={999} onChange={(start) => set('numbers', { ...stamps.numbers, start: Math.round(start) })} />
          </>
        )}
        <Toggle label="Skip the cover and contents" checked={stamps.numbers.skipFront} onChange={(skipFront) => set('numbers', { ...stamps.numbers, skipFront })} hint="No header, footer or number on the cover and contents pages, and counting starts after them." />
      </PanelSection>
      <PanelSection title="Text style">
        <TypoFields id="stamp" typo={stamps.typo} onChange={(typo) => set('typo', typo)} font={font} onFont={onFont} max={24} />
        <RangeField id="stamp-margin" label="Distance from edge" value={stamps.margin} min={8} max={72} unit="pt" onChange={(margin) => set('margin', margin)} />
        <Field id="stamp-pages" label="Only on pages" value={stamps.pages} onChange={(pages) => set('pages', pages)} placeholder="All pages" hint="Pages of the finished PDF, e.g. 3- or 1, 4-9." />
      </PanelSection>
    </>
  );
};

/* ---------- Watermark ---------- */

export const WatermarkPanel = ({ wm, onChange, image, onImage, font, onFont }: { wm: Watermark; onChange: (w: Watermark) => void; image: { name: string; url: string } | null; onImage: (f: File) => void; font: string | null; onFont: (f: File) => void }) => {
  const ref = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<Watermark>) => onChange({ ...wm, ...patch });
  return (
    <>
      <Choice
        value={wm.kind}
        onChange={(kind) => set({ kind })}
        cols={3}
        options={[
          { value: 'none', label: 'None' },
          { value: 'text', label: 'Text' },
          { value: 'image', label: 'Image' },
        ]}
      />
      {wm.kind === 'text' && (
        <PanelSection title="Text">
          <input value={wm.text} onChange={(e) => set({ text: e.target.value })} aria-label="Watermark text" className={cn(fieldClass, 'h-11')} />
          <FontWarning font={wm.typo.font} text={wm.text} />
          <TypoFields id="wm" typo={wm.typo} onChange={(typo) => set({ typo })} font={font} onFont={onFont} min={8} max={200} />
        </PanelSection>
      )}
      {wm.kind === 'image' && (
        <PanelSection title="Image" hint="A PNG with a transparent background works best.">
          <button type="button" onClick={() => ref.current?.click()} className={cn(toolbarSecondary, 'w-full')}>
            <ImagePlus className="h-4 w-4" />
            {image ? 'Change image' : 'Choose an image'}
          </button>
          <input
            ref={ref}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImage(f);
              e.target.value = '';
            }}
          />
          {image && <img src={image.url} alt="" className="mt-3 max-h-24 rounded-lg ring-1 ring-gray-200 dark:ring-white/10" />}
          <RangeField id="wm-scale" label="Width" value={Math.round(wm.scale * 100)} min={5} max={100} unit="%" onChange={(v) => set({ scale: v / 100 })} hint="Share of the page width." />
        </PanelSection>
      )}
      {wm.kind !== 'none' && (
        <PanelSection title="Placement">
          <RangeField id="wm-opacity" label="Opacity" value={Math.round(wm.opacity * 100)} min={3} max={100} unit="%" onChange={(v) => set({ opacity: v / 100 })} />
          <RangeField id="wm-angle" label="Angle" value={wm.angle} min={-90} max={90} unit="°" onChange={(angle) => set({ angle })} />
          <Choice label="Where" value={wm.position} onChange={(position) => set({ position })} options={[{ value: 'center', label: 'Middle' }, ...CORNERS]} cols={3} />
          <Toggle label="Repeat across the page" checked={wm.tile} onChange={(tile) => set({ tile })} />
          <Toggle label="Behind the content" checked={wm.behind} onChange={(behind) => set({ behind })} hint="Puts the watermark under the page’s text and pictures. On scanned pages it may be hidden by the scan." />
          <Field id="wm-pages" label="Only on pages" value={wm.pages} onChange={(pages) => set({ pages })} placeholder="All pages" hint="Pages of the finished PDF, e.g. 2-." />
        </PanelSection>
      )}
    </>
  );
};

/* ---------- Contents ---------- */

export const ContentsPanel = ({
  contents,
  onChange,
  sections,
  onRename,
  onRemoveSection,
  logo,
  onLogo,
  docFont,
}: {
  contents: Contents;
  onChange: (c: Contents) => void;
  sections: { at: string; title: string; page: number }[];
  onRename: (at: string, title: string) => void;
  onRemoveSection: (at: string) => void;
  logo: { name: string; url: string } | null;
  onLogo: (f: File | null) => void;
  docFont: FontId;
}) => {
  const ref = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<Contents>) => onChange({ ...contents, ...patch });
  const cover = contents.cover;
  return (
    <>
      <PanelSection title="Sections" hint="Each file starts a section. Add or remove them on the Pages tab with “Start a section here”. Sections become bookmarks, contents entries and separator pages.">
        {sections.length ? (
          <ol className="grid gap-2">
            {sections.map((s, k) => (
              <li key={s.at} className="flex items-center gap-2">
                <span className="w-10 shrink-0 text-[12px] tabular-nums text-gray-500 dark:text-gray-400">p{s.page + 1}</span>
                <input value={s.title} onChange={(e) => onRename(s.at, e.target.value)} aria-label={`Section ${k + 1} title`} className={cn(fieldClass, 'h-10 min-w-0 flex-1')} />
                <button type="button" onClick={() => onRemoveSection(s.at)} aria-label={`Remove section ${s.title}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-gray-400 hover:bg-ft-mist hover:text-ft-ink dark:hover:bg-white/10 dark:hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">No sections yet.</p>
        )}
        <FontWarning font={docFont} text={sections.map((s) => s.title).join(' ')} />
      </PanelSection>
      <PanelSection title="Bookmarks">
        <Toggle label="A bookmark for each section" checked={contents.bookmarks} onChange={(bookmarks) => set({ bookmarks })} />
        <Toggle label="Keep the files’ own bookmarks" checked={contents.keepBookmarks} onChange={(keepBookmarks) => set({ keepBookmarks })} hint="Bookmarks inside your files are kept, under their section, and point to the right merged pages. Ones that point to removed pages are left out." />
      </PanelSection>
      <PanelSection title="Contents page">
        <Toggle label="Add a contents page" checked={contents.toc.on} onChange={(on) => set({ toc: { ...contents.toc, on } })} hint="Lists the sections with their page numbers. Each line is a link." />
        {contents.toc.on && (
          <>
            <input value={contents.toc.title} onChange={(e) => set({ toc: { ...contents.toc, title: e.target.value } })} aria-label="Contents title" className={cn(fieldClass, 'h-11')} />
            <Toggle label="Show page numbers" checked={contents.toc.numbers} onChange={(numbers) => set({ toc: { ...contents.toc, numbers } })} />
            {!sections.length && <Note tone="warn">Add sections to list them.</Note>}
          </>
        )}
      </PanelSection>
      <PanelSection title="Separator pages">
        <Toggle label="A title page before each section" checked={contents.separators} onChange={(separators) => set({ separators })} />
      </PanelSection>
      <PanelSection title="Cover page">
        <Toggle label="Add a cover" checked={cover.on} onChange={(on) => set({ cover: { ...cover, on } })} />
        {cover.on && (
          <>
            <Field id="cover-title" label="Title" value={cover.title} onChange={(title) => set({ cover: { ...cover, title } })} />
            <Field id="cover-sub" label="Subtitle" value={cover.subtitle} onChange={(subtitle) => set({ cover: { ...cover, subtitle } })} />
            <Field id="cover-author" label="Author" value={cover.author} onChange={(author) => set({ cover: { ...cover, author } })} />
            <Field id="cover-date" label="Date" value={cover.date} onChange={(date) => set({ cover: { ...cover, date } })} />
            <FontWarning font={docFont} text={[cover.title, cover.subtitle, cover.author, cover.date].join(' ')} />
            <ColourField id="cover-bg" label="Background" value={cover.background} onChange={(background) => set({ cover: { ...cover, background } })} />
            <div className="mt-2">
              <ColourField id="cover-accent" label="Accent" value={cover.accent} onChange={(accent) => set({ cover: { ...cover, accent } })} />
            </div>
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => ref.current?.click()} className={cn(toolbarSecondary, 'flex-1')}>
                <ImagePlus className="h-4 w-4" />
                {logo ? 'Change logo' : 'Add a logo'}
              </button>
              {logo && (
                <button type="button" onClick={() => onLogo(null)} className={cn(toolbarSecondary, 'w-11 px-0')} aria-label="Remove logo">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <input
              ref={ref}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onLogo(f);
                e.target.value = '';
              }}
            />
            <p className="mt-1.5 text-[12.5px] text-gray-500 dark:text-gray-400">The cover uses the font from Header &amp; footer.</p>
          </>
        )}
      </PanelSection>
    </>
  );
};

/* ---------- Output ---------- */

export const OutputPanel = ({ output, onChange, canCompress }: { output: Output; onChange: (o: Output) => void; canCompress: boolean }) => {
  const set = (patch: Partial<Output>) => onChange({ ...output, ...patch });
  const pw = output.password;
  return (
    <>
      <Field id="out-name" label="File name" value={output.fileName} onChange={(fileName) => set({ fileName })} />
      <PanelSection title="Document info" hint="Shown by PDF readers and search engines. Info from the original files is not carried over.">
        <Field id="meta-title" label="Title" value={output.meta.title} onChange={(title) => set({ meta: { ...output.meta, title } })} />
        <Field id="meta-author" label="Author" value={output.meta.author} onChange={(author) => set({ meta: { ...output.meta, author } })} />
        <Field id="meta-subject" label="Subject" value={output.meta.subject} onChange={(subject) => set({ meta: { ...output.meta, subject } })} />
        <Field id="meta-keywords" label="Keywords" value={output.meta.keywords} onChange={(keywords) => set({ meta: { ...output.meta, keywords } })} placeholder="Separated by commas" />
      </PanelSection>
      <PanelSection title="File size">
        <Toggle label="Compact file structure" checked={output.objectStreams} onChange={(objectStreams) => set({ objectStreams })} hint="Packs the PDF’s internal objects together. Smaller, and works in all current readers. Not used with a password." />
        <Toggle label="Compress images" checked={output.images.on} onChange={(on) => set({ images: { ...output.images, on } })} hint="Saves photos again as JPEG at the quality you choose and shrinks very large ones. Only RGB and grey photos are changed, and only when that makes them smaller. Text and drawings are never changed." />
        {output.images.on && (
          <>
            {!canCompress && <Note tone="warn">This browser cannot re-encode images in the background, so images will be kept as they are.</Note>}
            <RangeField id="img-quality" label="Quality" value={Math.round(output.images.quality * 100)} min={30} max={95} unit="%" onChange={(v) => set({ images: { ...output.images, quality: v / 100 } })} />
            <div className="flex items-center justify-between gap-3 py-2.5">
              <label htmlFor="img-max" className={cn(rowTitle, 'text-[15px]')}>
                Largest side
              </label>
              <SelectField
                id="img-max"
                value={String(output.images.maxSide)}
                onChange={(v) => set({ images: { ...output.images, maxSide: Number(v) } })}
                options={[
                  { value: '3000', label: '3000 px' },
                  { value: '2000', label: '2000 px' },
                  { value: '1500', label: '1500 px' },
                  { value: '1000', label: '1000 px' },
                ]}
                className="w-36"
              />
            </div>
          </>
        )}
      </PanelSection>
      <PanelSection title="Password">
        <Toggle label="Protect with a password" checked={pw.on} onChange={(on) => set({ password: { ...pw, on } })} />
        {pw.on && (
          <>
            <PasswordField id="pw-open" label="Password to open" value={pw.open} onChange={(open) => set({ password: { ...pw, open } })} hint="Leave empty to let anyone open it, with the limits below." />
            <Toggle label="Allow printing" checked={pw.print} onChange={(print) => set({ password: { ...pw, print } })} />
            <Toggle label="Allow copying text" checked={pw.copy} onChange={(copy) => set({ password: { ...pw, copy } })} />
            <Toggle label="Allow editing" checked={pw.edit} onChange={(edit) => set({ password: { ...pw, edit } })} />
            {(!pw.print || !pw.copy || !pw.edit) && (
              <PasswordField id="pw-owner" label="Owner password" value={pw.owner} onChange={(owner) => set({ password: { ...pw, owner } })} hint="Lets you lift the limits later. If empty, a random one is used and the limits cannot be lifted." />
            )}
            {!pw.open && pw.print && pw.copy && pw.edit && <Note tone="warn">Add a password or a limit, or nothing will be protected.</Note>}
            <Note>
              AES-256 encryption. It opens in Adobe Acrobat and Reader (version X and newer), Chrome, Edge, Firefox, macOS Preview and most current apps. Limits on printing, copying and editing are respected by most apps, but not every app enforces them.
            </Note>
          </>
        )}
      </PanelSection>
    </>
  );
};

