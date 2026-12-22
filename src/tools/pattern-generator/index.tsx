'use client';

/*
 * SVG pattern generator + pattern library.
 *
 *   engine/      types, geometry, rendering, sanitising, exports, storage (no UI)
 *   patterns/    the registry: one file per category, every pattern described by a spec
 *   gallery/     filtering and sorting of the library
 *   components/  gallery, panels, slider field, full-screen preview
 *
 * This file only holds state and wires the pieces together; adding a pattern never touches it.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHandoff } from '@/lib/handoff/useHandoff';
import { byLightness, fitColors } from '@/lib/handoff/core';
import { useToastStore } from '../../store/toastStore';
import { ChevronLeft, ChevronRight, ClipboardCopy, Dices, Download, FileDown, Grid3x3, Heart, Maximize2, Palette, SlidersHorizontal } from 'lucide-react';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { toast } from '@/store/toastStore';
import { cn } from '@/lib/utils';
import { clampExport, copyText, downloadPng, downloadText, safeFileName } from './engine/export';
import { PALETTES } from './engine/palettes';
import { configFor, fullSvg, normalizeConfig, repeatSize, tileSvg, toCss, toDataUri, toReact } from './engine/render';
import { parseIdList, useStoredState } from './engine/storage';
import type { PatternConfig } from './engine/types';
import { CATEGORIES, PATTERNS, categoryName, getPattern } from './patterns';
import { filterPatterns, isFilter, isSort, type GalleryFilter, type GallerySort } from './gallery/filter';
import { Gallery } from './components/Gallery';
import { FullscreenPreview, type PreviewMode } from './components/FullscreenPreview';
import { ColoursPanel, CustomizePanel, ExportPanel, NO_LOCKS, type ExportAction, type LockKey, type Locks } from './components/Panels';

const DEFAULT_ID = 'japanese-seigaiha';
const KEY = 'freetool:pattern-generator';

interface Saved {
  id: string;
  config: PatternConfig;
}
interface Prefs {
  keepSettings: boolean;
  useMine: boolean;
  filter: GalleryFilter;
  sort: GallerySort;
  exportW: number;
  exportH: number;
}

const firstDef = getPattern(DEFAULT_ID) ?? PATTERNS[0];
const INITIAL: Saved = { id: firstDef.id, config: configFor(firstDef) };
const DEFAULT_PREFS: Prefs = { keepSettings: false, useMine: false, filter: 'all', sort: 'featured', exportW: 1600, exportH: 1000 };

const parseSaved = (raw: unknown): Saved | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const def = getPattern(typeof r.id === 'string' ? r.id : null);
  return def ? { id: def.id, config: normalizeConfig(r.config, configFor(def)) } : null;
};

const parsePrefs = (raw: unknown): Prefs | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  return {
    keepSettings: r.keepSettings === true,
    useMine: r.useMine === true,
    filter: isFilter(r.filter) ? r.filter : 'all',
    sort: isSort(r.sort) ? r.sort : 'featured',
    exportW: clampExport(Number(r.exportW) || DEFAULT_PREFS.exportW),
    exportH: clampExport(Number(r.exportH) || DEFAULT_PREFS.exportH),
  };
};

const isKnown = (id: string) => !!getPattern(id);
const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

/** Random settings for "Randomise"; colours come from a random palette. */
const randomSettings = (current: PatternConfig, locks: Locks = NO_LOCKS): Partial<PatternConfig> => {
  let pal = pick(PALETTES);
  while (PALETTES.length > 1 && pal.colors[0] === current.background) pal = pick(PALETTES);
  const out: Partial<PatternConfig> = {};
  if (!locks.size) out.size = pick([60, 80, 100, 100, 120, 150, 200]);
  if (!locks.rotation) out.rotation = pick([0, 0, 0, 15, 30, 45, 60, 90, 135]);
  if (!locks.stroke) out.stroke = pick([1, 1.5, 2, 2, 2.5, 3, 4]);
  if (!locks.density) out.density = pick([60, 80, 100, 100, 120, 140]);
  if (!locks.spacing) {
    out.spacingX = pick([0, 0, 0, 4, 8, 16]);
    out.spacingY = pick([0, 0, 0, 4, 8, 16]);
  }
  if (!locks.offset) {
    out.offsetX = 0;
    out.offsetY = 0;
  }
  if (!locks.colors) {
    out.invert = false;
    out.background = pal.colors[0];
    out.colors = [...pal.colors.slice(1), current.colors[4]];
  }
  return out;
};

/** Carry locked settings over from the previous configuration. */
const keepLocked = (base: PatternConfig, prev: PatternConfig, locks: Locks): PatternConfig => ({
  ...base,
  ...(locks.size && { size: prev.size }),
  ...(locks.rotation && { rotation: prev.rotation }),
  ...(locks.stroke && { stroke: prev.stroke }),
  ...(locks.density && { density: prev.density }),
  ...(locks.spacing && { spacingX: prev.spacingX, spacingY: prev.spacingY }),
  ...(locks.offset && { offsetX: prev.offsetX, offsetY: prev.offsetY }),
  ...(locks.colors && { background: prev.background, colors: prev.colors, invert: prev.invert, opacity: prev.opacity, bgOpacity: prev.bgOpacity }),
});

const copyAndTell = async (text: string, what: string) => {
  try {
    await copyText(text);
    toast.success(`${what} copied`);
  } catch {
    toast.error(`Could not copy the ${what}`);
  }
};

export default function PatternGenerator() {
  const [saved, setSaved] = useStoredState<Saved>(`${KEY}:state`, INITIAL, parseSaved);
  const [favorites, setFavorites] = useStoredState<string[]>(`${KEY}:favorites`, [], parseIdList(isKnown, 1000));
  const [recents, setRecents] = useStoredState<string[]>(`${KEY}:recent`, [], parseIdList(isKnown, 24));
  const [prefs, setPrefs] = useStoredState<Prefs>(`${KEY}:prefs`, DEFAULT_PREFS, parsePrefs);
  const [query, setQuery] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('full');
  const [busy, setBusy] = useState(false);
  const [locks, setLocks] = useState<Locks>(NO_LOCKS);
  const toggleLock = useCallback((k: LockKey) => setLocks((l) => ({ ...l, [k]: !l[k] })), []);
  const editorRef = useRef<HTMLDivElement>(null);

  const def = getPattern(saved.id) ?? firstDef;
  const config = saved.config;
  const size = useMemo(() => ({ w: prefs.exportW, h: prefs.exportH }), [prefs.exportW, prefs.exportH]);
  const repeat = repeatSize(def, config);

  const update = useCallback((patch: Partial<PatternConfig>) => setSaved((prev) => ({ ...prev, config: { ...prev.config, ...patch } })), [setSaved]);
  // a palette sent from the Colour Palette tool: the lightest colour is the background
  useHandoff('pattern-generator', (h) => {
    if (!h.colors.length) return;
    const bg = byLightness(h.colors)[0];
    const rest = h.colors.filter((c) => c !== bg);
    update({ background: bg, colors: fitColors(rest.length ? rest : [bg], 5) });
    useToastStore.getState().addToast('Your palette from Colour Palette is applied.', 'success');
  });
  const setPref = useCallback(<K extends keyof Prefs>(k: K, v: Prefs[K]) => setPrefs((p) => ({ ...p, [k]: v })), [setPrefs]);

  const locksRef = useRef(locks);
  useEffect(() => {
    locksRef.current = locks;
  }, [locks]);
  const keepRef = useRef(prefs.keepSettings);
  useEffect(() => {
    keepRef.current = prefs.keepSettings;
  }, [prefs.keepSettings]);

  const select = useCallback(
    (id: string, patch?: (cfg: PatternConfig) => Partial<PatternConfig>) => {
      const next = getPattern(id);
      if (!next) return;
      setSaved((prev) => {
        let base = prev.id === id || keepRef.current ? prev.config : configFor(next);
        if (base !== prev.config) base = keepLocked(base, prev.config, locksRef.current);
        return { id, config: patch ? { ...base, ...patch(base) } : base };
      });
      setRecents((r) => [id, ...r.filter((x) => x !== id)].slice(0, 24));
    },
    [setSaved, setRecents],
  );

  const list = useMemo(
    () => filterPatterns(PATTERNS, { filter: prefs.filter, query, sort: prefs.sort, favorites, recents }),
    [prefs.filter, query, prefs.sort, favorites, recents],
  );
  const listRef = useRef(list);
  useEffect(() => {
    listRef.current = list;
  }, [list]);

  /** Previous / next within what the gallery shows (or the whole library if that is empty). */
  const idRef = useRef(saved.id);
  useEffect(() => {
    idRef.current = saved.id;
  }, [saved.id]);
  const step = useCallback(
    (dir: 1 | -1) => {
      const source = listRef.current.length ? listRef.current : PATTERNS;
      const i = source.findIndex((p) => p.id === idRef.current);
      const next = source[i < 0 ? 0 : (i + dir + source.length) % source.length];
      if (next.id !== idRef.current) {
        idRef.current = next.id; // fast repeated key presses keep advancing
        select(next.id);
      }
    },
    [select],
  );

  /** Inspire me: random pattern with random settings; locked settings stay. */
  const inspire = () => {
    const source = list.length > 1 ? list : PATTERNS;
    let next = pick(source);
    while (source.length > 1 && next.id === def.id) next = pick(source);
    select(next.id, (cfg) => randomSettings(cfg, locks));
  };

  const toggleFavorite = useCallback(
    (id: string) => setFavorites((f) => (f.includes(id) ? f.filter((x) => x !== id) : [id, ...f])),
    [setFavorites],
  );

  const openFullscreen = useCallback(
    (id: string) => {
      select(id);
      setFullscreen(true);
    },
    [select],
  );

  const pickFromGallery = useCallback((id: string) => select(id), [select]);

  // ← / → step through the gallery (not while typing or while the preview handles keys)
  useEffect(() => {
    if (fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen, step]);

  const runExport = async (action: ExportAction) => {
    const name = safeFileName(def.name);
    switch (action) {
      case 'png':
        setBusy(true);
        try {
          await downloadPng(fullSvg(def, config, size, 'p'), size.w, size.h, `${name}-${size.w}x${size.h}.png`);
          toast.success('PNG downloaded');
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'Could not make the PNG');
        } finally {
          setBusy(false);
        }
        return;
      case 'svg':
        downloadText(fullSvg(def, config, size, 'p'), `${name}-${size.w}x${size.h}.svg`, 'image/svg+xml');
        return toast.success('SVG downloaded');
      case 'tile':
        downloadText(tileSvg(def, config), `${name}-tile-${repeat.w}x${repeat.h}.svg`, 'image/svg+xml');
        return toast.success('Seamless tile downloaded');
      case 'copy-svg':
        return copyAndTell(fullSvg(def, config, size, 'p'), 'SVG markup');
      case 'copy-css':
        return copyAndTell(toCss(def, config), 'CSS');
      case 'copy-uri':
        return copyAndTell(toDataUri(fullSvg(def, config, null, 'p')), 'data URI');
      case 'copy-react':
        return copyAndTell(toReact(def, config), 'React component');
    }
  };

  const canvasSvg = useMemo(() => fullSvg(def, config, size, 'main'), [def, config, size]);
  const mine = useMemo(() => ({ background: config.background, colors: config.colors, invert: config.invert }), [config.background, config.colors, config.invert]);
  const index = list.findIndex((p) => p.id === def.id);
  const favorite = favorites.includes(def.id);

  return (
    <div className="w-full">
      <SEOHelmet
        title={`SVG Pattern Generator — ${PATTERNS.length} Seamless Background Patterns`}
        description={`${PATTERNS.length} free seamless SVG patterns in ${CATEGORIES.length} collections: triangles, hexagons, waves, plaid, Japanese, pixel art, Memphis and more. Change colours, size, rotation, stroke and spacing, then download SVG or PNG or copy CSS, a data URI or React code.`}
      />
      <div ref={editorRef}>
        <Editor
          tabs={[
            {
              id: 'styles',
              label: 'Styles',
              icon: Grid3x3,
              content: (
                <Gallery
                  list={list}
                  selectedId={def.id}
                  filter={prefs.filter}
                  onFilter={(f) => setPref('filter', f)}
                  sort={prefs.sort}
                  onSort={(s) => setPref('sort', s)}
                  query={query}
                  onQuery={setQuery}
                  favorites={favorites}
                  recents={recents}
                  onSelect={pickFromGallery}
                  onFavorite={toggleFavorite}
                  onFullscreen={openFullscreen}
                  useMine={prefs.useMine}
                  onUseMine={() => setPref('useMine', !prefs.useMine)}
                  mine={mine}
                />
              ),
            },
            {
              id: 'customize',
              label: 'Adjust',
              icon: SlidersHorizontal,
              content: (
                <CustomizePanel
                  def={def}
                  config={config}
                  update={update}
                  onRandomize={() => update(randomSettings(config, locks))}
                  onReset={() => setSaved((prev) => ({ ...prev, config: configFor(def) }))}
                  keepSettings={prefs.keepSettings}
                  onKeepSettings={() => setPref('keepSettings', !prefs.keepSettings)}
                  locks={locks}
                  onLock={toggleLock}
                />
              ),
            },
            {
              id: 'colours',
              label: 'Colours',
              icon: Palette,
              content: (
                <ColoursPanel
                  def={def}
                  config={config}
                  update={update}
                  onShuffle={() => {
                    const r = randomSettings(config);
                    update({ background: r.background, colors: r.colors });
                  }}
                  locked={locks.colors}
                  onLock={() => toggleLock('colors')}
                  onResetColours={() => {
                    const d = configFor(def);
                    update({ background: d.background, colors: d.colors, invert: false, opacity: 100, bgOpacity: 100 });
                  }}
                />
              ),
            },
            {
              id: 'export',
              label: 'Export',
              icon: FileDown,
              content: (
                <ExportPanel
                  config={config}
                  update={update}
                  size={size}
                  onSize={(s) => setPrefs((p) => ({ ...p, exportW: s.w, exportH: s.h }))}
                  onExport={runExport}
                  busy={busy}
                  tileSize={repeat}
                />
              ),
            },
          ]}
          aspect={size.w / size.h}
          toolbar={
            <>
              <div className="inline-flex items-center gap-1">
                <button type="button" onClick={() => step(-1)} className={cn(toolbarSecondary, 'px-2.5')} aria-label="Previous pattern" title="Previous pattern (←)">
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button type="button" onClick={inspire} className={toolbarSecondary} title="Random pattern and settings (locked settings stay)">
                  <Dices className="w-4 h-4" />
                  <span className="hidden sm:inline">Inspire me</span>
                </button>
                <button type="button" onClick={() => step(1)} className={cn(toolbarSecondary, 'px-2.5')} aria-label="Next pattern" title="Next pattern (→)">
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <span className="hidden md:inline min-w-0 truncate text-sm">
                <span className="font-semibold text-ft-ink dark:text-white">{def.name}</span>
                <span className="text-gray-500 dark:text-gray-400">
                  {' '}
                  · {categoryName(def.category)}
                  {index >= 0 && ` · ${index + 1}/${list.length}`}
                </span>
              </span>
            </>
          }
          actions={
            <>
              <button
                type="button"
                onClick={() => toggleFavorite(def.id)}
                aria-pressed={favorite}
                aria-label={favorite ? 'Remove from favourites' : 'Add to favourites'}
                title={favorite ? 'Remove from favourites' : 'Add to favourites'}
                className={cn(toolbarSecondary, 'px-2.5', favorite && 'border-ft-orange text-ft-orange dark:border-ft-orange dark:text-ft-orange')}
              >
                <Heart className={cn('w-4 h-4', favorite && 'fill-current')} />
              </button>
              <button type="button" onClick={() => setFullscreen(true)} className={cn(toolbarSecondary, 'px-2.5')} aria-label="Full-screen preview" title="Full-screen, desktop and mobile preview">
                <Maximize2 className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => runExport('copy-css')} className={cn(toolbarSecondary, 'hidden sm:inline-flex')}>
                <ClipboardCopy className="w-4 h-4" />
                CSS
              </button>
              <button type="button" onClick={() => runExport('png')} disabled={busy} className={toolbarPrimary}>
                <Download className="w-4 h-4" />
                PNG
              </button>
            </>
          }
          canvas={
            <div
              role="img"
              aria-label={`${def.name} pattern preview`}
              className="absolute inset-0 [&>svg]:block [&>svg]:w-full [&>svg]:h-full"
              style={config.transparent ? { backgroundImage: 'repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%)', backgroundSize: '16px 16px' } : undefined}
              // markup comes from fullSvg: generated geometry, validated colours, and an allow-list sanitiser
              dangerouslySetInnerHTML={{ __html: canvasSvg }}
            />
          }
          footer={`${size.w}×${size.h} px · repeats every ${repeat.w}×${repeat.h} px · ${def.slots} ${def.slots === 1 ? 'colour' : 'colours'} · made in your browser, nothing is uploaded`}
        />
      </div>

      {fullscreen && (
        <FullscreenPreview def={def} config={config} mode={previewMode} onMode={setPreviewMode} onClose={() => setFullscreen(false)} onStep={step} />
      )}
    </div>
  );
}
