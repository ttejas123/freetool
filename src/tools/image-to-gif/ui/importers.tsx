'use client';

/* The two guided imports: video (trim, frame rate, size) and sprite sheet (grid). */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Loader2, Wand2 } from 'lucide-react';
import { PanelSection, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Choice } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { cn } from '@/lib/utils';
import { detectGrid, gridRects, type Grid } from '../core/timeline';
import { LIMITS, pixelsOf, sliceSheet, videoFrames, type Imported } from '../media/import';

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

export const VideoImport = ({ video, name, onDone, onBack }: { video: HTMLVideoElement; name: string; onDone: (r: Imported) => void; onBack: () => void }) => {
  const dur = video.duration || 0;
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(Math.min(dur, 4));
  const [fps, setFps] = useState(12);
  const [size, setSize] = useState(480);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');
  const holder = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);

  // show the video element itself as the preview
  useEffect(() => {
    const h = holder.current;
    if (!h) return;
    video.className = 'w-full rounded-xl bg-black';
    video.controls = false;
    h.appendChild(video);
    return () => {
      video.remove();
    };
  }, [video]);
  const show = (t: number) => {
    if (busy === null) video.currentTime = Math.max(0, Math.min(dur, t));
  };

  const count = Math.max(1, Math.floor((end - start) * fps));
  const k = Math.min(1, size / Math.max(video.videoWidth, video.videoHeight));
  const w = Math.round(video.videoWidth * k);
  const h = Math.round(video.videoHeight * k);
  const tooMany = count > LIMITS.maxFrames || count * w * h > LIMITS.maxPixels;

  const run = async () => {
    setError('');
    setBusy(0);
    abort.current = new AbortController();
    try {
      onDone(await videoFrames(video, start, end, fps, size, (p) => setBusy(p), abort.current.signal));
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <button type="button" onClick={onBack} className="mb-2 inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-ft-ink dark:hover:text-white">
        <ArrowLeft className="w-4 h-4" /> Back
      </button>
      <PanelSection title="Video" hint="Pick the part you want, then add it as frames.">
        <div ref={holder} />
        <p className="mt-2 text-[13px] text-gray-500 dark:text-gray-400 truncate">
          {name} · {video.videoWidth}×{video.videoHeight} · {fmtTime(dur)}
        </p>
        <RangeField id="v-start" label="Start" value={Number(start.toFixed(1))} min={0} max={Math.max(0.1, Number(dur.toFixed(1)))} step={0.1} unit="s" onChange={(v) => { const s = Math.min(v, end - 0.1); setStart(s); show(s); }} />
        <RangeField id="v-end" label="End" value={Number(end.toFixed(1))} min={0} max={Math.max(0.1, Number(dur.toFixed(1)))} step={0.1} unit="s" onChange={(v) => { const e = Math.max(v, start + 0.1); setEnd(e); show(e); }} />
      </PanelSection>
      <PanelSection title="Frames">
        <Choice label="Frames per second" value={fps} onChange={setFps} options={[5, 10, 12, 15, 20, 25].map((v) => ({ value: v, label: String(v) }))} cols={6} />
        <Choice label="Size (long edge)" value={size} onChange={setSize} options={[240, 320, 480, 640, 800].map((v) => ({ value: v, label: String(v) }))} cols={5} />
        <p className={cn('mt-2 text-sm', tooMany ? 'text-red-600' : 'text-gray-500 dark:text-gray-400')}>
          {count} frames at {w}×{h}
          {tooMany && ': too many for your browser’s memory. Shorten the clip, lower the frame rate or the size.'}
        </p>
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
        <div className="mt-4 grid grid-cols-2 gap-2">
          {busy === null ? (
            <button type="button" className={cn(toolbarPrimary, 'col-span-2')} onClick={run} disabled={tooMany}>
              Add {count} frames
            </button>
          ) : (
            <>
              <span className={cn(toolbarSecondary, 'pointer-events-none')}>
                <Loader2 className="w-4 h-4 animate-spin" />
                {Math.round(busy * 100)}%
              </span>
              <button type="button" className={toolbarSecondary} onClick={() => abort.current?.abort()}>
                Cancel
              </button>
            </>
          )}
        </div>
      </PanelSection>
    </>
  );
};

export const SpriteImport = ({ sheet, name, onDone, onBack }: { sheet: ImageBitmap; name: string; onDone: (r: Imported) => void; onBack: () => void }) => {
  const [g, setG] = useState<Grid>({ cols: 4, rows: 1, frameW: 0, frameH: 0, margin: 0, spacing: 0, count: 0 });
  const [duration, setDuration] = useState(100);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const preview = useRef<HTMLCanvasElement>(null);
  const set = (p: Partial<Grid>) => setG((x) => ({ ...x, ...p }));
  const rects = useMemo(() => gridRects(sheet.width, sheet.height, g), [sheet, g]);

  const auto = () => {
    const found = detectGrid(pixelsOf(sheet, 1600));
    if (found) {
      set({ ...found, frameW: 0, frameH: 0, count: 0 });
      setNote(`Found ${found.cols} × ${found.rows}.`);
    } else setNote('No clear grid found: set the columns and rows yourself.');
  };
  // try once when the sheet opens
  useEffect(() => {
    const t = setTimeout(auto, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet]);

  // sheet with the grid drawn over it
  useEffect(() => {
    const c = preview.current;
    if (!c) return;
    const k = Math.min(1, 600 / Math.max(sheet.width, sheet.height));
    c.width = Math.round(sheet.width * k);
    c.height = Math.round(sheet.height * k);
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(sheet, 0, 0, c.width, c.height);
    ctx.strokeStyle = '#5b2be0';
    ctx.lineWidth = 1.5;
    ctx.fillStyle = '#5b2be0';
    ctx.font = '600 11px system-ui';
    rects.forEach((r, i) => {
      ctx.strokeRect(r.x * k + 0.5, r.y * k + 0.5, r.w * k - 1, r.h * k - 1);
      ctx.fillText(String(i + 1), r.x * k + 4, r.y * k + 13);
    });
  }, [sheet, rects]);

  const add = async () => {
    setBusy(true);
    try {
      const assets = await sliceSheet(sheet, rects);
      onDone({ assets, durations: assets.map(() => duration) });
    } finally {
      setBusy(false);
    }
  };
  const num = (id: string, label: string, key: keyof Grid, min: number, max: number, hint?: string) => (
    <RangeField id={id} label={label} value={g[key]} min={min} max={max} hint={hint} onChange={(v) => set({ [key]: v } as Partial<Grid>)} />
  );

  return (
    <>
      <button type="button" onClick={onBack} className="mb-2 inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-ft-ink dark:hover:text-white">
        <ArrowLeft className="w-4 h-4" /> Back
      </button>
      <PanelSection title="Sprite sheet" hint="Each box becomes one frame, left to right, top to bottom.">
        <canvas ref={preview} className="w-full rounded-xl bg-[length:16px_16px] bg-[conic-gradient(#eee_25%,#fff_0_50%,#eee_0_75%,#fff_0)]" />
        <p className="mt-2 text-[13px] text-gray-500 dark:text-gray-400 truncate">
          {name} · {sheet.width}×{sheet.height}
        </p>
        <button type="button" onClick={auto} className={cn(toolbarSecondary, 'mt-3 w-full')}>
          <Wand2 className="w-4 h-4" /> Find the grid
        </button>
        {note && <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{note}</p>}
      </PanelSection>
      <PanelSection title="Grid">
        <div className="-mt-2">
          {num('sp-cols', 'Columns', 'cols', 1, 64)}
          {num('sp-rows', 'Rows', 'rows', 1, 64)}
          {num('sp-margin', 'Outer margin', 'margin', 0, 200, 'Empty space around the whole sheet, in pixels.')}
          {num('sp-gap', 'Gap between frames', 'spacing', 0, 200)}
          {num('sp-fw', 'Frame width', 'frameW', 0, sheet.width, '0 = work it out from the columns.')}
          {num('sp-fh', 'Frame height', 'frameH', 0, sheet.height, '0 = work it out from the rows.')}
          {num('sp-count', 'Use the first', 'count', 0, g.cols * g.rows, 'Frames to take; 0 = all. Useful when the last row is not full.')}
          <RangeField id="sp-dur" label="Each frame shows for" value={duration} min={20} max={2000} step={10} unit="ms" onChange={setDuration} />
        </div>
        <button type="button" className={cn(toolbarPrimary, 'mt-4 w-full')} onClick={add} disabled={!rects.length || busy}>
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          Add {rects.length} frames
        </button>
      </PanelSection>
    </>
  );
};
