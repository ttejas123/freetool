'use client';

/*
 * PDFs: text read page by page (pdf.js, in the worker), pages matched by content so inserted,
 * removed and reordered pages are found, changed lines boxed on the rendered pages. The visual mode
 * renders both pages and compares pixels; OCR reads scanned pages that have no text layer.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import type { OpResult } from '@/lib/compare/ops';
import type { PdfLine } from '@/lib/compare/document';
import type { TextResult } from '@/lib/compare/text';
import { summarizePdf } from '@/lib/compare/summary';
import { ToolbarSegment } from '@/components/tools/Editor';
import { smallButton } from '@/components/tools/PanelControls';
import { run } from '../worker/client';
import { DiffList, Empty, StatusBadge, num, type Input } from './kit';
import { useJob, type Outcome } from './useJob';
import { ViewBar } from './TextView';
import { diffSection, makeReport } from './reportParts';
import { imgUrl, openPdfDoc, renderPage, sameSize, type PdfDoc } from './raster';

export interface PdfSettings {
  view: 'pages' | 'text' | 'props';
  overlay: 'text' | 'visual';
  threshold: number;
}

export const defaultPdfSettings = (): PdfSettings => ({ view: 'pages', overlay: 'text', threshold: 0.1 });

type R = OpResult<'pdf'>;

const SCALE = 1.5;

/** A rendered page with boxes over the changed lines. */
const PageImage = ({ doc, n, boxes, tone, label }: { doc: PdfDoc | null; n?: number; boxes: PdfLine[]; tone: 'add' | 'del'; label: string }) => {
  const [url, setUrl] = useState<{ src: string; w: number; h: number } | null>(null);
  useEffect(() => {
    let off = false;
    let made = '';
    if (!doc || !n) return;
    renderPage(doc, n, SCALE)
      .then(async (r) => {
        made = await imgUrl(r.img);
        if (!off) setUrl({ src: made, w: r.img.width, h: r.img.height });
      })
      .catch(() => undefined);
    return () => {
      off = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [doc, n]);
  if (!n) return <div className="grid h-full place-items-center rounded-lg border-2 border-dashed border-gray-200 text-sm text-gray-400 dark:border-white/10">No page</div>;
  if (!url) return <div className="grid aspect-[3/4] place-items-center rounded-lg bg-gray-50 text-sm text-gray-400 dark:bg-white/5">Drawing page {n}…</div>;
  return (
    <figure className="relative">
      <img src={url.src} alt={`${label}, page ${n}`} className="w-full rounded-lg border border-gray-200 dark:border-white/10" />
      {boxes.map((b, i) => (
        <span
          key={i}
          className={cn('absolute rounded-sm border', tone === 'add' ? 'border-[#16a34a] bg-[#16a34a]/15' : 'border-[#dc2626] bg-[#dc2626]/15')}
          style={{ left: `${((b.x * SCALE - 2) / url.w) * 100}%`, top: `${((b.y * SCALE - 2) / url.h) * 100}%`, width: `${((b.w * SCALE + 4) / url.w) * 100}%`, height: `${((b.h * SCALE + 4) / url.h) * 100}%` }}
          title={b.text}
        />
      ))}
      <figcaption className="mt-1 text-center text-xs text-gray-500">
        {label} · page {n}
      </figcaption>
    </figure>
  );
};

/** Pixel differences of two rendered pages. */
const VisualPair = ({ da, db, na, nb, threshold }: { da: PdfDoc; db: PdfDoc; na: number; nb: number; threshold: number }) => {
  const [out, setOut] = useState<{ url: string; percent: number; regions: number; ssim: number } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let off = false;
    let made = '';
    (async () => {
      const [ra, rb] = await Promise.all([renderPage(da, na, SCALE), renderPage(db, nb, SCALE)]);
      const [ia, ib] = sameSize(ra.img, rb.img);
      const r = await run('pixels', [ia, ib, { threshold, ignoreAA: true }, 'highlight'], { timeout: 60_000 });
      made = await imgUrl({ width: r.width, height: r.height, data: r.image });
      if (!off) setOut({ url: made, percent: r.percent, regions: r.regions.length, ssim: r.ssim });
    })().catch((e: Error) => !off && setErr(e.message));
    return () => {
      off = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [da, db, na, nb, threshold]);
  if (err) return <p className="p-3 text-sm text-red-600">{err}</p>;
  if (!out) return <Empty title="Comparing pixels…" />;
  return (
    <figure>
      <img src={out.url} alt={`Pixel differences between page ${na} and page ${nb}`} className="mx-auto max-w-full rounded-lg border border-gray-200 dark:border-white/10" />
      <figcaption className="mt-1 text-center text-xs text-gray-500">
        {out.percent.toFixed(2)}% of pixels differ · {out.regions} regions · structural similarity {(out.ssim * 100).toFixed(1)}%
      </figcaption>
    </figure>
  );
};

/** Reads a page's pixels with OCR (Tesseract, English). The language model downloads once; the page stays here. */
const ocrPage = async (doc: PdfDoc, n: number, progress: (p: number) => void) => {
  const { createWorker } = await import('tesseract.js');
  const w = await createWorker('eng', 1, { logger: (m: { status: string; progress: number }) => m.status === 'recognizing text' && progress(Math.round(m.progress * 100)) });
  try {
    const { canvas } = await renderPage(doc, n, 2);
    const { data } = await w.recognize(canvas);
    return data.text;
  } finally {
    await w.terminate();
  }
};

export const PdfView = ({ a, b, s, set, onOutcome }: { a: Input; b: Input; s: PdfSettings; set: (p: Partial<PdfSettings>) => void; onOutcome: (o: Outcome | null) => void }) => {
  const both = !!a.bytes && !!b.bytes;
  const job = useJob((signal) => (both ? run('pdf', [a.bytes!, b.bytes!, { maxPages: 500 }], { signal, timeout: 180_000 }) : null), [a.bytes, b.bytes], 100);
  const r = job.result as R | null;
  const [docs, setDocs] = useState<[PdfDoc | null, PdfDoc | null]>([null, null]);
  const [sel, setSel] = useState(0);
  const [ocr, setOcr] = useState<{ busy: boolean; progress: number; result: TextResult | null; error: string }>({ busy: false, progress: 0, result: null, error: '' });
  const docRef = useRef(docs);
  docRef.current = docs;

  useEffect(() => {
    let off = false;
    if (!both) return;
    Promise.all([openPdfDoc(a.bytes!), openPdfDoc(b.bytes!)])
      .then((d) => !off && setDocs(d))
      .catch(() => undefined);
    return () => {
      off = true;
      void docRef.current[0]?.destroy();
      void docRef.current[1]?.destroy();
      setDocs([null, null]);
    };
  }, [a.bytes, b.bytes, both]);

  useEffect(() => {
    setSel(Math.max(0, r?.matches.findIndex((m) => m.status !== 'same') ?? 0));
    setOcr({ busy: false, progress: 0, result: null, error: '' });
  }, [r]);
  useEffect(() => setOcr({ busy: false, progress: 0, result: null, error: '' }), [sel]);

  const page = r?.pages[sel];
  const pa = useMemo(() => r?.a.pages.find((p) => p.n === page?.match.a), [r, page]);
  const pb = useMemo(() => r?.b.pages.find((p) => p.n === page?.match.b), [r, page]);
  const scanned = (pa && !pa.hasText) || (pb && !pb.hasText);

  useEffect(() => {
    if (!r) return onOutcome(null);
    const summary = summarizePdf(r.matches, r.text);
    onOutcome({
      summary,
      report: () =>
        makeReport({
          mode: 'PDF comparison',
          nameA: a.name,
          nameB: b.name,
          summary,
          settings: [r.a.limited || r.b.limited ? 'Only the first 500 pages were read' : 'All pages read', 'Text compared; layout and pictures are not part of the text comparison'],
          sections: [
            { kind: 'table', title: 'Pages', head: ['First file page', 'Second file page', 'Status', 'Text similarity'], rows: r.matches.map((m) => [m.a ?? '', m.b ?? '', m.status, m.similarity >= 0 ? `${Math.round(m.similarity * 100)}%` : '']) },
            { kind: 'table', title: 'Properties', head: ['Property', 'First', 'Second'], rows: [...new Set([...Object.keys(r.a.meta), ...Object.keys(r.b.meta)])].map((k) => [k, r.a.meta[k] ?? '', r.b.meta[k] ?? '']) },
            diffSection(r.text.rows, a.name, b.name, 'Text'),
          ],
        }),
      extras: [
        { label: 'Text of the first PDF', name: `${a.name.replace(/\.pdf$/i, '')}.txt`, type: 'text/plain', make: () => r.textA },
        { label: 'Text of the second PDF', name: `${b.name.replace(/\.pdf$/i, '')}.txt`, type: 'text/plain', make: () => r.textB },
        { label: 'Text diff (.diff)', name: 'pdf-text.diff', type: 'text/x-diff', make: () => run('patch', [r.textA, r.textB, { nameA: a.name, nameB: b.name }]) },
      ],
      footer: `${r.a.numPages} → ${r.b.numPages} pages · ${num(r.matches.filter((m) => m.status !== 'same').length)} differ${job.ms ? ` · ${job.ms} ms` : ''}`,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r]);

  if (!both) return <Empty title="Choose two PDF files">Text is compared page by page, and inserted or moved pages are found. Turn on the visual mode to compare how pages look.</Empty>;
  if (job.error) return <Empty title="Could not read a PDF">{job.error}</Empty>;
  if (!r) return <Empty title="Reading the PDFs…" />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewBar>
        <ToolbarSegment
          label="View"
          value={s.view}
          onChange={(v) => set({ view: v })}
          options={[
            { value: 'pages', label: 'Pages' },
            { value: 'text', label: 'All text' },
            { value: 'props', label: 'Properties' },
          ]}
        />
        {s.view === 'pages' && (
          <ToolbarSegment
            label="Compare"
            value={s.overlay}
            onChange={(v) => set({ overlay: v })}
            options={[
              { value: 'text', label: 'Text' },
              { value: 'visual', label: 'Visual' },
            ]}
          />
        )}
        <span className="flex-1" />
        {(r.a.limited || r.b.limited) && <span className="text-xs text-amber-600">First 500 pages</span>}
      </ViewBar>
      <div className="min-h-0 flex-1">
        {s.view === 'text' ? (
          r.text.stats.exact ? <Empty title="Same text">Every page has the same text.</Empty> : <DiffList rows={r.text.rows} layout="split" context={2} label="PDF text" />
        ) : s.view === 'props' ? (
          <table className="m-3 text-[13px]">
            <tbody>
              {[...new Set([...Object.keys(r.a.meta), ...Object.keys(r.b.meta)])].map((k) => (
                <tr key={k} className="border-t border-gray-100 align-top dark:border-white/10">
                  <th className="py-1.5 pr-4 text-left font-medium text-gray-500">{k}</th>
                  <td className={cn('py-1.5 pr-4', r.a.meta[k] !== r.b.meta[k] && 'text-[#b91c1c] dark:text-[#f87171]')}>{r.a.meta[k] ?? '—'}</td>
                  <td className={cn('py-1.5', r.a.meta[k] !== r.b.meta[k] && 'text-[#15803d] dark:text-[#4ade80]')}>{r.b.meta[k] ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="flex h-full min-h-0">
            <ul className="w-44 shrink-0 overflow-auto border-r border-gray-100 p-1 dark:border-white/10" aria-label="Pages">
              {r.matches.map((m, i) => (
                <li key={i}>
                  <button type="button" onClick={() => setSel(i)} aria-current={i === sel} className={cn('flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[13px]', i === sel ? 'bg-ft-lilac text-ft-purple dark:bg-ft-purple/20' : 'hover:bg-ft-mist dark:hover:bg-white/5')}>
                    <span className="tabular-nums">
                      {m.a ?? '–'} ↔ {m.b ?? '–'}
                    </span>
                    <StatusBadge status={m.status} />
                  </button>
                </li>
              ))}
            </ul>
            <div className="min-w-0 flex-1 overflow-auto p-3">
              {page && (
                <>
                  {scanned && (
                    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                      This page has no text layer (a scan or a picture).
                      {page.match.a && page.match.b && docs[0] && docs[1] && (
                        <button
                          type="button"
                          className={smallButton}
                          disabled={ocr.busy}
                          onClick={async () => {
                            setOcr({ busy: true, progress: 0, result: null, error: '' });
                            try {
                              const prog = (p: number) => setOcr((o) => ({ ...o, progress: p }));
                              const ta = pa?.hasText ? pa.text : await ocrPage(docs[0]!, page.match.a!, prog);
                              const tb = pb?.hasText ? pb.text : await ocrPage(docs[1]!, page.match.b!, prog);
                              const result = await run('text', [ta, tb, { rules: { ...(await import('@/lib/compare/rules')).defaultRules(), whitespace: true, blankLines: true } }]);
                              setOcr({ busy: false, progress: 100, result, error: '' });
                            } catch (e) {
                              setOcr({ busy: false, progress: 0, result: null, error: (e as Error).message || 'OCR failed' });
                            }
                          }}
                        >
                          {ocr.busy ? `Reading… ${ocr.progress}%` : 'Read text with OCR'}
                        </button>
                      )}
                      <span className="text-xs">OCR downloads its English model the first time; your pages stay on this device.</span>
                    </div>
                  )}
                  {ocr.error && <p className="mb-2 text-sm text-red-600">{ocr.error}</p>}
                  {ocr.result && (
                    <div className="mb-3 h-64 rounded-lg border border-gray-100 dark:border-white/10">
                      <DiffList rows={ocr.result.rows} layout="split" context={2} label="Text read with OCR" />
                    </div>
                  )}
                  {s.overlay === 'visual' && docs[0] && docs[1] && page.match.a && page.match.b ? (
                    <VisualPair key={`${page.match.a}-${page.match.b}-${s.threshold}`} da={docs[0]} db={docs[1]} na={page.match.a} nb={page.match.b} threshold={s.threshold} />
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <PageImage key={`a${page.match.a}`} doc={docs[0]} n={page.match.a} boxes={page.boxesA} tone="del" label={a.name} />
                      <PageImage key={`b${page.match.b}`} doc={docs[1]} n={page.match.b} boxes={page.boxesB} tone="add" label={b.name} />
                    </div>
                  )}
                  {page.text && !page.text.stats.exact && s.overlay === 'text' && (
                    <div className="mt-3 h-72 rounded-lg border border-gray-100 dark:border-white/10">
                      <DiffList rows={page.text.rows} layout="split" context={1} label="Page text" />
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
