'use client';

/* The finished PDF, opened again with PDF.js and drawn page by page as you scroll. */
import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { renderLarge } from './pdf';

const PreviewPage = ({ doc, index, width }: { doc: PDFDocumentProxy; index: number; width: number }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [aspect, setAspect] = useState(0.77);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let live = true;
    let made: string | null = null;
    void doc.getPage(index + 1).then((p) => {
      const vp = p.getViewport({ scale: 1 });
      if (live) setAspect(vp.width / vp.height);
    });
    const io = new IntersectionObserver(
      (es) => {
        if (!es.some((e) => e.isIntersecting)) return;
        io.disconnect();
        void renderLarge(doc, index, width).then((u) => {
          made = u;
          if (live) setUrl(u);
          else URL.revokeObjectURL(u);
        });
      },
      { rootMargin: '600px' },
    );
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
      if (made) URL.revokeObjectURL(made);
    };
  }, [doc, index, width]);
  return (
    <figure className="mx-auto w-full max-w-[720px]">
      <div ref={ref} className="relative w-full overflow-hidden rounded-lg bg-white ring-1 ring-gray-200 dark:ring-white/15" style={{ aspectRatio: String(aspect) }}>
        {url ? <img src={url} alt={`Page ${index + 1}`} className="absolute inset-0 h-full w-full" /> : <span className="absolute inset-0 animate-pulse bg-ft-mist dark:bg-white/5" />}
      </div>
      <figcaption className="mt-1.5 text-center text-[12px] tabular-nums text-gray-500 dark:text-gray-400">{index + 1}</figcaption>
    </figure>
  );
};

export const Preview = ({ doc }: { doc: PDFDocumentProxy }) => (
  <div className="absolute inset-0 overflow-y-auto overscroll-contain p-4 sm:p-8">
    <div className="grid gap-6">
      {Array.from({ length: doc.numPages }, (_, i) => (
        <PreviewPage key={i} doc={doc} index={i} width={1100} />
      ))}
    </div>
  </div>
);
