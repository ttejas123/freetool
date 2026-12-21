'use client';

/* "Image" tab: what was loaded, how to load another, and crop / rotate / flip. */
import { useState } from 'react';
import { FlipHorizontal2, FlipVertical2, ImageUp, Link2, Loader2, RotateCcw, RotateCw, Trash2 } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { fieldClass } from '@/components/tools/Studio';
import type { Preprocess } from '../core/types';
import type { SourceInfo } from '../io/decode';
import { SAMPLES } from '../io/samples';
import { Range, ResetButton, smallButton } from './controls';
import { cn } from '@/lib/utils';

const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export const ImportOptions = ({ onPick, onUrl, onSample, loading }: { onPick: () => void; onUrl: (url: string) => void; onSample: (id: string) => void; loading: boolean }) => {
  const [url, setUrl] = useState('');
  return (
    <>
      <PanelSection title="Open an image" hint="PNG, JPG, WebP, GIF (first frame), BMP, TIFF where the browser supports it, or SVG. Drop or paste works too.">
        <button type="button" onClick={onPick} className={cn(smallButton, 'w-full h-11')} disabled={loading}>
          <ImageUp className="w-4 h-4" /> Choose image
        </button>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) onUrl(url);
          }}
        >
          <label htmlFor="st-url" className="sr-only">
            Image web address
          </label>
          <input id="st-url" type="url" inputMode="url" placeholder="https://…/image.png" value={url} onChange={(e) => setUrl(e.target.value)} className={cn(fieldClass, 'h-10 text-sm')} />
          <button type="submit" className={cn(smallButton, 'h-10 shrink-0')} disabled={loading || !url.trim()} title="Load from web address">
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
    </>
  );
};

export const ImagePanel = ({
  info,
  thumb,
  pre,
  setPre,
  onPick,
  onRemove,
  onUrl,
  onSample,
  loading,
}: {
  info: SourceInfo | null;
  thumb: string | null;
  pre: Preprocess;
  setPre: (patch: Partial<Preprocess>) => void;
  onPick: () => void;
  onRemove: () => void;
  onUrl: (url: string) => void;
  onSample: (id: string) => void;
  loading: boolean;
}) => {
  const crop = pre.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const edges = { left: Math.round(crop.x * 100), top: Math.round(crop.y * 100), right: Math.round((1 - crop.x - crop.w) * 100), bottom: Math.round((1 - crop.y - crop.h) * 100) };
  const setEdge = (k: keyof typeof edges, v: number) => {
    const e = { ...edges, [k]: v };
    // keep at least 5% of the image
    if (e.left + e.right > 95) e[k === 'left' ? 'right' : k === 'right' ? 'left' : k] = Math.max(0, 95 - v);
    if (e.top + e.bottom > 95) e[k === 'top' ? 'bottom' : k === 'bottom' ? 'top' : k] = Math.max(0, 95 - v);
    const next = { x: e.left / 100, y: e.top / 100, w: 1 - (e.left + e.right) / 100, h: 1 - (e.top + e.bottom) / 100 };
    setPre({ crop: next.x === 0 && next.y === 0 && next.w === 1 && next.h === 1 ? null : next });
  };
  const geometryChanged = !!pre.crop || pre.rotate !== 0 || pre.flipH || pre.flipV;
  return (
    <>
      {!info ? (
        <ImportOptions onPick={onPick} onUrl={onUrl} onSample={onSample} loading={loading} />
      ) : (
        <>
          <PanelSection title="Details">
            <div className="flex gap-3">
              {thumb && (
                <img src={thumb} alt="" className="w-20 h-20 shrink-0 rounded-lg object-contain ring-1 ring-black/5 bg-[repeating-conic-gradient(#ecebf2_0%_25%,#fff_0%_50%)] bg-[length:12px_12px]" />
              )}
              <dl className="min-w-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[13px]">
                <dt className="text-gray-500">Name</dt>
                <dd className="truncate font-medium text-ft-ink dark:text-white" title={info.name}>
                  {info.name}
                </dd>
                <dt className="text-gray-500">Format</dt>
                <dd className="text-ft-ink dark:text-white">{info.formatLabel}</dd>
                <dt className="text-gray-500">Size</dt>
                <dd className="tabular-nums text-ft-ink dark:text-white">
                  {info.width}×{info.height} px{info.bytes ? ` · ${size(info.bytes)}` : ''}
                </dd>
                <dt className="text-gray-500">Transparent</dt>
                <dd className="text-ft-ink dark:text-white">{info.hasAlpha ? 'Yes' : 'No'}</dd>
              </dl>
            </div>
            {info.notes.length > 0 && <ul className="mt-3 space-y-1 text-[13px] text-gray-500 dark:text-gray-400">{info.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={onPick} className={smallButton} disabled={loading}>
                <ImageUp className="w-4 h-4" /> Replace
              </button>
              <button type="button" onClick={onRemove} className={smallButton}>
                <Trash2 className="w-4 h-4" /> Remove
              </button>
            </div>
          </PanelSection>

          <PanelSection title="Crop" action={<ResetButton disabled={!pre.crop} onClick={() => setPre({ crop: null })} />}>
            <div className="-my-2">
              <Range id="st-crop-left" label="Left" value={edges.left} min={0} max={95} unit="%" onChange={(v) => setEdge('left', v)} />
              <Range id="st-crop-right" label="Right" value={edges.right} min={0} max={95} unit="%" onChange={(v) => setEdge('right', v)} />
              <Range id="st-crop-top" label="Top" value={edges.top} min={0} max={95} unit="%" onChange={(v) => setEdge('top', v)} />
              <Range id="st-crop-bottom" label="Bottom" value={edges.bottom} min={0} max={95} unit="%" onChange={(v) => setEdge('bottom', v)} />
            </div>
          </PanelSection>

          <PanelSection title="Rotate and flip" action={<ResetButton disabled={!pre.rotate && !pre.flipH && !pre.flipV} onClick={() => setPre({ rotate: 0, flipH: false, flipV: false })} />}>
            <div className="grid grid-cols-4 gap-2">
              <button type="button" className={smallButton} onClick={() => setPre({ rotate: (((pre.rotate + 270) % 360) as Preprocess['rotate']) })} aria-label="Rotate left" title="Rotate left">
                <RotateCcw className="w-4 h-4" />
              </button>
              <button type="button" className={smallButton} onClick={() => setPre({ rotate: (((pre.rotate + 90) % 360) as Preprocess['rotate']) })} aria-label="Rotate right" title="Rotate right">
                <RotateCw className="w-4 h-4" />
              </button>
              <button type="button" className={cn(smallButton, pre.flipH && 'border-ft-purple bg-ft-lilac text-ft-purple')} aria-pressed={pre.flipH} onClick={() => setPre({ flipH: !pre.flipH })} aria-label="Flip horizontally" title="Flip horizontally">
                <FlipHorizontal2 className="w-4 h-4" />
              </button>
              <button type="button" className={cn(smallButton, pre.flipV && 'border-ft-purple bg-ft-lilac text-ft-purple')} aria-pressed={pre.flipV} onClick={() => setPre({ flipV: !pre.flipV })} aria-label="Flip vertically" title="Flip vertically">
                <FlipVertical2 className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-2 text-[13px] text-gray-500 dark:text-gray-400">
              Rotated {pre.rotate}°{pre.flipH ? ', flipped horizontally' : ''}
              {pre.flipV ? ', flipped vertically' : ''}. The trace size is set by Detail on the Trace tab.
            </p>
          </PanelSection>
          {geometryChanged && (
            <div className="pt-4">
              <ResetButton label="Reset crop, rotate and flip" onClick={() => setPre({ crop: null, rotate: 0, flipH: false, flipV: false })} />
            </div>
          )}
          <details className="pt-4 group">
            <summary className="cursor-pointer text-sm font-semibold text-ft-ink dark:text-white">Load another image</summary>
            <ImportOptions onPick={onPick} onUrl={onUrl} onSample={onSample} loading={loading} />
          </details>
        </>
      )}
    </>
  );
};
