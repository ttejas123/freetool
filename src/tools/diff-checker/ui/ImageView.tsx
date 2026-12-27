'use client';

/*
 * Images: side by side, slider, onion skin, blink, and difference views (highlight, heatmap,
 * subtract, grayscale), changed regions, and metadata. Pixel work runs in the worker. Drag on the
 * difference view to ignore an area (a clock, an ad). Different sizes are padded or scaled to fit;
 * shifted screenshots can be aligned automatically.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import type { Img, Rect, DiffView } from '@/lib/compare/image';
import { imageMeta, metaChanges } from '@/lib/compare/image';
import type { OpResult } from '@/lib/compare/ops';
import type { Summary } from '@/lib/compare/summary';
import { smallButton } from '@/components/tools/PanelControls';
import { run } from '../worker/client';
import { Empty, fmtBytes, num, type Input } from './kit';
import type { Outcome } from './useJob';
import { ViewBar } from './TextView';
import { makeReport } from './reportParts';
import { decodeImage, imgPng, imgUrl, sameSize, scaleTo, shifted } from './raster';

export type ImageMode = 'side' | 'slider' | 'onion' | 'blink' | 'highlight' | 'heatmap' | 'subtract' | 'grayscale' | 'regions' | 'meta';

export interface ImageSettings {
  mode: ImageMode;
  threshold: number;
  ignoreAA: boolean;
  alpha: boolean;
  size: 'pad' | 'fit';
  align: boolean;
  ignore: Rect[];
}

export const defaultImageSettings = (): ImageSettings => ({ mode: 'slider', threshold: 0.1, ignoreAA: true, alpha: false, size: 'pad', align: false, ignore: [] });

export const IMAGE_MODES: { value: ImageMode; label: string }[] = [
  { value: 'side', label: 'Side by side' },
  { value: 'slider', label: 'Slider' },
  { value: 'onion', label: 'Onion skin' },
  { value: 'blink', label: 'Blink' },
  { value: 'highlight', label: 'Highlight' },
  { value: 'heatmap', label: 'Heatmap' },
  { value: 'subtract', label: 'Subtract' },
  { value: 'grayscale', label: 'Grayscale' },
  { value: 'regions', label: 'Regions' },
  { value: 'meta', label: 'Metadata' },
];

type Pix = OpResult<'pixels'>;

export const ImageView = ({ a, b, s, set, onOutcome }: { a: Input; b: Input; s: ImageSettings; set: (p: Partial<ImageSettings>) => void; onOutcome: (o: Outcome | null) => void }) => {
  const both = !!a.bytes && !!b.bytes;
  const [imgs, setImgs] = useState<{ a: Img; b: Img; scaled: boolean; natural: [number, number, number, number] } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [pix, setPix] = useState<Pix | null>(null);
  const [urls, setUrls] = useState<{ a: string; b: string; diff: string } | null>(null);
  const [shift, setShift] = useState<{ dx: number; dy: number; reliable: boolean } | null>(null);
  const [slider, setSlider] = useState(50);
  const [opacity, setOpacity] = useState(50);
  const [blinkB, setBlinkB] = useState(false);
  const [zoom, setZoom] = useState<'fit' | 1 | 2 | 4>('fit');
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const diffBox = useRef<HTMLImageElement>(null);

  // decode
  useEffect(() => {
    let off = false;
    setImgs(null);
    setPix(null);
    setErr('');
    if (!both) return;
    Promise.all([decodeImage(a.bytes!, a.name), decodeImage(b.bytes!, b.name)])
      .then(([x, y]) => !off && setImgs({ a: x.img, b: y.img, scaled: x.scaled || y.scaled, natural: [x.img.width, x.img.height, y.img.width, y.img.height] }))
      .catch((e: Error) => !off && setErr(e.message));
    return () => {
      off = true;
    };
  }, [a.bytes, b.bytes, a.name, b.name, both]);

  // align and size, then compare
  const prepared = useMemo(() => {
    if (!imgs) return null;
    let ia = imgs.a;
    let ib = imgs.b;
    if (s.size === 'fit' && (ia.width !== ib.width || ia.height !== ib.height)) ib = scaleTo(ib, ia.width, ia.height);
    [ia, ib] = sameSize(ia, ib);
    return { ia, ib };
  }, [imgs, s.size]);

  useEffect(() => {
    if (!prepared || !s.align) return setShift(null);
    let off = false;
    run('shift', [prepared.ia, prepared.ib, 64])
      .then((r) => !off && setShift(r))
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [prepared, s.align]);

  const view: DiffView = s.mode === 'heatmap' || s.mode === 'subtract' || s.mode === 'grayscale' ? s.mode : 'highlight';
  useEffect(() => {
    if (!prepared) return;
    let off = false;
    const ib = shift && s.align && shift.reliable ? shifted(prepared.ib, -shift.dx, -shift.dy) : prepared.ib;
    setBusy(true);
    const ctl = new AbortController();
    run('pixels', [prepared.ia, ib, { threshold: s.threshold, ignoreAA: s.ignoreAA, alpha: s.alpha, ignore: s.ignore }, view], { signal: ctl.signal, timeout: 120_000 })
      .then(async (r) => {
        if (off) return;
        setPix(r);
        const [ua, ub, ud] = await Promise.all([imgUrl(prepared.ia), imgUrl(ib), imgUrl({ width: r.width, height: r.height, data: r.image })]);
        if (off) return [ua, ub, ud].forEach(URL.revokeObjectURL);
        setUrls((old) => {
          if (old) [old.a, old.b, old.diff].forEach(URL.revokeObjectURL);
          return { a: ua, b: ub, diff: ud };
        });
        setBusy(false);
      })
      .catch((e: Error) => {
        if (!off) {
          setErr(e.message);
          setBusy(false);
        }
      });
    return () => {
      off = true;
      ctl.abort();
    };
  }, [prepared, shift, s.align, s.threshold, s.ignoreAA, s.alpha, s.ignore, view]);

  useEffect(() => {
    if (s.mode !== 'blink') return;
    const t = setInterval(() => setBlinkB((x) => !x), 700);
    return () => clearInterval(t);
  }, [s.mode]);

  const metaA = useMemo(() => (a.bytes ? imageMeta(a.bytes) : null), [a.bytes]);
  const metaB = useMemo(() => (b.bytes ? imageMeta(b.bytes) : null), [b.bytes]);
  const metaDiff = useMemo(() => (metaA && metaB ? metaChanges(metaA, metaB, a.size, b.size).filter((m) => !m.same) : []), [metaA, metaB, a.size, b.size]);

  useEffect(() => {
    if (!pix || !imgs || !prepared) return onOutcome(null);
    const sizeNote = imgs.natural[0] !== imgs.natural[2] || imgs.natural[1] !== imgs.natural[3] ? `Sizes differ: ${imgs.natural[0]}×${imgs.natural[1]} vs ${imgs.natural[2]}×${imgs.natural[3]}` : '';
    const summary: Summary = {
      headline: pix.changed ? `${pix.percent.toFixed(2)}% of pixels differ (${num(pix.changed)} pixels in ${pix.regions.length} ${pix.regions.length === 1 ? 'region' : 'regions'}).` : 'The images look the same at this threshold.',
      points: [
        ...(sizeNote ? [{ text: sizeNote, importance: 'high' as const }] : []),
        { text: `Structural similarity: ${(pix.ssim * 100).toFixed(1)}%.`, importance: 'low' as const },
        ...(pix.antialiased ? [{ text: `${num(pix.antialiased)} pixels differ only by smoothing (anti-aliasing) and were not counted.`, importance: 'low' as const }] : []),
        ...(shift?.reliable && s.align ? [{ text: `The second image was moved by ${shift.dx}, ${shift.dy} pixels to line up.`, importance: 'medium' as const }] : []),
        ...(metaDiff.length ? [{ text: `Metadata differs: ${metaDiff.slice(0, 5).map((m) => m.name).join(', ')}${metaDiff.length > 5 ? '…' : ''}.`, importance: 'low' as const }] : []),
        ...(imgs.scaled ? [{ text: 'Very large images were scaled down before comparing.', importance: 'medium' as const }] : []),
      ],
    };
    onOutcome({
      summary,
      report: () =>
        makeReport({
          mode: 'Image comparison',
          nameA: a.name,
          nameB: b.name,
          summary,
          settings: [`Threshold ${s.threshold}`, s.ignoreAA ? 'Anti-aliasing ignored' : 'Anti-aliasing counted', ...(s.ignore.length ? [`${s.ignore.length} areas ignored`] : []), s.size === 'fit' ? 'Second image scaled to the first' : 'Different sizes padded'],
          sections: [
            { kind: 'pairs', title: 'Pixels', pairs: [['Compared size', `${pix.width}×${pix.height}`], ['Changed pixels', num(pix.changed)], ['Changed share', `${pix.percent.toFixed(3)}%`], ['Similarity (SSIM)', pix.ssim.toFixed(4)]] },
            { kind: 'table', title: 'Changed regions', head: ['x', 'y', 'Width', 'Height', 'Pixels'], rows: pix.regions.map((r) => [r.x, r.y, r.w, r.h, r.pixels]) },
            { kind: 'table', title: 'Metadata', head: ['Field', 'First', 'Second'], rows: metaDiff.map((m) => [m.name, m.a ?? '', m.b ?? '']) },
          ],
        }),
      extras: [
        { label: `Difference image (${view}, PNG)`, name: `difference-${view}.png`, type: 'image/png', make: () => imgPng({ width: pix.width, height: pix.height, data: pix.image }) },
        { label: 'Changed regions (JSON)', name: 'regions.json', type: 'application/json', make: () => JSON.stringify(pix.regions, null, 2) },
      ],
      footer: `${pix.percent.toFixed(2)}% different · ${pix.regions.length} regions · SSIM ${(pix.ssim * 100).toFixed(1)}%`,
      history: { settings: s },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pix, metaDiff]);

  if (!both) return <Empty title="Choose two images">PNG, JPEG, WebP, GIF, BMP or AVIF (where your browser can open it). Screenshots of the same page work best.</Empty>;
  if (err) return <Empty title="Could not compare">{err}</Empty>;
  if (!imgs || !urls || !pix) return <Empty title={busy ? 'Comparing pixels…' : 'Opening images…'} />;

  const W = pix.width;
  const H = pix.height;
  const scale = zoom === 'fit' ? undefined : zoom;
  const box: React.CSSProperties = scale ? { width: W * scale, height: H * scale } : { maxWidth: '100%', aspectRatio: `${W} / ${H}` };
  const imgCls = 'block h-full w-full select-none [image-rendering:pixelated]';
  const pct = (r: Rect) => ({ left: `${(r.x / W) * 100}%`, top: `${(r.y / H) * 100}%`, width: `${(r.w / W) * 100}%`, height: `${(r.h / H) * 100}%` });
  const toPx = (e: React.PointerEvent) => {
    const r = diffBox.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(W, ((e.clientX - r.left) / r.width) * W)), y: Math.max(0, Math.min(H, ((e.clientY - r.top) / r.height) * H)) };
  };

  const content = () => {
    if (s.mode === 'meta')
      return (
        <table className="m-3 text-[13px]">
          <thead>
            <tr className="text-left text-xs text-gray-500">
              <th className="pr-4">Field</th>
              <th className="pr-4">{a.name}</th>
              <th>{b.name}</th>
            </tr>
          </thead>
          <tbody>
            {[
              ['Format', metaA?.format, metaB?.format],
              ['Size', `${imgs.natural[0]}×${imgs.natural[1]}`, `${imgs.natural[2]}×${imgs.natural[3]}`],
              ['File size', fmtBytes(a.size), fmtBytes(b.size)],
              ...[...new Set([...Object.keys(metaA?.fields ?? {}), ...Object.keys(metaB?.fields ?? {})])].map((k) => [k, metaA?.fields[k], metaB?.fields[k]]),
            ].map(([k, x, y]) => (
              <tr key={k} className="border-t border-gray-100 align-top dark:border-white/10">
                <th className="py-1 pr-4 text-left font-medium text-gray-500">{k}</th>
                <td className={cn('py-1 pr-4', x !== y && 'text-[#b91c1c] dark:text-[#f87171]')}>{x ?? '—'}</td>
                <td className={cn('py-1', x !== y && 'text-[#15803d] dark:text-[#4ade80]')}>{y ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    if (s.mode === 'side')
      return (
        <div className="grid grid-cols-2 gap-3 p-3">
          {[urls.a, urls.b].map((u, i) => (
            <figure key={i}>
              <div className="relative overflow-hidden rounded-lg border border-gray-200 bg-[repeating-conic-gradient(#f3f4f6_0%_25%,white_0%_50%)] bg-[length:16px_16px] dark:border-white/10" style={box}>
                <img src={u} alt={i ? b.name : a.name} className={imgCls} />
              </div>
              <figcaption className="mt-1 truncate text-center text-xs text-gray-500">{i ? b.name : a.name}</figcaption>
            </figure>
          ))}
        </div>
      );
    const frame = (inner: React.ReactNode) => (
      <div className="p-3">
        <div className="relative mx-auto overflow-hidden rounded-lg border border-gray-200 bg-[repeating-conic-gradient(#f3f4f6_0%_25%,white_0%_50%)] bg-[length:16px_16px] dark:border-white/10" style={box}>
          {inner}
        </div>
      </div>
    );
    if (s.mode === 'slider')
      return frame(
        <>
          <img src={urls.a} alt={a.name} className={cn(imgCls, 'absolute inset-0')} />
          <img src={urls.b} alt={b.name} className={cn(imgCls, 'absolute inset-0')} style={{ clipPath: `inset(0 0 0 ${slider}%)` }} />
          <span className="pointer-events-none absolute inset-y-0 w-0.5 bg-ft-purple" style={{ left: `${slider}%` }} />
          <input type="range" min={0} max={100} value={slider} onChange={(e) => setSlider(+e.target.value)} aria-label="Slider position" className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0" />
        </>,
      );
    if (s.mode === 'onion')
      return frame(
        <>
          <img src={urls.a} alt={a.name} className={cn(imgCls, 'absolute inset-0')} />
          <img src={urls.b} alt={b.name} className={cn(imgCls, 'absolute inset-0')} style={{ opacity: opacity / 100 }} />
        </>,
      );
    if (s.mode === 'blink') return frame(<img src={blinkB ? urls.b : urls.a} alt={blinkB ? b.name : a.name} className={imgCls} />);
    // difference views and regions: drag to add an ignored area
    return frame(
      <div
        className="absolute inset-0 cursor-crosshair touch-none"
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          const p = toPx(e);
          setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
        }}
        onPointerMove={(e) => drag && setDrag({ ...drag, ...((p) => ({ x1: p.x, y1: p.y }))(toPx(e)) })}
        onPointerUp={() => {
          if (drag) {
            const r = { x: Math.round(Math.min(drag.x0, drag.x1)), y: Math.round(Math.min(drag.y0, drag.y1)), w: Math.round(Math.abs(drag.x1 - drag.x0)), h: Math.round(Math.abs(drag.y1 - drag.y0)) };
            if (r.w > 3 && r.h > 3) set({ ignore: [...s.ignore, r] });
          }
          setDrag(null);
        }}
      >
        <img ref={diffBox} src={s.mode === 'regions' ? urls.b : urls.diff} alt={`Differences (${s.mode})`} className={imgCls} draggable={false} />
        {s.mode === 'regions' &&
          pix.regions.map((r, i) => (
            <span key={i} className="pointer-events-none absolute border-2 border-[#dc2626] bg-[#dc2626]/10" style={pct(r)} title={`${r.w}×${r.h} at ${r.x},${r.y}`} />
          ))}
        {s.ignore.map((r, i) => (
          <span key={`i${i}`} className="pointer-events-none absolute border-2 border-dashed border-sky-500 bg-sky-500/15" style={pct(r)} />
        ))}
        {drag && <span className="pointer-events-none absolute border-2 border-dashed border-sky-500" style={pct({ x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) })} />}
      </div>,
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewBar>
        <select aria-label="Image view" value={s.mode} onChange={(e) => set({ mode: e.target.value as ImageMode })} className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-sm dark:border-white/15 dark:bg-white/5">
          {IMAGE_MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        {s.mode === 'onion' && <input type="range" min={0} max={100} value={opacity} onChange={(e) => setOpacity(+e.target.value)} aria-label="Opacity of the second image" className="w-32" />}
        {s.mode !== 'meta' && (
          <select aria-label="Zoom" value={String(zoom)} onChange={(e) => setZoom(e.target.value === 'fit' ? 'fit' : (+e.target.value as 1 | 2 | 4))} className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-sm dark:border-white/15 dark:bg-white/5">
            <option value="fit">Fit</option>
            <option value="1">100%</option>
            <option value="2">200%</option>
            <option value="4">400%</option>
          </select>
        )}
        {s.ignore.length > 0 && (
          <button type="button" className={smallButton} onClick={() => set({ ignore: [] })}>
            Clear {s.ignore.length} ignored {s.ignore.length === 1 ? 'area' : 'areas'}
          </button>
        )}
        <span className="flex-1" />
        {busy && <span className="text-xs text-gray-500">Updating…</span>}
        <span className="text-xs tabular-nums text-gray-500">
          {pix.percent.toFixed(2)}% · {pix.regions.length} regions
        </span>
      </ViewBar>
      {(['highlight', 'heatmap', 'subtract', 'grayscale', 'regions'] as ImageMode[]).includes(s.mode) && <p className="shrink-0 px-3 pt-2 text-xs text-gray-500">Drag on the picture to ignore an area.</p>}
      <div className="min-h-0 flex-1 overflow-auto">{content()}</div>
    </div>
  );
};
