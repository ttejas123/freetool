'use client';

/* The Image, Refine, Edit, View and Export tabs. */
import { useState } from 'react';
import { Brush, Download, Eraser, Hand, ImageUp, Lasso, Link2, Loader2, MousePointer2, Pentagon, Pipette, RectangleHorizontal, RotateCcw, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { ColourField, fieldClass } from '@/components/tools/Studio';
import { Choice, Note, Range, ResetButton, Toggle, smallButton } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import { DEFAULT_REFINE, type Refine } from '../core/refine';
import type { SelectOp } from '../core/edits';
import type { SourceInfo } from '../io/decode';
import { SAMPLES } from '../io/samples';
import { VIEW_MODES, type Backdrop, type Tool, type ViewMode } from './Workspace';

const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/* ---------- Image ---------- */

export const ImagePanel = ({
  info,
  thumb,
  workSize,
  onPick,
  onUrl,
  onSample,
  onRemove,
  loading,
}: {
  info: SourceInfo | null;
  thumb: string | null;
  workSize: { width: number; height: number } | null;
  onPick: () => void;
  onUrl: (url: string) => void;
  onSample: (id: string) => void;
  onRemove: () => void;
  loading: boolean;
}) => {
  const [url, setUrl] = useState('');
  return (
    <>
      {info && (
        <PanelSection title="Details">
          <div className="flex gap-3">
            {thumb && (
              <img src={thumb} alt="" className="w-20 h-20 shrink-0 rounded-lg object-contain bg-ft-mist ring-1 ring-black/5 dark:bg-white/5" />
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[13px] min-w-0">
              <dt className="text-gray-500">Name</dt>
              <dd className="truncate text-ft-ink dark:text-white" title={info.name}>
                {info.name}
              </dd>
              <dt className="text-gray-500">Format</dt>
              <dd className="text-ft-ink dark:text-white">{info.formatLabel}</dd>
              <dt className="text-gray-500">Size</dt>
              <dd className="tabular-nums text-ft-ink dark:text-white">
                {info.width}×{info.height}
              </dd>
              {info.bytes > 0 && (
                <>
                  <dt className="text-gray-500">File</dt>
                  <dd className="tabular-nums text-ft-ink dark:text-white">{size(info.bytes)}</dd>
                </>
              )}
              {workSize && (workSize.width !== info.width || workSize.height !== info.height) && (
                <>
                  <dt className="text-gray-500">Editing at</dt>
                  <dd className="tabular-nums text-ft-ink dark:text-white">
                    {workSize.width}×{workSize.height}
                  </dd>
                </>
              )}
            </dl>
          </div>
          {info.notes.map((n) => (
            <p key={n} className="mt-2 text-[13px] text-gray-500 dark:text-gray-400">
              {n}
            </p>
          ))}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={onPick} className={smallButton} disabled={loading}>
              <ImageUp className="w-4 h-4" /> Replace
            </button>
            <button type="button" onClick={onRemove} className={smallButton}>
              <Trash2 className="w-4 h-4" /> Remove
            </button>
          </div>
        </PanelSection>
      )}
      <PanelSection title={info ? 'Open another image' : 'Open an image'} hint="PNG, JPG, WebP, AVIF, GIF (first frame), BMP; TIFF and HEIC where the browser supports them. Drop or paste works too.">
        {!info && (
          <button type="button" onClick={onPick} className={cn(smallButton, 'w-full h-11')} disabled={loading}>
            <ImageUp className="w-4 h-4" /> Choose image
          </button>
        )}
        <form
          className={cn('flex gap-2', !info && 'mt-3')}
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) onUrl(url);
          }}
        >
          <label htmlFor="rb-url" className="sr-only">
            Image web address
          </label>
          <input id="rb-url" type="url" inputMode="url" placeholder="https://…/photo.jpg" value={url} onChange={(e) => setUrl(e.target.value)} className={cn(fieldClass, 'h-10 text-sm')} />
          <button type="submit" className={cn(smallButton, 'h-10 shrink-0')} disabled={loading || !url.trim()}>
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
            Load
          </button>
        </form>
        <p className="mt-2 text-[13px] text-gray-500 dark:text-gray-400">Web addresses only load when that site allows it (CORS).</p>
      </PanelSection>
      <PanelSection title="Or try a sample">
        <div className="grid grid-cols-2 gap-2">
          {SAMPLES.map((s) => (
            <button key={s.id} type="button" onClick={() => onSample(s.id)} className={cn(smallButton, 'justify-start')} disabled={loading}>
              {s.label}
            </button>
          ))}
        </div>
      </PanelSection>
      <PanelSection>
        <Note>Everything runs in this browser. Images are never uploaded; only the AI model files are downloaded, once.</Note>
      </PanelSection>
    </>
  );
};

/* ---------- Refine ---------- */

export const RefinePanel = ({
  r,
  set,
  onReset,
  onResetAll,
  hasEdits,
  disabled,
}: {
  r: Refine;
  set: (patch: Partial<Refine>, tag?: string) => void;
  onReset: (keys: (keyof Refine)[]) => void;
  onResetAll: () => void;
  hasEdits: boolean;
  disabled: boolean;
}) => {
  const changed = (keys: (keyof Refine)[]) => keys.some((k) => r[k] !== DEFAULT_REFINE[k]);
  const section = (title: string, keys: (keyof Refine)[], hint: string | undefined, body: React.ReactNode) => (
    <PanelSection title={title} hint={hint} action={<ResetButton onClick={() => onReset(keys)} disabled={!changed(keys)} />}>
      {body}
    </PanelSection>
  );
  return (
    <div className={cn(disabled && 'opacity-60')}>
      {disabled && <Note>Remove a background first; these settings then fine-tune the mask. They never change the original image.</Note>}
      {section(
        'Edge',
        ['threshold', 'softness', 'edgeAware', 'detail'],
        undefined,
        <>
          <Range id="rb-th" label="Threshold" value={r.threshold} min={1} max={99} onChange={(v) => set({ threshold: v }, 'threshold')} hint="Higher keeps less of the uncertain edge." />
          <Range id="rb-soft" label="Softness" value={r.softness} min={0} max={100} unit="%" onChange={(v) => set({ softness: v }, 'softness')} hint="0 gives a hard cut; 100 keeps the model’s soft edge." />
          <Range id="rb-ea" label="Edge-aware refinement" value={r.edgeAware} min={0} max={20} unit="px" onChange={(v) => set({ edgeAware: v }, 'edgeAware')} hint="Snaps the edge to the photo’s outlines. 2–4 px works best." />
          <Range id="rb-detail" label="Fine detail" value={r.detail} min={0} max={100} onChange={(v) => set({ detail: v }, 'detail')} why={r.edgeAware ? undefined : 'turn on Edge-aware refinement'} hint="Higher follows finer strands such as hair." />
        </>,
      )}
      {section(
        'Clean up',
        ['smooth', 'holes', 'specks', 'keepLargest'],
        undefined,
        <>
          <Range id="rb-smooth" label="Smooth outline" value={r.smooth} min={0} max={20} unit="px" onChange={(v) => set({ smooth: v }, 'smooth')} />
          <Choice
            label="Fill holes"
            value={r.holes}
            onChange={(v) => set({ holes: v })}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'small', label: 'Small', title: 'Holes under 1% of the image' },
              { value: 'all', label: 'All', title: 'Every enclosed gap, e.g. a handle’s opening' },
            ]}
          />
          <Range id="rb-specks" label="Remove specks under" value={r.specks} min={0} max={5} step={0.05} unit="%" onChange={(v) => set({ specks: v }, 'specks')} hint="Separate bits smaller than this share of the image are removed." />
          <Toggle label="Keep only the main subject" checked={r.keepLargest} onChange={(v) => set({ keepLargest: v })} />
        </>,
      )}
      {section(
        'Shape',
        ['shift', 'feather'],
        'Sizes are in pixels of the original image.',
        <>
          <Range id="rb-shift" label="Shrink / grow" value={r.shift} min={-40} max={40} unit="px" onChange={(v) => set({ shift: v }, 'shift')} />
          <Range id="rb-feather" label="Feather" value={r.feather} min={0} max={40} unit="px" onChange={(v) => set({ feather: v }, 'feather')} />
        </>,
      )}
      {section(
        'Colour',
        ['decontaminate', 'despill', 'despillArea', 'spillColor'],
        'Fixes colour fringes left by the old background. Changes colours only along the edge (or the whole subject for spill).',
        <>
          <Range id="rb-decon" label="Edge colour clean-up" value={r.decontaminate} min={0} max={100} unit="%" onChange={(v) => set({ decontaminate: v }, 'decon')} />
          <Range id="rb-spill" label="Spill suppression" value={r.despill} min={0} max={100} unit="%" onChange={(v) => set({ despill: v }, 'spill')} hint="Removes a colour cast from the background, e.g. green from a green screen." />
          {r.despill > 0 && (
            <>
              <Choice
                label="Apply to"
                value={r.despillArea}
                onChange={(v) => set({ despillArea: v })}
                options={[
                  { value: 'edges', label: 'Edges' },
                  { value: 'all', label: 'Whole subject' },
                ]}
              />
              <Toggle label="Pick spill colour" checked={r.spillColor !== 'auto'} onChange={(v) => set({ spillColor: v ? '#00b140' : 'auto' })} hint={r.spillColor === 'auto' ? 'Automatic: the key colour, or the removed background’s average colour.' : undefined} />
              {r.spillColor !== 'auto' && <ColourField id="rb-spillc" label="Spill colour" value={r.spillColor} onChange={(v) => set({ spillColor: v }, 'spillc')} />}
            </>
          )}
        </>,
      )}
      {section(
        'Output',
        ['opacity', 'invert'],
        undefined,
        <>
          <Range id="rb-op" label="Subject opacity" value={r.opacity} min={0} max={100} unit="%" onChange={(v) => set({ opacity: v }, 'opacity')} />
          <Toggle label="Invert mask" checked={r.invert} onChange={(v) => set({ invert: v })} hint="Keeps the background and removes the subject." />
        </>,
      )}
      <PanelSection>
        <button type="button" className={cn(smallButton, 'w-full')} onClick={onResetAll} disabled={disabled}>
          <RotateCcw className="w-4 h-4" /> Back to the original {hasEdits ? 'mask (clears brush edits)' : 'mask'}
        </button>
      </PanelSection>
    </div>
  );
};

/* ---------- Edit ---------- */

export interface BrushPrefs {
  size: number;
  hardness: number;
  opacity: number;
  feather: number;
}

const TOOLS: { id: Tool; label: string; icon: typeof Brush; title: string; key: string }[] = [
  { id: 'pan', label: 'Hand', icon: Hand, title: 'Move around (H, or hold Space)', key: 'H' },
  { id: 'erase', label: 'Erase', icon: Eraser, title: 'Paint to remove (E)', key: 'E' },
  { id: 'restore', label: 'Restore', icon: Brush, title: 'Paint to bring back the original (R)', key: 'R' },
  { id: 'refine', label: 'Refine edge', icon: Sparkles, title: 'Paint over hair or fuzzy edges to make them follow the photo (F)', key: 'F' },
  { id: 'wand', label: 'Magic wand', icon: Wand2, title: 'Select a connected area of similar colour (W)', key: 'W' },
  { id: 'pick', label: 'Colour', icon: Pipette, title: 'Select every pixel of a similar colour (I)', key: 'I' },
  { id: 'rect', label: 'Rectangle', icon: RectangleHorizontal, title: 'Select a rectangle (M)', key: 'M' },
  { id: 'lasso', label: 'Lasso', icon: Lasso, title: 'Select by drawing freehand (L)', key: 'L' },
  { id: 'polygon', label: 'Polygon', icon: Pentagon, title: 'Select with straight lines: click points, click the first to close (P)', key: 'P' },
];
export const TOOL_KEYS: Record<string, Tool> = Object.fromEntries(TOOLS.map((t) => [t.key.toLowerCase(), t.id]));

export const EditPanel = ({
  tool,
  setTool,
  brush,
  setBrush,
  selectOp,
  setSelectOp,
  wandTolerance,
  setWandTolerance,
  selectFeather,
  setSelectFeather,
  hasSelection,
  onSelection,
  hasEdits,
  onClearEdits,
  disabled,
}: {
  tool: Tool;
  setTool: (t: Tool) => void;
  brush: BrushPrefs;
  setBrush: (patch: Partial<BrushPrefs>) => void;
  selectOp: SelectOp;
  setSelectOp: (o: SelectOp) => void;
  wandTolerance: number;
  setWandTolerance: (v: number) => void;
  selectFeather: number;
  setSelectFeather: (v: number) => void;
  hasSelection: boolean;
  onSelection: (action: 'erase' | 'restore' | 'refine' | 'invert' | 'clear') => void;
  hasEdits: boolean;
  onClearEdits: () => void;
  disabled: boolean;
}) => {
  const isBrush = tool === 'erase' || tool === 'restore' || tool === 'refine';
  const isSelect = ['wand', 'pick', 'rect', 'lasso', 'polygon'].includes(tool);
  return (
    <div className={cn(disabled && 'opacity-60 pointer-events-none')} aria-disabled={disabled}>
      {disabled && <Note>Remove a background first, then fix any area by hand here.</Note>}
      <PanelSection title="Tools">
        <div className="grid grid-cols-3 gap-1.5">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              title={t.title}
              aria-pressed={tool === t.id}
              onClick={() => setTool(t.id)}
              className={cn(
                'h-14 rounded-lg border px-1 flex flex-col items-center justify-center gap-1 text-[12px] font-medium transition-colors',
                tool === t.id ? 'border-ft-purple bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet' : 'border-gray-200 text-gray-700 hover:border-gray-900 dark:border-white/15 dark:text-gray-300 dark:hover:border-white',
              )}
            >
              <t.icon className="w-4 h-4" />
              {t.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[13px] text-gray-500 dark:text-gray-400">Shortcuts: {TOOLS.map((t) => t.key).join(' ')} · [ ] brush size · Ctrl+Z undo</p>
      </PanelSection>

      {isBrush && (
        <PanelSection title="Brush" hint="Sizes are in pixels of the image you are editing.">
          <Range id="rb-bsize" label="Size" value={brush.size} min={1} max={400} unit="px" onChange={(v) => setBrush({ size: v })} />
          <Range id="rb-bhard" label="Hardness" value={brush.hardness} min={0} max={100} unit="%" onChange={(v) => setBrush({ hardness: v })} />
          <Range id="rb-bop" label="Opacity" value={brush.opacity} min={1} max={100} unit="%" onChange={(v) => setBrush({ opacity: v })} />
          <Range id="rb-bfeather" label="Feather" value={brush.feather} min={0} max={100} unit="px" onChange={(v) => setBrush({ feather: v })} />
          {tool === 'refine' && <p className="text-[13px] text-gray-500 dark:text-gray-400">Paints the edge-aware version of the mask, which follows hair and fur in the photo.</p>}
        </PanelSection>
      )}

      {(isSelect || hasSelection) && (
        <PanelSection title="Selection">
          <div className="-my-2">
            <Choice
              value={selectOp}
              onChange={setSelectOp}
              options={[
                { value: 'replace', label: 'New', title: 'Replace the selection' },
                { value: 'add', label: 'Add', title: 'Add to the selection (or hold Shift)' },
                { value: 'subtract', label: 'Subtract', title: 'Take away from the selection (or hold Alt)' },
              ]}
            />
          </div>
          {(tool === 'wand' || tool === 'pick') && <Range id="rb-wtol" label="Colour tolerance" value={wandTolerance} min={1} max={100} onChange={setWandTolerance} />}
          <Range id="rb-sfeather" label="Soften selection edge" value={selectFeather} min={0} max={30} unit="px" onChange={setSelectFeather} hint="Applied when you erase or restore the selection." />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" className={smallButton} disabled={!hasSelection} onClick={() => onSelection('erase')}>
              <Eraser className="w-4 h-4" /> Erase
            </button>
            <button type="button" className={smallButton} disabled={!hasSelection} onClick={() => onSelection('restore')}>
              <Brush className="w-4 h-4" /> Restore
            </button>
            <button type="button" className={smallButton} disabled={!hasSelection} onClick={() => onSelection('refine')} title="Make the edges inside the selection follow the photo">
              <Sparkles className="w-4 h-4" /> Refine edges
            </button>
            <button type="button" className={smallButton} disabled={!hasSelection} onClick={() => onSelection('invert')}>
              <MousePointer2 className="w-4 h-4" /> Invert
            </button>
          </div>
          <button type="button" className={cn(smallButton, 'mt-2 w-full')} disabled={!hasSelection} onClick={() => onSelection('clear')}>
            Clear selection
          </button>
        </PanelSection>
      )}

      <PanelSection>
        <button type="button" className={cn(smallButton, 'w-full')} disabled={!hasEdits} onClick={onClearEdits}>
          <Trash2 className="w-4 h-4" /> Clear all hand edits
        </button>
      </PanelSection>
    </div>
  );
};

/* ---------- View ---------- */

export const ViewPanel = ({
  mode,
  setMode,
  backdrop,
  setBackdrop,
  custom,
  setCustom,
  tint,
  setTint,
}: {
  mode: ViewMode;
  setMode: (m: ViewMode) => void;
  backdrop: Backdrop;
  setBackdrop: (b: Backdrop) => void;
  custom: string;
  setCustom: (c: string) => void;
  tint: string;
  setTint: (c: string) => void;
}) => (
  <>
    <PanelSection title="Preview">
      <div className="grid grid-cols-2 gap-1.5">
        {VIEW_MODES.map((v) => (
          <button
            key={v.value}
            type="button"
            title={v.title}
            aria-pressed={mode === v.value}
            onClick={() => setMode(v.value)}
            className={cn(
              'h-10 rounded-lg border px-2.5 text-left text-[13px] font-medium transition-colors',
              mode === v.value ? 'border-ft-purple bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet' : 'border-gray-200 text-gray-700 hover:border-gray-900 dark:border-white/15 dark:text-gray-300 dark:hover:border-white',
            )}
          >
            {v.label}
          </button>
        ))}
      </div>
      {mode === 'overlay' && (
        <div className="pt-3">
          <ColourField id="rb-tint" label="Removed-area colour" value={tint} onChange={setTint} />
        </div>
      )}
    </PanelSection>
    <PanelSection title="Test background" hint="Only for checking edges; downloads stay transparent.">
      <div className="-my-2">
        <Choice
          value={backdrop}
          onChange={setBackdrop}
          options={[
            { value: 'checker', label: 'Checks', title: 'Transparent' },
            { value: 'white', label: 'White' },
            { value: 'black', label: 'Black' },
            { value: 'custom', label: 'Colour' },
          ]}
        />
      </div>
      {backdrop === 'custom' && (
        <div className="pt-2">
          <ColourField id="rb-backdrop" label="Background colour" value={custom} onChange={setCustom} />
        </div>
      )}
    </PanelSection>
    <PanelSection title="Navigate">
      <ul className="text-[13px] text-gray-500 dark:text-gray-400 space-y-1">
        <li>Scroll or pinch to zoom; hold Space and drag (or use the Hand) to pan</li>
        <li>
          <kbd className="font-mono">+</kbd> <kbd className="font-mono">−</kbd> zoom · <kbd className="font-mono">0</kbd> fit · <kbd className="font-mono">1</kbd> actual size
        </li>
        <li>Ctrl+Z undo · Ctrl+Shift+Z redo</li>
      </ul>
    </PanelSection>
  </>
);

/* ---------- Export (basic; the full export dialog comes in phase 2) ---------- */

export const ExportPanel = ({
  name,
  setName,
  onExport,
  exporting,
  ready,
  info,
  lastExport,
}: {
  name: string;
  setName: (n: string) => void;
  onExport: (kind: 'cutout' | 'mask' | 'background') => void;
  exporting: string | null;
  ready: boolean;
  info: SourceInfo | null;
  lastExport: { label: string; width: number; height: number; bytes: number; ms: number; note: string | null } | null;
}) => (
  <>
    <PanelSection title="File name">
      <label htmlFor="rb-name" className="sr-only">
        File name
      </label>
      <input id="rb-name" value={name} onChange={(e) => setName(e.target.value)} className={cn(fieldClass, 'h-10 text-sm')} maxLength={80} />
    </PanelSection>
    <PanelSection title="Download PNG" hint={info && info.format !== 'sample' ? `At the original size, ${info.width}×${info.height}.` : 'At the image’s size.'}>
      <div className="space-y-2">
        {(
          [
            ['cutout', 'Transparent PNG', 'The subject with a transparent background'],
            ['background', 'Background only', 'What was removed, with the subject cut out'],
            ['mask', 'Mask (black & white)', 'White = kept, black = removed; for other editors'],
          ] as const
        ).map(([kind, label, hint]) => (
          <button key={kind} type="button" disabled={!ready || !!exporting} onClick={() => onExport(kind)} className={cn(smallButton, 'w-full h-auto py-2 justify-between text-left')}>
            <span>
              <span className="block">{label}</span>
              <span className="block text-[12px] font-normal text-gray-500 dark:text-gray-400">{hint}</span>
            </span>
            {exporting === kind ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          </button>
        ))}
      </div>
      {lastExport && (
        <p className="mt-3 text-[13px] text-gray-500 dark:text-gray-400 tabular-nums">
          {lastExport.label}: {lastExport.width}×{lastExport.height}, {size(lastExport.bytes)}, made in {lastExport.ms < 1000 ? `${Math.round(lastExport.ms)} ms` : `${(lastExport.ms / 1000).toFixed(1)} s`}.
        </p>
      )}
      {lastExport?.note && (
        <div className="mt-2">
          <Note tone="warn">{lastExport.note}</Note>
        </div>
      )}
    </PanelSection>
  </>
);
