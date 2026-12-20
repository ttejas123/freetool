'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { Check, Code2, Download, Eye, ImageUp, LayoutTemplate, Palette, ScanLine, Trash2 } from 'lucide-react';
import { useFilePaste } from '@/hooks/useFilePaste';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, PanelSection, StageDropZone, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Switch, SliderRow, OptionButton, rowTitle } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { trace, type TraceOptions, type TraceResult } from './trace';

/*
 * Image → SVG, in the Canva-style editor:
 *   panels Styles / Colours / Detail on the left, the traced vector in the middle (hold Compare for the photo),
 *   Compare, Replace and Remove in the top bar, Copy code and Download SVG on the right.
 * Tracing runs in the browser (./trace.ts); nothing is uploaded.
 */

const STYLES: { label: string; hint: string; options: Partial<TraceOptions> }[] = [
  { label: 'Logo', hint: 'Few flat colours, clean edges', options: { mode: 'colour', colors: 4, detail: 500, blur: 1, specks: 12, simplify: 1.2, smooth: true } },
  { label: 'Illustration', hint: 'More colours, soft shapes', options: { mode: 'colour', colors: 8, detail: 400, blur: 1, specks: 8, simplify: 1, smooth: true } },
  { label: 'Photo', hint: 'Lots of colour and detail', options: { mode: 'colour', colors: 16, detail: 300, blur: 0, specks: 2, simplify: 0.6, smooth: false } },
  { label: 'Sketch', hint: 'Black lines on white', options: { mode: 'bw', threshold: 128, invert: false, detail: 600, blur: 1, specks: 6, simplify: 0.8, smooth: true } },
];
const DEFAULTS: TraceOptions = { mode: 'colour', colors: 8, threshold: 128, invert: false, detail: 400, blur: 1, specks: 8, simplify: 1, smooth: true };
const COLOR_COUNTS = [2, 3, 4, 6, 8, 12, 16, 24];

const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/* ---------- page ---------- */

export default function SvgTracer() {
  const [o, setO] = useState<TraceOptions>(DEFAULTS);
  const set = <K extends keyof TraceOptions>(key: K, value: TraceOptions[K]) => setO((prev) => ({ ...prev, [key]: value }));
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [name, setName] = useState('traced');
  const [result, setResult] = useState<TraceResult | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [copied, setCopied] = useState(false);
  const replaceRef = useRef<HTMLInputElement>(null);

  const open = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      setImg(im);
      setSrc((old) => {
        if (old) URL.revokeObjectURL(old);
        return url;
      });
      setName(file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'traced');
    };
    im.src = url;
  }, []);
  useFilePaste((files) => files[0] && open(files[0]));

  const remove = () => {
    if (src) URL.revokeObjectURL(src);
    setImg(null);
    setSrc(null);
    setResult(null);
  };

  // trace again shortly after the last change (tracing takes a moment on big settings)
  useEffect(() => {
    if (!img) return;
    let live = true;
    const t = setTimeout(() => {
      setBusy(true);
      // let the "Tracing…" badge paint before the work starts
      requestAnimationFrame(() =>
        setTimeout(() => {
          if (!live) return;
          setResult(trace(img, o));
          setBusy(false);
        }, 0),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [img, o]);

  // preview URL for the current SVG
  useEffect(() => {
    if (!result) return;
    const url = URL.createObjectURL(new Blob([result.svg], { type: 'image/svg+xml' }));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [result]);

  const save = () => {
    if (!preview) return;
    const a = document.createElement('a');
    a.href = preview;
    a.download = `${name}.svg`;
    a.click();
  };
  const copy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.svg);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked */
    }
  };

  const style = STYLES.find((s) => (Object.keys(s.options) as (keyof TraceOptions)[]).every((k) => s.options[k] === o[k]))?.label;
  const aspect = img ? img.naturalWidth / img.naturalHeight : 4 / 3;
  const size = result ? new Blob([result.svg]).size : 0;

  /* ---------- panels ---------- */

  const stylesPanel = (
    <PanelSection hint="Pick what kind of image this is. You can fine-tune it after.">
      <div className="grid gap-2">
        {STYLES.map((s) => {
          const on = style === s.label;
          return (
            <button
              key={s.label}
              type="button"
              onClick={() => setO((prev) => ({ ...prev, ...s.options }))}
              aria-pressed={on}
              className={cn(
                'rounded-xl border-[1.5px] px-4 py-3 text-left transition-colors',
                on ? 'border-ft-purple ring-4 ring-ft-purple/15 bg-ft-lilac/40' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
              )}
            >
              <span className={cn('block text-[15px] font-semibold', on ? 'text-ft-purple dark:text-ft-violet' : 'text-ft-ink dark:text-white')}>{s.label}</span>
              <span className="block mt-0.5 text-sm text-gray-500 dark:text-gray-400">{s.hint}</span>
            </button>
          );
        })}
      </div>
    </PanelSection>
  );

  const coloursPanel = (
    <>
      <PanelSection title="Colour">
        <div className="grid grid-cols-2 gap-2">
          <OptionButton selected={o.mode === 'colour'} onClick={() => set('mode', 'colour')}>
            Colour
          </OptionButton>
          <OptionButton selected={o.mode === 'bw'} onClick={() => set('mode', 'bw')}>
            Black & white
          </OptionButton>
        </div>
      </PanelSection>
      {o.mode === 'colour' ? (
        <PanelSection title="Number of colours" hint="Fewer colours give a cleaner, smaller file">
          <div className="grid grid-cols-4 gap-2">
            {COLOR_COUNTS.map((c) => (
              <OptionButton key={c} selected={o.colors === c} onClick={() => set('colors', c)} className="px-0 tabular-nums">
                {c}
              </OptionButton>
            ))}
          </div>
        </PanelSection>
      ) : (
        <>
          <div className="border-b border-gray-100 dark:border-white/10">
            <SliderRow id="st-threshold" title="Darkness cut-off" value={o.threshold} display={`${o.threshold}`} min={20} max={235} onChange={(v) => set('threshold', v)} minLabel="Less black" maxLabel="More black" />
          </div>
          <PanelSection>
            <div className="flex items-center justify-between gap-4">
              <span className={rowTitle}>Swap black and white</span>
              <Switch checked={o.invert} onChange={() => set('invert', !o.invert)} label="Swap black and white" />
            </div>
          </PanelSection>
        </>
      )}
      {result && result.palette.length > 0 && (
        <PanelSection title="Colours found">
          <div className="flex flex-wrap gap-1.5">
            {result.palette.map((c) => (
              <span key={c} title={c} className="w-8 h-8 rounded-lg ring-1 ring-black/10" style={{ background: c }} />
            ))}
          </div>
        </PanelSection>
      )}
    </>
  );

  const detailPanel = (
    <>
      <div className="divide-y divide-gray-100 dark:divide-white/10 -mt-4">
        <SliderRow id="st-detail" title="Detail" value={o.detail} display={`${o.detail} px`} min={100} max={900} onChange={(v) => set('detail', Math.round(v / 50) * 50)} minLabel="Simple" maxLabel="Detailed" />
        <SliderRow id="st-simplify" title="Simplify outlines" value={Math.round(o.simplify * 10)} display={o.simplify.toFixed(1)} min={0} max={40} onChange={(v) => set('simplify', v / 10)} minLabel="Exact" maxLabel="Simple" />
        <SliderRow id="st-specks" title="Remove specks" value={o.specks} display={`${o.specks}`} min={0} max={80} onChange={(v) => set('specks', v)} minLabel="Keep all" maxLabel="Clean" />
        <SliderRow id="st-blur" title="Soften first" value={o.blur} display={o.blur ? `${o.blur}×` : 'Off'} min={0} max={3} onChange={(v) => set('blur', v)} minLabel="Off" maxLabel="Strong" />
      </div>
      <PanelSection title="Corners">
        <div className="grid grid-cols-2 gap-2">
          <OptionButton selected={!o.smooth} onClick={() => set('smooth', false)}>
            Sharp
          </OptionButton>
          <OptionButton selected={o.smooth} onClick={() => set('smooth', true)}>
            Smooth
          </OptionButton>
        </div>
      </PanelSection>
    </>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="SVG Tracer — Bitmap to Vector Converter"
        description="Convert PNG and JPG images into real SVG vectors in your browser. Pick Logo, Illustration, Photo or Sketch, set colours and detail, then download or copy the SVG. No upload needed."
      />
      <Editor
        tabs={[
          { id: 'styles', label: 'Styles', icon: LayoutTemplate, content: stylesPanel },
          { id: 'colours', label: 'Colours', icon: Palette, content: coloursPanel },
          { id: 'detail', label: 'Detail', icon: ScanLine, content: detailPanel },
        ]}
        aspect={aspect}
        toolbar={
          img ? (
            <>
              <button
                type="button"
                className={toolbarSecondary}
                onPointerDown={() => setComparing(true)}
                onPointerUp={() => setComparing(false)}
                onPointerLeave={() => setComparing(false)}
                onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && setComparing(true)}
                onKeyUp={() => setComparing(false)}
                title="Hold to see the original image"
              >
                <Eye className="w-4 h-4" />
                <span className="hidden sm:inline">Hold to compare</span>
              </button>
              <button type="button" onClick={() => replaceRef.current?.click()} className={toolbarSecondary} title="Use another image">
                <ImageUp className="w-4 h-4" />
                <span className="hidden sm:inline">Replace</span>
              </button>
              <button type="button" onClick={remove} className={toolbarSecondary} aria-label="Remove image" title="Remove image">
                <Trash2 className="w-4 h-4" />
              </button>
              <input
                ref={replaceRef}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) open(f);
                  e.target.value = '';
                }}
              />
            </>
          ) : (
            <span className="px-1 text-sm text-gray-500 dark:text-gray-400">Add an image to start</span>
          )
        }
        actions={
          <>
            <button type="button" onClick={copy} disabled={!result} className={toolbarSecondary}>
              {copied ? <Check className="w-4 h-4" /> : <Code2 className="w-4 h-4" />}
              <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy code'}</span>
            </button>
            <button type="button" onClick={save} disabled={!result} className={toolbarPrimary}>
              <Download className="w-4 h-4" />
              Download SVG
            </button>
          </>
        }
        canvas={
          img ? (
            <>
              {preview && (
                // the traced SVG, shown as an image so its markup never runs on the page
                <img src={preview} alt="Traced SVG" className="absolute inset-0 w-full h-full object-contain bg-white" />
              )}
              {comparing && src && <img src={src} alt="Original image" className="absolute inset-0 w-full h-full object-contain bg-white" />}
              {(comparing || busy) && (
                <span className="absolute top-3 left-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white">{comparing ? 'Original' : 'Tracing…'}</span>
              )}
            </>
          ) : (
            <StageDropZone onFile={open} hint="or click to choose one. Logos and simple drawings trace best. You can also paste with Ctrl+V." />
          )
        }
        canvasClassName={img ? 'bg-[repeating-conic-gradient(#f1f0f5_0%_25%,#fff_0%_50%)] bg-[length:20px_20px]' : 'ring-0'}
        footer={result ? `SVG ${result.width}×${result.height} · ${result.shapes} shapes · ${kb(size)} · Made in your browser, nothing is uploaded` : 'Your image stays on your device. Nothing is uploaded.'}
      />
    </div>
  );
}
