'use client';

/*
 * Word to PDF: Word, OpenDocument, Rich Text, web pages, Markdown and text files to PDF with real,
 * selectable text and embedded fonts. Edit the text, set paper, margins, page numbers, a cover, a
 * contents page and a watermark, see the result live, then download one PDF or a ZIP of many.
 * Everything runs in this browser: our own reader and layout engine in a Web Worker, pdf-lib (MIT)
 * to write the PDF, PDF.js (Apache-2.0) for the preview. Nothing is uploaded.
 */
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  AlignLeft,
  ArrowLeft,
  Bold,
  BookOpen,
  ChevronDown,
  Download,
  FileStack,
  FileText,
  Files,
  Italic,
  List,
  ListOrdered,
  Loader2,
  PenLine,
  Plus,
  Redo2,
  ScanText,
  Settings2,
  Stamp,
  Underline,
  Undo2,
  X,
  Hash,
  LayoutTemplate,
} from 'lucide-react';
import { useFilePaste } from '@/hooks/useFilePaste';
import { useToastStore } from '../../store/toastStore';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, ToolbarSegment, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Note } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import { sendHandoff } from '@/lib/handoff/client';
import { ACCEPT } from './engine/formats';
import type { Doc } from './engine/model';
import { PAPER, defaultOptions, ownPageNumbers, type ConvertOptions } from './engine/options';
import { Cancelled, ReadError, addFonts, convertDocs, forget, readFile, type Converted } from './worker/client';
import { openPdf } from '../merge-pdf/ui/pdf';
import { PagesPreview } from './ui/PagesPreview';
import { CoverPanel, EditPanel, FilesPanel, NumbersPanel, OutputPanel, PagePanel, WatermarkPanel, bytes, type FileItem, type FontsInfo, type PictureView } from './ui/panels';
import type { EditCommands } from './ui/EditView';

// the editor (and the HTML reader it needs) loads only when Edit is opened
const EditView = lazy(() => import('./ui/EditView').then((m) => ({ default: m.EditView })));
const editTools = () => import('./engine/edit');

type Item = FileItem & { doc: Doc | null; version: number };
interface Result {
  out: Converted;
  /** The file to download: the PDF, or a ZIP of several. */
  blob: Blob;
  name: string;
  url: string;
  /** Preview of the (first) PDF. */
  doc: PDFDocumentProxy | null;
  ms: number;
}

const MAX_FILE = 100 * 1024 * 1024;
const MAX_FILES = 50;
const toast = (m: string, t: 'success' | 'error' | 'info' = 'info') => useToastStore.getState().addToast(m, t);
const baseName = (n: string) => n.replace(/\.[^.]+$/, '') || 'document';
const CJK_DEVICE = ['PingFang SC', 'Hiragino Sans GB', 'Hiragino Sans', 'Microsoft YaHei', 'Yu Gothic', 'Meiryo', 'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans CJK SC', 'Noto Sans SC', 'Source Han Sans SC', 'SimSun', 'MS Gothic', 'Arial Unicode MS'];

type LocalFont = { family: string; style: string; postscriptName: string; blob: () => Promise<Blob> };

const paperName = (doc: Doc | null) => {
  const p = doc?.sections[0]?.page;
  if (!p) return null;
  const [w, h] = p.w < p.h ? [p.w, p.h] : [p.h, p.w];
  for (const [k, [pw, ph]] of Object.entries(PAPER)) if (Math.abs(w - pw) < 3 && Math.abs(h - ph) < 3) return `${k === 'letter' || k === 'legal' ? k[0].toUpperCase() + k.slice(1) : k.toUpperCase()}${p.w > p.h ? ' landscape' : ''}`;
  return `${Math.round((p.w / 72) * 25.4)} × ${Math.round((p.h / 72) * 25.4)} mm`;
};

/** A page of the PDF as a PNG picture (for OCR). */
const pagePng = async (doc: PDFDocumentProxy, index: number): Promise<Blob> => {
  const page = await doc.getPage(index + 1);
  const vp = page.getViewport({ scale: 2.5 });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width);
  c.height = Math.round(vp.height);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp, canvas: c } as Parameters<typeof page.render>[0]).promise;
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!blob) throw new Error('The page could not be drawn.');
  return blob;
};

/* ---------- small toolbar pieces ---------- */

const IconButton = ({ label, onClick, children, className, disabled }: { label: string; onClick: () => void; children: React.ReactNode; className?: string; disabled?: boolean }) => (
  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={onClick} disabled={disabled} className={cn(toolbarSecondary, 'px-2.5', className)} aria-label={label} title={label}>
    {children}
  </button>
);

const Menu = ({ label, icon, items, className }: { label: string; icon?: React.ReactNode; items: { label: string; onClick: () => void; disabled?: boolean }[]; className?: string }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div ref={ref} className={cn('relative', className)}>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(!open)} className={cn(toolbarSecondary, 'gap-1 px-2.5')} aria-haspopup="menu" aria-expanded={open} title={label}>
        {icon}
        <span className="max-sm:sr-only">{label}</span>
        <ChevronDown className="h-3.5 w-3.5 opacity-60" />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 bottom-full z-30 mb-1.5 min-w-[180px] rounded-xl border border-gray-200 bg-white p-1 dark:border-white/15 dark:bg-gray-900">
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              disabled={it.disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setOpen(false);
                it.onClick();
              }}
              className="block w-full rounded-lg px-3 py-2 text-left text-[14px] text-ft-ink hover:bg-ft-mist disabled:opacity-40 dark:text-white dark:hover:bg-white/10"
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default function WordToPdf() {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [options, setOptions] = useState<ConvertOptions>(defaultOptions);
  const [combine, setCombine] = useState(false);
  const [view, setView] = useState<'preview' | 'edit'>('preview');
  const [tab, setTab] = useState<string | null>('files');
  const [preview, setPreview] = useState<{ doc: PDFDocumentProxy | null; busy: boolean; error: string | null; pages: number | null }>({ doc: null, busy: false, error: null, pages: null });
  const [fonts, setFonts] = useState<FontsInfo | null>(null);
  const [added, setAdded] = useState<{ family: string; from: string }[]>([]);
  const [fontsVersion, setFontsVersion] = useState(0);
  const [busy, setBusy] = useState<{ stage: string; done: number; total: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [canDeviceFonts, setCanDeviceFonts] = useState(false);
  const [canCompress, setCanCompress] = useState(true);
  const [wmUrl, setWmUrl] = useState<string | null>(null);
  const [picUrls, setPicUrls] = useState<Record<string, string>>({});

  const inputRef = useRef<HTMLInputElement>(null);
  const commands = useRef<EditCommands | null>(null);
  const abort = useRef<AbortController | null>(null);
  const pageInView = useRef(0);
  const keyN = useRef(0);
  const queue = useRef(Promise.resolve());

  const current = items.find((i) => i.key === active) ?? null;
  const doc = current?.doc ?? null;
  const ready = items.filter((i) => i.status === 'ready' && i.doc);

  useEffect(() => {
    const t = setTimeout(() => {
      setCanDeviceFonts(typeof window !== 'undefined' && 'queryLocalFonts' in window);
      setCanCompress(typeof OffscreenCanvas !== 'undefined' && 'convertToBlob' in OffscreenCanvas.prototype);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  /* ---------- files ---------- */

  const patch = useCallback((key: string, p: Partial<Item>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i))), []);

  const addFiles = useCallback(
    (list: File[]) => {
      if (!list.length) return;
      setResult(null);
      setError(null);
      const room = MAX_FILES - items.length;
      if (room <= 0) return toast(`Up to ${MAX_FILES} documents at a time.`, 'error');
      if (list.length > room) toast(`Only the first ${room} documents were added (up to ${MAX_FILES} at a time).`, 'info');
      const fresh = list.slice(0, room).map((file) => ({ file, item: { key: `d${++keyN.current}`, name: file.name, size: file.size, status: 'reading' as const, warnings: [], doc: null, version: 0 } satisfies Item }));
      setItems((l) => [...l, ...fresh.map((f) => f.item)]);
      // read one at a time, so large batches do not hold every file in memory at once
      for (const { file, item } of fresh) {
        queue.current = queue.current.then(async () => {
          if (file.size > MAX_FILE) {
            patch(item.key, { status: 'error', error: `This file is larger than ${bytes(MAX_FILE)}. Split it into smaller documents first.` });
            return;
          }
          try {
            const d = await readFile(file);
            patch(item.key, { status: 'ready', doc: d, version: 1, format: d.format, warnings: d.warnings });
            setActive((a) => a ?? item.key);
          } catch (e) {
            if (e instanceof Cancelled) return;
            patch(item.key, { status: 'error', error: e instanceof ReadError || e instanceof Error ? e.message : 'This file could not be read.' });
          }
        });
      }
    },
    [items.length, patch],
  );

  useFilePaste((list) => addFiles(Array.from(list)));

  const removeItem = (key: string) => {
    forget([key]);
    setItems((l) => {
      const next = l.filter((i) => i.key !== key);
      if (active === key) setActive(next.find((i) => i.status === 'ready')?.key ?? null);
      return next;
    });
    setResult(null);
  };
  const moveItem = (key: string, dir: -1 | 1) =>
    setItems((l) => {
      const i = l.findIndex((x) => x.key === key);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= l.length) return l;
      const next = [...l];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  /** Replaces the active document (edits); the preview follows. */
  const updateDoc = useCallback(
    (next: Doc) => {
      if (!active) return;
      setItems((l) => l.map((i) => (i.key === active ? { ...i, doc: next, version: i.version + 1 } : i)));
      setResult(null);
    },
    [active],
  );

  const set = <K extends keyof ConvertOptions>(k: K, v: ConvertOptions[K]) => {
    setOptions((o) => ({ ...o, [k]: v }));
    setResult(null);
  };

  /* ---------- live preview ---------- */

  const previewSeq = useRef(0);
  const shown = useRef<PDFDocumentProxy | null>(null);
  useEffect(() => {
    if (!current?.doc || view !== 'preview' || result) return;
    const seq = ++previewSeq.current;
    const input = { key: current.key, version: current.version, name: baseName(current.name), doc: current.doc };
    const t = setTimeout(async () => {
      setPreview((p) => ({ ...p, busy: true }));
      try {
        // the preview shows every page; the page list only applies to the download
        const out = await convertDocs([input], { ...options, pages: '' }, { combine: true, preview: true });
        if (seq !== previewSeq.current) return;
        const f = out.files[0];
        const pdf = await openPdf(f.bytes);
        if (seq !== previewSeq.current) {
          void pdf.destroy();
          return;
        }
        const old = shown.current;
        shown.current = pdf;
        setPreview({ doc: pdf, busy: false, error: null, pages: f.info.pages });
        setFonts({ fonts: f.info.fonts, missing: out.missing, added: [] });
        setItems((l) => l.map((i) => (i.key === input.key ? { ...i, pages: f.info.pages - (options.cover.on ? 1 : 0) } : i)));
        // the old preview is closed once the new one has replaced its pages
        if (old) setTimeout(() => void old.destroy(), 3000);
      } catch (e) {
        if (seq !== previewSeq.current || e instanceof Cancelled) return;
        setPreview((p) => ({ ...p, busy: false, error: e instanceof Error ? e.message : 'The preview could not be made.' }));
      }
    }, 450);
    return () => clearTimeout(t);
  }, [current?.key, current?.version, current?.doc, current?.name, options, view, result, fontsVersion]);

  useEffect(
    () => () => {
      void shown.current?.destroy();
    },
    [],
  );

  /* ---------- fonts ---------- */

  const takeFonts = async (files: { name: string; bytes: Uint8Array; from: 'upload' | 'device'; only?: string }[]) => {
    if (!files.length) return;
    try {
      const r = await addFonts(files);
      if (r.failed.length) toast(`Not a font this tool can use: ${r.failed.join(', ')}. Use .ttf, .otf or .ttc files.`, 'error');
      if (r.added.length) {
        setAdded((a) => [...a, ...r.added.map((x) => ({ family: x.family, from: x.from }))]);
        setFontsVersion((v) => v + 1);
        toast(`Added ${[...new Set(r.added.map((x) => x.family))].join(', ')}.`, 'success');
      } else if (!r.failed.length) toast('Those fonts were already added.', 'info');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'The fonts could not be added.', 'error');
    }
  };

  const onFontFile = async (list: File[]) => takeFonts(await Promise.all(list.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), from: 'upload' as const }))));

  const onDeviceFonts = async () => {
    const q = (window as unknown as { queryLocalFonts?: () => Promise<LocalFont[]> }).queryLocalFonts;
    if (!q) return;
    try {
      const local = await q();
      const want = new Set((fonts?.fonts ?? []).filter((f) => !f.exact).map((f) => f.family.toLowerCase()));
      const cjk = (fonts?.missing ?? []).some((c) => /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/.test(c));
      const picks = local.filter((f) => want.has(f.family.toLowerCase()) && /^(regular|bold|italic|bold italic|book|roman|medium|normal)$/i.test(f.style));
      if (cjk) {
        const family = CJK_DEVICE.find((name) => local.some((f) => f.family === name));
        const face = family && (local.find((f) => f.family === family && /regular|w3|normal/i.test(f.style)) ?? local.find((f) => f.family === family));
        if (face) picks.push(face);
      }
      if (!picks.length) return toast('No fonts on this device match what the document needs.', 'info');
      const files = await Promise.all(picks.slice(0, 24).map(async (f) => ({ name: f.postscriptName, bytes: new Uint8Array(await (await f.blob()).arrayBuffer()), from: 'device' as const, only: f.postscriptName })));
      await takeFonts(files);
    } catch (e) {
      if ((e as Error)?.name === 'NotAllowedError' || (e as Error)?.name === 'SecurityError') toast('Font access was not allowed. You can add a font file instead.', 'info');
      else toast('Fonts on this device could not be read.', 'error');
    }
  };

  /* ---------- edit helpers ---------- */

  const [headerFooter, setHeaderFooter] = useState<{ key: string; version: number; header: string; footer: string } | null>(null);
  useEffect(() => {
    if (!current?.doc) return;
    if (headerFooter && headerFooter.key === current.key && headerFooter.version === current.version) return;
    let live = true;
    void editTools().then(({ headerText }) => {
      if (live && current.doc) setHeaderFooter({ key: current.key, version: current.version, header: headerText(current.doc, 'headers'), footer: headerText(current.doc, 'footers') });
    });
    return () => {
      live = false;
    };
  }, [current?.key, current?.version, current?.doc, headerFooter]);

  const editHeader = async (which: 'headers' | 'footers', text: string) => {
    if (!doc || !current) return;
    const { setHeaderText } = await editTools();
    setHeaderFooter((h) => (h ? { ...h, [which === 'headers' ? 'header' : 'footer']: text, version: current.version + 1 } : h));
    updateDoc(setHeaderText(doc, which, text));
  };

  const [pics, setPics] = useState<{ id: string; w: number }[]>([]);
  const [maxW, setMaxW] = useState(451);
  useEffect(() => {
    if (!doc) return;
    let live = true;
    void editTools().then(({ pictures, textWidth }) => {
      if (!live) return;
      setPics(pictures(doc).map((p) => ({ id: p.id, w: p.w })));
      setMaxW(textWidth(doc));
    });
    return () => {
      live = false;
    };
  }, [doc]);
  // small previews of the pictures, made once per picture
  useEffect(() => {
    if (!doc) return;
    const t = setTimeout(() => {
      setPicUrls((old) => {
        const next: Record<string, string> = {};
        for (const p of pics) {
          const im = doc.images[p.id];
          if (old[p.id]) next[p.id] = old[p.id];
          else if (im && /png|jpeg|gif|webp|bmp/.test(im.mime)) next[p.id] = URL.createObjectURL(new Blob([new Uint8Array(im.bytes)], { type: im.mime }));
        }
        for (const [k, u] of Object.entries(old)) if (!next[k]) URL.revokeObjectURL(u);
        return next;
      });
    }, 0);
    return () => clearTimeout(t);
  }, [pics, doc]);
  const pictureViews: PictureView[] = pics.map((p) => ({ ...p, url: picUrls[p.id] ?? null }));

  const resize = async (id: string, w: number) => {
    if (!doc) return;
    const { resizePicture } = await editTools();
    updateDoc(resizePicture(doc, id, w));
  };
  const removePic = async (id: string) => {
    if (!doc) return;
    const { removePicture } = await editTools();
    updateDoc(removePicture(doc, id));
  };
  const addPicture = async (f: File) => {
    try {
      await commands.current?.insertPicture(f);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'The picture could not be added.', 'error');
    }
  };

  const onWatermarkImage = async (f: File) => {
    const b = new Uint8Array(await f.arrayBuffer());
    const png = b[0] === 0x89 && b[1] === 0x50;
    const jpg = b[0] === 0xff && b[1] === 0xd8;
    if (!png && !jpg) return toast('Use a PNG or JPG picture.', 'error');
    if (wmUrl) URL.revokeObjectURL(wmUrl);
    setWmUrl(URL.createObjectURL(f));
    set('watermark', { ...options.watermark, kind: 'image', image: { bytes: b, mime: png ? 'image/png' : 'image/jpeg' } });
  };

  /* ---------- convert ---------- */

  const create = async () => {
    if (!ready.length) return;
    setError(null);
    const started = performance.now();
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy({ stage: 'Starting', done: 0, total: 1 });
    try {
      // documents with the same name (report.docx, report.odt) keep their type in the PDF's name
      const count = new Map<string, number>();
      for (const i of ready) count.set(baseName(i.name).toLowerCase(), (count.get(baseName(i.name).toLowerCase()) ?? 0) + 1);
      const pdfName = (n: string) => ((count.get(baseName(n).toLowerCase()) ?? 0) > 1 && /\.([a-z0-9]+)$/i.test(n) ? `${baseName(n)}-${n.split('.').pop()!.toLowerCase()}` : baseName(n));
      const inputs = ready.map((i) => ({ key: i.key, version: i.version, name: pdfName(i.name), doc: i.doc! }));
      const both = combine && inputs.length > 1;
      const out = await convertDocs(inputs, options, { combine: both, preview: false, zipName: both ? 'combined' : undefined, signal: ctl.signal, onProgress: (stage, done, total) => setBusy({ stage, done, total }) });
      const zip = out.zip;
      const blob = zip ? new Blob([new Uint8Array(zip)], { type: 'application/zip' }) : new Blob([new Uint8Array(out.files[0].bytes)], { type: 'application/pdf' });
      const name = zip ? 'freetool-pdfs.zip' : out.files[0].name;
      // the first PDF is shown; from a ZIP it is taken out again (stored, so this is quick)
      let first = out.files[0].bytes;
      if (zip) {
        const { unzipSync } = await import('fflate');
        first = unzipSync(zip, { filter: (f) => f.name === out.files[0].name })[out.files[0].name] ?? new Uint8Array(0);
      }
      let pdf: PDFDocumentProxy | null = null;
      try {
        pdf = first.length ? await openPdf(first, options.password.on ? options.password.open || undefined : undefined) : null;
      } catch {
        pdf = null;
      }
      setResult({ out, blob, name, url: URL.createObjectURL(blob), doc: pdf, ms: Math.round(performance.now() - started) });
      if (out.missing.length) toast(`${out.missing.length} characters had no font and show as boxes. See Fonts on the Output tab.`, 'info');
    } catch (e) {
      if (!(e instanceof Cancelled)) setError(e instanceof Error ? e.message : 'The PDF could not be made.');
    } finally {
      setBusy(null);
      abort.current = null;
    }
  };

  const download = () => {
    if (!result) return;
    const a = document.createElement('a');
    a.href = result.url;
    a.download = result.name;
    a.click();
  };

  const back = () => {
    if (result) {
      URL.revokeObjectURL(result.url);
      void result.doc?.destroy();
    }
    setResult(null);
    setView('preview');
  };

  const pdfFiles = async (): Promise<{ blobs: Blob[]; names: string[] }> => {
    if (!result) return { blobs: [], names: [] };
    if (!result.out.zip) return { blobs: [result.blob], names: [result.name] };
    const { unzipSync } = await import('fflate');
    const files = unzipSync(result.out.zip);
    const names = Object.keys(files);
    return { blobs: names.map((n) => new Blob([new Uint8Array(files[n])], { type: 'application/pdf' })), names };
  };

  const toMerge = async () => {
    try {
      const { blobs, names } = await pdfFiles();
      router.push(await sendHandoff({ from: 'word-to-pdf', to: 'merge-pdf', colors: [], files: blobs, fileNames: names }));
    } catch {
      toast('The PDF could not be sent to Merge PDF.', 'error');
    }
  };

  const toOcr = async () => {
    const d = result?.doc;
    if (!d) return;
    try {
      const i = Math.min(pageInView.current, d.numPages - 1);
      const image = await pagePng(d, i);
      router.push(await sendHandoff({ from: 'word-to-pdf', to: 'ocr-tool', colors: [], image, imageName: `${baseName(result.name)}-page-${i + 1}.png` }));
    } catch {
      toast('The page could not be sent to OCR.', 'error');
    }
  };

  /* ---------- view ---------- */

  const headings = useMemo(() => {
    if (!doc) return 0;
    let n = 0;
    const walk = (blocks: Doc['sections'][number]['blocks']) => {
      for (const b of blocks) {
        if (b.t === 'p') {
          if (b.pp.level !== undefined && b.pp.level < 3) n++;
        } else if (b.t === 'table') b.rows.forEach((r) => r.cells.forEach((c) => walk(c.blocks)));
        else walk(b.blocks);
      }
    };
    doc.sections.forEach((s) => walk(s.blocks));
    return n;
  }, [doc]);
  const own = useMemo(() => (doc ? ownPageNumbers(doc) : false), [doc]);
  const fontsInfo = fonts ? { ...fonts, added } : added.length ? { fonts: [], missing: [], added } : null;
  const reading = items.filter((i) => i.status === 'reading').length;
  const pct = busy && busy.total ? Math.round((busy.done / busy.total) * 100) : 0;
  const onPage = useCallback((i: number) => {
    pageInView.current = i;
  }, []);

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
        addFiles(Array.from(e.dataTransfer.files));
      }}
      className={cn(
        'absolute inset-0 m-4 flex cursor-pointer flex-col items-center justify-center gap-3 rounded-[16px] border-2 border-dashed p-6 text-center transition-colors',
        over ? 'border-ft-purple bg-ft-lilac' : 'border-gray-300 bg-white hover:border-ft-purple hover:bg-ft-lilac/50 dark:border-white/20 dark:bg-white/5',
      )}
    >
      <span className="grid h-14 w-14 place-items-center rounded-[16px] bg-ft-lilac text-ft-purple">
        <FileText className="h-7 w-7" strokeWidth={1.6} />
      </span>
      <span className="text-lg font-semibold tracking-[-0.02em] text-ft-ink dark:text-white">Drop documents here</span>
      <span className="max-w-xs text-sm text-gray-500 dark:text-gray-400">Word, OpenDocument, RTF, HTML, Markdown or text. Several at once is fine. Nothing is uploaded.</span>
      <span className={cn(toolbarPrimary, 'pointer-events-none mt-1')}>Choose files</span>
      <input type="file" multiple accept={ACCEPT} className="sr-only" onChange={(e) => (addFiles(Array.from(e.target.files ?? [])), (e.target.value = ''))} />
    </label>
  );

  const canvas = result ? (
    <PagesPreview doc={result.doc} busy={false} error={result.doc ? null : 'The preview could not be shown, but the file is ready to download.'} onPage={onPage} />
  ) : doc && view === 'edit' ? (
    <Suspense fallback={<div className="absolute inset-0 grid place-items-center text-sm text-gray-500">Opening the editor…</div>}>
      <EditView key={current!.key} doc={doc} onChange={updateDoc} commands={commands} />
    </Suspense>
  ) : doc ? (
    <div
      className="absolute inset-0"
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <PagesPreview doc={preview.doc} busy={preview.busy} error={preview.error} onPage={onPage} />
    </div>
  ) : items.length ? (
    <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-gray-500 dark:text-gray-400">{reading ? 'Reading your documents…' : 'None of these files can be converted. See the Files tab.'}</div>
  ) : (
    dropZone
  );

  const r = result?.out;
  const totalPages = r?.files.reduce((n, f) => n + f.info.pages, 0) ?? 0;
  const swapped = r ? [...new Map(r.files.flatMap((f) => f.info.fonts).filter((f) => f.family.toLowerCase() !== f.used.toLowerCase()).map((f) => [f.family, f])).values()] : [];
  const saved = r ? r.files.reduce((n, f) => n + f.info.imagesSaved, 0) : 0;
  const skipped = r ? r.files.reduce((n, f) => n + f.info.skippedImages.length, 0) : 0;
  const side = result && r ? (
    <div className="grid gap-4">
      <div>
        <h2 className="text-lg font-semibold tracking-[-0.03em] text-ft-ink dark:text-white">{r.files.length > 1 ? `${r.files.length} PDFs are ready` : 'Your PDF is ready'}</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
          {totalPages} page{totalPages === 1 ? '' : 's'} · {bytes(result.blob.size)}
          {r.files.length > 1 ? ' · ZIP' : ''}
          {r.files[0]?.info.encrypted ? ' · password protected' : ''}
        </p>
      </div>
      <button type="button" onClick={download} className={cn(toolbarPrimary, 'w-full')}>
        <Download className="h-4 w-4" />
        Download
      </button>
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-[13px] text-gray-600 dark:text-gray-300">
        <dt>Bookmarks</dt>
        <dd className="text-right tabular-nums">{r.files.reduce((n, f) => n + f.info.bookmarks, 0)}</dd>
        <dt>Links</dt>
        <dd className="text-right tabular-nums">{r.files.reduce((n, f) => n + f.info.links, 0)}</dd>
        {options.quality !== 'high' && (
          <>
            <dt>Pictures made smaller</dt>
            <dd className="text-right tabular-nums">{!canCompress ? 'not supported here' : saved > 0 ? `−${bytes(saved)}` : 'already small'}</dd>
          </>
        )}
        <dt>Made in</dt>
        <dd className="text-right tabular-nums">{result.ms < 1000 ? `${result.ms} ms` : `${(result.ms / 1000).toFixed(1)} s`}</dd>
      </dl>
      {swapped.length > 0 && <Note>Fonts replaced: {swapped.map((f) => `${f.family} → ${f.used}`).join(', ')}.</Note>}
      {skipped > 0 && <Note tone="warn">{skipped} picture{skipped === 1 ? '' : 's'} in a format the browser cannot draw (for example EMF or WMF) are shown as grey boxes.</Note>}
      {r.missing.length > 0 && <Note tone="warn">Some characters had no font and show as boxes. Add a font on the Output tab and convert again.</Note>}
      <div className="grid gap-2">
        <button type="button" onClick={() => void toMerge()} className={cn(toolbarSecondary, 'w-full')}>
          <Files className="h-4 w-4" />
          Combine with other PDFs
        </button>
        <button type="button" onClick={() => void toOcr()} disabled={!result.doc} className={cn(toolbarSecondary, 'w-full')} title="Sends the page in view as a picture, to read text inside pictures">
          <ScanText className="h-4 w-4" />
          Read text in this page (OCR)
        </button>
        <button type="button" onClick={back} className={cn(toolbarSecondary, 'w-full')}>
          <ArrowLeft className="h-4 w-4" />
          Back to editing
        </button>
      </div>
    </div>
  ) : undefined;

  const cmd = (fn: (c: EditCommands) => void) => () => commands.current && fn(commands.current);
  const editToolbar = (
    <>
      <select
        aria-label="Text style"
        onMouseDown={(e) => e.stopPropagation()}
        onChange={(e) => {
          const v = e.target.value as 'p' | 'h1' | 'h2' | 'h3';
          commands.current?.block(v);
          e.target.value = '';
        }}
        defaultValue=""
        className={cn(toolbarSecondary, 'w-[118px] cursor-pointer appearance-none pr-2')}
      >
        <option value="" disabled>
          Style
        </option>
        <option value="p">Normal text</option>
        <option value="h1">Heading 1</option>
        <option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option>
      </select>
      <IconButton label="Bold (Ctrl+B)" onClick={cmd((c) => c.exec('bold'))}>
        <Bold className="h-4 w-4" />
      </IconButton>
      <IconButton label="Italic (Ctrl+I)" onClick={cmd((c) => c.exec('italic'))}>
        <Italic className="h-4 w-4" />
      </IconButton>
      <IconButton label="Underline (Ctrl+U)" onClick={cmd((c) => c.exec('underline'))} className="max-sm:hidden">
        <Underline className="h-4 w-4" />
      </IconButton>
      <Menu
        label="Align"
        icon={<AlignLeft className="h-4 w-4" />}
        className="max-md:hidden"
        items={[
          { label: 'Left', onClick: cmd((c) => c.exec('justifyLeft')) },
          { label: 'Center', onClick: cmd((c) => c.exec('justifyCenter')) },
          { label: 'Right', onClick: cmd((c) => c.exec('justifyRight')) },
          { label: 'Justify', onClick: cmd((c) => c.exec('justifyFull')) },
        ]}
      />
      <IconButton label="Bulleted list" onClick={cmd((c) => c.exec('insertUnorderedList'))} className="max-md:hidden">
        <List className="h-4 w-4" />
      </IconButton>
      <IconButton label="Numbered list" onClick={cmd((c) => c.exec('insertOrderedList'))} className="max-md:hidden">
        <ListOrdered className="h-4 w-4" />
      </IconButton>
      <Menu
        label="Insert"
        icon={<Plus className="h-4 w-4" />}
        items={[
          { label: 'Picture…', onClick: () => picInput.current?.click() },
          { label: 'Table (3 × 3)', onClick: cmd((c) => c.insertTable(3, 3)) },
          { label: 'Page break', onClick: cmd((c) => c.insertBreak()) },
          { label: 'Table row below', onClick: cmd((c) => c.table('row')) },
          { label: 'Table column right', onClick: cmd((c) => c.table('col')) },
          { label: 'Delete table row', onClick: cmd((c) => c.table('delRow')) },
          { label: 'Delete table column', onClick: cmd((c) => c.table('delCol')) },
        ]}
      />
      <IconButton label="Undo (Ctrl+Z)" onClick={cmd((c) => c.exec('undo'))} className="max-lg:hidden">
        <Undo2 className="h-4 w-4" />
      </IconButton>
      <IconButton label="Redo (Ctrl+Shift+Z)" onClick={cmd((c) => c.exec('redo'))} className="max-lg:hidden">
        <Redo2 className="h-4 w-4" />
      </IconButton>
    </>
  );
  const picInput = useRef<HTMLInputElement>(null);

  return (
    <div className="w-full">
      <SEOHelmet
        title="Word to PDF Converter Online Free — DOCX, ODT, RTF to PDF with Real Text"
        description="Convert Word (.docx), OpenDocument, RTF, HTML, Markdown and text files to PDF with selectable text and embedded fonts. Edit text, set paper and margins, add page numbers, a cover, a contents page, a watermark and a password. Batch to ZIP. Private: it all runs in your browser."
      />
      <input ref={inputRef} type="file" multiple accept={ACCEPT} className="sr-only" onChange={(e) => (addFiles(Array.from(e.target.files ?? [])), (e.target.value = ''))} />
      <input ref={picInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="sr-only" onChange={(e) => (e.target.files?.[0] && void addPicture(e.target.files[0]), (e.target.value = ''))} />
      <Editor
        hints="info"
        fill
        aspect={1}
        tab={tab}
        onTab={setTab}
        tabs={[
          { id: 'files', label: 'Files', icon: FileStack, content: <FilesPanel files={items} active={active} onActive={setActive} onRemove={removeItem} onMove={moveItem} onAdd={() => inputRef.current?.click()} combine={combine} onCombine={setCombine} /> },
          {
            id: 'edit',
            label: 'Edit',
            icon: PenLine,
            content: (
              <EditPanel
                hasDoc={!!doc}
                text={options.text}
                onText={(v) => set('text', v)}
                pictures={pictureViews}
                maxWidth={maxW}
                onResize={(id, w) => void resize(id, w)}
                onRemovePicture={(id) => void removePic(id)}
                onAddPicture={(f) => void addPicture(f)}
                header={headerFooter?.key === active ? headerFooter.header : ''}
                footer={headerFooter?.key === active ? headerFooter.footer : ''}
                onHeader={(v) => void editHeader('headers', v)}
                onFooter={(v) => void editHeader('footers', v)}
                editing={view === 'edit' && !result}
              />
            ),
          },
          { id: 'page', label: 'Page', icon: LayoutTemplate, content: <PagePanel page={options.page} onChange={(v) => set('page', v)} docSize={paperName(doc)} /> },
          { id: 'numbers', label: 'Numbers', icon: Hash, content: <NumbersPanel numbers={options.numbers} onChange={(v) => set('numbers', v)} own={own} front={options.cover.on || options.contents.on} /> },
          { id: 'cover', label: 'Cover', icon: BookOpen, content: <CoverPanel cover={options.cover} onCover={(v) => set('cover', v)} contents={options.contents} onContents={(v) => set('contents', v)} headings={headings} /> },
          { id: 'watermark', label: 'Watermark', icon: Stamp, content: <WatermarkPanel wm={options.watermark} onChange={(v) => set('watermark', v)} imageUrl={wmUrl} onImage={(f) => void onWatermarkImage(f)} /> },
          {
            id: 'output',
            label: 'Output',
            icon: Settings2,
            content: <OutputPanel options={options} set={set} fonts={fontsInfo} canDeviceFonts={canDeviceFonts} onDeviceFonts={() => void onDeviceFonts()} onFontFile={(f) => void onFontFile(f)} pageCount={preview.pages} canCompress={canCompress} />,
          },
        ]}
        side={side}
        sideLabel="Your PDF"
        toolbar={
          result ? (
            <button type="button" onClick={back} className={toolbarSecondary}>
              <ArrowLeft className="h-4 w-4" />
              <span>Back to editing</span>
            </button>
          ) : doc ? (
            <>
              <ToolbarSegment
                label="View"
                value={view}
                onChange={setView}
                options={[
                  { value: 'preview', label: 'Preview', title: 'The PDF as it will be' },
                  { value: 'edit', label: 'Edit', title: 'Change the text, pictures and tables' },
                ]}
              />
              {view === 'edit' && editToolbar}
            </>
          ) : null
        }
        actions={
          result ? (
            <button type="button" onClick={download} className={toolbarPrimary}>
              <Download className="h-4 w-4" />
              Download · {bytes(result.blob.size)}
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
            <button type="button" onClick={() => void create()} disabled={!ready.length || reading > 0} className={toolbarPrimary}>
              <FileText className="h-4 w-4" />
              {ready.length > 1 ? (combine ? `Convert ${ready.length} into one PDF` : `Convert ${ready.length} files`) : 'Convert to PDF'}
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
                {items.length > 0 && (
                  <span>
                    {items.length} document{items.length === 1 ? '' : 's'}
                    {preview.pages && doc && !result ? ` · ${preview.pages} page${preview.pages === 1 ? '' : 's'}` : ''}
                  </span>
                )}
                {reading > 0 && <span>Reading {reading}…</span>}
                <span>Nothing is uploaded</span>
              </>
            )}
          </span>
        }
      />
    </div>
  );
}
