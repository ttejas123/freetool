'use client';

/* "Colours" tab: source palette, and the traced palette with per-colour editing and palette tools. */
import { memo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Copy, Dices, Download, Eye, EyeOff, Lock, LockOpen, Merge, Palette as PaletteIcon, RotateCcw, Trash2 } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { cn } from '@/lib/utils';
import type { SwatchInfo } from '../core/types';
import { PRESET_PALETTES, type PaletteEntry } from '../core/document';
import { hslToRgb, parseHex, rgbToHsl, safeHex, toHex } from '../core/color';
import { Range, smallButton } from './controls';

const iconBtn = 'w-7 h-7 shrink-0 rounded-md grid place-items-center text-gray-500 hover:text-ft-ink hover:bg-ft-mist dark:hover:text-white dark:hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition-colors';
const numBox = 'w-full h-8 rounded-md border border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-1.5 text-center text-[13px] tabular-nums text-ft-ink dark:text-white focus:outline-none focus:border-ft-purple';

const HexInput = ({ value, onCommit, label }: { value: string; onCommit: (hex: string) => void; label: string }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const c = parseHex(draft);
    if (c) onCommit(toHex(c));
    setDraft(null);
  };
  return (
    <input
      aria-label={label}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setDraft(null);
      }}
      spellCheck={false}
      className={cn('w-[5.5rem] h-8 rounded-md border bg-white dark:bg-white/5 px-2 font-mono text-[13px] uppercase text-ft-ink dark:text-white focus:outline-none', draft !== null && !parseHex(draft) ? 'border-red-400' : 'border-gray-200 dark:border-white/15 focus:border-ft-purple')}
    />
  );
};

const Triple = ({ label, names, value, max, onCommit }: { label: string; names: string[]; value: number[]; max: number[]; onCommit: (v: number[]) => void }) => (
  <div>
    <p className="mb-1 text-[12px] font-medium text-gray-500">{label}</p>
    <div className="grid grid-cols-3 gap-1.5">
      {names.map((n, i) => (
        <label key={n} className="block">
          <span className="sr-only">{`${label} ${n}`}</span>
          <input
            type="number"
            min={0}
            max={max[i]}
            value={value[i]}
            onChange={(e) => {
              const v = Math.min(max[i], Math.max(0, Math.round(Number(e.target.value) || 0)));
              const next = [...value];
              next[i] = v;
              onCommit(next);
            }}
            className={numBox}
          />
          <span className="mt-0.5 block text-center text-[11px] text-gray-400" aria-hidden="true">
            {n}
          </span>
        </label>
      ))}
    </div>
  </div>
);

const Row = memo(function Row({
  e,
  index,
  count,
  onColor,
  onPatch,
  onMove,
  onRemove,
  onHighlight,
}: {
  e: PaletteEntry;
  index: number;
  count: number;
  onColor: (from: string, to: string) => void;
  onPatch: (color: string, patch: { opacity?: number; hidden?: boolean; locked?: boolean }) => void;
  onMove: (color: string, dir: -1 | 1) => void;
  onRemove: (color: string) => void;
  onHighlight: (color: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const rgb = parseHex(e.color) ?? [0, 0, 0];
  const hsl = rgbToHsl(rgb);
  return (
    <li className={cn('rounded-xl border border-gray-100 dark:border-white/10', e.hidden && 'opacity-60')} onMouseEnter={() => onHighlight(e.color)} onMouseLeave={() => onHighlight(null)} onFocus={() => onHighlight(e.color)} onBlur={() => onHighlight(null)}>
      <div className="flex items-center gap-1.5 p-1.5">
        <label className="relative w-8 h-8 shrink-0 rounded-md ring-1 ring-black/10 overflow-hidden cursor-pointer" style={{ background: e.color }} title="Pick a colour">
          <span className="sr-only">Colour {index + 1}</span>
          <input type="color" value={e.color} disabled={e.locked} onChange={(ev) => onColor(e.color, ev.target.value)} className="absolute inset-0 opacity-0 cursor-pointer disabled:cursor-not-allowed" />
        </label>
        {e.locked ? <span className="w-[5.5rem] font-mono text-[13px] uppercase text-gray-500">{e.color}</span> : <HexInput value={e.color} label={`Colour ${index + 1} hex`} onCommit={(hex) => onColor(e.color, hex)} />}
        <span className="flex-1 min-w-0 truncate text-[12px] tabular-nums text-gray-500" title={`${e.paths} paths, ${e.nodes} nodes, ${Math.round(e.coverage * 100)}% of the image`}>
          {e.paths} {e.paths === 1 ? 'path' : 'paths'}
        </span>
        <button type="button" className={iconBtn} onClick={() => onPatch(e.color, { hidden: !e.hidden })} aria-label={e.hidden ? 'Show colour' : 'Hide colour'} title={e.hidden ? 'Show' : 'Hide'}>
          {e.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>
        <button type="button" className={cn(iconBtn, e.locked && 'text-ft-purple')} onClick={() => onPatch(e.color, { locked: !e.locked })} aria-pressed={e.locked} aria-label={e.locked ? 'Unlock colour' : 'Lock colour'} title={e.locked ? 'Locked: palette tools leave it alone' : 'Lock'}>
          {e.locked ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5" />}
        </button>
        <button type="button" className={iconBtn} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="More for this colour" title="RGB, HSL, opacity, order">
          <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', open && 'rotate-180')} />
        </button>
      </div>
      {open && (
        <div className="px-2.5 pb-2.5 pt-1 space-y-2.5 border-t border-gray-100 dark:border-white/10">
          <Triple label="RGB" names={['R', 'G', 'B']} value={rgb} max={[255, 255, 255]} onCommit={(v) => !e.locked && onColor(e.color, toHex(v))} />
          <Triple label="HSL" names={['H', 'S', 'L']} value={hsl} max={[359, 100, 100]} onCommit={(v) => !e.locked && onColor(e.color, toHex(hslToRgb(v)))} />
          <div className="-my-2">
            <Range id={`st-op-${index}`} label="Opacity" value={Math.round(e.opacity * 100)} min={0} max={100} unit="%" onChange={(v) => onPatch(e.color, { opacity: v / 100 })} why={e.locked ? 'the colour is locked' : undefined} />
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" className={cn(smallButton, 'h-8 flex-1')} onClick={() => onMove(e.color, 1)} disabled={index === count - 1} title="Draw later, on top">
              <ArrowUp className="w-3.5 h-3.5" /> Forward
            </button>
            <button type="button" className={cn(smallButton, 'h-8 flex-1')} onClick={() => onMove(e.color, -1)} disabled={index === 0} title="Draw earlier, underneath">
              <ArrowDown className="w-3.5 h-3.5" /> Back
            </button>
            <button type="button" className={cn(smallButton, 'h-8')} onClick={() => onRemove(e.color)} disabled={e.locked} aria-label="Remove this colour's paths" title="Remove its paths">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </li>
  );
});

export const ColoursPanel = ({
  entries,
  source,
  onColor,
  onPatch,
  onMove,
  onRemove,
  onHighlight,
  onMerge,
  onGrayscale,
  onRandom,
  onPreset,
  onRestore,
  onCopy,
  onDownloadJson,
}: {
  entries: PaletteEntry[];
  source: SwatchInfo[];
  onColor: (from: string, to: string) => void;
  onPatch: (color: string, patch: { opacity?: number; hidden?: boolean; locked?: boolean }) => void;
  onMove: (color: string, dir: -1 | 1) => void;
  onRemove: (color: string) => void;
  onHighlight: (color: string | null) => void;
  onMerge: (tolerance: number) => void;
  onGrayscale: () => void;
  onRandom: () => void;
  onPreset: (colors: string[]) => void;
  onRestore: () => void;
  onCopy: (kind: 'hex' | 'css' | 'json') => void;
  onDownloadJson: () => void;
}) => {
  const [tol, setTol] = useState(12);
  if (!entries.length && !source.length) return <p className="text-sm text-gray-500 dark:text-gray-400">Trace an image to see and edit its colours.</p>;
  // listed front (top) first
  const listed = entries.map((e, i) => ({ e, i })).reverse();
  return (
    <>
      <PanelSection title="Traced colours" hint="Top of the list is drawn on top. Hover a colour to see where it is.">
        <ul className="space-y-1.5">
          {listed.map(({ e, i }) => (
            <Row key={e.color} e={e} index={i} count={entries.length} onColor={onColor} onPatch={onPatch} onMove={onMove} onRemove={onRemove} onHighlight={onHighlight} />
          ))}
        </ul>
        <p className="mt-2 text-[12px] text-gray-400">
          {entries.length} colours · {entries.reduce((a, e) => a + e.paths, 0)} paths
        </p>
      </PanelSection>

      <PanelSection title="Palette tools">
        <div className="-mt-2">
          <Range id="st-merge-tol" label="Merge similar colours" value={tol} min={1} max={40} onChange={setTol} hint="Colours closer than this take the colour of the larger one" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={smallButton} onClick={() => onMerge(tol)}>
            <Merge className="w-4 h-4" /> Merge
          </button>
          <button type="button" className={smallButton} onClick={onGrayscale}>
            <PaletteIcon className="w-4 h-4" /> Grayscale
          </button>
          <button type="button" className={smallButton} onClick={onRandom}>
            <Dices className="w-4 h-4" /> Random
          </button>
          <button type="button" className={smallButton} onClick={onRestore}>
            <RotateCcw className="w-4 h-4" /> Restore
          </button>
        </div>
        <p className="mt-4 mb-2 text-[13px] font-semibold text-ft-ink dark:text-white">Apply a palette</p>
        <div className="grid grid-cols-2 gap-2">
          {PRESET_PALETTES.map((p) => (
            <button key={p.name} type="button" onClick={() => onPreset(p.colors)} className="group rounded-lg border border-gray-200 dark:border-white/15 p-1.5 text-left hover:border-gray-900 dark:hover:border-white transition-colors" title={`Map colours to ${p.name}, darkest to darkest`}>
              <span className="flex h-5 rounded overflow-hidden">
                {p.colors.map((c) => (
                  <span key={c} className="flex-1" style={{ background: c }} />
                ))}
              </span>
              <span className="mt-1 block text-[12px] font-medium text-gray-600 dark:text-gray-300">{p.name}</span>
            </button>
          ))}
        </div>
        <p className="mt-2 text-[12px] text-gray-400">Locked colours are never changed by these tools.</p>
      </PanelSection>

      {source.length > 0 && (
        <PanelSection title="Source image colours" hint="Main colours of the prepared image">
          <div className="flex flex-wrap gap-1.5">
            {source.map((s) => (
              <span key={s.color} className="inline-flex items-center gap-1.5 rounded-md border border-gray-100 dark:border-white/10 pr-1.5">
                <span className="w-6 h-6 rounded-l-md" style={{ background: safeHex(s.color) }} />
                <span className="font-mono text-[11px] uppercase text-gray-600 dark:text-gray-300">{s.color}</span>
                <span className="text-[11px] tabular-nums text-gray-400">{Math.round(s.share * 100)}%</span>
              </span>
            ))}
          </div>
        </PanelSection>
      )}

      <PanelSection title="Export palette">
        <div className="grid grid-cols-3 gap-2">
          <button type="button" className={smallButton} onClick={() => onCopy('hex')} title="Copy hex values">
            <Copy className="w-4 h-4" /> HEX
          </button>
          <button type="button" className={smallButton} onClick={() => onCopy('css')} title="Copy CSS variables">
            <Copy className="w-4 h-4" /> CSS
          </button>
          <button type="button" className={smallButton} onClick={() => onCopy('json')} title="Copy JSON">
            <Copy className="w-4 h-4" /> JSON
          </button>
        </div>
        <button type="button" className={cn(smallButton, 'mt-2 w-full')} onClick={onDownloadJson}>
          <Download className="w-4 h-4" /> Download palette.json
        </button>
      </PanelSection>
    </>
  );
};
