'use client';

/*
 * SVG Tracer: a vectorization workspace in the site's editor shell.
 *   tabs   Image (open, crop, rotate) · Adjust (preprocessing) · Trace (modes, settings) · Colours · View
 *   canvas zoomable comparison workspace (ui/Viewport)
 * Preprocessing and tracing run in a Web Worker (worker/); all the algorithms live in core/.
 * Nothing is uploaded.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Code2, Download, Eye, Image as ImageIcon, Palette, Redo2, ScanLine, SlidersHorizontal, Undo2 } from 'lucide-react';
import { useFilePaste } from '@/hooks/useFilePaste';
import { useStoredState } from '@/hooks/useStoredState';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, PanelSection, StageDropZone, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { ColourField, SelectField } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { useHandoff } from '@/lib/handoff/useHandoff';
import { handoffFile } from '@/lib/handoff/client';
import { useToastStore } from '../../store/toastStore';
import type { Preprocess, Raster, SwatchInfo, TraceResult, TraceSettings } from './core/types';
import { DEFAULT_PREPROCESS, changedSteps, cropRaster, flipRaster, normalizePreprocess, resizeRaster, rotateRaster } from './core/preprocess';
import { MODES, matchMode, modeById, normalizeSettings, preprocessFor, settingsFor, type ModeId } from './core/modes';
import type { Analysis } from './core/analyze';
import {
  applyPalette,
  buildSvg,
  docFromResult,
  grayscaleAll,
  mergeSimilar,
  moveColor,
  paletteCss,
  paletteHexList,
  paletteJson,
  paletteOf,
  randomPalette,
  removeColor,
  replaceColor,
  restoreColors,
  updateColor,
  type DocLayer,
  type VectorDoc,
} from './core/document';
import { CancelledError, TraceClient } from './worker/client';
import { ACCEPT, ImportError, loadImageFile, loadImageUrl, rasterUrl, type LoadedImage } from './io/decode';
import { SAMPLES, renderSample } from './io/samples';
import { Viewport, VIEW_MODES, type Backdrop, type ViewMode } from './ui/Viewport';
import { ImagePanel } from './ui/ImagePanel';
import { AdjustPanel } from './ui/AdjustPanel';
import { TracePanel, type Preset } from './ui/TracePanel';
import { ColoursPanel } from './ui/ColoursPanel';
import { Choice, Note, Range } from './ui/controls';

const KEY = 'freetool:svg-tracer';
const MAX_OUTPUT_SIDE = 1600;
const COMPLEX_NODES = 150_000;

interface Prefs {
  view: ViewMode;
  backdrop: Backdrop;
  customBackdrop: string;
  overlay: number;
  reference: 'prepared' | 'original';
}
const DEFAULT_PREFS: Prefs = { view: 'vector', backdrop: 'checker', customBackdrop: '#f4f1ff', overlay: 50, reference: 'original' };
const parsePrefs = (raw: unknown): Prefs | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  return {
    view: VIEW_MODES.some((v) => v.value === r.view) ? (r.view as ViewMode) : DEFAULT_PREFS.view,
    backdrop: ['checker', 'white', 'black', 'custom'].includes(r.backdrop as string) ? (r.backdrop as Backdrop) : DEFAULT_PREFS.backdrop,
    customBackdrop: typeof r.customBackdrop === 'string' && /^#[0-9a-f]{6}$/i.test(r.customBackdrop) ? r.customBackdrop : DEFAULT_PREFS.customBackdrop,
    overlay: Number.isFinite(Number(r.overlay)) ? Math.min(100, Math.max(0, Number(r.overlay))) : DEFAULT_PREFS.overlay,
    reference: r.reference === 'prepared' ? 'prepared' : 'original',
  };
};
const parsePresets = (raw: unknown): Preset[] | null =>
  Array.isArray(raw)
    ? raw
        .filter((p): p is { name: string; settings: unknown } => !!p && typeof p === 'object' && typeof (p as { name?: unknown }).name === 'string')
        .slice(0, 50)
        .map((p) => ({ name: p.name.slice(0, 40), settings: normalizeSettings(p.settings) }))
    : null;

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const fileSafe = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'traced';

const download = (data: BlobPart, type: string, name: string) => {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** Size of the image after crop and rotation, in source pixels. */
const geometrySize = (r: Raster, pre: Preprocess) => {
  const w = Math.round(r.width * (pre.crop?.w ?? 1));
  const h = Math.round(r.height * (pre.crop?.h ?? 1));
  return pre.rotate === 90 || pre.rotate === 270 ? { w: h, h: w } : { w, h };
};

/** Undo history for colour edits (path strings are shared between steps, not copied). */
interface History {
  past: DocLayer[][];
  future: DocLayer[][];
  tag: string;
  at: number;
}

export default function SvgTracer() {
  /* ---------- image ---------- */
  const [loaded, setLoaded] = useState<LoadedImage | null>(null);
  const [display, setDisplay] = useState<Raster | null>(null); // ≤1600 px copy for the "original" view
  const [thumb, setThumb] = useState<string | null>(null);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [preparedUrl, setPreparedUrl] = useState<string | null>(null);
  const [traceSize, setTraceSize] = useState<{ w: number; h: number } | null>(null);
  const [sourcePalette, setSourcePalette] = useState<SwatchInfo[]>([]);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pickRef = useRef<HTMLInputElement>(null);

  /* ---------- settings ---------- */
  const [pre, setPreState] = useState<Preprocess>(DEFAULT_PREPROCESS);
  const [s, setS] = useStoredState<TraceSettings>(`${KEY}:settings`, settingsFor(MODES[0]), (raw) => normalizeSettings(raw));
  const [presets, setPresets] = useStoredState<Preset[]>(`${KEY}:presets`, [], parsePresets);
  const [prefs, setPrefs] = useStoredState<Prefs>(`${KEY}:prefs`, DEFAULT_PREFS, parsePrefs);
  const setPre = useCallback((patch: Partial<Preprocess>) => setPreState((p) => normalizePreprocess({ ...p, ...patch })), []);
  const set = useCallback((patch: Partial<TraceSettings>) => setS((p) => normalizeSettings({ ...p, ...patch })), [setS]);
  const mode = matchMode(s);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const autoPending = useRef<ModeId | 'auto' | null>(null);

  /* ---------- result ---------- */
  const [result, setResult] = useState<TraceResult | null>(null);
  const [doc, setDoc] = useState<VectorDoc | null>(null);
  const docRef = useRef<VectorDoc | null>(null);
  useEffect(() => {
    docRef.current = doc;
  }, [doc]);
  const [history, setHistory] = useState<History>({ past: [], future: [], tag: '', at: 0 });
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ stage: string; done: number } | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);

  const flash = useCallback((text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice((n) => (n === text ? null : n)), 1800);
  }, []);

  /* ---------- worker ---------- */
  const clientRef = useRef<TraceClient | null>(null);
  const applyModeRef = useRef<(id: ModeId, a?: Analysis | null) => void>(() => {});
  useEffect(() => {
    const client = new TraceClient((a) => {
      setAnalysis(a);
      const pending = autoPending.current;
      autoPending.current = null;
      if (pending === 'auto') applyModeRef.current(a.mode, a);
      else if (pending) applyModeRef.current(pending, null);
    });
    clientRef.current = client;
    return () => client.dispose();
  }, []);

  const applyMode = useCallback(
    (id: ModeId, a?: Analysis | null) => {
      const m = modeById(id);
      if (!m) return;
      const next = settingsFor(m);
      if (a && a.mode === id) {
        if (next.colorMode !== 'bw' && next.engine !== 'pixel') next.colors = a.colors;
        next.threshold = a.threshold;
        next.noise = Math.max(next.noise, a.noise);
      }
      setS(next);
      setPreState((p) => preprocessFor(m, p, DEFAULT_PREPROCESS));
    },
    [setS],
  );
  useEffect(() => {
    applyModeRef.current = applyMode;
  }, [applyMode]);

  /* ---------- opening images ---------- */
  const adoptImage = useCallback(async (img: LoadedImage, then: ModeId | 'auto') => {
    setError(null);
    setLoaded(img);
    setResult(null);
    setDoc(null);
    setHistory({ past: [], future: [], tag: '', at: 0 });
    setPreState((p) => ({ ...p, crop: null, rotate: 0, flipH: false, flipV: false }));
    const small = resizeRaster(img.raster, MAX_OUTPUT_SIDE);
    setDisplay(small);
    const t = await rasterUrl(resizeRaster(img.raster, 160));
    setThumb((old) => {
      if (old) URL.revokeObjectURL(old);
      return t;
    });
    autoPending.current = then;
    clientRef.current?.setSource(img.raster);
  }, []);

  const openFile = useCallback(
    async (file: File) => {
      setImporting(true);
      try {
        await adoptImage(await loadImageFile(file, file.name), 'auto');
      } catch (e) {
        setError(e instanceof ImportError ? e.message : 'This file couldn’t be opened.');
      } finally {
        setImporting(false);
      }
    },
    [adoptImage],
  );
  const openUrl = useCallback(
    async (url: string) => {
      setImporting(true);
      try {
        await adoptImage(await loadImageUrl(url), 'auto');
      } catch (e) {
        setError(e instanceof ImportError ? e.message : 'That address couldn’t be loaded.');
      } finally {
        setImporting(false);
      }
    },
    [adoptImage],
  );
  const openSample = useCallback(
    (id: string) => {
      const sample = SAMPLES.find((x) => x.id === id);
      if (sample) void adoptImage(renderSample(sample), sample.mode);
    },
    [adoptImage],
  );
  useFilePaste(
    useCallback(
      (files: File[]) => {
        const f = files.find((x) => x.type.startsWith('image/')) ?? files[0];
        if (f) void openFile(f);
      },
      [openFile],
    ),
  );

  const remove = () => {
    clientRef.current?.cancel();
    setLoaded(null);
    setDisplay(null);
    setResult(null);
    setDoc(null);
    setAnalysis(null);
    setSourcePalette([]);
    setTraceSize(null);
    for (const u of [thumb, originalUrl, preparedUrl]) if (u) URL.revokeObjectURL(u);
    setThumb(null);
    setOriginalUrl(null);
    setPreparedUrl(null);
  };

  // "original" reference: the display copy with only crop / rotate / flip applied
  useEffect(() => {
    if (!display) return;
    let live = true;
    const t = window.setTimeout(async () => {
      let r = display;
      if (pre.crop) r = cropRaster(r, pre.crop);
      r = flipRaster(rotateRaster(r, pre.rotate), pre.flipH, pre.flipV);
      const url = await rasterUrl(r);
      if (!live) return URL.revokeObjectURL(url);
      setOriginalUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return url;
      });
    }, 120);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [display, pre.crop, pre.rotate, pre.flipH, pre.flipV]);

  /* ---------- tracing (debounced; a new run cancels the old one) ---------- */
  const outSize = useMemo(() => {
    if (!loaded) return { width: 0, height: 0 };
    const g = geometrySize(loaded.raster, pre);
    const k = Math.min(1, MAX_OUTPUT_SIDE / Math.max(g.w, g.h));
    return { width: Math.max(1, Math.round(g.w * k)), height: Math.max(1, Math.round(g.h * k)) };
  }, [loaded, pre]);

  useEffect(() => {
    const client = clientRef.current;
    if (!loaded || !client) return;
    let live = true;
    const t = window.setTimeout(() => {
      setBusy(true);
      setProgress({ stage: 'Preparing image', done: 0 });
      client
        .run(pre, s, {
          onPrepared: (r, palette) => {
            if (!live) return;
            setTraceSize({ w: r.width, h: r.height });
            setSourcePalette(palette);
            void rasterUrl(r).then((url) => {
              if (!live) return URL.revokeObjectURL(url);
              setPreparedUrl((old) => {
                if (old) URL.revokeObjectURL(old);
                return url;
              });
            });
          },
          onProgress: (stage, done) => live && setProgress({ stage, done }),
        })
        .then((res) => {
          if (!live) return;
          setResult(res);
          const made = docFromResult(res, outSize, s.engine === 'pixel', docRef.current?.layers);
          // a palette from the Colour Palette tool goes onto the first trace (later traces keep it)
          const pal = pendingPalette.current;
          pendingPalette.current = null;
          setDoc(pal ? { ...made, layers: applyPalette(made.layers, pal) } : made);
          setHistory({ past: [], future: [], tag: '', at: 0 });
          setError(null);
        })
        .catch((e) => {
          if (e instanceof CancelledError || !live) return;
          setError(`Tracing failed: ${e instanceof Error ? e.message : 'unknown error'}. Try a lower Detail.`);
        })
        .finally(() => {
          if (!live) return;
          setBusy(false);
          setProgress(null);
        });
    }, 220);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [loaded, pre, s, outSize]);

  const cancel = () => {
    clientRef.current?.cancel();
    setBusy(false);
    setProgress(null);
    flash('Tracing stopped');
  };

  /* ---------- colour edits with undo ---------- */
  const historyRef = useRef(history);
  useEffect(() => {
    historyRef.current = history;
  }, [history]);
  const pendingPalette = useRef<string[] | null>(null);
  const edit = useCallback((fn: (layers: DocLayer[]) => DocLayer[], tag = '') => {
    const d = docRef.current;
    if (!d) return;
    const next = fn(d.layers);
    if (next === d.layers) return;
    const h = historyRef.current;
    const now = Date.now();
    // rapid edits of the same kind (dragging a colour picker) are one undo step
    const merged = tag && h.tag === tag && now - h.at < 800;
    const nh = merged ? { ...h, at: now, future: [] } : { past: [...h.past.slice(-60), d.layers], future: [], tag, at: now };
    historyRef.current = nh;
    docRef.current = { ...d, layers: next };
    setHistory(nh);
    setDoc(docRef.current);
  }, []);
  useHandoff('svg-tracer', (h) => {
    const f = handoffFile(h);
    if (h.colors.length) {
      if (docRef.current) edit((l) => applyPalette(l, h.colors));
      else pendingPalette.current = h.colors;
    }
    if (f) void openFile(f);
    useToastStore.getState().addToast(f ? 'Tracing your picture in your palette from Colour Palette.' : 'Open a picture: it will be traced in your palette.', 'success');
  });
  const step = useCallback((dir: -1 | 1) => {
    const d = docRef.current;
    const h = historyRef.current;
    if (!d) return;
    if (dir < 0 && !h.past.length) return;
    if (dir > 0 && !h.future.length) return;
    const target = dir < 0 ? h.past[h.past.length - 1] : h.future[0];
    const nh = dir < 0 ? { past: h.past.slice(0, -1), future: [d.layers, ...h.future], tag: '', at: 0 } : { past: [...h.past, d.layers], future: h.future.slice(1), tag: '', at: 0 };
    historyRef.current = nh;
    docRef.current = { ...d, layers: target };
    setHistory(nh);
    setDoc(docRef.current);
  }, []);
  const undo = useCallback(() => step(-1), [step]);
  const redo = useCallback(() => step(1), [step]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) undo();
      else if ((k === 'z' && e.shiftKey) || k === 'y') redo();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  const onColor = useCallback((from: string, to: string) => edit((l) => replaceColor(l, from, to), `color:${from}`), [edit]);
  const onPatch = useCallback((color: string, patch: { opacity?: number; hidden?: boolean; locked?: boolean }) => edit((l) => updateColor(l, color, patch), 'opacity' in patch ? `op:${color}` : ''), [edit]);
  const onMove = useCallback((color: string, dir: -1 | 1) => edit((l) => moveColor(l, color, dir)), [edit]);
  const onRemove = useCallback((color: string) => edit((l) => removeColor(l, color)), [edit]);

  /* ---------- output ---------- */
  const svg = useMemo(() => (doc ? buildSvg(doc) : ''), [doc]);
  const svgBytes = useMemo(() => (svg ? new Blob([svg]).size : 0), [svg]);
  const [vectorUrl, setVectorUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!svg) {
      setVectorUrl(null);
      return;
    }
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    setVectorUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [svg]);
  // release image URLs when leaving the page
  const urls = useRef<(string | null)[]>([]);
  useEffect(() => {
    urls.current = [thumb, originalUrl, preparedUrl];
  }, [thumb, originalUrl, preparedUrl]);
  useEffect(() => () => urls.current.forEach((u) => u && URL.revokeObjectURL(u)), []);

  const name = fileSafe(loaded?.info.name ?? 'traced');
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flash(`${what} copied`);
    } catch {
      setError('The browser blocked the clipboard. Use Download instead.');
    }
  };
  const palette = useMemo(() => (doc ? paletteOf(doc.layers) : []), [doc]);
  const totals = useMemo(() => (doc ? doc.layers.filter((l) => !l.hidden).reduce((a, l) => ({ paths: a.paths + l.paths, nodes: a.nodes + l.nodes }), { paths: 0, nodes: 0 }) : { paths: 0, nodes: 0 }), [doc]);

  /* ---------- panels ---------- */
  const imagePanel = (
    <ImagePanel info={loaded?.info ?? null} thumb={thumb} pre={pre} setPre={setPre} onPick={() => pickRef.current?.click()} onRemove={remove} onUrl={openUrl} onSample={openSample} loading={importing} />
  );
  const tracePanel = (
    <TracePanel
      s={s}
      set={set}
      mode={mode}
      onMode={(id) => applyMode(id)}
      analysis={analysis}
      onAuto={() => analysis && applyMode(analysis.mode, analysis)}
      onReset={() => applyMode(mode ?? analysis?.mode ?? 'logo', mode ? null : analysis)}
      presets={presets}
      onSavePreset={(n) => {
        setPresets((list) => [{ name: n, settings: s }, ...list.filter((p) => p.name !== n)].slice(0, 50));
        flash(`Preset “${n}” saved`);
      }}
      onLoadPreset={(p) => setS(normalizeSettings(p.settings))}
      onDeletePreset={(n) => setPresets((list) => list.filter((p) => p.name !== n))}
      traceSize={traceSize}
    />
  );
  const coloursPanel = (
    <ColoursPanel
      entries={palette}
      source={sourcePalette}
      onColor={onColor}
      onPatch={onPatch}
      onMove={onMove}
      onRemove={onRemove}
      onHighlight={setHighlight}
      onMerge={(t) => edit((l) => mergeSimilar(l, t))}
      onGrayscale={() => edit(grayscaleAll)}
      onRandom={() => edit((l) => applyPalette(l, randomPalette(Math.max(2, paletteOf(l).length))))}
      onPreset={(colors) => edit((l) => applyPalette(l, colors))}
      onRestore={() => edit(restoreColors)}
      onCopy={(k) => doc && copy(k === 'hex' ? paletteHexList(doc.layers).join('\n') : k === 'css' ? paletteCss(doc.layers) : paletteJson(doc.layers), k === 'hex' ? 'Hex values' : k === 'css' ? 'CSS variables' : 'Palette JSON')}
      onDownloadJson={() => doc && download(paletteJson(doc.layers), 'application/json', `${name}-palette.json`)}
    />
  );
  const viewPanel = (
    <>
      <PanelSection title="Compare">
        <div className="grid grid-cols-2 gap-1.5">
          {VIEW_MODES.map((v) => (
            <button
              key={v.value}
              type="button"
              title={v.title}
              aria-pressed={prefs.view === v.value}
              onClick={() => setPrefs((p) => ({ ...p, view: v.value }))}
              className={cn(
                'h-10 rounded-lg border px-2.5 text-left text-[13px] font-medium transition-colors',
                prefs.view === v.value ? 'border-ft-purple bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet' : 'border-gray-200 text-gray-700 hover:border-gray-900 dark:border-white/15 dark:text-gray-300 dark:hover:border-white',
              )}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div className="mt-1">
          <Choice
            label="Compare against"
            value={prefs.reference}
            onChange={(v) => setPrefs((p) => ({ ...p, reference: v }))}
            options={[
              { value: 'original', label: 'Original', title: 'Your image (only crop, rotate and flip applied)' },
              { value: 'prepared', label: 'Prepared', title: 'The image after Adjust, at the size it is traced' },
            ]}
          />
          {prefs.view === 'overlay' && <Range id="st-overlay" label="Vector opacity" value={prefs.overlay} min={0} max={100} unit="%" onChange={(v) => setPrefs((p) => ({ ...p, overlay: v }))} />}
        </div>
      </PanelSection>
      <PanelSection title="Background">
        <div className="-my-2">
          <Choice
            value={prefs.backdrop}
            onChange={(v) => setPrefs((p) => ({ ...p, backdrop: v }))}
            options={[
              { value: 'checker', label: 'Checks', title: 'Transparent' },
              { value: 'white', label: 'White' },
              { value: 'black', label: 'Black' },
              { value: 'custom', label: 'Colour' },
            ]}
          />
        </div>
        {prefs.backdrop === 'custom' && (
          <div className="pt-2">
            <ColourField id="st-backdrop" label="Background colour" value={prefs.customBackdrop} onChange={(v) => setPrefs((p) => ({ ...p, customBackdrop: v }))} />
          </div>
        )}
        <p className="mt-3 text-[13px] text-gray-500 dark:text-gray-400">Only the preview background; the SVG stays transparent.</p>
      </PanelSection>
      <PanelSection title="Navigate">
        <ul className="text-[13px] text-gray-500 dark:text-gray-400 space-y-1">
          <li>Scroll or pinch to zoom, drag to pan</li>
          <li>
            <kbd className="font-mono">+</kbd> <kbd className="font-mono">−</kbd> zoom · <kbd className="font-mono">0</kbd> fit · <kbd className="font-mono">1</kbd> actual size
          </li>
          <li>Double-click to fit · Ctrl+Z / Ctrl+Shift+Z undo colour edits</li>
        </ul>
      </PanelSection>
    </>
  );

  const edits = changedSteps(pre);
  const referenceUrl = prefs.reference === 'prepared' ? preparedUrl : originalUrl;
  const complex = totals.nodes > COMPLEX_NODES;

  return (
    <div className="w-full">
      <SEOHelmet
        title="SVG Tracer: PNG and JPG to SVG Vectorizer"
        description="Convert PNG, JPG and WebP images to SVG in your browser. 15 tracing modes for logos, icons, signatures, line art, pixel art and photos, with preprocessing, before/after comparison and colour editing. Nothing is uploaded."
      />
      <input
        ref={pickRef}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void openFile(f);
          e.target.value = '';
        }}
      />
      <Editor hints="info"
        fill
        aspect={1}
        defaultTab="image"
        tabs={[
          { id: 'image', label: 'Image', icon: ImageIcon, content: imagePanel },
          { id: 'adjust', label: edits ? `Adjust · ${edits}` : 'Adjust', icon: SlidersHorizontal, content: <AdjustPanel pre={pre} setPre={setPre} background={analysis && !analysis.background.transparent ? analysis.background.color : null} /> },
          { id: 'trace', label: 'Trace', icon: ScanLine, content: tracePanel },
          { id: 'colours', label: 'Colours', icon: Palette, content: coloursPanel },
          { id: 'view', label: 'View', icon: Eye, content: viewPanel },
        ]}
        toolbar={
          loaded ? (
            <>
              <SelectField id="st-view" value={prefs.view} onChange={(v) => setPrefs((p) => ({ ...p, view: v as ViewMode }))} options={VIEW_MODES.map((v) => ({ value: v.value, label: v.label }))} className="w-40 [&_select]:h-10 [&_select]:text-sm" />
              <button type="button" onClick={undo} disabled={!history.past.length} className={cn(toolbarSecondary, 'px-2.5')} aria-label="Undo" title="Undo colour edit (Ctrl+Z)">
                <Undo2 className="w-4 h-4" />
              </button>
              <button type="button" onClick={redo} disabled={!history.future.length} className={cn(toolbarSecondary, 'px-2.5')} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
                <Redo2 className="w-4 h-4" />
              </button>
              {notice && (
                <span className="text-sm font-medium text-ft-purple dark:text-ft-violet" role="status">
                  {notice}
                </span>
              )}
            </>
          ) : (
            <span className="px-1 text-sm text-gray-500 dark:text-gray-400">Start with an image</span>
          )
        }
        actions={
          <>
            <button type="button" onClick={() => copy(svg, 'SVG code')} disabled={!svg || busy} className={toolbarSecondary}>
              {notice === 'SVG code copied' ? <Check className="w-4 h-4" /> : <Code2 className="w-4 h-4" />}
              <span className="hidden sm:inline">Copy code</span>
            </button>
            <button type="button" onClick={() => download(svg, 'image/svg+xml', `${name}.svg`)} disabled={!svg || busy} className={toolbarPrimary}>
              <Download className="w-4 h-4" />
              Download SVG
            </button>
          </>
        }
        canvas={
          loaded ? (
            <div
              className="absolute inset-0"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files[0];
                if (f) void openFile(f);
              }}
            >
              <Viewport
                width={outSize.width}
                height={outSize.height}
                viewW={doc?.viewW ?? result?.viewW ?? 1}
                viewH={doc?.viewH ?? result?.viewH ?? 1}
                vectorUrl={vectorUrl}
                referenceUrl={referenceUrl}
                referenceLabel={prefs.reference === 'prepared' ? 'Prepared' : 'Original'}
                layers={doc?.layers ?? []}
                crisp={s.engine === 'pixel'}
                mode={prefs.view}
                backdrop={prefs.backdrop}
                customBackdrop={prefs.customBackdrop}
                overlay={prefs.overlay}
                highlight={highlight}
                busy={busy}
                progress={progress}
                onCancel={cancel}
                onZoomChange={setZoom}
              />
              {error && (
                <div className="absolute left-3 right-3 top-3 z-30 max-w-md">
                  <Note tone="error">{error}</Note>
                </div>
              )}
            </div>
          ) : (
            <div className="absolute inset-0 p-4 sm:p-6 lg:p-10 bg-ft-mist/70 dark:bg-white/[0.03]">
              <div className="relative h-full">
                <StageDropZone accept={ACCEPT} onFile={(f) => void openFile(f)} hint="or click, or paste with Ctrl+V" button={false} />
              </div>
              {(error || importing) && (
                <div className="absolute left-6 right-6 top-6 z-10 max-w-md">{error ? <Note tone="error">{error}</Note> : <Note>Opening…</Note>}</div>
              )}
            </div>
          )
        }
        footer={
          doc && result ? (
            <span className="flex flex-wrap gap-x-3 gap-y-1">
              <span className="tabular-nums">
                {outSize.width}×{outSize.height} px
              </span>
              <span className="tabular-nums">traced at {result.viewW}×{result.viewH}</span>
              <span className="tabular-nums">{Math.round(zoom * 100)}%</span>
              <span className="tabular-nums">{kb(svgBytes)}</span>
              <span className="tabular-nums">
                {totals.paths.toLocaleString()} paths · {totals.nodes.toLocaleString()} nodes · {palette.length} colours
              </span>
              <span className="tabular-nums">{busy ? progress?.stage ?? 'Tracing' : `traced in ${result.ms} ms`}</span>
              {result.capped && <span className="text-amber-600">some paths simplified to the complexity limit</span>}
              {complex && <span className="text-amber-600">very complex: raise Minimum object area or lower Detail for a lighter file</span>}
              <span className="ml-auto">Made in your browser, nothing is uploaded</span>
            </span>
          ) : loaded ? (
            busy ? `${progress?.stage ?? 'Tracing'}…` : 'Ready'
          ) : (
            'Your image stays on your device. Nothing is uploaded.'
          )
        }
      />
    </div>
  );
}
