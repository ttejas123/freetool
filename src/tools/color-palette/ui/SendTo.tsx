'use client';

/*
 * "Open in another tool": leaves the palette (and, where it helps, a picture) for another FreeTool
 * tool in this browser (IndexedDB, see lib/handoff) and opens it. Nothing is uploaded.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowUpRight } from 'lucide-react';
import { Note } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import { sendHandoff, type HandoffTarget } from '@/lib/handoff/client';

interface Target {
  id: HandoffTarget;
  name: string;
  /** What the tool does with the palette. */
  gets: string;
  /** The tool can use a picture too. */
  picture: boolean;
  /** The tool needs a picture to do anything. */
  needsPicture?: boolean;
}

export const TARGETS: Target[] = [
  { id: 'image-filter', name: 'Image Filter', gets: 'Gradient map in your colours', picture: true },
  { id: 'pixel-art', name: 'Pixel Art', gets: 'Pixels snap to your palette', picture: true },
  { id: 'svg-tracer', name: 'SVG Tracer', gets: 'Traced shapes in your colours', picture: true },
  { id: 'remove-background', name: 'Background Remover', gets: 'Your colours as backgrounds', picture: true },
  { id: 'pattern-generator', name: 'Pattern Generator', gets: 'Background and pattern colours', picture: false },
  { id: 'geo-art', name: 'Geo Art', gets: 'Page and tile colours', picture: false },
  { id: 'data-visualizer', name: 'Data Visualizer', gets: 'Chart colours', picture: false },
  { id: 'pipeline-builder', name: 'Pipeline Builder', gets: 'A palette step with your colours', picture: false },
];

export const SendTo = ({
  colors,
  names,
  picture,
  only,
}: {
  /** #rrggbb */
  colors: string[];
  names?: string[];
  /** A picture to send along to tools that use one (made on demand). */
  picture?: (() => Promise<{ blob: Blob; name: string } | null>) | null;
  /** Limit to these tools. */
  only?: HandoffTarget[];
}) => {
  const router = useRouter();
  const [busy, setBusy] = useState<HandoffTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = TARGETS.filter((t) => !only || only.includes(t.id));

  const go = async (t: Target) => {
    setBusy(t.id);
    setError(null);
    try {
      const pic = t.picture && picture ? await picture() : null;
      const route = await sendHandoff({ from: 'color-palette', to: t.id, colors, names, ...(pic && { image: pic.blob, imageName: pic.name }) });
      router.push(route);
    } catch {
      setError('This browser blocked local storage, so the palette could not be passed on. Copy it from Export instead.');
      setBusy(null);
    }
  };

  return (
    <div>
      <ul className="grid gap-1.5">
        {list.map((t) => {
          const disabled = !colors.length || (t.needsPicture && !picture) || busy !== null;
          return (
            <li key={t.id}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => void go(t)}
                className={cn(
                  'w-full rounded-xl border px-3 py-2 text-left flex items-center gap-3 transition-colors disabled:opacity-50',
                  'border-gray-200 hover:border-gray-900 dark:border-white/15 dark:hover:border-white',
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-semibold text-ft-ink dark:text-white">{t.name}</span>
                  <span className="block text-[12px] text-gray-500 dark:text-gray-400 truncate">
                    {t.gets}
                    {t.picture && picture ? ', with the picture' : ''}
                  </span>
                </span>
                <ArrowUpRight className={cn('w-4 h-4 shrink-0 text-gray-400', busy === t.id && 'animate-pulse text-ft-purple')} />
              </button>
            </li>
          );
        })}
      </ul>
      {error && (
        <div className="mt-2">
          <Note tone="error">{error}</Note>
        </div>
      )}
    </div>
  );
};
