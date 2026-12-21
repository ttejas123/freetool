'use client';

/*
 * The Design view: the finished picture, fitted to the stage. Drag to move the subject,
 * pinch or Ctrl+scroll to resize it. The picture itself is made in the mask worker.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { Raster } from '../core/types';

export const DesignStage = ({
  picture,
  transparent,
  working,
  onMove,
  onScale,
  onEnd,
}: {
  picture: Raster | null;
  transparent: boolean;
  working: boolean;
  /** Move by a share of the canvas (percent). */
  onMove: (dx: number, dy: number) => void;
  /** Multiply the subject size. */
  onScale: (factor: number) => void;
  /** A drag or pinch finished (one undo step). */
  onEnd: () => void;
}) => {
  const areaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const pinch = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchDist = useRef<number | null>(null);

  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox({ w: r.width, h: r.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !picture) return;
    c.width = picture.width;
    c.height = picture.height;
    c.getContext('2d')?.putImageData(new ImageData(picture.data as Uint8ClampedArray<ArrayBuffer>, picture.width, picture.height), 0, 0);
  }, [picture]);

  // Ctrl+wheel (and trackpad pinch, which arrives as Ctrl+wheel) resizes; plain scroll scrolls the page
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    let t: number | undefined;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      onScale(Math.exp(-e.deltaY * 0.004));
      window.clearTimeout(t);
      t = window.setTimeout(onEnd, 250);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      window.clearTimeout(t);
    };
  }, [onScale, onEnd]);

  const k = picture && box.w && box.h ? Math.min((box.w * 0.92) / picture.width, (box.h * 0.92) / picture.height) : 0;
  const dw = picture ? picture.width * k : 0;
  const dh = picture ? picture.height * k : 0;

  return (
    <div ref={areaRef} className="absolute inset-0 overflow-hidden bg-ft-mist/70 dark:bg-white/[0.03] touch-none select-none">
      {picture && (
        <div
          className="absolute cursor-move rounded-[4px] overflow-hidden ring-1 ring-black/5 dark:ring-white/10"
          style={{
            left: (box.w - dw) / 2,
            top: (box.h - dh) / 2,
            width: dw,
            height: dh,
            ...(transparent ? { backgroundColor: '#fff', backgroundImage: 'repeating-conic-gradient(#e4e2ec 0% 25%, #fff 0% 50%)', backgroundSize: '16px 16px' } : {}),
          }}
          onPointerDown={(e) => {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            pinch.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pinch.current.size === 1) drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
            else {
              drag.current = null;
              const [a, b] = [...pinch.current.values()];
              pinchDist.current = Math.hypot(a.x - b.x, a.y - b.y);
            }
          }}
          onPointerMove={(e) => {
            if (!pinch.current.has(e.pointerId)) return;
            pinch.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pinch.current.size >= 2 && pinchDist.current) {
              const [a, b] = [...pinch.current.values()];
              const dist = Math.hypot(a.x - b.x, a.y - b.y);
              onScale(dist / pinchDist.current);
              pinchDist.current = dist;
              return;
            }
            const d = drag.current;
            if (!d || d.id !== e.pointerId || !dw || !dh) return;
            onMove(((e.clientX - d.x) / dw) * 100, ((e.clientY - d.y) / dh) * 100);
            drag.current = { ...d, x: e.clientX, y: e.clientY };
          }}
          onPointerUp={(e) => {
            pinch.current.delete(e.pointerId);
            if (pinch.current.size < 2) pinchDist.current = null;
            if (!pinch.current.size) {
              drag.current = null;
              onEnd();
            }
          }}
          onPointerCancel={(e) => {
            pinch.current.delete(e.pointerId);
            drag.current = null;
            pinchDist.current = null;
          }}
        >
          <canvas ref={canvasRef} className="w-full h-full" aria-label="Finished picture" role="img" />
        </div>
      )}
      {(!picture || working) && (
        <div className="absolute right-3 bottom-3 inline-flex items-center gap-2 rounded-full bg-white/90 dark:bg-black/60 px-3 py-1.5 text-[13px] text-gray-600 dark:text-gray-300">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> {picture ? 'Updating' : 'Making the picture'}
        </div>
      )}
    </div>
  );
};
