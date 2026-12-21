'use client';

/* "Image" tab: what was loaded, how to load another, and crop / rotate / flip. */
import { FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { ImageCard, UploadPanel, type UploadSample } from '@/components/tools/UploadPanel';
import type { Preprocess } from '../core/types';
import type { SourceInfo } from '../io/decode';
import { SAMPLES } from '../io/samples';
import { Range, ResetButton, smallButton } from './controls';
import { cn } from '@/lib/utils';

const UPLOAD_SAMPLES: UploadSample[] = SAMPLES.map((x) => ({ id: x.id, label: x.label, width: x.w, height: x.h, draw: x.draw }));

export const ImportOptions = ({ onPick, onUrl, onSample, loading, compact }: { onPick: () => void; onUrl: (url: string) => void; onSample: (id: string) => void; loading: boolean; compact?: boolean }) => (
  <UploadPanel onPick={onPick} onUrl={onUrl} onSample={onSample} samples={UPLOAD_SAMPLES} loading={loading} compact={compact} />
);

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
          <ImageCard
            thumb={thumb}
            name={info.formatLabel === 'Sample' ? 'Sample image' : info.name}
            width={info.width}
            height={info.height}
            format={info.formatLabel}
            bytes={info.bytes}
            extra={info.hasAlpha ? 'transparent' : undefined}
            notes={info.formatLabel === 'Sample' ? undefined : info.notes}
            onReplace={onPick}
            onRemove={onRemove}
            loading={loading}
          />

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
            <summary className="cursor-pointer text-sm font-semibold text-ft-ink dark:text-white">Try a sample</summary>
            <ImportOptions onPick={onPick} onUrl={onUrl} onSample={onSample} loading={loading} compact />
          </details>
        </>
      )}
    </>
  );
};
