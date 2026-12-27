'use client';

/* Export (16 formats, PDF sheet, PNG card), import (text and files, read safely) and developer utilities (mix, alpha blend, readable text, distance). */
import React, { useRef, useState } from 'react';
import { Check, Code2, Download, FileUp } from 'lucide-react';
import { PanelSection, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Note } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { SelectField, fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { bestText, blendOver, contrast, wcag } from '../engine/contrast';
import { describeDelta, deltaE } from '../engine/difference';
import { EXPORTS, exportAse, exportText, importText, parseAse, type ExportId, type Imported, type PaletteData } from '../engine/exporters';
import { cssColor, formatColor, srgbBytes, toHex } from '../engine/format';
import { toGamut } from '../engine/gamut';
import { mix, type MixSpace } from '../engine/mix';
import { parseColor } from '../engine/parse';
import { convert, type Color } from '../engine/spaces';
import { copyText } from './ColorDetails';

const save = (blob: Blob, name: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

/** A4 palette sheet with HEX, RGB, CMYK (approximate) and OKLCH for every colour. */
const savePdf = async (p: PaletteData) => {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text(p.title ?? 'Colour palette', 18, 22);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(110);
  doc.text('Made with FreeTool. CMYK values are approximate; use your printer’s ICC profile for print work.', 18, 29);
  const rowH = Math.min(30, 240 / p.colors.length);
  p.colors.forEach((c, i) => {
    const y = 38 + i * rowH;
    const [r, g, b] = srgbBytes(c);
    doc.setFillColor(r, g, b);
    doc.roundedRect(18, y, 42, rowH - 4, 2, 2, 'F');
    doc.setTextColor(23, 22, 28);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(`${toHex(c, false).toUpperCase()}  ${p.names[i]}`, 66, y + 6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(90);
    doc.text([formatColor(c, 'rgb'), formatColor(c, 'cmyk'), formatColor(c, 'oklch')], 66, y + 11);
  });
  save(doc.output('blob'), 'colour-palette.pdf');
};

export const ExportPanel = ({ data, onPng, onUse, onAdd, readable, swatches }: { data: PaletteData; onPng: () => void; onUse: (c: Color[]) => void; onAdd: (c: Color[]) => void; readable: { fg: Color; bg: Color }; swatches: Color[] }) => {
  const [fmt, setFmt] = useState<ExportId>('css');
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [paste, setPaste] = useState('');
  const [found, setFound] = useState<Imported[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const def = EXPORTS.find((f) => f.id === fmt)!;
  const text = def.binary ? null : exportText(fmt as Exclude<ExportId, 'ase'>, data);

  const flash = async (key: string, t: string) => {
    if (await copyText(t)) {
      setCopied(key);
      setTimeout(() => setCopied(null), 1400);
    }
  };
  const read = async (f: File) => {
    setErr(null);
    if (f.size > 5 * 1024 * 1024) return setErr('That file is larger than 5 MB.');
    try {
      const buf = await f.arrayBuffer();
      const head = new Uint8Array(buf.slice(0, 4));
      // ASE files start with "ASEF", whatever their name
      const isAse = head[0] === 0x41 && head[1] === 0x53 && head[2] === 0x45 && head[3] === 0x46;
      const list = isAse ? parseAse(buf) : importText(new TextDecoder().decode(buf));
      setFound(list);
      if (!list.length) setErr('No colours found in that file.');
    } catch (e) {
      setErr((e as Error).message || 'That file could not be read.');
    }
  };

  /* utilities */
  const [ua, setUa] = useState(toHex(swatches[0] ?? convert({ space: 'srgb', coords: [0.36, 0.17, 0.88], alpha: 1 }, 'oklch')));
  const [ub, setUb] = useState(toHex(swatches[swatches.length - 1] ?? convert({ space: 'srgb', coords: [1, 1, 1], alpha: 1 }, 'oklch')));
  const [ratio, setRatio] = useState(50);
  const [space, setSpace] = useState<MixSpace>('oklch');
  const [alpha, setAlpha] = useState(60);
  const A = parseColor(ua);
  const B = parseColor(ub);
  const mixed = A && B ? convert(toGamut(mix(A, B, ratio / 100, space), 'srgb'), 'oklch') : null;
  const flat = A && B ? blendOver({ ...A, alpha: alpha / 100 }, B) : null;
  const text2 = B ? bestText(B) : null;
  const bestPal = B ? [...swatches].sort((x, y) => contrast(y, B) - contrast(x, B))[0] : null;
  const read2 = wcag(readable.fg, readable.bg);

  return (
    <>
      <PanelSection title="Export" hint="Every format below is generated from your palette. Colours outside sRGB stay wide where the format allows (CSS, Tailwind 4, SwiftUI).">
        <div className="grid grid-cols-2 gap-1.5">
          {EXPORTS.map((f) => (
            <button key={f.id} type="button" aria-pressed={fmt === f.id} onClick={() => setFmt(f.id)} className={cn('h-9 truncate rounded-lg border px-2 text-[13px] font-medium text-left', fmt === f.id ? 'border-ft-purple bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet' : 'border-gray-200 text-gray-700 hover:border-gray-900 dark:border-white/15 dark:text-gray-300')}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" disabled={!text} onClick={() => text && void flash('fmt', text)} className={toolbarSecondary} title={text ? 'Copy' : 'ASE is a binary file: download it'}>
            {copied === 'fmt' ? <Check className="w-4 h-4" /> : <Code2 className="w-4 h-4" />}
            {copied === 'fmt' ? 'Copied' : 'Copy'}
          </button>
          <button type="button" onClick={() => save(def.binary ? new Blob([exportAse(data) as BlobPart], { type: def.mime }) : new Blob([text!], { type: def.mime }), def.file)} className={toolbarSecondary}>
            <Download className="w-4 h-4" /> {def.file}
          </button>
        </div>
        {text ? <pre className="mt-3 max-h-52 overflow-auto rounded-xl bg-[#23222a] p-3 text-[11px] leading-relaxed text-white/90">{text}</pre> : <p className="mt-2 text-[12px] text-gray-500 dark:text-gray-400">Adobe Swatch Exchange (ASE 1.0) with RGB swatches, for Photoshop, Illustrator and InDesign.</p>}
      </PanelSection>

      <PanelSection title="Sheets">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={onPng} className={cn(toolbarPrimary, 'h-10 px-3')}>
            <Download className="w-4 h-4" /> PNG card
          </button>
          <button type="button" disabled={busy} onClick={async () => {
            setBusy(true);
            try {
              await savePdf(data);
            } finally {
              setBusy(false);
            }
          }} className={toolbarSecondary}>
            <Download className="w-4 h-4" /> {busy ? 'Making…' : 'PDF sheet'}
          </button>
        </div>
      </PanelSection>

      <PanelSection title="Import" hint="Paste or open CSS, SCSS, JSON, JS/TS, Tailwind, design tokens, Android XML, Flutter, SwiftUI, GIMP (.gpl) or Adobe (.ase) palettes. Files are only read for colours, never run or uploaded.">
        <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={4} placeholder={':root { --brand: #5b2be0; }'} aria-label="Paste a palette or theme" spellCheck={false} className={cn(fieldClass, 'h-auto py-2 font-mono text-[12px]')} />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" disabled={!paste.trim()} onClick={() => {
            const list = importText(paste);
            setFound(list);
            setErr(list.length ? null : 'No colours found in that text.');
          }} className={toolbarSecondary}>
            Find colours
          </button>
          <button type="button" onClick={() => file.current?.click()} className={toolbarSecondary}>
            <FileUp className="w-4 h-4" /> Open file
          </button>
        </div>
        <input ref={file} type="file" accept=".ase,.gpl,.css,.scss,.sass,.less,.json,.js,.mjs,.ts,.txt,.xml,.dart,.swift" className="sr-only" onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void read(f);
          e.target.value = '';
        }} />
        {err && <div className="mt-2"><Note tone="error">{err}</Note></div>}
        {found && found.length > 0 && (
          <div className="mt-3">
            <p className="text-[13px] text-gray-600 dark:text-gray-300">
              {found.length} colour{found.length === 1 ? '' : 's'} found{found.length > 16 ? ' (the first 16 are used)' : ''}.
            </p>
            <div className="mt-2 flex flex-wrap gap-1">
              {found.slice(0, 32).map((x, i) => (
                <span key={i} className="w-6 h-6 rounded-md ring-1 ring-black/10" style={{ background: cssColor(x.color) }} title={`${x.name ?? ''} ${toHex(x.color)}`} />
              ))}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => onUse(found.slice(0, 16).map((x) => x.color))} className={cn(toolbarPrimary, 'h-10 px-3')}>
                Use these
              </button>
              <button type="button" onClick={() => onAdd(found.map((x) => x.color))} className={toolbarSecondary}>
                Add to palette
              </button>
            </div>
          </div>
        )}
      </PanelSection>

      <PanelSection title="Utilities" hint="Quick colour maths. Type any CSS colour.">
        <div className="grid grid-cols-2 gap-2">
          <input value={ua} onChange={(e) => setUa(e.target.value)} aria-label="Colour A" spellCheck={false} className={cn(fieldClass, 'h-10 font-mono text-[13px]', !A && 'border-red-400')} />
          <input value={ub} onChange={(e) => setUb(e.target.value)} aria-label="Colour B" spellCheck={false} className={cn(fieldClass, 'h-10 font-mono text-[13px]', !B && 'border-red-400')} />
        </div>
        {A && B ? (
          <div className="mt-3 space-y-3 text-[13px] text-gray-600 dark:text-gray-300">
            <div>
              <p className="font-medium text-ft-ink dark:text-white">Mix</p>
              <div className="mt-1 grid grid-cols-2 gap-2 items-center">
                <SelectField id="ut-space" value={space} onChange={(v) => setSpace(v as MixSpace)} options={['oklch', 'oklab', 'lab', 'lch', 'srgb', 'srgb-linear', 'hsl'].map((v) => ({ value: v, label: v }))} />
                <button type="button" onClick={() => mixed && void flash('mix', toHex(mixed))} className="flex items-center gap-2 text-left">
                  <span className="w-8 h-8 rounded-md ring-1 ring-black/10" style={{ background: mixed ? cssColor(mixed) : undefined }} />
                  <span className="font-mono">{copied === 'mix' ? 'Copied' : mixed && toHex(mixed)}</span>
                </button>
              </div>
              <RangeField id="ut-ratio" label="Amount of B" value={ratio} min={0} max={100} unit="%" onChange={setRatio} />
            </div>
            <div>
              <p className="font-medium text-ft-ink dark:text-white">A see-through over B</p>
              <RangeField id="ut-alpha" label="Opacity of A" value={alpha} min={0} max={100} unit="%" onChange={setAlpha} />
              <button type="button" onClick={() => flat && void flash('flat', toHex(flat))} className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-md ring-1 ring-black/10" style={{ background: flat ? cssColor(flat) : undefined }} />
                <span className="font-mono">{copied === 'flat' ? 'Copied' : flat && toHex(flat)}</span>
                <span>looks the same as A at {alpha}% over B</span>
              </button>
            </div>
            <div>
              <p className="font-medium text-ft-ink dark:text-white">Readable text on B</p>
              <p>
                {text2 && (toHex(text2) === '#ffffff' ? 'White' : 'Near-black')} text ({text2 && contrast(text2, B).toFixed(2)}:1)
                {bestPal && `; from your palette ${toHex(bestPal)} (${contrast(bestPal, B).toFixed(2)}:1)`}.
              </p>
            </div>
            <div>
              <p className="font-medium text-ft-ink dark:text-white">Difference</p>
              <p>
                ΔE2000 {deltaE(A, B).toFixed(2)} · ΔE76 {deltaE(A, B, '76').toFixed(2)} · OKLab {deltaE(A, B, 'ok').toFixed(2)} · {describeDelta(deltaE(A, B)).toLowerCase()} · contrast {contrast(A, B).toFixed(2)}:1
              </p>
            </div>
          </div>
        ) : (
          <p className="mt-2 text-[13px] text-red-600">Type two colours this tool can read.</p>
        )}
      </PanelSection>

      <PanelSection title="Easy to read?" hint="Primary colour on the background. Contrast is one part of accessibility, not all of it.">
        <div className="flex items-center gap-4 rounded-xl border border-gray-200 dark:border-white/10 p-4">
          <span className="w-12 h-12 rounded-xl grid place-items-center text-lg font-bold ring-1 ring-black/5" style={{ background: toHex(readable.bg), color: toHex(readable.fg) }}>
            Aa
          </span>
          <span>
            <span className="block text-2xl font-semibold tracking-[-0.03em] text-ft-ink dark:text-white">{read2.ratio.toFixed(2)}:1</span>
            <span className={cn('text-sm font-medium', read2.aa ? 'text-[#2f7d12]' : read2.aaLarge ? 'text-amber-700' : 'text-[#be123c]')}>{read2.aaa ? 'Passes AAA' : read2.aa ? 'Passes AA' : read2.aaLarge ? 'Large text only' : 'Too low for body text'}</span>
          </span>
        </div>
      </PanelSection>
    </>
  );
};
