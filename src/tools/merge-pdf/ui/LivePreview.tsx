'use client';

/*
 * The page you are looking at, built with your current settings by the same engine that makes
 * the final file: headers, numbers, watermarks, the cover and the contents show exactly as they
 * will be. Rebuilt a moment after each change; the last picture stays until the new one is ready.
 */
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { openPdf, renderLarge } from './pdf';

export interface LiveShot {
  bytes: Uint8Array;
  /** Final page shown (0-based) and the full page count. */
  page: number;
  count: number;
  /** What that page is: "Cover", "Contents", "Alpha.pdf · p2"… */
  what: string;
}

export const LivePreview = ({ shot, busy, error, onStep }: { shot: LiveShot | null; busy: boolean; error: string | null; onStep: (by: -1 | 1) => void }) => {
  const [img, setImg] = useState<{ url: string; aspect: number } | null>(null);
  useEffect(() => {
    if (!shot) return;
    let live = true;
    let made: string | null = null;
    void (async () => {
      const doc = await openPdf(shot.bytes);
      try {
        const p = await doc.getPage(1);
        const vp = p.getViewport({ scale: 1 });
        const url = await renderLarge(doc, 0, 1100);
        made = url;
        if (live) setImg({ url, aspect: vp.width / vp.height });
        else URL.revokeObjectURL(url);
      } finally {
        void doc.destroy();
      }
    })().catch(() => {});
    return () => {
      live = false;
      // the previous picture is freed once the next one replaces it
      if (made) setTimeout(() => URL.revokeObjectURL(made!), 2000);
    };
  }, [shot]);

  const page = shot?.page ?? 0;
  const count = shot?.count ?? 0;
  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-4 flex items-center justify-center sm:inset-6">
          {img ? (
            <img
              src={img.url}
              alt={shot ? `Preview of page ${page + 1}: ${shot.what}` : 'Preview'}
              className={cn('block h-auto max-h-full w-auto max-w-full min-w-0 rounded-md bg-white object-contain ring-1 ring-gray-200 transition-opacity dark:ring-white/15', busy && 'opacity-90')}
            />
          ) : (
            !error && <span className="h-[70%] aspect-[0.707] max-w-full animate-pulse rounded-md bg-ft-mist dark:bg-white/5" />
          )}
        </div>
        {busy && (
          <span className="absolute right-6 top-6 grid h-8 w-8 place-items-center rounded-full bg-white/90 text-ft-purple ring-1 ring-gray-200 dark:bg-black/60 dark:ring-white/15" aria-label="Updating the preview">
            <Loader2 className="h-4 w-4 animate-spin" />
          </span>
        )}
        {error && (
          <p role="alert" className="absolute inset-x-6 bottom-6 rounded-xl bg-ft-pink px-4 py-3 text-center text-[13px] text-ft-ink">
            {error}
          </p>
        )}
      </div>
      {count > 0 && (
        <div className="flex items-center justify-center gap-2 border-t border-gray-100 px-3 py-2 dark:border-white/10">
          <button type="button" onClick={() => onStep(-1)} disabled={page <= 0} className="grid h-9 w-9 place-items-center rounded-full text-gray-600 hover:bg-ft-mist disabled:opacity-30 dark:text-gray-300 dark:hover:bg-white/10" aria-label="Previous page">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <span className="min-w-0 truncate text-center text-[13px] tabular-nums text-gray-600 dark:text-gray-300" aria-live="polite">
            Page {page + 1} of {count}
            <span className="text-gray-400"> · {shot?.what}</span>
          </span>
          <button type="button" onClick={() => onStep(1)} disabled={page >= count - 1} className="grid h-9 w-9 place-items-center rounded-full text-gray-600 hover:bg-ft-mist disabled:opacity-30 dark:text-gray-300 dark:hover:bg-white/10" aria-label="Next page">
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      )}
    </div>
  );
};
