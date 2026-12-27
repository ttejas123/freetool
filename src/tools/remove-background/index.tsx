'use client';

/*
 * Background Remover: a mask-editing workspace in the site's editor shell.
 *
 *   engine (AI / click / box / chroma / colours) → base mask
 *   → refinement (worker, non-destructive) → refined mask
 *   → hand edits (edit layer: brushes, selections) → final mask → preview and export
 *
 * The AI and the per-pixel work run in two Web Workers (worker/); the algorithms live in core/ and
 * ai/. Images never leave the device; only model files are downloaded (once, then cached).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Eye, Image as ImageIcon, Paintbrush, Palette, Redo2, ScanLine, SlidersHorizontal, Sparkles, Undo2 } from 'lucide-react';
import { useFilePaste } from '@/hooks/useFilePaste';
import { useStoredState } from '@/hooks/useStoredState';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, StageDropZone, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { SelectField } from '@/components/tools/Studio';
import { Note } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import { useHandoff } from '@/lib/handoff/useHandoff';
import { byLightness, handoffFile } from '@/lib/handoff/client';
import { useToastStore } from '../../store/toastStore';
import type { Alpha, Point, Raster, Rect } from './core/types';
import { DEFAULT_REFINE, normalizeRefine, touchesColour, type Refine } from './core/refine';
import { DEFAULT_ENGINE, ENGINES, PRESETS, applyPreset, matchPreset, normalizeEngine, presetById, type EngineSettings, type PresetId } from './core/presets';
import { detectBackground, rgbToHex, type BackgroundGuess } from './core/chroma';
import { Stroke, applyEdits, applyPatch, colourSelection, combine, editLayer, hasEdits as layerHasEdits, invertSelection, isEmpty, patchBytes, polygonSelection, rectSelection, type EditLayer, type LayerPatch, type SelectOp } from './core/edits';
import { History } from './core/history';
import { coverage } from './core/compose';
import { fromFloat, gaussBlur, toFloat } from './core/filters';
import { aiPlan } from './ai/models';
import type { BackendPref } from './ai/session';
import type { CachedModel } from './ai/fetchModel';
import { AiClient, AiError, CancelledError, MaskClient, type AiProgress } from './worker/client';
import type { AiJob, ExportFormat, ExportKind } from './worker/protocol';
import { DEFAULT_DESIGN, hasTransparency, isDesigned, normalizeDesign, type Design } from './core/design';
import { DesignPanel } from './ui/DesignPanel';
import { DesignStage } from './ui/DesignStage';
import { ACCEPT, ImportError, exportMaxPixels, loadImageFile, loadImageUrl, rasterUrl, type LoadedImage } from './io/decode';
import { SAMPLES, renderSample } from './io/samples';
import { Workspace, VIEW_MODES, type Backdrop, type Marker, type Tool, type ViewMode } from './ui/Workspace';
import { RemovePanel, modelsFor, usesGpu, type LastRun } from './ui/RemovePanel';
import { EditPanel, ExportPanel, ImagePanel, RefinePanel, TOOL_KEYS, ViewPanel, type BrushPrefs } from './ui/panels';

const KEY = 'freetool:remove-background';
const HEX = /^#[0-9a-f]{6}$/i;

interface Prefs {
  view: ViewMode;
  backdrop: Backdrop;
  custom: string;
  tint: string;
  backend: BackendPref;
  brush: BrushPrefs;
  wandTolerance: number;
  selectFeather: number;
  format: ExportFormat;
  quality: number;
}
const DEFAULT_PREFS: Prefs = { view: 'result', backdrop: 'checker', custom: '#f4f1ff', tint: '#ff3b6b', backend: 'auto', brush: { size: 40, hardness: 70, opacity: 100, feather: 0 }, wandTolerance: 12, selectFeather: 1, format: 'png', quality: 90 };
const num = (v: unknown, lo: number, hi: number, f: number) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : f);
const parsePrefs = (raw: unknown): Prefs | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const b = (r.brush && typeof r.brush === 'object' ? r.brush : {}) as Record<string, unknown>;
  const d = DEFAULT_PREFS;
  return {
    view: VIEW_MODES.some((v) => v.value === r.view) ? (r.view as ViewMode) : d.view,
    backdrop: ['checker', 'white', 'black', 'custom'].includes(r.backdrop as string) ? (r.backdrop as Backdrop) : d.backdrop,
    custom: typeof r.custom === 'string' && HEX.test(r.custom) ? r.custom : d.custom,
    tint: typeof r.tint === 'string' && HEX.test(r.tint) ? r.tint : d.tint,
    backend: r.backend === 'webgpu' || r.backend === 'wasm' ? r.backend : 'auto',
    brush: { size: num(b.size, 1, 400, d.brush.size), hardness: num(b.hardness, 0, 100, d.brush.hardness), opacity: num(b.opacity, 1, 100, d.brush.opacity), feather: num(b.feather, 0, 100, d.brush.feather) },
    wandTolerance: num(r.wandTolerance, 1, 100, d.wandTolerance),
    selectFeather: num(r.selectFeather, 0, 30, d.selectFeather),
    format: r.format === 'jpeg' || r.format === 'webp' ? r.format : 'png',
    quality: num(r.quality, 40, 100, d.quality),
  };
};
/** Only the settings that make sense for any image are remembered. */
const storedEngine = (raw: unknown) => ({ ...normalizeEngine(raw), box: null, subjects: [], samples: [] });

interface Base {
  mask: Uint8Array;
  /** What produced it, to tell when the AI settings changed since ("Run with these settings"). */
  key: string;
  keyHint: string | null;
}
type Snapshot = { engine: EngineSettings; refine: Refine };
type Step =
  | { kind: 'edit'; patch: LayerPatch }
  | { kind: 'settings'; before: Snapshot; after: Snapshot }
  | { kind: 'base'; before: Base | null; after: Base | null; refineBefore: Refine; refineAfter: Refine }
  | { kind: 'selection'; before: Alpha | null; after: Alpha | null }
  | { kind: 'design'; before: Design; after: Design };

const aiKey = (e: EngineSettings) => JSON.stringify(e.engine === 'subject' ? [e.engine, e.subjects] : e.engine === 'box' ? [e.engine, e.family, e.quality, e.box] : [e.engine, e.family, e.quality]);
const fileSafe = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'image';
const hexRgb = (h: string): [number, number, number] => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const save = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
};
const STAGE: Record<AiProgress['stage'], string> = { download: 'Downloading model', init: 'Starting the AI', encode: 'Studying the image', infer: 'Finding the subject', post: 'Finishing' };

export default function RemoveBackground() {
  /* ---------- image ---------- */
  const [loaded, setLoaded] = useState<LoadedImage | null>(null);
  const [thumb, setThumb] = useState<string | null>(null);
  const [detected, setDetected] = useState<BackgroundGuess | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const image = loaded?.raster ?? null;
  const scale = loaded ? loaded.raster.width / loaded.info.width : 1;

  /* ---------- settings ---------- */
  const [engine, setEngineRaw] = useStoredState<EngineSettings>(`${KEY}:engine`, DEFAULT_ENGINE, storedEngine);
  const [refine, setRefineRaw] = useStoredState<Refine>(`${KEY}:refine`, DEFAULT_REFINE, (raw) => normalizeRefine(raw));
  const [prefs, setPrefs] = useStoredState<Prefs>(`${KEY}:prefs`, DEFAULT_PREFS, parsePrefs);
  const preset = matchPreset(engine, refine);
  const [design, setDesignRaw] = useStoredState<Design>(`${KEY}:design`, DEFAULT_DESIGN, normalizeDesign);
  const designed = isDesigned(design);

  /* ---------- masks ---------- */
  const [base, setBase] = useState<Base | null>(null);
  const [refined, setRefined] = useState<Uint8Array | null>(null);
  const layerRef = useRef<EditLayer | null>(null);
  const finalRef = useRef<Uint8Array | null>(null);
  const [draw, setDraw] = useState<{ version: number; dirty: Rect | null }>({ version: 0, dirty: null });
  const [colours, setColours] = useState<Raster | null>(null);
  const [selection, setSelection] = useState<Alpha | null>(null);
  const [edited, setEdited] = useState(false);
  const [refineMs, setRefineMs] = useState<number | null>(null);

  /* ---------- tools ---------- */
  const [tool, setTool] = useState<Tool>('pan');
  const [selectOp, setSelectOp] = useState<SelectOp>('replace');
  const [activeSubject, setActiveSubject] = useState(0);

  /* ---------- AI ---------- */
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ label: string; done: number | null } | null>(null);
  const [aiError, setAiError] = useState<{ message: string; kind: string } | null>(null);
  const [lastRun, setLastRun] = useState<LastRun | null>(null);
  const [cache, setCache] = useState<CachedModel[] | null>(null);
  const [webgpu, setWebgpu] = useState<boolean | null>(null);

  /* ---------- misc ---------- */
  const [zoom, setZoom] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState('image');
  const [exporting, setExporting] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<{ label: string; width: number; height: number; bytes: number; ms: number; note: string | null } | null>(null);
  const flash = useCallback((text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice((n) => (n === text ? null : n)), 2200);
  }, []);

  /* ---------- workers ---------- */
  const aiRef = useRef<AiClient | null>(null);
  const maskRef = useRef<MaskClient | null>(null);
  const refreshCache = useCallback(() => {
    void aiRef.current?.cacheInfo().then((c) => {
      setCache(c.models);
      setWebgpu(c.webgpu);
    });
  }, []);
  useEffect(() => {
    aiRef.current = new AiClient();
    maskRef.current = new MaskClient();
    refreshCache();
    return () => {
      aiRef.current?.dispose();
      maskRef.current?.dispose();
    };
  }, [refreshCache]);

  /* ---------- history ---------- */
  const historyRef = useRef(new History<Step>());
  const [, setHistoryTick] = useState(0);
  const bump = () => setHistoryTick((t) => t + 1);
  const snap = useRef<Snapshot>({ engine, refine });
  useEffect(() => {
    snap.current = { engine, refine };
  }, [engine, refine]);
  const baseRef = useRef<Base | null>(null);
  useEffect(() => {
    baseRef.current = base;
  }, [base]);

  const pushSettings = useCallback(
    (next: Snapshot, tag?: string) => {
      const before = snap.current;
      snap.current = next;
      historyRef.current.push({ label: 'Settings', data: { kind: 'settings', before, after: next }, bytes: 2000, tag: tag ? `s:${tag}` : undefined }, (o, n) =>
        o.kind === 'settings' && n.kind === 'settings' ? { kind: 'settings', before: o.before, after: n.after } : n,
      );
      setEngineRaw(next.engine);
      setRefineRaw(next.refine);
      bump();
    },
    [setEngineRaw, setRefineRaw],
  );
  const setEngine = useCallback((patch: Partial<EngineSettings>, tag?: string) => pushSettings({ engine: normalizeEngine({ ...snap.current.engine, ...patch }), refine: snap.current.refine }, tag), [pushSettings]);
  const setRefine = useCallback((patch: Partial<Refine>, tag?: string) => pushSettings({ engine: snap.current.engine, refine: normalizeRefine({ ...snap.current.refine, ...patch }) }, tag), [pushSettings]);

  /* ---------- design (phase 2) ---------- */
  const designRef = useRef<Design>(design);
  useEffect(() => {
    designRef.current = design;
  }, [design]);
  /** Change the design; changes with the same tag (a slider drag, a canvas drag) are one undo step. */
  const setDesign = useCallback(
    (patch: Partial<Design>, tag?: string) => {
      const before = designRef.current;
      const merged = { ...before, ...patch };
      const after = normalizeDesign(merged);
      // normalizeDesign drops 'image' (not stored between visits); keep it while the picture is here
      if (merged.bg === 'image') after.bg = 'image';
      designRef.current = after;
      historyRef.current.push({ label: 'Design', data: { kind: 'design', before, after }, bytes: 1000, tag: tag ? `d:${tag}` : undefined }, (o, n) =>
        o.kind === 'design' && n.kind === 'design' ? { kind: 'design', before: o.before, after: n.after } : n,
      );
      setDesignRaw(after);
      bump();
      setPrefs((p) => (p.view === 'design' ? p : { ...p, view: 'design' }));
    },
    [setDesignRaw, setPrefs],
  );
  const dragTag = useRef(0);
  /** Picking an editing tool leaves the Design view, where the mask can't be painted. */
  const chooseTool = useCallback(
    (t: Tool) => {
      setTool(t);
      if (t !== 'pan') setPrefs((p) => (p.view === 'design' ? { ...p, view: 'result' } : p));
    },
    [setPrefs],
  );

  /* ---------- final mask = refined + edits ---------- */
  const rebuildFinal = useCallback((r: Uint8Array | null, rect?: Rect) => {
    const layer = layerRef.current;
    if (!r || !layer || !image) {
      finalRef.current = null;
      setDraw((d) => ({ version: d.version + 1, dirty: null }));
      return;
    }
    if (!finalRef.current || finalRef.current.length !== r.length) finalRef.current = new Uint8Array(r.length);
    applyEdits({ width: image.width, height: image.height, data: r }, layer, finalRef.current, rect);
    setDraw((d) => ({ version: d.version + 1, dirty: rect ?? null }));
  }, [image]);
  useEffect(() => rebuildFinal(refined), [refined, rebuildFinal]);

  const step = useCallback(
    (dir: 'undo' | 'redo') => {
      const e = dir === 'undo' ? historyRef.current.undo() : historyRef.current.redo();
      if (!e) return;
      const s = e.data;
      if (s.kind === 'edit' && layerRef.current) {
        applyPatch(layerRef.current, s.patch, dir);
        setEdited(layerHasEdits(layerRef.current));
        rebuildFinal(refined);
      } else if (s.kind === 'settings') {
        const v = dir === 'undo' ? s.before : s.after;
        snap.current = v;
        setEngineRaw(v.engine);
        setRefineRaw(v.refine);
      } else if (s.kind === 'base') {
        setBase(dir === 'undo' ? s.before : s.after);
        const r = dir === 'undo' ? s.refineBefore : s.refineAfter;
        snap.current = { ...snap.current, refine: r };
        setRefineRaw(r);
      } else if (s.kind === 'selection') setSelection(dir === 'undo' ? s.before : s.after);
      else if (s.kind === 'design') {
        const v = dir === 'undo' ? s.before : s.after;
        designRef.current = v;
        setDesignRaw(v);
      }
      flash(`${dir === 'undo' ? 'Undone' : 'Redone'}: ${e.label}`);
      bump();
    },
    [rebuildFinal, refined, setEngineRaw, setRefineRaw, setDesignRaw, flash],
  );

  /* ---------- opening images ---------- */
  const beforeSample = useRef<Snapshot | null>(null);
  const adoptImage = useCallback(
    async (img: LoadedImage, presetId: PresetId | null) => {
      aiRef.current?.cancel();
      setError(null);
      setAiError(null);
      setLoaded(img);
      setBase(null);
      setRefined(null);
      setColours(null);
      setSelection(null);
      setEdited(false);
      setLastExport(null);
      layerRef.current = editLayer(img.raster.width, img.raster.height);
      finalRef.current = null;
      historyRef.current.clear();
      setName(fileSafe(img.info.name));
      setActiveSubject(0);
      const bg = detectBackground(img.raster);
      setDetected(bg);
      aiRef.current?.setImage(img.raster);
      maskRef.current?.setImage(img.raster);
      // settings tied to the old image are dropped. A sample brings its own preset; the user's own
      // settings come back with their next real image.
      const own = img.info.format !== 'sample';
      if (own && beforeSample.current) {
        snap.current = beforeSample.current;
        beforeSample.current = null;
      } else if (!own && !beforeSample.current) beforeSample.current = snap.current;
      let next: Snapshot = { engine: { ...snap.current.engine, box: null, subjects: [], samples: [] }, refine: snap.current.refine };
      const p = presetId ? presetById(presetId) : null;
      if (p) next = applyPreset(p, next.engine, bg.color);
      else if (next.engine.engine === 'chroma' && bg.screen) next.engine.keyColor = bg.color;
      snap.current = next;
      setEngineRaw(next.engine);
      setRefineRaw(next.refine);
      setTool('pan');
      const t = await rasterUrl(fitThumb(img.raster));
      setThumb((old) => {
        if (old) URL.revokeObjectURL(old);
        return t;
      });
      pendingAuto.current = true;
    },
    [setEngineRaw, setRefineRaw],
  );
  const openFile = useCallback(
    async (file: File) => {
      setImporting(true);
      try {
        await adoptImage(await loadImageFile(file, file.name), null);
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
        await adoptImage(await loadImageUrl(url), null);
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
      const s = SAMPLES.find((x) => x.id === id);
      if (s) void adoptImage(renderSample(s), s.preset);
    },
    [adoptImage],
  );
  // a picture and palette sent from the Colour Palette tool: the palette fills the background
  // swatches (lightest first) and the two lightest colours become the background colours
  const [sentPalette, setSentPalette] = useState<string[] | null>(null);
  useHandoff('remove-background', (h) => {
    if (h.colors.length) {
      const light = byLightness(h.colors);
      setSentPalette(light);
      setDesign({ colour: light[0], colour2: light[Math.min(1, light.length - 1)] });
    }
    const f = handoffFile(h);
    if (f) void openFile(f);
    useToastStore.getState().addToast(f ? 'Your picture from Colour Palette is here. Your colours are in Design → Background.' : 'Your colours are in Design → Background.', 'success');
  });
  useFilePaste(
    useCallback(
      (files: File[]) => {
        const f = files.find((x) => x.type.startsWith('image/')) ?? files[0];
        if (f) void openFile(f);
      },
      [openFile],
    ),
  );
  const removeImage = () => {
    aiRef.current?.cancel();
    setLoaded(null);
    setBase(null);
    setRefined(null);
    setColours(null);
    setSelection(null);
    layerRef.current = null;
    finalRef.current = null;
    historyRef.current.clear();
    setEdited(false);
    setThumb((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
    bump();
  };
  const thumbRef = useRef<string | null>(null);
  useEffect(() => {
    thumbRef.current = thumb;
  }, [thumb]);
  useEffect(() => () => void (thumbRef.current && URL.revokeObjectURL(thumbRef.current)), []);

  /* ---------- AI runs ---------- */
  const isAi = ENGINES.find((x) => x.id === engine.engine)?.ai ?? false;
  const pendingAuto = useRef(false);
  const runAi = useCallback(async () => {
    const ai = aiRef.current;
    const img = image;
    const e = snap.current.engine;
    if (!ai || !img) return;
    pendingAuto.current = false;
    let job: AiJob;
    if (e.engine === 'subject') {
      if (!e.subjects.some((s) => s.points.some((p) => p.positive))) return;
      job = { kind: 'subjects', subjects: e.subjects };
    } else if (e.engine === 'box') {
      if (!e.box) return;
      job = { kind: 'box', box: { x: e.box.x * img.width, y: e.box.y * img.height, w: e.box.w * img.width, h: e.box.h * img.height }, family: e.family, quality: e.quality };
    } else job = { kind: 'auto', family: e.family, quality: e.quality };
    setBusy(true);
    setAiError(null);
    setProgress({ label: 'Starting', done: null });
    try {
      const res = await ai.run(job, prefs.backend, (p) =>
        setProgress({
          label: p.stage === 'download' ? `${p.fromCache ? 'Loading stored model' : STAGE.download} ${Math.round((p.loaded / Math.max(1, p.total)) * 100)}%` : STAGE[p.stage],
          done: p.stage === 'download' ? p.loaded / Math.max(1, p.total) : null,
        }),
      );
      const next: Base = { mask: res.mask, key: aiKey(e), keyHint: null };
      // the quality level's edge refinement becomes a visible, adjustable setting
      const plan = job.kind === 'subjects' ? null : aiPlan(job.family, job.quality, usesGpu(prefs.backend, webgpu));
      const refineBefore = snap.current.refine;
      const refineAfter = plan && plan.edgeAware > refineBefore.edgeAware ? { ...refineBefore, edgeAware: plan.edgeAware } : refineBefore;
      historyRef.current.push({ label: 'Background removed', data: { kind: 'base', before: baseRef.current, after: next, refineBefore, refineAfter }, bytes: res.mask.length * 2 });
      bump();
      setBase(next);
      if (refineAfter !== refineBefore) {
        snap.current = { ...snap.current, refine: refineAfter };
        setRefineRaw(refineAfter);
      }
      setLastRun({ backend: res.backend, models: res.models, timings: res.timings, notes: res.notes });
      refreshCache();
    } catch (err) {
      if (err instanceof CancelledError) flash('Stopped');
      else setAiError({ message: err instanceof AiError ? err.message : 'The AI model failed.', kind: err instanceof AiError ? err.kind : 'other' });
      refreshCache();
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }, [image, prefs.backend, webgpu, refreshCache, setRefineRaw, flash]);

  // after opening an image: run the AI straight away when its models are already stored
  useEffect(() => {
    if (!pendingAuto.current || !image || !cache) return;
    pendingAuto.current = false;
    if (!isAi || engine.engine !== 'ai') return;
    const stored = new Set(cache.filter((c) => c.cached).map((c) => c.id));
    if (modelsFor(engine, usesGpu(prefs.backend, webgpu)).every((m) => stored.has(m))) void runAi();
  }, [image, cache, isAi, engine, runAi, prefs.backend, webgpu]);

  /* ---------- non-AI engines run on every change ---------- */
  useEffect(() => {
    const mc = maskRef.current;
    if (!image || !mc || isAi) return;
    if (engine.engine === 'colour' && !engine.samples.length) {
      setBase(null);
      return;
    }
    let live = true;
    const t = window.setTimeout(() => {
      const job =
        engine.engine === 'chroma'
          ? ({ kind: 'chroma', key: engine.keyColor, tolerance: engine.keyTolerance, softness: engine.keySoftness } as const)
          : ({ kind: 'colour', samples: engine.samples, tolerance: engine.colourTolerance, softness: engine.colourSoftness, contiguous: engine.contiguous } as const);
      mc.engine(job)
        .then((r) => live && setBase({ mask: r.mask, key: '', keyHint: engine.engine === 'chroma' ? engine.keyColor : null }))
        .catch((e) => !(e instanceof CancelledError) && live && setError(e.message));
    }, 60);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [image, isAi, engine.engine, engine.keyColor, engine.keyTolerance, engine.keySoftness, engine.samples, engine.colourTolerance, engine.colourSoftness, engine.contiguous]);

  // switching from AI to a colour engine (or back) drops the other engine's mask
  const prevAi = useRef(isAi);
  useEffect(() => {
    if (prevAi.current !== isAi) {
      prevAi.current = isAi;
      if (isAi) setBase(null);
    }
  }, [isAi]);

  /* ---------- refinement (worker) ---------- */
  useEffect(() => {
    const mc = maskRef.current;
    if (!base || !mc || !image) {
      setRefined(null);
      return;
    }
    let live = true;
    const t = window.setTimeout(() => {
      mc.refine(base.mask, refine, scale)
        .then((r) => {
          if (!live) return;
          setRefined(r.mask);
          setRefineMs(r.ms);
        })
        .catch((e) => !(e instanceof CancelledError) && live && setError(e.message));
    }, 40);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [base, refine, scale, image]);

  /* ---------- colour clean-up (worker, after edits settle) ---------- */
  const painting = useRef(false);
  useEffect(() => {
    const mc = maskRef.current;
    const final = finalRef.current;
    if (!mc || !final || !touchesColour(refine)) {
      setColours(null);
      return;
    }
    let live = true;
    const t = window.setTimeout(() => {
      if (painting.current) return;
      mc.colours(final, refine, scale, base?.keyHint ?? null)
        .then((r) => live && image && setColours({ width: image.width, height: image.height, data: r.data }))
        .catch(() => {});
    }, 260);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [draw.version, refine, scale, base, image]);

  /* ---------- the refine-brush target ---------- */
  const guidedRef = useRef<Uint8Array | null>(null);
  const requestGuided = useCallback(async () => {
    const mc = maskRef.current;
    const final = finalRef.current;
    if (!mc || !final) return null;
    const r = await mc.guided(final, Math.max(2, Math.round(4 * Math.max(1, scale * 2))), Math.max(80, refine.detail));
    guidedRef.current = r.mask;
    return r.mask;
  }, [scale, refine.detail]);
  useEffect(() => {
    if (tool === 'refine' && refined) void requestGuided().catch(() => {});
  }, [tool, refined, requestGuided]);

  /* ---------- painting ---------- */
  const strokeRef = useRef<{ stroke: Stroke; last: Point } | null>(null);
  const brushFor = () => ({ radius: prefs.brush.size / 2, hardness: prefs.brush.hardness, opacity: prefs.brush.opacity, feather: prefs.brush.feather });
  const onPaint = (phase: 'start' | 'move' | 'end', x: number, y: number) => {
    const layer = layerRef.current;
    if (!layer || !refined || !image) {
      if (phase === 'start') flash('Remove a background first');
      return;
    }
    const b = brushFor();
    const R = b.radius + b.feather + 2;
    if (phase === 'start') {
      const target = tool === 'erase' ? 0 : tool === 'restore' ? 255 : guidedRef.current;
      if (target === null) {
        flash('Preparing the refine brush…');
        return;
      }
      painting.current = true;
      const stroke = new Stroke(layer, target);
      strokeRef.current = { stroke, last: [x, y] };
      stroke.lineTo(x, y, b);
      rebuildFinal(refined, clipRect({ x: x - R, y: y - R, w: 2 * R, h: 2 * R }, image));
    } else if (phase === 'move') {
      const s = strokeRef.current;
      if (!s) return;
      s.stroke.lineTo(x, y, b);
      const [lx, ly] = s.last;
      s.last = [x, y];
      rebuildFinal(refined, clipRect({ x: Math.min(lx, x) - R, y: Math.min(ly, y) - R, w: Math.abs(x - lx) + 2 * R, h: Math.abs(y - ly) + 2 * R }, image));
    } else {
      const s = strokeRef.current;
      strokeRef.current = null;
      painting.current = false;
      if (!s) return;
      const patch = s.stroke.finish();
      if (patch) {
        historyRef.current.push({ label: tool === 'erase' ? 'Erase' : tool === 'restore' ? 'Restore' : 'Refine edge', data: { kind: 'edit', patch }, bytes: patchBytes(patch) });
        setEdited(true);
        bump();
        setDraw((d) => ({ ...d, version: d.version + 1, dirty: null }));
      }
    }
  };

  const applySelectionEdit = async (target: 'erase' | 'restore' | 'refine') => {
    const layer = layerRef.current;
    if (!layer || !selection || !refined || !image) return;
    let sel = selection;
    if (prefs.selectFeather > 0) {
      const f = toFloat(selection);
      gaussBlur(f, image.width, image.height, prefs.selectFeather);
      sel = fromFloat(f, image.width, image.height);
    }
    let t: number | Uint8Array | null = target === 'erase' ? 0 : target === 'restore' ? 255 : null;
    if (target === 'refine') t = guidedRef.current ?? (await requestGuided().catch(() => null));
    if (t === null) return;
    const stroke = new Stroke(layer, t);
    stroke.fillSelection(sel);
    const patch = stroke.finish();
    if (!patch) return;
    historyRef.current.push({ label: `${target[0].toUpperCase()}${target.slice(1)} selection`, data: { kind: 'edit', patch }, bytes: patchBytes(patch) });
    setEdited(true);
    bump();
    rebuildFinal(refined);
  };

  const setSel = (next: Alpha | null, label: string) => {
    const before = selection;
    const after = next && isEmpty(next) ? null : next;
    historyRef.current.push({ label, data: { kind: 'selection', before, after }, bytes: (before?.data.length ?? 0) + (after?.data.length ?? 0) });
    setSelection(after);
    bump();
  };

  const onShape = (kind: 'rect' | 'lasso' | 'polygon' | 'box', pts: Point[]) => {
    if (!image) return;
    if (kind === 'box') {
      const [[x0, y0], [x1, y1]] = pts;
      const nx = Math.max(0, Math.min(x0, x1)) / image.width;
      const ny = Math.max(0, Math.min(y0, y1)) / image.height;
      const nw = Math.min(1 - nx, Math.abs(x1 - x0) / image.width);
      const nh = Math.min(1 - ny, Math.abs(y1 - y0) / image.height);
      setEngine({ box: { x: nx, y: ny, w: nw, h: nh } });
      setTool('pan');
      window.setTimeout(() => void runAi(), 0);
      return;
    }
    const shape =
      kind === 'rect'
        ? rectSelection(image.width, image.height, { x: pts[0][0], y: pts[0][1], w: pts[1][0] - pts[0][0], h: pts[1][1] - pts[0][1] })
        : polygonSelection(image.width, image.height, pts);
    setSel(combine(selection, shape, selectOp), kind === 'rect' ? 'Rectangle selection' : kind === 'lasso' ? 'Lasso selection' : 'Polygon selection');
  };

  const pixelHex = (x: number, y: number) => {
    if (!image) return '#000000';
    const p = (Math.round(y) * image.width + Math.round(x)) * 4;
    return rgbToHex([image.data[p], image.data[p + 1], image.data[p + 2]]);
  };
  const onClick = (x: number, y: number, alt: boolean) => {
    if (!image) return;
    if (tool === 'wand' || tool === 'pick') {
      const shape = colourSelection(image, x, y, prefs.wandTolerance, tool === 'wand');
      setSel(combine(selection, shape, alt ? 'subtract' : selectOp), tool === 'wand' ? 'Magic wand' : 'Colour selection');
    } else if (tool === 'point') {
      const subjects = engine.subjects.length ? engine.subjects.map((s) => ({ points: [...s.points] })) : [{ points: [] }];
      const i = Math.min(activeSubject, subjects.length - 1);
      subjects[i].points.push({ x: x / image.width, y: y / image.height, positive: !alt });
      setEngine({ subjects });
      window.setTimeout(() => void runAi(), 0);
    } else if (tool === 'sample') {
      setEngine({ samples: [...engine.samples, { x: x / image.width, y: y / image.height, color: pixelHex(x, y) }].slice(-16) });
    } else if (tool === 'key') {
      setEngine({ keyColor: pixelHex(x, y) });
      setTool('pan');
    }
  };

  /* ---------- keyboard ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable="true"]')) return;
      const k = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (k === 'z' && !e.shiftKey) step('undo');
        else if ((k === 'z' && e.shiftKey) || k === 'y') step('redo');
        else return;
        e.preventDefault();
        return;
      }
      if (e.altKey || !loaded) return;
      if (k === '[' || k === ']') {
        setPrefs((p) => ({ ...p, brush: { ...p.brush, size: Math.min(400, Math.max(1, Math.round(p.brush.size * (k === ']' ? 1.2 : 1 / 1.2)))) } }));
        e.preventDefault();
      } else if (TOOL_KEYS[k] && refined) chooseTool(TOOL_KEYS[k]);
      else if (k === 'escape' && selection) setSel(null, 'Clear selection');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* ---------- design preview (worker) ---------- */
  const [picture, setPicture] = useState<Raster | null>(null);
  const [designing, setDesigning] = useState(false);
  const showDesign = prefs.view === 'design' && !!loaded;
  const [bgImage, setBgImage] = useState<{ url: string; version: number } | null>(null);
  const [bgLoading, setBgLoading] = useState(false);
  const bgPickRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const mc = maskRef.current;
    const final = finalRef.current;
    if (!showDesign || !mc || !final) return;
    let live = true;
    const t = window.setTimeout(() => {
      setDesigning(true);
      mc.design(final, refine, design, 1400)
        .then((r) => live && setPicture({ width: r.width, height: r.height, data: r.data }))
        .catch((e) => !(e instanceof CancelledError) && live && setError(e.message))
        .finally(() => live && setDesigning(false));
    }, 30);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [showDesign, draw.version, design, refine, colours, bgImage]);
  const openBgImage = async (file: File) => {
    setBgLoading(true);
    try {
      const img = await loadImageFile(file, file.name);
      maskRef.current?.setBackgroundImage(img.raster);
      const url = await rasterUrl(fitThumb(img.raster));
      setBgImage((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return { url, version: (old?.version ?? 0) + 1 };
      });
      setDesign({ bg: 'image' });
    } catch (e) {
      setError(e instanceof ImportError ? e.message : 'That picture couldn’t be opened.');
    } finally {
      setBgLoading(false);
    }
  };
  const clearBgImage = () => {
    maskRef.current?.setBackgroundImage(null);
    setBgImage((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return null;
    });
    if (designRef.current.bg === 'image') setDesign({ bg: 'none' });
  };
  // the picture lives only in memory: after a reload, "Your image" comes back as no background
  const bgUrlRef = useRef<string | null>(null);
  useEffect(() => {
    bgUrlRef.current = bgImage?.url ?? null;
  }, [bgImage]);
  useEffect(() => () => void (bgUrlRef.current && URL.revokeObjectURL(bgUrlRef.current)), []);

  /* ---------- export ---------- */
  const FORMAT_LABEL: Record<ExportFormat, string> = { png: 'PNG', jpeg: 'JPG', webp: 'WebP' };
  const KIND_LABEL: Record<ExportKind, string> = { cutout: 'Transparent', design: 'Design', mask: 'Mask', background: 'Background only' };
  const makeBlob = async (kind: ExportKind, format: ExportFormat) => {
    const mc = maskRef.current;
    const final = finalRef.current;
    if (!mc || !final || !loaded) throw new Error('Nothing to save yet.');
    return mc.export(loaded.file, final, refine, scale, base?.keyHint ?? null, kind, exportMaxPixels(), {
      format,
      quality: prefs.quality / 100,
      matte: design.bg === 'colour' ? design.colour : '#ffffff',
      design: kind === 'design' ? designRef.current : null,
    });
  };
  const doExport = async (kind: ExportKind) => {
    if (!finalRef.current || !loaded) return;
    // transparent results can't be JPG: PNG keeps the see-through parts
    const format = prefs.format === 'jpeg' && (kind === 'cutout' || kind === 'background' || (kind === 'design' && hasTransparency(designRef.current))) ? 'png' : prefs.format;
    setExporting(kind);
    try {
      const r = await makeBlob(kind, format);
      const suffix = kind === 'cutout' ? '' : kind === 'design' ? '-design' : kind === 'mask' ? '-mask' : '-background';
      save(r.blob, `${name || 'image'}${suffix}.${format === 'jpeg' ? 'jpg' : format}`);
      setLastExport({ label: `${KIND_LABEL[kind]} ${FORMAT_LABEL[format]}`, width: r.width, height: r.height, bytes: r.blob.size, ms: r.ms, note: format !== prefs.format ? `Saved as PNG so the see-through parts stay see-through. ${r.note ?? ''}`.trim() : r.note });
    } catch (e) {
      setError(`Export failed: ${e instanceof Error ? e.message : 'unknown error'}`);
    } finally {
      setExporting(null);
    }
  };
  const copyImage = async () => {
    if (!finalRef.current || !loaded) return;
    setExporting('copy');
    try {
      // the clipboard takes PNG everywhere; the promise form keeps Safari's user-gesture rule happy
      const blob = makeBlob(designed ? 'design' : 'cutout', 'png').then((r) => r.blob);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      flash('Copied. Paste it anywhere');
    } catch {
      setError('This browser blocked copying images. Use Download instead.');
    } finally {
      setExporting(null);
    }
  };

  const clearCache = async () => {
    await aiRef.current?.clearCache();
    refreshCache();
    flash('Stored models deleted');
  };

  /* ---------- markers on the canvas ---------- */
  const markers = useMemo<Marker[]>(() => {
    if (!image) return [];
    if (engine.engine === 'subject')
      return engine.subjects.flatMap((s, i) => s.points.map((p) => ({ x: p.x * image.width, y: p.y * image.height, kind: p.positive ? ('positive' as const) : ('negative' as const), label: engine.subjects.length > 1 ? String(i + 1) : undefined })));
    if (engine.engine === 'colour' && tool === 'sample') return engine.samples.map((s) => ({ x: s.x * image.width, y: s.y * image.height, kind: 'sample' as const }));
    return [];
  }, [engine.engine, engine.subjects, engine.samples, image, tool]);
  const boxPx = image && engine.engine === 'box' && engine.box ? { x: engine.box.x * image.width, y: engine.box.y * image.height, w: engine.box.w * image.width, h: engine.box.h * image.height } : null;

  const hasResult = !!refined;
  const stale = isAi && !!base && base.key !== aiKey(engine);
  const kept = useMemo(() => (finalRef.current && hasResult ? coverage(finalRef.current) : null), [draw.version, hasResult]); // eslint-disable-line react-hooks/exhaustive-deps
  const h = historyRef.current;

  /* ---------- panels ---------- */
  const tabs = [
    {
      id: 'image',
      label: 'Image',
      icon: ImageIcon,
      content: <ImagePanel info={loaded?.info ?? null} thumb={thumb} workSize={image ? { width: image.width, height: image.height } : null} onPick={() => pickRef.current?.click()} onUrl={openUrl} onSample={openSample} onRemove={removeImage} loading={importing} />,
    },
    {
      id: 'remove',
      label: 'Remove',
      icon: Sparkles,
      content: (
        <RemovePanel
          engine={engine}
          set={(patch, tag) => {
            setEngine(patch, tag);
            if (patch.engine === 'box') chooseTool('box');
            else if (patch.engine === 'subject') chooseTool('point');
            else if (patch.engine === 'colour') chooseTool('sample');
            else if (patch.engine) setTool('pan');
          }}
          preset={preset}
          onPreset={(id) => {
            const p = PRESETS.find((x) => x.id === id);
            if (!p) return;
            pushSettings(applyPreset(p, snap.current.engine, detected?.color ?? null));
            setTool('pan');
          }}
          tool={tool}
          setTool={chooseTool}
          detected={detected}
          onRun={() => void runAi()}
          onCancel={() => aiRef.current?.cancel()}
          busy={busy}
          stale={stale}
          hasImage={!!image}
          cache={cache}
          webgpu={webgpu}
          backend={prefs.backend}
          setBackend={(b) => setPrefs((p) => ({ ...p, backend: b }))}
          lastRun={lastRun}
          error={aiError}
          onClearCache={() => void clearCache()}
          activeSubject={activeSubject}
          setActiveSubject={setActiveSubject}
        />
      ),
    },
    {
      id: 'refine',
      label: 'Refine',
      icon: SlidersHorizontal,
      content: (
        <RefinePanel
          r={refine}
          set={setRefine}
          disabled={!hasResult}
          hasEdits={edited}
          onReset={(keys) => setRefine(Object.fromEntries(keys.map((k) => [k, DEFAULT_REFINE[k]])) as Partial<Refine>)}
          onResetAll={() => {
            const p = preset ? presetById(preset) : null;
            setRefine(p ? { ...DEFAULT_REFINE, ...p.refine } : DEFAULT_REFINE);
            const layer = layerRef.current;
            if (layer && layerHasEdits(layer)) {
              const s = new Stroke(layer, 0);
              const clear = { width: layer.width, height: layer.height, data: new Uint8Array(layer.width * layer.height) };
              const before = { v: layer.value.slice(), w: layer.weight.slice() };
              layer.value.fill(0);
              layer.weight.fill(0);
              historyRef.current.push({ label: 'Clear hand edits', data: { kind: 'edit', patch: { rect: { x: 0, y: 0, w: layer.width, h: layer.height }, beforeV: before.v, beforeW: before.w, afterV: clear.data, afterW: clear.data.slice() } }, bytes: layer.value.length * 4 });
              void s;
              setEdited(false);
              rebuildFinal(refined);
            }
          }}
        />
      ),
    },
    {
      id: 'edit',
      label: 'Edit',
      icon: Paintbrush,
      content: (
        <EditPanel
          tool={tool}
          setTool={chooseTool}
          brush={prefs.brush}
          setBrush={(patch) => setPrefs((p) => ({ ...p, brush: { ...p.brush, ...patch } }))}
          selectOp={selectOp}
          setSelectOp={setSelectOp}
          wandTolerance={prefs.wandTolerance}
          setWandTolerance={(v) => setPrefs((p) => ({ ...p, wandTolerance: v }))}
          selectFeather={prefs.selectFeather}
          setSelectFeather={(v) => setPrefs((p) => ({ ...p, selectFeather: v }))}
          hasSelection={!!selection}
          onSelection={(a) => {
            if (a === 'invert' && selection) setSel(invertSelection(selection), 'Invert selection');
            else if (a === 'clear') setSel(null, 'Clear selection');
            else if (a === 'erase' || a === 'restore' || a === 'refine') void applySelectionEdit(a);
          }}
          hasEdits={edited}
          onClearEdits={() => {
            const layer = layerRef.current;
            if (!layer) return;
            const before = { v: layer.value.slice(), w: layer.weight.slice() };
            layer.value.fill(0);
            layer.weight.fill(0);
            const zero = new Uint8Array(layer.value.length);
            historyRef.current.push({ label: 'Clear hand edits', data: { kind: 'edit', patch: { rect: { x: 0, y: 0, w: layer.width, h: layer.height }, beforeV: before.v, beforeW: before.w, afterV: zero, afterW: zero.slice() } }, bytes: layer.value.length * 4 });
            setEdited(false);
            bump();
            rebuildFinal(refined);
          }}
          disabled={!hasResult}
        />
      ),
    },
    {
      id: 'design',
      label: 'Design',
      icon: Palette,
      content: (
        <DesignPanel
          d={design}
          set={setDesign}
          onReset={() => setDesign({ ...DEFAULT_DESIGN })}
          disabled={!hasResult}
          bgImage={bgImage?.url ?? null}
          onPickBgImage={() => bgPickRef.current?.click()}
          onClearBgImage={clearBgImage}
          palette={sentPalette ?? undefined}
          bgLoading={bgLoading}
        />
      ),
    },
    {
      id: 'view',
      label: 'View',
      icon: Eye,
      content: (
        <ViewPanel
          mode={prefs.view}
          setMode={(v) => setPrefs((p) => ({ ...p, view: v }))}
          backdrop={prefs.backdrop}
          setBackdrop={(v) => setPrefs((p) => ({ ...p, backdrop: v }))}
          custom={prefs.custom}
          setCustom={(v) => setPrefs((p) => ({ ...p, custom: v }))}
          tint={prefs.tint}
          setTint={(v) => setPrefs((p) => ({ ...p, tint: v }))}
        />
      ),
    },
    {
      id: 'export',
      label: 'Export',
      icon: Download,
      content: (
        <ExportPanel
          name={name}
          setName={(n) => setName(fileSafe(n) || n)}
          onExport={(k) => void doExport(k)}
          onCopy={() => void copyImage()}
          exporting={exporting}
          ready={hasResult}
          designed={designed}
          designTransparent={hasTransparency(design)}
          format={prefs.format}
          setFormat={(f) => setPrefs((p) => ({ ...p, format: f }))}
          quality={prefs.quality}
          setQuality={(q) => setPrefs((p) => ({ ...p, quality: q }))}
          info={loaded?.info ?? null}
          lastExport={lastExport}
        />
      ),
    },
  ];

  const workProgress = busy ? progress : null;
  const tint = useMemo(() => hexRgb(prefs.tint), [prefs.tint]);

  return (
    <div className="w-full">
      <SEOHelmet
        title="Free AI Background Remover: Transparent PNG in Your Browser"
        description="Remove image backgrounds free with AI that runs in your browser. Click or box-select subjects, refine edges, erase and restore by hand, then download a transparent PNG at full size. Nothing is uploaded."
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
      <input
        ref={bgPickRef}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void openBgImage(f);
          e.target.value = '';
        }}
      />
      <Editor hints="info"
        fill
        aspect={1}
        defaultTab={loaded ? 'remove' : 'image'}
        tabs={tabs}
        toolbar={
          loaded ? (
            <>
              <SelectField id="rb-view" value={prefs.view} onChange={(v) => setPrefs((p) => ({ ...p, view: v as ViewMode }))} options={VIEW_MODES.map((v) => ({ value: v.value, label: v.label }))} className="w-40 [&_select]:h-10 [&_select]:text-sm" />
              <button type="button" onClick={() => step('undo')} disabled={!h.past.length} className={cn(toolbarSecondary, 'px-2.5')} aria-label="Undo" title={h.past.length ? `Undo ${h.past[h.past.length - 1].label} (Ctrl+Z)` : 'Undo (Ctrl+Z)'}>
                <Undo2 className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => step('redo')} disabled={!h.future.length} className={cn(toolbarSecondary, 'px-2.5')} aria-label="Redo" title={h.future.length ? `Redo ${h.future[0].label} (Ctrl+Shift+Z)` : 'Redo (Ctrl+Shift+Z)'}>
                <Redo2 className="w-4 h-4" />
              </button>
              {isAi && !busy && (!base || stale) && (
                <button type="button" onClick={() => void runAi()} className={toolbarSecondary} disabled={(engine.engine === 'box' && !engine.box) || (engine.engine === 'subject' && !engine.subjects.length)}>
                  <ScanLine className="w-4 h-4" /> <span className="hidden sm:inline">{base ? 'Run again' : 'Remove background'}</span>
                </button>
              )}
              {notice && (
                <span className="text-sm font-medium text-ft-purple dark:text-ft-violet" role="status">
                  {notice}
                </span>
              )}
            </>
          ) : (
            <span className="px-1 text-sm text-gray-500 dark:text-gray-400">Start with a photo</span>
          )
        }
        actions={
          <button type="button" onClick={() => void doExport(designed ? 'design' : 'cutout')} disabled={!hasResult || !!exporting} className={toolbarPrimary} title={designed ? 'The finished design' : 'Transparent cut-out'}>
            <Download className="w-4 h-4" />
            Download
          </button>
        }
        canvas={
          loaded && image ? (
            <div
              className="absolute inset-0"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files[0];
                if (f) void openFile(f);
              }}
            >
              {showDesign && hasResult ? (
                <DesignStage
                  picture={picture}
                  transparent={hasTransparency(design)}
                  working={designing}
                  onMove={(dx, dy) => setDesign({ offsetX: designRef.current.offsetX + dx, offsetY: designRef.current.offsetY + dy }, `move${dragTag.current}`)}
                  onScale={(f) => setDesign({ scale: designRef.current.scale * f }, `scale${dragTag.current}`)}
                  onEnd={() => dragTag.current++}
                />
              ) : (
              <Workspace
                image={image}
                mask={finalRef.current}
                colours={colours}
                version={draw.version}
                dirty={draw.dirty}
                extract="foreground"
                mode={prefs.view}
                backdrop={prefs.backdrop}
                customBackdrop={prefs.custom}
                tint={tint}
                tool={tool}
                brushRadius={prefs.brush.size / 2 + prefs.brush.feather}
                selection={selection}
                box={boxPx}
                markers={markers}
                busy={busy}
                progress={workProgress}
                onCancel={() => aiRef.current?.cancel()}
                onPaint={onPaint}
                onShape={onShape}
                onClick={onClick}
                onZoomChange={setZoom}
              />
              )}
              {(error || (aiError && !busy) || (!hasResult && !busy)) && (
                <div className="absolute left-3 right-3 top-3 z-30 max-w-md pointer-events-none [&>*]:pointer-events-auto">
                  {error ? (
                    <Note tone="error">{error}</Note>
                  ) : aiError && !busy ? (
                    <Note tone="error">{aiError.message}</Note>
                  ) : engine.engine === 'colour' && !engine.samples.length ? (
                    <Note>Click the background colours to remove.</Note>
                  ) : engine.engine === 'subject' ? (
                    <Note>Click the subject to keep. Right-click or Alt-click to leave something out.</Note>
                  ) : engine.engine === 'box' && !engine.box ? (
                    <Note>Drag a box around the subject.</Note>
                  ) : isAi ? (
                    <Note>
                      Press <strong>Remove background</strong> to start. {aiError ? '' : 'The first run downloads the AI model once.'}
                    </Note>
                  ) : null}
                </div>
              )}
            </div>
          ) : (
            <div className="absolute inset-0 p-4 sm:p-6 lg:p-10 bg-ft-mist/70 dark:bg-white/[0.03]">
              <div className="relative h-full">
                <StageDropZone accept={ACCEPT} onFile={(f) => void openFile(f)} title="Drop a photo here" hint="or click, or paste with Ctrl+V" button={false} />
              </div>
              {(error || importing) && <div className="absolute left-6 right-6 top-6 z-10 max-w-md">{error ? <Note tone="error">{error}</Note> : <Note>Opening…</Note>}</div>}
            </div>
          )
        }
        footer={
          loaded && image ? (
            <span className="flex flex-wrap gap-x-3 gap-y-1">
              <span className="tabular-nums">
                {loaded.info.width}×{loaded.info.height} px
                {image.width !== loaded.info.width ? ` (editing ${image.width}×${image.height})` : ''}
              </span>
              <span className="tabular-nums">{Math.round(zoom * 100)}%</span>
              {kept !== null && <span className="tabular-nums">{Math.round(kept * 100)}% kept</span>}
              {lastRun && isAi && <span className="tabular-nums">AI {(lastRun.timings.infer / 1000).toFixed(1)} s on {lastRun.backend === 'webgpu' ? 'WebGPU' : 'CPU'}</span>}
              {refineMs !== null && hasResult && <span className="tabular-nums">refined in {Math.round(refineMs)} ms</span>}
              {lastExport && <span className="tabular-nums">last PNG {(lastExport.bytes / 1024 / 1024).toFixed(2)} MB</span>}
              <span className="ml-auto">{busy ? `${progress?.label ?? 'Working'}…` : 'Processed on this device'}</span>
            </span>
          ) : (
            'Your photo stays on your device. Nothing is uploaded.'
          )
        }
      />
    </div>
  );
}

/** Small copy for the Details thumbnail. */
const fitThumb = (r: Raster): Raster => {
  const k = Math.min(1, 160 / Math.max(r.width, r.height));
  if (k === 1) return r;
  const w = Math.max(1, Math.round(r.width * k));
  const h = Math.max(1, Math.round(r.height * k));
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sx = Math.min(r.width - 1, Math.floor(x / k));
      const sy = Math.min(r.height - 1, Math.floor(y / k));
      data.set(r.data.subarray((sy * r.width + sx) * 4, (sy * r.width + sx) * 4 + 4), (y * w + x) * 4);
    }
  return { width: w, height: h, data };
};

const clipRect = (r: Rect, img: { width: number; height: number }): Rect => {
  const x = Math.max(0, Math.floor(r.x));
  const y = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(img.width, Math.ceil(r.x + r.w));
  const y1 = Math.min(img.height, Math.ceil(r.y + r.h));
  return { x, y, w: Math.max(0, x1 - x), h: Math.max(0, y1 - y) };
};
