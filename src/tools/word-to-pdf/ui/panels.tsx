'use client';

/* The editor's panels: Files, Edit, Page, Numbers, Cover, Watermark and Output. */
import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, FilePlus2, HardDrive, ImagePlus, Trash2, Type, X } from 'lucide-react';
import { PanelSection, toolbarSecondary } from '@/components/tools/Editor';
import { Choice, Note, Toggle } from '@/components/tools/PanelControls';
import { ColourField, SelectField, fieldClass, rowTitle } from '@/components/tools/Studio';
import { RangeField } from '@/components/tools/RangeField';
import { cn } from '@/lib/utils';
import { FORMAT_NAMES } from '../engine/formats';
import type { SourceFormat } from '../engine/model';
import type { ConvertOptions, Corner } from '../engine/options';

export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export interface FileItem {
  key: string;
  name: string;
  size: number;
  format?: SourceFormat;
  status: 'reading' | 'ready' | 'error';
  error?: string;
  warnings: string[];
  pages?: number;
}

const Field = ({ id, label, value, onChange, placeholder, type = 'text', hint }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string; hint?: string }) => (
  <div className="py-2.5">
    <label htmlFor={id} className={cn(rowTitle, 'mb-2 block text-[15px]')}>
      {label}
    </label>
    <input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={cn(fieldClass, 'h-11')} autoComplete={type === 'password' ? 'new-password' : 'off'} spellCheck={type === 'text'} />
    {hint && <p className="mt-1.5 text-[12.5px] leading-snug text-gray-500 dark:text-gray-400">{hint}</p>}
  </div>
);

const Area = ({ id, label, value, onChange, placeholder, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string }) => (
  <div className="py-2.5">
    <label htmlFor={id} className={cn(rowTitle, 'mb-2 block text-[15px]')}>
      {label}
    </label>
    <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} rows={2} className={cn(fieldClass, 'h-auto min-h-[72px] resize-y py-2.5 leading-snug')} />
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
        <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-gray-400 hover:text-ft-ink dark:hover:text-white">
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {hint && <p className="mt-1.5 text-[12.5px] leading-snug text-gray-500 dark:text-gray-400">{hint}</p>}
    </div>
  );
};

const noFile = <p className="pt-1 text-sm text-gray-500 dark:text-gray-400">Add a document first.</p>;

/* ---------- Files ---------- */

export const FilesPanel = ({
  files,
  active,
  onActive,
  onRemove,
  onMove,
  onAdd,
  combine,
  onCombine,
}: {
  files: FileItem[];
  active: string | null;
  onActive: (key: string) => void;
  onRemove: (key: string) => void;
  onMove: (key: string, dir: -1 | 1) => void;
  onAdd: () => void;
  combine: boolean;
  onCombine: (v: boolean) => void;
}) => {
  const [open, setOpen] = useState<string | null>(null);
  const ready = files.filter((f) => f.status === 'ready').length;
  return (
    <>
      <PanelSection title="Documents" hint="Word (.docx), OpenDocument (.odt), Rich Text (.rtf), web pages (.html), Markdown (.md) and text (.txt). Old .doc files need to be saved as .docx first.">
        {files.length ? (
          <ul className="grid gap-1.5">
            {files.map((f, i) => (
              <li key={f.key}>
                <div
                  className={cn(
                    'group flex items-center gap-2 rounded-xl border px-2.5 py-2 transition-colors',
                    f.key === active ? 'border-ft-purple bg-ft-lilac/60 dark:bg-ft-purple/15' : 'border-gray-200 hover:border-gray-400 dark:border-white/15',
                    f.status === 'error' && 'border-red-200 bg-red-50/60 dark:border-red-500/30 dark:bg-red-500/10',
                  )}
                >
                  <button type="button" onClick={() => f.status === 'ready' && onActive(f.key)} className="min-w-0 flex-1 text-left" disabled={f.status !== 'ready'} aria-current={f.key === active}>
                    <span className="block truncate text-[14px] font-semibold text-ft-ink dark:text-white">{f.name}</span>
                    <span className="block truncate text-[12px] text-gray-500 dark:text-gray-400">
                      {f.status === 'reading' ? 'Reading…' : f.status === 'error' ? "Can't be converted" : [f.format && FORMAT_NAMES[f.format], bytes(f.size), f.pages ? `${f.pages} page${f.pages === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                  {f.warnings.length > 0 && (
                    <button type="button" onClick={() => setOpen(open === f.key ? null : f.key)} className="grid h-7 min-w-7 place-items-center rounded-full bg-amber-100 px-1.5 text-[12px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200" aria-label={`${f.warnings.length} notes about ${f.name}`} aria-expanded={open === f.key}>
                      {f.warnings.length}
                    </button>
                  )}
                  {files.length > 1 && (
                    <span className="flex max-sm:hidden">
                      <button type="button" onClick={() => onMove(f.key, -1)} disabled={i === 0} className="grid h-7 w-7 place-items-center rounded-lg text-gray-500 hover:bg-white hover:text-ft-ink disabled:opacity-30 dark:hover:bg-white/10" aria-label={`Move ${f.name} up`}>
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" onClick={() => onMove(f.key, 1)} disabled={i === files.length - 1} className="grid h-7 w-7 place-items-center rounded-lg text-gray-500 hover:bg-white hover:text-ft-ink disabled:opacity-30 dark:hover:bg-white/10" aria-label={`Move ${f.name} down`}>
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  )}
                  <button type="button" onClick={() => onRemove(f.key)} className="grid h-7 w-7 place-items-center rounded-lg text-gray-500 hover:bg-white hover:text-red-600 dark:hover:bg-white/10" aria-label={`Remove ${f.name}`}>
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {f.status === 'error' && f.error && <p className="mt-1 px-1 text-[12.5px] leading-snug text-red-700 dark:text-red-300">{f.error}</p>}
                {open === f.key && (
                  <ul className="mt-1.5 grid gap-1 rounded-xl bg-amber-50 px-3 py-2 text-[12.5px] leading-snug text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">
                    {f.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">No documents yet.</p>
        )}
        <button type="button" onClick={onAdd} className={cn(toolbarSecondary, 'mt-2 w-full')}>
          <FilePlus2 className="h-4 w-4" />
          Add documents
        </button>
      </PanelSection>
      {ready > 1 && (
        <PanelSection title="When converting">
          <Choice
            value={combine ? 'one' : 'each'}
            onChange={(v) => onCombine(v === 'one')}
            options={[
              { value: 'each', label: 'A PDF for each', title: 'One PDF per document, downloaded together as a ZIP' },
              { value: 'one', label: 'One PDF', title: 'All documents in this order, in one PDF' },
            ]}
          />
          <Note>{combine ? 'The documents go into one PDF in the order above, each with its own bookmark.' : `You get ${ready} PDFs in one ZIP file.`}</Note>
        </PanelSection>
      )}
    </>
  );
};

/* ---------- Edit ---------- */

export interface PictureView {
  id: string;
  url: string | null;
  w: number;
}

export const EditPanel = ({
  hasDoc,
  text,
  onText,
  pictures,
  maxWidth,
  onResize,
  onRemovePicture,
  onAddPicture,
  header,
  footer,
  onHeader,
  onFooter,
  editing,
}: {
  hasDoc: boolean;
  text: ConvertOptions['text'];
  onText: (v: ConvertOptions['text']) => void;
  pictures: PictureView[];
  maxWidth: number;
  onResize: (id: string, w: number) => void;
  onRemovePicture: (id: string) => void;
  onAddPicture: (f: File) => void;
  header: string;
  footer: string;
  onHeader: (v: string) => void;
  onFooter: (v: string) => void;
  editing: boolean;
}) => {
  if (!hasDoc) return noFile;
  return (
    <>
      <PanelSection title="Text" hint="Changes all body text of the document. Your own formatting is kept otherwise.">
        <RangeField id="wtp-scale" label="Text size" value={Math.round(text.scale * 100)} min={70} max={150} step={5} unit="%" onChange={(v) => onText({ ...text, scale: v / 100 })} />
        <Choice
          label="Line spacing"
          value={text.line}
          onChange={(v) => onText({ ...text, line: v })}
          options={[
            { value: 0, label: 'As is' },
            { value: 1, label: '1' },
            { value: 1.15, label: '1.15' },
            { value: 1.5, label: '1.5' },
            { value: 2, label: '2' },
          ]}
        />
        <Choice
          label="Space after paragraphs"
          value={text.after}
          onChange={(v) => onText({ ...text, after: v })}
          options={[
            { value: -1, label: 'As is' },
            { value: 0, label: 'None' },
            { value: 6, label: 'Small' },
            { value: 12, label: 'Large' },
          ]}
        />
      </PanelSection>
      <PanelSection title="Header and footer" hint="Shown on every page. Type {page} for the page number and {pages} for the number of pages.">
        <Area id="wtp-header" label="Header" value={header} onChange={onHeader} placeholder="No header" />
        <Area id="wtp-footer" label="Footer" value={footer} onChange={onFooter} placeholder="No footer" hint="Example: Page {page} of {pages}" />
      </PanelSection>
      <PanelSection title="Pictures" hint="Pictures in the document. Change their width or take them out. To add one, use Edit view and choose where it goes.">
        {pictures.length ? (
          <ul className="grid gap-3">
            {pictures.map((p) => (
              <li key={p.id} className="flex items-center gap-3">
                <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-ft-mist ring-1 ring-gray-200 dark:bg-white/5 dark:ring-white/15">{p.url ? <img src={p.url} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-[10px] text-gray-500">No preview</span>}</span>
                <div className="min-w-0 flex-1">
                  <RangeField id={`wtp-pic-${p.id}`} label="Width" value={Math.round(p.w)} min={24} max={Math.round(maxWidth)} step={1} unit=" pt" onChange={(v) => onResize(p.id, v)} />
                </div>
                <button type="button" onClick={() => onRemovePicture(p.id)} className="grid h-8 w-8 place-items-center rounded-lg text-gray-500 hover:bg-ft-mist hover:text-red-600 dark:hover:bg-white/10" aria-label="Remove picture">
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">No pictures in the text.</p>
        )}
        <label className={cn(toolbarSecondary, 'mt-2 w-full cursor-pointer', !editing && 'pointer-events-none opacity-45')} title={editing ? 'Adds the picture where the cursor is' : 'Open Edit view to choose where the picture goes'}>
          <ImagePlus className="h-4 w-4" />
          Add picture
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="sr-only" disabled={!editing} onChange={(e) => (e.target.files?.[0] && onAddPicture(e.target.files[0]), (e.target.value = ''))} />
        </label>
      </PanelSection>
    </>
  );
};

/* ---------- Page ---------- */

export const PagePanel = ({ page, onChange, docSize }: { page: ConvertOptions['page']; onChange: (v: ConvertOptions['page']) => void; docSize: string | null }) => (
  <>
    <PanelSection title="Paper">
      <SelectField
        id="wtp-size"
        value={page.size}
        onChange={(v) => onChange({ ...page, size: v as ConvertOptions['page']['size'] })}
        options={[
          { value: 'document', label: docSize ? `As in the document (${docSize})` : 'As in the document' },
          { value: 'a4', label: 'A4 · 210 × 297 mm' },
          { value: 'letter', label: 'Letter · 8.5 × 11 in' },
          { value: 'legal', label: 'Legal · 8.5 × 14 in' },
          { value: 'a3', label: 'A3 · 297 × 420 mm' },
          { value: 'a5', label: 'A5 · 148 × 210 mm' },
          { value: 'b5', label: 'B5 · 176 × 250 mm' },
        ]}
      />
      <Choice
        label="Orientation"
        value={page.orientation}
        onChange={(v) => onChange({ ...page, orientation: v })}
        options={[
          { value: 'document', label: 'As is' },
          { value: 'portrait', label: 'Portrait' },
          { value: 'landscape', label: 'Landscape' },
        ]}
      />
    </PanelSection>
    <PanelSection title="Margins" hint="Space around the text. Text is laid out again to fit.">
      <Choice
        value={page.margins}
        onChange={(v) => onChange({ ...page, margins: v })}
        cols={3}
        options={[
          { value: 'document', label: 'As is' },
          { value: 'normal', label: 'Normal', title: '2.54 cm on each side' },
          { value: 'narrow', label: 'Narrow', title: '1.27 cm on each side' },
          { value: 'moderate', label: 'Moderate', title: '2.54 cm top and bottom, 1.91 cm sides' },
          { value: 'wide', label: 'Wide', title: '5.08 cm sides' },
          { value: 'custom', label: 'Custom' },
        ]}
      />
      {page.margins === 'custom' && (
        <div className="grid grid-cols-2 gap-x-3">
          {(['top', 'bottom', 'left', 'right'] as const).map((side) => (
            <RangeField key={side} id={`wtp-m-${side}`} label={side[0].toUpperCase() + side.slice(1)} value={Math.round((page.custom[side] / 72) * 25.4)} min={0} max={80} step={1} unit=" mm" onChange={(v) => onChange({ ...page, custom: { ...page.custom, [side]: (v / 25.4) * 72 } })} />
          ))}
        </div>
      )}
    </PanelSection>
  </>
);

/* ---------- Numbers ---------- */

const CORNERS: { value: Corner; label: string }[] = [
  { value: 'top-left', label: 'Top left' },
  { value: 'top-center', label: 'Top' },
  { value: 'top-right', label: 'Top right' },
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-center', label: 'Bottom' },
  { value: 'bottom-right', label: 'Bottom right' },
];

export const NumbersPanel = ({ numbers, onChange, own, front }: { numbers: ConvertOptions['numbers']; onChange: (v: ConvertOptions['numbers']) => void; own: boolean; front: boolean }) => (
  <PanelSection title="Page numbers">
    <Toggle label="Add page numbers" checked={numbers.on} onChange={(on) => onChange({ ...numbers, on })} />
    {own && <Note tone={numbers.on ? 'warn' : 'info'}>This document already numbers its pages in its header or footer.{numbers.on ? ' Choose a different spot so the numbers do not overlap, or edit the footer on the Edit tab.' : ''}</Note>}
    {numbers.on && (
      <>
        <Choice label="Where" value={numbers.position} onChange={(position) => onChange({ ...numbers, position })} cols={3} options={CORNERS} />
        <SelectField
          id="wtp-num-format"
          value={numbers.format}
          onChange={(format) => onChange({ ...numbers, format })}
          options={[
            { value: 'Page {n} of {total}', label: 'Page 1 of 9' },
            { value: 'Page {n}', label: 'Page 1' },
            { value: '{n}', label: '1' },
            { value: '{n} / {total}', label: '1 / 9' },
            { value: '– {n} –', label: '– 1 –' },
          ]}
        />
        <div className="grid grid-cols-2 gap-x-3">
          <RangeField id="wtp-num-start" label="Start at" value={numbers.start} min={0} max={999} onChange={(start) => onChange({ ...numbers, start })} />
          <RangeField id="wtp-num-size" label="Size" value={numbers.size} min={6} max={20} unit=" pt" onChange={(size) => onChange({ ...numbers, size })} />
        </div>
        <ColourField id="wtp-num-color" label="Colour" value={numbers.color} onChange={(color) => onChange({ ...numbers, color })} />
        {front && <Toggle label="Skip cover and contents" checked={numbers.skipFront} onChange={(skipFront) => onChange({ ...numbers, skipFront })} hint="Numbering starts on the first page of your document." />}
      </>
    )}
  </PanelSection>
);

/* ---------- Cover and contents ---------- */

export const CoverPanel = ({ cover, onCover, contents, onContents, headings }: { cover: ConvertOptions['cover']; onCover: (v: ConvertOptions['cover']) => void; contents: ConvertOptions['contents']; onContents: (v: ConvertOptions['contents']) => void; headings: number }) => (
  <>
    <PanelSection title="Cover page">
      <Toggle label="Add a cover page" checked={cover.on} onChange={(on) => onCover({ ...cover, on })} />
      {cover.on && (
        <>
          <Field id="wtp-cover-title" label="Title" value={cover.title} onChange={(title) => onCover({ ...cover, title })} placeholder="The document's title" />
          <Field id="wtp-cover-sub" label="Subtitle" value={cover.subtitle} onChange={(subtitle) => onCover({ ...cover, subtitle })} />
          <div className="grid grid-cols-2 gap-x-3">
            <Field id="wtp-cover-author" label="Author" value={cover.author} onChange={(author) => onCover({ ...cover, author })} />
            <Field id="wtp-cover-date" label="Date" value={cover.date} onChange={(date) => onCover({ ...cover, date })} />
          </div>
          <div className="flex gap-3 py-2">
            <ColourField id="wtp-cover-bg" label="Background" value={cover.background} onChange={(background) => onCover({ ...cover, background })} />
            <ColourField id="wtp-cover-accent" label="Accent" value={cover.accent} onChange={(accent) => onCover({ ...cover, accent })} />
          </div>
        </>
      )}
    </PanelSection>
    <PanelSection title="Contents page" hint="A list of the headings with their page numbers. Each line is a link to its page.">
      <Toggle label="Add a contents page" checked={contents.on} onChange={(on) => onContents({ ...contents, on })} why={headings ? undefined : 'this document has no headings'} />
      {contents.on && headings > 0 && (
        <>
          <Field id="wtp-toc-title" label="Title" value={contents.title} onChange={(title) => onContents({ ...contents, title })} />
          <Choice
            label="Headings to list"
            value={contents.depth}
            onChange={(depth) => onContents({ ...contents, depth })}
            options={[
              { value: 1, label: 'Main' },
              { value: 2, label: '2 levels' },
              { value: 3, label: '3 levels' },
            ]}
          />
        </>
      )}
    </PanelSection>
  </>
);

/* ---------- Watermark ---------- */

export const WatermarkPanel = ({ wm, onChange, imageUrl, onImage }: { wm: ConvertOptions['watermark']; onChange: (v: ConvertOptions['watermark']) => void; imageUrl: string | null; onImage: (f: File) => void }) => (
  <PanelSection title="Watermark">
    <Choice
      value={wm.kind}
      onChange={(kind) => onChange({ ...wm, kind })}
      options={[
        { value: 'none', label: 'None' },
        { value: 'text', label: 'Text' },
        { value: 'image', label: 'Picture' },
      ]}
    />
    {wm.kind === 'text' && (
      <>
        <Field id="wtp-wm-text" label="Text" value={wm.text} onChange={(text) => onChange({ ...wm, text })} />
        <ColourField id="wtp-wm-color" label="Colour" value={wm.color} onChange={(color) => onChange({ ...wm, color })} />
        <RangeField id="wtp-wm-size" label="Size" value={wm.size} min={16} max={160} unit=" pt" onChange={(size) => onChange({ ...wm, size })} />
        <RangeField id="wtp-wm-angle" label="Angle" value={wm.angle} min={-90} max={90} unit="°" onChange={(angle) => onChange({ ...wm, angle })} />
      </>
    )}
    {wm.kind === 'image' && (
      <>
        <label className={cn(toolbarSecondary, 'mt-1 w-full cursor-pointer')}>
          {imageUrl ? <img src={imageUrl} alt="" className="h-5 w-5 rounded object-contain" /> : <ImagePlus className="h-4 w-4" />}
          {imageUrl ? 'Change picture' : 'Choose a picture'}
          <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => (e.target.files?.[0] && onImage(e.target.files[0]), (e.target.value = ''))} />
        </label>
        <RangeField id="wtp-wm-scale" label="Size" value={Math.round(wm.scale * 100)} min={10} max={100} unit="%" onChange={(v) => onChange({ ...wm, scale: v / 100 })} />
      </>
    )}
    {wm.kind !== 'none' && (
      <>
        <RangeField id="wtp-wm-opacity" label="Opacity" value={Math.round(wm.opacity * 100)} min={5} max={100} unit="%" onChange={(v) => onChange({ ...wm, opacity: v / 100 })} />
        <Toggle label="Behind the text" checked={wm.behind} onChange={(behind) => onChange({ ...wm, behind })} hint="Off puts it on top, which is harder to remove." />
      </>
    )}
  </PanelSection>
);

/* ---------- Output ---------- */

export interface FontsInfo {
  fonts: { family: string; used: string; from: string; exact: boolean }[];
  missing: string[];
  added: { family: string; from: string }[];
}

export const OutputPanel = ({
  options,
  set,
  fonts,
  canDeviceFonts,
  onDeviceFonts,
  onFontFile,
  pageCount,
  canCompress,
}: {
  options: ConvertOptions;
  set: <K extends keyof ConvertOptions>(k: K, v: ConvertOptions[K]) => void;
  fonts: FontsInfo | null;
  canDeviceFonts: boolean;
  onDeviceFonts: () => void;
  onFontFile: (f: File[]) => void;
  pageCount: number | null;
  canCompress: boolean;
}) => {
  const pw = options.password;
  const swapped = fonts?.fonts.filter((f) => f.family.toLowerCase() !== f.used.toLowerCase()) ?? [];
  return (
    <>
      <PanelSection title="Quality" hint="Text always stays sharp, selectable text. This only changes pictures.">
        <Choice
          value={options.quality}
          onChange={(v) => set('quality', v)}
          why={canCompress ? undefined : 'this browser cannot recompress pictures'}
          options={[
            { value: 'high', label: 'High', title: 'Pictures as they are in the document' },
            { value: 'balanced', label: 'Balanced', title: 'Large photos saved smaller, still sharp on screen and in print' },
            { value: 'small', label: 'Small', title: 'Smallest file, for email' },
          ]}
        />
      </PanelSection>
      <PanelSection title="Pages">
        <Field id="wtp-pages" label="Pages to include" value={options.pages} onChange={(v) => set('pages', v)} placeholder={pageCount ? `All ${pageCount}` : 'All'} hint="For example 1-3, 5, 8-. Counted in the PDF, cover and contents included." />
        <Toggle label="Bookmarks from headings" checked={options.bookmarks} onChange={(v) => set('bookmarks', v)} hint="Shown in the side panel of PDF readers, nested like your headings." />
      </PanelSection>
      <PanelSection title="Fonts" hint="Fonts are built into the PDF, so it looks the same everywhere. Missing fonts are replaced with open fonts of the same or similar shape.">
        {fonts ? (
          <>
            {swapped.length > 0 && (
              <ul className="mb-2 grid gap-1 text-[13px] text-gray-600 dark:text-gray-300">
                {swapped.map((f) => (
                  <li key={f.family} className="flex items-baseline justify-between gap-2">
                    <span className="truncate">{f.family}</span>
                    <span className={cn('shrink-0 text-right', f.exact ? 'text-gray-500' : 'text-amber-700 dark:text-amber-300')}>
                      {f.used}
                      {f.exact ? ' · same widths' : ' · looks different'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {fonts.missing.length > 0 && (
              <Note tone="warn">
                {fonts.missing.length} character{fonts.missing.length === 1 ? '' : 's'} ({fonts.missing.slice(0, 8).join(' ')}
                {fonts.missing.length > 8 ? ' …' : ''}) have no font here and show as boxes. Use fonts on this device or add a font that has them.
              </Note>
            )}
            {!swapped.length && !fonts.missing.length && <p className="text-[13px] text-gray-600 dark:text-gray-300">All fonts are available.</p>}
            {fonts.added.length > 0 && <p className="mt-2 text-[12.5px] text-gray-500 dark:text-gray-400">Added: {[...new Set(fonts.added.map((a) => a.family))].join(', ')}</p>}
          </>
        ) : (
          <p className="text-[13px] text-gray-500 dark:text-gray-400">Shown after the preview is made.</p>
        )}
        <div className="mt-2 grid gap-2">
          {canDeviceFonts && (
            <button type="button" onClick={onDeviceFonts} className={cn(toolbarSecondary, 'w-full')} title="Your browser asks first. The fonts stay on this device.">
              <HardDrive className="h-4 w-4" />
              Use fonts on this device
            </button>
          )}
          <label className={cn(toolbarSecondary, 'w-full cursor-pointer')}>
            <Type className="h-4 w-4" />
            Add a font file
            <input type="file" multiple accept=".ttf,.otf,.ttc,font/ttf,font/otf,font/collection" className="sr-only" onChange={(e) => (onFontFile(Array.from(e.target.files ?? [])), (e.target.value = ''))} />
          </label>
        </div>
      </PanelSection>
      <PanelSection title="Document info" hint="Saved in the PDF and shown by readers and search. Left empty, the document's own info is used.">
        <Field id="wtp-title" label="Title" value={options.meta.title} onChange={(title) => set('meta', { ...options.meta, title })} />
        <Field id="wtp-author" label="Author" value={options.meta.author} onChange={(author) => set('meta', { ...options.meta, author })} />
        <Field id="wtp-subject" label="Subject" value={options.meta.subject} onChange={(subject) => set('meta', { ...options.meta, subject })} />
        <Field id="wtp-keywords" label="Keywords" value={options.meta.keywords} onChange={(keywords) => set('meta', { ...options.meta, keywords })} hint="Separate with commas." />
      </PanelSection>
      <PanelSection title="Password">
        <Toggle label="Protect with a password" checked={pw.on} onChange={(on) => set('password', { ...pw, on })} hint="AES-256, the strongest PDF encryption." />
        {pw.on && (
          <>
            <PasswordField id="wtp-pw-open" label="Password to open" value={pw.open} onChange={(open) => set('password', { ...pw, open })} hint="Leave empty to only limit printing, copying or changes." />
            <Toggle label="Allow printing" checked={pw.print} onChange={(print) => set('password', { ...pw, print })} />
            <Toggle label="Allow copying text" checked={pw.copy} onChange={(copy) => set('password', { ...pw, copy })} />
            <Toggle label="Allow changes" checked={pw.edit} onChange={(edit) => set('password', { ...pw, edit })} />
            <PasswordField id="wtp-pw-owner" label="Owner password" value={pw.owner} onChange={(owner) => set('password', { ...pw, owner })} hint="Needed to lift the limits later. Left empty, a random one is used, so nobody can lift them." />
            {!pw.open && pw.print && pw.copy && pw.edit && <Note>Add a password to open, or turn off something above. Otherwise the PDF is not protected.</Note>}
            {!pw.open && (!pw.print || !pw.copy || !pw.edit) && <Note>Limits without a password to open are a request: most readers follow them, but they can be removed.</Note>}
          </>
        )}
      </PanelSection>
    </>
  );
};
