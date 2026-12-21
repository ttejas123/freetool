'use client';

/*
 * Canva-style "Uploads" panel for the image tools:
 *   one big Upload button, a link field that opens only when asked,
 *   and samples as picture tiles. Once an image is open, ImageCard shows it with Replace / Remove.
 */
import { useEffect, useState } from 'react';
import { ImageUp, Link2, Loader2, Trash2, Upload } from 'lucide-react';
import { fieldClass } from '@/components/tools/Studio';
import { InfoTip } from '@/components/tools/Editor';
import { cn } from '@/lib/utils';

export interface UploadSample {
  id: string;
  label: string;
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

const checker = 'bg-[repeating-conic-gradient(#ecebf2_0%_25%,#fff_0%_50%)] bg-[length:12px_12px] dark:bg-[repeating-conic-gradient(#2a2a2a_0%_25%,#1f1f1f_0%_50%)]';

/** Draws each sample once at a small size so it can be shown as a picture. */
const useThumbs = (samples: UploadSample[]) => {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  useEffect(() => {
    const t = setTimeout(() => {
      const out: Record<string, string> = {};
      for (const s of samples) {
        const scale = 240 / Math.max(s.width, s.height);
        const c = document.createElement('canvas');
        c.width = Math.round(s.width * scale);
        c.height = Math.round(s.height * scale);
        const ctx = c.getContext('2d');
        if (!ctx) continue;
        // draw at full size into a scaled context so the shapes match the real sample
        ctx.scale(scale, scale);
        s.draw(ctx, s.width, s.height);
        out[s.id] = c.toDataURL('image/png');
      }
      setThumbs(out);
    }, 0);
    return () => clearTimeout(t);
  }, [samples]);
  return thumbs;
};

export const UploadPanel = ({
  onPick,
  onUrl,
  onSample,
  samples,
  loading,
  compact,
}: {
  onPick: () => void;
  onUrl: (url: string) => void;
  onSample: (id: string) => void;
  samples: UploadSample[];
  loading: boolean;
  /** Hide the Upload button (when an ImageCard above already has Replace). */
  compact?: boolean;
}) => {
  const [url, setUrl] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const thumbs = useThumbs(samples);

  return (
    <div className="pt-1">
      {!compact && (
        <button
          type="button"
          onClick={onPick}
          disabled={loading}
          className="w-full h-12 rounded-xl bg-ft-purple text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 hover:bg-ft-purple/90 disabled:opacity-60 transition-colors"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
          Upload image
        </button>
      )}

      {linkOpen ? (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) onUrl(url.trim());
          }}
        >
          <label htmlFor="upload-url" className="sr-only">
            Image link
          </label>
          <input id="upload-url" type="url" inputMode="url" autoFocus placeholder="Paste an image link" value={url} onChange={(e) => setUrl(e.target.value)} className={cn(fieldClass, 'h-10 text-sm')} />
          <button type="submit" disabled={loading || !url.trim()} className="h-10 shrink-0 rounded-xl border border-gray-200 dark:border-white/15 px-3.5 text-sm font-medium text-ft-ink dark:text-white hover:border-gray-900 dark:hover:border-white disabled:opacity-50">
            Open
          </button>
        </form>
      ) : (
        <button type="button" onClick={() => setLinkOpen(true)} className="mt-3 w-full inline-flex items-center justify-center gap-1.5 text-sm text-gray-500 hover:text-ft-ink dark:text-gray-400 dark:hover:text-white">
          <Link2 className="w-3.5 h-3.5" /> Use a link instead
        </button>
      )}

      <h3 className="mt-7 mb-3 text-[15px] font-semibold text-ft-ink dark:text-white">Samples</h3>
      <div className="grid grid-cols-2 gap-2.5">
        {samples.map((s) => (
          <button key={s.id} type="button" onClick={() => onSample(s.id)} disabled={loading} className="group text-left disabled:opacity-60">
            <span className={cn('block aspect-square rounded-xl overflow-hidden ring-1 ring-black/5 dark:ring-white/10 group-hover:ring-2 group-hover:ring-ft-purple transition-shadow', checker)}>
              {thumbs[s.id] && <img src={thumbs[s.id]} alt="" className="w-full h-full object-cover" />}
            </span>
            <span className="mt-1.5 block text-[13px] text-gray-600 dark:text-gray-300 group-hover:text-ft-ink dark:group-hover:text-white">{s.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** The open image: a big preview, one quiet line of facts, Replace and Remove. */
export const ImageCard = ({
  thumb,
  name,
  width,
  height,
  format,
  bytes,
  extra,
  notes,
  onReplace,
  onRemove,
  loading,
}: {
  thumb: string | null;
  name: string;
  width: number;
  height: number;
  format?: string;
  bytes?: number;
  extra?: string;
  /** Extra facts (e.g. "resized for editing"), shown behind an info icon. */
  notes?: string[];
  onReplace: () => void;
  onRemove: () => void;
  loading?: boolean;
}) => (
  <div className="pt-1">
    <div className={cn('relative aspect-[4/3] rounded-xl overflow-hidden ring-1 ring-black/5 dark:ring-white/10', checker)}>
      {thumb && <img src={thumb} alt="" className="w-full h-full object-contain" />}
    </div>
    <div className="mt-2.5 flex items-center gap-2">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 min-w-0">
          <span className="truncate text-sm font-medium text-ft-ink dark:text-white" title={name}>
            {name}
          </span>
          {notes && notes.length > 0 && <InfoTip text={notes.join(' ')} label="About this image" />}
        </div>
        <div className="text-xs text-gray-500 tabular-nums truncate">
          {width} × {height}
          {format && format !== 'Sample' ? ` · ${format}` : ''}
          {bytes ? ` · ${kb(bytes)}` : ''}
          {extra ? ` · ${extra}` : ''}
        </div>
      </div>
      <button type="button" onClick={onReplace} disabled={loading} title="Replace image" aria-label="Replace image" className="w-9 h-9 shrink-0 rounded-lg grid place-items-center text-gray-500 hover:bg-ft-mist hover:text-ft-ink dark:hover:bg-white/10 dark:hover:text-white">
        <ImageUp className="w-4 h-4" />
      </button>
      <button type="button" onClick={onRemove} title="Remove image" aria-label="Remove image" className="w-9 h-9 shrink-0 rounded-lg grid place-items-center text-gray-500 hover:bg-ft-mist hover:text-ft-ink dark:hover:bg-white/10 dark:hover:text-white">
        <Trash2 className="w-4 h-4" />
      </button>
    </div>
  </div>
);
