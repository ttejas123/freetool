'use client';

/*
 * The PDF as it will be, drawn with PDF.js (Apache-2.0) page by page as you scroll. A new version
 * replaces each page only once it is drawn, so editing does not make the pages flash. Reports the
 * page in view (for sending one page to OCR).
 */
import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Loader2 } from 'lucide-react';
import { renderLarge } from '../../merge-pdf/ui/pdf';

const Page = ({ doc, index, onVisible }: { doc: PDFDocumentProxy; index: number; onVisible: (i: number) => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [aspect, setAspect] = useState(0.707);
  const seen = useRef(false);

  // the page in view, for "send this page"
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && e.intersectionRatio > 0.5 && onVisible(index)), { threshold: [0.5] });
    io.observe(el);
    return () => io.disconnect();
  }, [index, onVisible]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let live = true;
    void doc.getPage(index + 1).then((p) => {
      const vp = p.getViewport({ scale: 1 });
      if (live) setAspect(vp.width / vp.height);
    });
    const draw = () =>
      void renderLarge(doc, index, 1100).then((u) => {
        if (live)
          setUrl((old) => {
            if (old) URL.revokeObjectURL(old);
            return u;
          });
        else URL.revokeObjectURL(u);
      });
    // pages already shown are drawn again at once; others when they come near
    if (seen.current) {
      draw();
      return () => {
        live = false;
      };
    }
    const io = new IntersectionObserver(
      (es) => {
        if (!es.some((e) => e.isIntersecting)) return;
        io.disconnect();
        seen.current = true;
        draw();
      },
      { rootMargin: '800px' },
    );
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
    };
  }, [doc, index]);

  useEffect(
    () => () => {
      setUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return null;
      });
    },
    [],
  );

  return (
    <figure className="mx-auto w-full max-w-[760px]">
      <div ref={ref} className="relative w-full overflow-hidden rounded-lg bg-white ring-1 ring-gray-200 dark:ring-white/15" style={{ aspectRatio: String(aspect) }}>
        {url ? <img src={url} alt={`Page ${index + 1}`} className="absolute inset-0 h-full w-full" /> : <span className="absolute inset-0 animate-pulse bg-ft-mist dark:bg-white/5" />}
      </div>
      <figcaption className="mt-1.5 text-center text-[12px] tabular-nums text-gray-500 dark:text-gray-400">{index + 1}</figcaption>
    </figure>
  );
};

export const PagesPreview = ({ doc, busy, error, onPage }: { doc: PDFDocumentProxy | null; busy: boolean; error: string | null; onPage?: (i: number) => void }) => {
  const visible = useRef<(i: number) => void>(() => {});
  useEffect(() => {
    visible.current = (i) => onPage?.(i);
  });
  const [report] = useState(() => (i: number) => visible.current(i));
  return (
    <div className="absolute inset-0 overflow-y-auto overscroll-contain p-4 sm:p-8">
      {busy && (
        <span className="pointer-events-none sticky top-0 z-10 float-right -mt-2 mr-[-8px] inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-[12px] font-medium text-gray-600 ring-1 ring-gray-200 dark:bg-gray-900/90 dark:text-gray-300 dark:ring-white/15" role="status">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Updating
        </span>
      )}
      {error ? (
        <div className="grid h-full place-items-center p-6 text-center text-sm text-red-600 dark:text-red-300" role="alert">
          {error}
        </div>
      ) : doc ? (
        <div className="grid gap-6">
          {Array.from({ length: doc.numPages }, (_, i) => (
            <Page key={i} doc={doc} index={i} onVisible={report} />
          ))}
        </div>
      ) : (
        <div className="grid h-full place-items-center text-sm text-gray-500 dark:text-gray-400">
          <span className="inline-flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            Making the preview…
          </span>
        </div>
      )}
    </div>
  );
};
