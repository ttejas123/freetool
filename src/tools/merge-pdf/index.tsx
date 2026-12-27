'use client';

/*
 * Merge PDF: combine PDFs and images, arrange pages visually, add headers, footers, numbers,
 * watermarks, a cover, a contents page, bookmarks and sections, then optimise, add info and an
 * optional password, preview and download. Everything runs in the browser:
 *   PDF.js (Apache-2.0) opens files and draws thumbnails and the preview;
 *   pdf-lib (MIT) builds the result in a Web Worker; fontkit (MIT) only loads for custom fonts.
 * Nothing is uploaded.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { ArrowLeft, Copy, Download, FilePlus2, Files, FileStack, Layers3, ListTree, Loader2, PanelTop, Redo2, RotateCcw, RotateCw, Settings2, Stamp, Trash2, Undo2, X } from 'lucide-react';
import { useFilePaste } from '@/hooks/useFilePaste';
import { handoffFiles } from '@/lib/handoff/client';
import { useHandoff } from '@/lib/handoff/useHandoff';
import { useToastStore } from '../../store/toastStore';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, ToolbarSegment, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Note } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import { DEFAULT_OPTIONS } from './engine/defaults';
import { naturalCompare, parseRange, planPages, rotationMap, sectionStarts, uid, type Mode, type SourcePlan } from './engine/order';
import { A4, LETTER, type BuildOptions, type BuildSource, type BuildStats, type PageItem, type Section } from './engine/types';
import { Cancelled, previewHas, runBuild, runPreview, stopPreview } from './worker/client';
import { NeedPassword, forgetThumbs, looksEncrypted, openPdf, pageSize, rasterise } from './ui/pdf';
import { PageGrid, type SourceView } from './ui/PageGrid';
import { Preview } from './ui/Preview';
import { LivePreview, type LiveShot } from './ui/LivePreview';
import { ContentsPanel, FilesPanel, OutputPanel, PagesPanel, StampPanel, WatermarkPanel, bytes, type Src } from './ui/panels';

type Snapshot = { srcs: Src[]; pages: PageItem[]; sections: Section[]; options: BuildOptions; mode: Mode };
type Asset = { name: string; url: string; mime: string; width: number; height: number };
type Raster = NonNullable<BuildSource['raster']>[number];
/** Tabs whose changes show on the pages: they open the live preview. */
const PREVIEW_TABS = ['stamps', 'watermark', 'contents', 'output'];
interface Result {
  bytes: Uint8Array;
  stats: BuildStats;
  doc: PDFDocumentProxy | null;
  compressed: boolean;
  url: string;
  /** Whole run, from the click to the finished file. */
  ms: number;
}

/** Pages of an encrypted file are drawn at this resolution. */
const RASTER_DPI = 150;
const toast = (m: string, t: 'success' | 'error' | 'info' = 'info') => useToastStore.getState().addToast(m, t);
const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/** EXIF orientation of a JPEG (1 = upright). */
const jpegOrientation = (b: Uint8Array) => {
  if (b[0] !== 0xff || b[1] !== 0xd8) return 1;
  let i = 2;
  while (i + 4 < b.length) {
    if (b[i] !== 0xff) return 1;
    const marker = b[i + 1];
    const len = (b[i + 2] << 8) | b[i + 3];
    if (marker === 0xe1 && String.fromCharCode(...b.subarray(i + 4, i + 8)) === 'Exif') {
      const t = i + 10;
      const le = b[t] === 0x49;
      const u16 = (o: number) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
      const u32 = (o: number) => (le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0);
      const ifd = t + u32(t + 4);
      const n = u16(ifd);
      for (let k = 0; k < n; k++) {
        const e = ifd + 2 + k * 12;
        if (u16(e) === 0x0112) return u16(e + 8);
      }
      return 1;
    }
    if (marker === 0xda) return 1;
    i += 2 + len;
  }
  return 1;
};

/** Picture → PNG or JPEG bytes pdf-lib can embed, upright, with its size. */
const prepImage = async (f: File) => {
  const raw = new Uint8Array(await f.arrayBuffer());
  const bmp = await createImageBitmap(f);
  const width = bmp.width;
  const height = bmp.height;
  try {
    if (f.type === 'image/png') return { bytes: raw, mime: 'image/png', width, height };
    if (f.type === 'image/jpeg' && jpegOrientation(raw) === 1) return { bytes: raw, mime: 'image/jpeg', width, height };
    // other formats (WebP, GIF, AVIF…) and turned JPEGs are drawn upright and saved again
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    c.getContext('2d')!.drawImage(bmp, 0, 0);
    const jpeg = f.type === 'image/jpeg';
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, jpeg ? 'image/jpeg' : 'image/png', 0.92));
    if (!blob) throw new Error('This picture could not be read.');
    return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: jpeg ? 'image/jpeg' : 'image/png', width, height };
  } finally {
    bmp.close();
  }
};

/** pdf-lib's own check, for files whose bytes mention /Encrypt. */
const reallyEncrypted = async (b: Uint8Array) => {
  const { PDFDocument } = await import('pdf-lib');
  try {
    await PDFDocument.load(b, { updateMetadata: false });
    return false;
  } catch (e) {
    return /encrypt/i.test((e as Error).message);
  }
};

export default function MergePdf() {
  const [srcs, setSrcs] = useState<Src[]>([]);
  const [pages, setPages] = useState<PageItem[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [options, setOptions] = useState<BuildOptions>(DEFAULT_OPTIONS);
  const [mode, setModeState] = useState<Mode>('sequential');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [docs, setDocs] = useState<Map<string, PDFDocumentProxy>>(new Map());
  const [assets, setAssets] = useState<Record<string, Asset>>({});
  const [font, setFont] = useState<string | null>(null);
  const [tab, setTab] = useState<string | null>('files');
  const [thumbSize, setThumbSize] = useState(150);
  const [blankSize, setBlankSize] = useState<'same' | 'a4' | 'letter'>('same');
  const [busy, setBusy] = useState<{ stage: string; done: number; total: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(0);
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const [canCompress, setCanCompress] = useState(true);
  const [over, setOver] = useState(false);
  const [view, setView] = useState<'pages' | 'preview'>('pages');
  const [liveAt, setLiveAt] = useState<{ content: number } | { final: number }>({ content: 0 });
  const [shot, setShot] = useState<LiveShot | null>(null);
  const [liveBusy, setLiveBusy] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  const files = useRef(new Map<string, File>());
  const imageBytes = useRef(new Map<string, Uint8Array>());
  const fontBytes = useRef<Uint8Array | null>(null);
  const manual = useRef(false);
  const anchor = useRef<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const committed = useRef<Snapshot | null>(null);
  const skipCommit = useRef(false);
  /** Pages of encrypted files drawn as JPEG, by `${source}:${page}`: shared by preview and build. */
  const rasters = useRef(new Map<string, Raster>());
  const liveSeq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setCanCompress(typeof OffscreenCanvas !== 'undefined' && 'convertToBlob' in OffscreenCanvas.prototype), 0);
    return () => clearTimeout(t);
  }, []);

  /* ---------- files in ---------- */

  const toPlan = (s: Src): SourcePlan | null => {
    if (s.needsPassword || s.error || (s.kind === 'pdf' && !s.pages)) return null;
    if (s.pick === 'range') {
      try {
        parseRange(s.range, s.pages);
      } catch {
        return null;
      }
    }
    return { id: s.id, name: s.name, kind: s.kind, pages: s.pages, pick: s.pick, range: s.range, reverse: s.reverse };
  };

  /** Rebuilds the page list from the files (keeps page turns). */
  const rebuild = (list: Src[], m: Mode) => {
    const plan = planPages(list.map(toPlan).filter((p): p is SourcePlan => !!p), m, rotationMap(pages));
    setPages(plan.pages);
    setSections(plan.sections);
    setSelected(new Set());
    if (manual.current) toast('The page order was rebuilt from your files. Undo brings back your page changes.');
    manual.current = false;
  };

  const addFiles = async (list: File[]) => {
    const usable = list.filter((f) => isPdf(f) || f.type.startsWith('image/'));
    if (!usable.length) {
      if (list.length) toast('Only PDF files and images can be merged.', 'error');
      return;
    }
    setAdding((n) => n + usable.length);
    setResult(null);
    const added: Src[] = [];
    const opened = new Map<string, PDFDocumentProxy>();
    for (const f of usable) {
      const id = `s${uid()}`;
      files.current.set(id, f);
      const base: Src = { id, name: f.name, kind: isPdf(f) ? 'pdf' : 'image', size: f.size, pages: 0, pick: 'all', range: '', reverse: false, locked: false, needsPassword: false };
      try {
        if (base.kind === 'pdf') {
          const b = new Uint8Array(await f.arrayBuffer());
          try {
            const doc = await openPdf(b);
            opened.set(id, doc);
            const locked = looksEncrypted(b) && (await reallyEncrypted(b));
            added.push({ ...base, pages: doc.numPages, locked });
          } catch (e) {
            if (e instanceof NeedPassword) added.push({ ...base, locked: true, needsPassword: true });
            else added.push({ ...base, error: (e as Error).message });
          }
        } else {
          const im = await prepImage(f);
          imageBytes.current.set(id, im.bytes);
          added.push({ ...base, pages: 1, width: im.width, height: im.height, url: URL.createObjectURL(f), mime: im.mime });
        }
      } catch (e) {
        added.push({ ...base, error: (e as Error).message || 'This file could not be read.' });
      } finally {
        setAdding((n) => n - 1);
      }
    }
    if (opened.size) setDocs((d) => new Map([...d, ...opened]));
    const next = [...srcs, ...added];
    setSrcs(next);
    if (mode === 'interleave') return rebuild(next, mode);
    // one after another: the new files' pages go at the end, so page changes already made are kept
    const plan = planPages(added.map(toPlan).filter((p): p is SourcePlan => !!p), 'sequential');
    setPages((p) => [...p, ...plan.pages]);
    setSections((s) => [...s, ...plan.sections]);
  };
  useFilePaste((list) => void addFiles(Array.from(list)));
  // PDFs sent from another tool (for example Word to PDF), kept in this browser only
  useHandoff('merge-pdf', (h) => {
    const list = handoffFiles(h);
    if (list.length) void addFiles(list);
  });

  const unlock = async (id: string, password: string) => {
    const f = files.current.get(id);
    if (!f) return;
    try {
      const doc = await openPdf(new Uint8Array(await f.arrayBuffer()), password);
      setDocs((d) => new Map(d).set(id, doc));
      const s = { ...srcs.find((x) => x.id === id)!, needsPassword: false, wrongPassword: false, pages: doc.numPages };
      const next = srcs.map((x) => (x.id === id ? s : x));
      setSrcs(next);
      if (mode === 'interleave') rebuild(next, mode);
      else {
        const plan = planPages([toPlan(s)!], 'sequential');
        setPages((p) => [...p, ...plan.pages]);
        setSections((x) => [...x, ...plan.sections]);
      }
    } catch (e) {
      if (e instanceof NeedPassword) setSrcs((list) => list.map((x) => (x.id === id ? { ...x, wrongPassword: true } : x)));
      else toast((e as Error).message, 'error');
    }
  };

  const removeSource = (id: string) => {
    setSrcs((list) => list.filter((s) => s.id !== id));
    setPages((p) => p.filter((x) => x.kind === 'blank' || x.src !== id));
    setResult(null);
  };
  const patchSource = (id: string, patch: Partial<Src>) => {
    const next = srcs.map((s) => (s.id === id ? { ...s, ...patch } : s));
    const s = next.find((x) => x.id === id)!;
    if (s.pick === 'range') {
      try {
        parseRange(s.range, s.pages);
        s.error = undefined;
      } catch (e) {
        s.error = (e as Error).message;
      }
    } else if (s.error && /range|page/.test(s.error)) s.error = undefined;
    setSrcs(next);
    rebuild(next, mode);
  };
  const moveSource = (from: number, to: number) => {
    const next = [...srcs];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    setSrcs(next);
    rebuild(next, mode);
  };
  const sortSources = (dir: 1 | -1) => {
    const next = [...srcs].sort((a, b) => dir * naturalCompare(a.name, b.name));
    setSrcs(next);
    rebuild(next, mode);
  };
  const setMode = (m: Mode) => {
    setModeState(m);
    rebuild(srcs, m);
  };

  /* ---------- pages ---------- */

  const selection = pages.filter((p) => selected.has(p.uid));
  const select = (id: string, how: 'only' | 'toggle' | 'range') => {
    if (how === 'range' && anchor.current) {
      const a = pages.findIndex((p) => p.uid === anchor.current);
      const b = pages.findIndex((p) => p.uid === id);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        setSelected(new Set(pages.slice(lo, hi + 1).map((p) => p.uid)));
        return;
      }
    }
    anchor.current = id;
    if (how === 'toggle')
      setSelected((s) => {
        const n = new Set(s);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      });
    else setSelected(new Set([id]));
  };
  const selectMany = (how: 'all' | 'none' | 'odd' | 'even' | 'invert') =>
    setSelected(new Set(pages.filter((p, i) => (how === 'all' ? true : how === 'none' ? false : how === 'odd' ? i % 2 === 0 : how === 'even' ? i % 2 === 1 : !selected.has(p.uid))).map((p) => p.uid)));
  const touched = () => {
    manual.current = true;
    setResult(null);
  };
  const rotate = (d: number) => {
    touched();
    setPages((p) => p.map((x) => (selected.has(x.uid) ? { ...x, rotate: (((x.rotate + d) % 360) + 360) % 360 } : x)));
  };
  const duplicate = () => {
    touched();
    const copies: string[] = [];
    setPages((p) =>
      p.flatMap((x) => {
        if (!selected.has(x.uid)) return [x];
        const c = { ...x, uid: uid() };
        copies.push(c.uid);
        return [x, c];
      }),
    );
    setTimeout(() => setSelected(new Set(copies)), 0);
  };
  const remove = () => {
    if (!selected.size) return;
    touched();
    // a section that started on a removed page moves to the next page that stays
    setSections((secs) =>
      secs.flatMap((s) => {
        if (!selected.has(s.at)) return [s];
        const i = pages.findIndex((p) => p.uid === s.at);
        const next = pages.slice(i + 1).find((p) => !selected.has(p.uid));
        return next && !secs.some((o) => o.at === next.uid) ? [{ ...s, at: next.uid }] : [];
      }),
    );
    setPages((p) => p.filter((x) => !selected.has(x.uid)));
    setSelected(new Set());
  };
  const move = (ids: string[], to: number) => {
    touched();
    setPages((p) => {
      const moving = p.filter((x) => ids.includes(x.uid));
      const rest = p.filter((x) => !ids.includes(x.uid));
      rest.splice(Math.max(0, Math.min(to, rest.length)), 0, ...moving);
      return rest;
    });
  };
  const nudge = (dir: -1 | 1) => {
    const idx = pages.map((p, i) => (selected.has(p.uid) ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return;
    const first = idx[0];
    const rest = pages.filter((p) => !selected.has(p.uid));
    move([...selected], Math.max(0, Math.min(rest.length, first + dir)));
  };
  const addBlank = async () => {
    touched();
    const last = selection[selection.length - 1] ?? pages[pages.length - 1];
    let size: [number, number] = A4;
    if (blankSize === 'letter') size = LETTER;
    else if (blankSize === 'same' && last) {
      if (last.kind === 'blank') size = [last.width, last.height];
      else if (last.kind === 'image') {
        const s = srcs.find((x) => x.id === last.src);
        size = options.imagePages.size === 'image' && s?.width ? [s.width * 0.75, s.height! * 0.75] : options.imagePages.size === 'letter' ? LETTER : A4;
      } else {
        const d = docs.get(last.src);
        if (d) {
          const s = await pageSize(d, last.index);
          size = [s.width, s.height];
        }
      }
    }
    const blank: PageItem = { uid: uid(), kind: 'blank', width: size[0], height: size[1], rotate: 0 };
    setPages((p) => {
      const at = last ? p.findIndex((x) => x.uid === last.uid) + 1 : p.length;
      return [...p.slice(0, at), blank, ...p.slice(at)];
    });
    setSelected(new Set([blank.uid]));
  };
  const firstSelected = selection[0];
  const sectionHere = !!firstSelected && sections.some((s) => s.at === firstSelected.uid);
  const toggleSection = () => {
    if (!firstSelected) return;
    setResult(null);
    if (sectionHere) setSections((s) => s.filter((x) => x.at !== firstSelected.uid));
    else setSections((s) => [...s, { at: firstSelected.uid, title: `Section ${s.length + 1}` }]);
  };

  /* ---------- assets ---------- */

  const addAsset = async (f: File, apply: (id: string) => void) => {
    if (!f.type.startsWith('image/')) return toast('Choose an image file.', 'error');
    try {
      const im = await prepImage(f);
      const id = `a${uid()}`;
      imageBytes.current.set(id, im.bytes);
      setAssets((a) => ({ ...a, [id]: { name: f.name, url: URL.createObjectURL(f), mime: im.mime, width: im.width, height: im.height } }));
      apply(id);
    } catch (e) {
      toast((e as Error).message || 'This picture could not be read.', 'error');
    }
  };
  const chooseFont = async (f: File) => {
    const b = new Uint8Array(await f.arrayBuffer());
    const sig = String.fromCharCode(...b.subarray(0, 4));
    if (!(sig === 'OTTO' || sig === 'true' || (b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0))) return toast('That is not a TrueType or OpenType font (.ttf or .otf).', 'error');
    fontBytes.current = b;
    setFont(f.name);
    setResult(null);
  };

  /* ---------- history ---------- */

  useEffect(() => {
    // page and file changes are each their own undo step; typing in settings is grouped
    const prev0 = committed.current;
    const typing = !!prev0 && prev0.options !== options && prev0.pages === pages && prev0.srcs === srcs && prev0.sections === sections;
    const t = setTimeout(() => {
      const snap: Snapshot = { srcs, pages, sections, options, mode };
      const prev = committed.current;
      committed.current = snap;
      if (skipCommit.current) {
        skipCommit.current = false;
        return;
      }
      if (prev && (prev.srcs !== srcs || prev.pages !== pages || prev.sections !== sections || prev.options !== options || prev.mode !== mode)) {
        setPast((p) => [...p.slice(-60), prev]);
        setFuture([]);
      }
    }, typing ? 400 : 0);
    return () => clearTimeout(t);
  }, [srcs, pages, sections, options, mode]);
  const restore = (s: Snapshot) => {
    skipCommit.current = true;
    setSrcs(s.srcs);
    setPages(s.pages);
    setSections(s.sections);
    setOptions(s.options);
    setModeState(s.mode);
    setResult(null);
  };
  const undo = useCallback(() => {
    const prev = past[past.length - 1];
    if (!prev || !committed.current) return;
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [committed.current!, ...f]);
    restore(prev);
  }, [past]);
  const redo = useCallback(() => {
    const next = future[0];
    if (!next || !committed.current) return;
    setFuture((f) => f.slice(1));
    setPast((p) => [...p, committed.current!]);
    restore(next);
  }, [future]);

  /* keys: Ctrl/⌘+Z undo, +Shift or Y redo; Delete removes pages; R turns right, Shift+R left; Ctrl/⌘+A selects all; Ctrl/⌘+D duplicates */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && k === 'y') {
        e.preventDefault();
        redo();
      } else if (result) return;
      else if (mod && k === 'a' && pages.length) {
        e.preventDefault();
        selectMany('all');
      } else if (mod && k === 'd' && selected.size) {
        e.preventDefault();
        duplicate();
      } else if (!mod && (e.key === 'Delete' || e.key === 'Backspace') && selected.size) {
        e.preventDefault();
        remove();
      } else if (!mod && !e.altKey && k === 'r' && selected.size) rotate(e.shiftKey ? -90 : 90);
      else if (e.key === 'Escape') setSelected(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* ---------- build ---------- */

  /** The files a build needs. Final builds draw any missing pages of encrypted files; previews only use those already drawn. */
  const gather = async (final: boolean, signal?: AbortSignal) => {
    const used = new Set<string>();
    for (const p of pages) if (p.kind !== 'blank') used.add(p.src);
    if (options.watermark.kind === 'image' && options.watermark.image) used.add(options.watermark.image);
    if (options.contents.cover.on && options.contents.cover.image) used.add(options.contents.cover.image);
    const sources: BuildSource[] = [];
    for (const id of used) {
      const s = srcs.find((x) => x.id === id);
      const asset = assets[id];
      const reuse = !final && previewHas(id);
      if (asset) {
        sources.push({ id, name: asset.name, kind: 'image', bytes: reuse ? new Uint8Array(0) : imageBytes.current.get(id)!.slice(), mime: asset.mime, width: asset.width, height: asset.height });
        continue;
      }
      if (!s) throw new Error('A file is missing. Add it again.');
      if (s.kind === 'image') {
        sources.push({ id, name: s.name, kind: 'image', bytes: reuse ? new Uint8Array(0) : imageBytes.current.get(id)!.slice(), mime: s.mime, width: s.width, height: s.height });
        continue;
      }
      if (s.locked) {
        const doc = docs.get(id);
        if (!doc) throw new Error(`Open “${s.name}” with its password first.`);
        const idx = [...new Set(pages.filter((p): p is Extract<PageItem, { kind: 'page' }> => p.kind === 'page' && p.src === id).map((p) => p.index))];
        if (final) {
          const todo = idx.filter((i) => !rasters.current.has(`${id}:${i}`));
          const made = await rasterise(doc, todo, RASTER_DPI, (n) => {
            if (signal?.aborted) throw new Cancelled();
            setBusy({ stage: `Preparing “${s.name}” (encrypted)`, done: n, total: todo.length });
          });
          for (const r of made) rasters.current.set(`${id}:${r.index}`, r);
        }
        const raster = idx.flatMap((i) => rasters.current.get(`${id}:${i}`) ?? []);
        sources.push({ id, name: s.name, kind: 'pdf', bytes: new Uint8Array(0), raster });
        continue;
      }
      sources.push({ id, name: s.name, kind: 'pdf', bytes: reuse ? new Uint8Array(0) : new Uint8Array(await files.current.get(id)!.arrayBuffer()) });
    }
    return sources;
  };

  const create = async () => {
    if (!pages.length || busy) return;
    setError(null);
    const ctrl = new AbortController();
    abort.current = ctrl;
    const t0 = performance.now();
    setBusy({ stage: 'Getting files ready', done: 0, total: 1 });
    try {
      if (options.watermark.kind === 'image' && !options.watermark.image) throw new Error('Choose a watermark image, or set Watermark to None.');
      if ((options.stamps.typo.font === 'custom' || (options.watermark.kind === 'text' && options.watermark.typo.font === 'custom')) && !fontBytes.current) throw new Error('Choose a font file for “Your font”.');
      const sources = await gather(true, ctrl.signal);
      const job = { pages, sections, sources, font: fontBytes.current?.slice() ?? null, options };
      const built = await runBuild(job, (stage, done, total) => setBusy({ stage, done, total }), ctrl.signal);
      const pw = options.output.password;
      const doc = await openPdf(built.bytes, built.stats.encrypted && pw.open ? pw.open : undefined).catch(() => null);
      const url = URL.createObjectURL(new Blob([new Uint8Array(built.bytes)], { type: 'application/pdf' }));
      setResult({ ...built, doc, url, ms: Math.round(performance.now() - t0) });
      setTab(null);
    } catch (e) {
      if (!(e instanceof Cancelled)) setError((e as Error).message || 'The PDF could not be made.');
    } finally {
      setBusy(null);
      abort.current = null;
    }
  };

  /* ---------- live preview ---------- */

  /** What a final page is, in words. */
  const describe = (final: number, layout: { front: number; finalOf: number[] }) => {
    if (final < layout.front) return options.contents.cover.on && final === 0 ? 'Cover' : 'Contents';
    const i = layout.finalOf.indexOf(final);
    if (i < 0) return 'Section title page';
    const p = pages[i];
    if (p.kind === 'blank') return 'Blank page';
    const name = srcs.find((x) => x.id === p.src)?.name ?? '';
    return p.kind === 'page' ? `${name} · p${p.index + 1}` : name;
  };

  useEffect(() => {
    if (view !== 'preview' || result || !pages.length) return;
    const seq = ++liveSeq.current;
    const t = setTimeout(() => {
      setLiveBusy(true);
      void (async () => {
        const job = async () => ({ pages, sections, sources: await gather(false), font: fontBytes.current, options, preview: 'final' in liveAt ? { from: liveAt.final, to: liveAt.final + 1 } : liveAt });
        let built = await runPreview(await job());
        // pages of encrypted files are drawn the first time they are shown, then kept
        const missing = built.stats.missing ?? [];
        if (missing.length) {
          for (const id of new Set(missing.map((m) => m.src))) {
            const doc = docs.get(id);
            if (!doc) continue;
            const made = await rasterise(doc, missing.filter((m) => m.src === id).map((m) => m.index), RASTER_DPI);
            for (const r of made) rasters.current.set(`${id}:${r.index}`, r);
          }
          if (seq !== liveSeq.current) return;
          built = await runPreview(await job());
        }
        if (seq !== liveSeq.current) return;
        const { window, layout } = built.stats;
        setShot({ bytes: built.bytes, page: window!.from, count: built.stats.pages, what: describe(window!.from, layout!) });
        setLiveError(null);
      })()
        .catch((e) => seq === liveSeq.current && setLiveError((e as Error).message || 'The preview could not be made.'))
        .finally(() => seq === liveSeq.current && setLiveBusy(false));
    }, 220);
    return () => clearTimeout(t);
    // gather and describe read the same state listed here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, result, pages, sections, options, srcs, assets, font, liveAt, docs]);
  useEffect(() => () => stopPreview(), []);

  /** Opens the live preview, on the first selected page when there is one. */
  const showPreview = (at?: { content: number } | { final: number }) => {
    const first = pages.findIndex((p) => selected.has(p.uid));
    const to = at ?? (first >= 0 ? { content: first } : null);
    if (to) {
      setLiveAt(to);
      setShot(null); // do not flash the page shown last time
    }
    setView('preview');
  };
  /** Previous / next page: counts from the page last asked for, so quick clicks all count. */
  const step = (by: -1 | 1) => {
    if (!shot) return;
    const from = 'final' in liveAt ? liveAt.final : shot.page;
    setLiveAt({ final: Math.max(0, Math.min(shot.count - 1, from + by)) });
  };
  const onTab = (t: string | null) => {
    setTab(t);
    if (!t || !pages.length) return;
    if (PREVIEW_TABS.includes(t)) {
      if (view !== 'preview') showPreview(t === 'contents' && (options.contents.cover.on || options.contents.toc.on) ? { final: 0 } : undefined);
    } else setView('pages');
  };

  const fileName = (options.output.fileName.trim() || 'merged').replace(/[\\/:*?"<>|]+/g, '-').replace(/(\.pdf)?$/i, '.pdf');
  const download = () => {
    if (!result) return;
    const a = document.createElement('a');
    a.href = result.url;
    a.download = fileName;
    a.click();
  };
  const back = () => {
    setResult(null);
    setTab('pages');
    setView('pages');
  };
  useEffect(() => {
    if (!result) return;
    const r = result;
    return () => {
      URL.revokeObjectURL(r.url);
      void r.doc?.destroy();
    };
  }, [result]);

  // free a removed file's thumbnails once it is gone from history too
  useEffect(() => {
    const live = new Set([...srcs, ...past.flatMap((p) => p.srcs), ...future.flatMap((p) => p.srcs)].map((s) => s.id));
    for (const id of files.current.keys())
      if (!live.has(id)) {
        files.current.delete(id);
        imageBytes.current.delete(id);
        forgetThumbs(`${id}:`);
        for (const k of rasters.current.keys()) if (k.startsWith(`${id}:`)) rasters.current.delete(k);
        setDocs((d) => {
          const doc = d.get(id);
          if (!doc) return d;
          void doc.destroy();
          const n = new Map(d);
          n.delete(id);
          return n;
        });
      }
  }, [srcs, past, future]);

  /* ---------- views ---------- */

  const views = useMemo(() => new Map<string, SourceView>(srcs.map((s) => [s.id, { id: s.id, name: s.name, kind: s.kind, url: s.url, width: s.width, height: s.height, locked: s.locked }])), [srcs]);
  const starts = sectionStarts(pages, sections);
  const sectionAt = new Map(starts.map((s) => [s.at, s.title]));
  const totalSize = srcs.reduce((n, s) => n + s.size, 0);
  const set = <K extends keyof BuildOptions>(k: K, v: BuildOptions[K]) => {
    setOptions((o) => ({ ...o, [k]: v }));
    setResult(null);
  };
  const wmImage = options.watermark.image ? assets[options.watermark.image] : undefined;
  const logo = options.contents.cover.image ? assets[options.contents.cover.image] : undefined;
  const noFiles = <p className="pt-1 text-sm text-gray-500 dark:text-gray-400">Add files first.</p>;

  const dropZone = (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void addFiles(Array.from(e.dataTransfer.files));
      }}
      className={cn(
        'absolute inset-0 m-4 flex cursor-pointer flex-col items-center justify-center gap-3 rounded-[16px] border-2 border-dashed p-6 text-center transition-colors',
        over ? 'border-ft-purple bg-ft-lilac' : 'border-gray-300 bg-white hover:border-ft-purple hover:bg-ft-lilac/50 dark:border-white/20 dark:bg-white/5',
      )}
    >
      <span className="grid h-14 w-14 place-items-center rounded-[16px] bg-ft-lilac text-ft-purple">
        <Files className="h-7 w-7" strokeWidth={1.6} />
      </span>
      <span className="text-lg font-semibold tracking-[-0.02em] text-ft-ink dark:text-white">Drop PDFs and images here</span>
      <span className="max-w-xs text-sm text-gray-500 dark:text-gray-400">or click to choose them. You can also paste with Ctrl+V. Nothing is uploaded.</span>
      <span className={cn(toolbarPrimary, 'pointer-events-none mt-1')}>Choose files</span>
      <input type="file" multiple accept="application/pdf,.pdf,image/*" className="sr-only" onChange={(e) => (void addFiles(Array.from(e.target.files ?? [])), (e.target.value = ''))} />
    </label>
  );

  const canvas = result ? (
    result.doc ? (
      <Preview doc={result.doc} />
    ) : (
      <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-gray-500">The preview could not be shown, but the file is ready to download.</div>
    )
  ) : pages.length && view === 'preview' ? (
    <LivePreview shot={shot} busy={liveBusy} error={liveError} onStep={step} />
  ) : pages.length ? (
    <div
      className="absolute inset-0"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        void addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <PageGrid pages={pages} sources={views} docs={docs} selected={selected} sectionAt={sectionAt} size={thumbSize} onSelect={select} onMove={move} onNudge={nudge} />
    </div>
  ) : srcs.length ? (
    <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-gray-500 dark:text-gray-400">{adding ? 'Opening files…' : 'No pages to show. Check the files on the Files tab.'}</div>
  ) : (
    dropZone
  );

  const s = result?.stats;
  const side = result && s ? (
    <div className="grid gap-4">
      <div>
        <h2 className="text-lg font-semibold tracking-[-0.03em] text-ft-ink dark:text-white">Your PDF is ready</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
          {s.pages} pages · {bytes(s.bytes)}
          {s.encrypted ? ' · password protected' : ''}
        </p>
      </div>
      <button type="button" onClick={download} className={cn(toolbarPrimary, 'w-full')}>
        <Download className="h-4 w-4" />
        Download
      </button>
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-[13px] text-gray-600 dark:text-gray-300">
        <dt>Bookmarks</dt>
        <dd className="text-right tabular-nums">{s.bookmarks}</dd>
        {(s.keptBookmarks > 0 || s.droppedBookmarks > 0) && (
          <>
            <dt>From your files</dt>
            <dd className="text-right tabular-nums">
              {s.keptBookmarks} kept{s.droppedBookmarks ? `, ${s.droppedBookmarks} left out` : ''}
            </dd>
          </>
        )}
        <dt>Links between pages</dt>
        <dd className="text-right tabular-nums">
          {s.links}
          {s.droppedLinks ? ` (${s.droppedLinks} to removed pages left out)` : ''}
        </dd>
        {options.output.images.on && (
          <>
            <dt>Images made smaller</dt>
            <dd className="text-right tabular-nums">{result.compressed ? `${s.images.recompressed} of ${s.images.checked}, −${bytes(s.images.saved)}` : 'not supported here'}</dd>
          </>
        )}
        <dt>Made in</dt>
        <dd className="text-right tabular-nums">{result.ms < 1000 ? `${result.ms} ms` : `${(result.ms / 1000).toFixed(1)} s`}</dd>
      </dl>
      {s.droppedBookmarks > 0 && <Note>Bookmarks that pointed to pages you left out were not kept.</Note>}
      <button type="button" onClick={back} className={cn(toolbarSecondary, 'w-full')}>
        <ArrowLeft className="h-4 w-4" />
        Back to editing
      </button>
    </div>
  ) : undefined;

  const pct = busy && busy.total ? Math.round((busy.done / busy.total) * 100) : 0;

  return (
    <div className="w-full">
      <SEOHelmet
        title="Merge PDF Online Free — Arrange Pages, Add Page Numbers, Bookmarks and Passwords"
        description="Combine PDFs and images into one PDF. Reorder, turn and delete pages visually, interleave scans, add headers, page numbers, watermarks, a contents page and bookmarks, compress images and add a password. Private: it all runs in your browser."
      />
      <input ref={inputRef} type="file" multiple accept="application/pdf,.pdf,image/*" className="sr-only" onChange={(e) => (void addFiles(Array.from(e.target.files ?? [])), (e.target.value = ''))} />
      <Editor
        hints="info"
        fill
        aspect={1}
        tab={tab}
        onTab={onTab}
        tabs={[
          {
            id: 'files',
            label: 'Files',
            icon: FileStack,
            content: (
              <FilesPanel
                sources={srcs}
                mode={mode}
                onMode={setMode}
                onAdd={() => inputRef.current?.click()}
                onPatch={patchSource}
                onRemove={removeSource}
                onMove={moveSource}
                onSort={sortSources}
                onPassword={(id, pw) => void unlock(id, pw)}
                imagePages={options.imagePages}
                onImagePages={(v) => set('imagePages', v)}
              />
            ),
          },
          {
            id: 'pages',
            label: 'Pages',
            icon: Layers3,
            content: pages.length ? (
              <PagesPanel
                count={pages.length}
                selected={selected.size}
                onSelect={selectMany}
                onRotate={rotate}
                onDuplicate={duplicate}
                onDelete={remove}
                onBlank={() => void addBlank()}
                blankSize={blankSize}
                onBlankSize={setBlankSize}
                onSection={toggleSection}
                sectionHere={sectionHere}
                size={thumbSize}
                onSize={setThumbSize}
              />
            ) : (
              noFiles
            ),
          },
          { id: 'stamps', label: 'Header', icon: PanelTop, content: <StampPanel stamps={options.stamps} onChange={(v) => set('stamps', v)} font={font} onFont={(f) => void chooseFont(f)} /> },
          {
            id: 'watermark',
            label: 'Watermark',
            icon: Stamp,
            content: <WatermarkPanel wm={options.watermark} onChange={(v) => set('watermark', v)} image={wmImage ? { name: wmImage.name, url: wmImage.url } : null} onImage={(f) => void addAsset(f, (id) => set('watermark', { ...options.watermark, image: id, kind: 'image' }))} font={font} onFont={(f) => void chooseFont(f)} />,
          },
          {
            id: 'contents',
            label: 'Contents',
            icon: ListTree,
            content: (
              <ContentsPanel
                contents={options.contents}
                onChange={(v) => set('contents', v)}
                sections={starts.map((x) => ({ at: x.at, title: x.title, page: x.start }))}
                onRename={(at, title) => setSections((list) => list.map((x) => (x.at === at ? { ...x, title } : x)))}
                onRemoveSection={(at) => setSections((list) => list.filter((x) => x.at !== at))}
                logo={logo ? { name: logo.name, url: logo.url } : null}
                onLogo={(f) => (f ? void addAsset(f, (id) => set('contents', { ...options.contents, cover: { ...options.contents.cover, image: id } })) : set('contents', { ...options.contents, cover: { ...options.contents.cover, image: null } }))}
                docFont={options.stamps.typo.font}
              />
            ),
          },
          { id: 'output', label: 'Output', icon: Settings2, content: <OutputPanel output={options.output} onChange={(v) => set('output', v)} canCompress={canCompress} /> },
        ]}
        side={side}
        sideLabel="Your PDF"
        toolbar={
          result ? (
            <button type="button" onClick={back} className={toolbarSecondary}>
              <ArrowLeft className="h-4 w-4" />
              <span>Back to editing</span>
            </button>
          ) : (
            <>
              {pages.length > 0 && (
                <ToolbarSegment
                  label="View"
                  value={view}
                  onChange={(v) => (v === 'preview' ? showPreview() : setView('pages'))}
                  options={[
                    { value: 'pages', label: 'Pages', title: 'Arrange pages' },
                    { value: 'preview', label: 'Preview', title: 'See headers, numbers, watermarks and the cover as they will look' },
                  ]}
                />
              )}
              <button type="button" onClick={undo} disabled={!past.length} className={toolbarSecondary} aria-label="Undo" title="Undo (Ctrl+Z)">
                <Undo2 className="h-4 w-4" />
              </button>
              <button type="button" onClick={redo} disabled={!future.length} className={toolbarSecondary} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
                <Redo2 className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => inputRef.current?.click()} className={cn(toolbarSecondary, 'max-sm:hidden')} aria-label="Add files" title="Add PDFs or images">
                <FilePlus2 className="h-4 w-4" />
              </button>
              {pages.length > 0 && (
                <>
                  <button type="button" onClick={() => rotate(-90)} disabled={!selected.size} className={cn(toolbarSecondary, 'max-sm:hidden')} aria-label="Turn left" title="Turn left (Shift+R)">
                    <RotateCcw className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={() => rotate(90)} disabled={!selected.size} className={cn(toolbarSecondary, 'max-sm:hidden')} aria-label="Turn right" title="Turn right (R)">
                    <RotateCw className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={duplicate} disabled={!selected.size} className={cn(toolbarSecondary, 'max-sm:hidden')} aria-label="Duplicate" title="Duplicate (Ctrl+D)">
                    <Copy className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={remove} disabled={!selected.size} className={toolbarSecondary} aria-label="Delete pages" title="Delete (Del)">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              )}
            </>
          )
        }
        actions={
          result ? (
            <button type="button" onClick={download} className={toolbarPrimary}>
              <Download className="h-4 w-4" />
              Download · {bytes(result.stats.bytes)}
            </button>
          ) : busy ? (
            <div className="flex items-center gap-2">
              <span className="hidden max-w-[220px] truncate text-[13px] text-gray-600 dark:text-gray-300 sm:inline" role="status" aria-live="polite">
                {busy.stage}
                {busy.total > 1 ? ` ${pct}%` : '…'}
              </span>
              <button type="button" onClick={() => abort.current?.abort()} className={toolbarSecondary}>
                <X className="h-4 w-4" />
                Cancel
              </button>
              <span className={cn(toolbarPrimary, 'pointer-events-none opacity-80')}>
                <Loader2 className="h-4 w-4 animate-spin" />
                Working
              </span>
            </div>
          ) : (
            <button type="button" onClick={() => void create()} disabled={!pages.length} className={toolbarPrimary}>
              <Files className="h-4 w-4" />
              Create PDF
            </button>
          )
        }
        canvas={canvas}
        canvasClassName="ring-0"
        footer={
          <span className="flex flex-wrap gap-x-3 gap-y-1">
            {error ? (
              <span className="text-red-600 dark:text-red-300" role="alert">
                {error}
              </span>
            ) : (
              <>
                {srcs.length > 0 && (
                  <span>
                    {srcs.length} file{srcs.length === 1 ? '' : 's'} · {pages.length} page{pages.length === 1 ? '' : 's'} · {bytes(totalSize)}
                  </span>
                )}
                {adding > 0 && <span>Opening {adding}…</span>}
                <span>Nothing is uploaded</span>
              </>
            )}
          </span>
        }
      />
    </div>
  );
}
