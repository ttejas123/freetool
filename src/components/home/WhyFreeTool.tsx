'use client';

import { useEffect, useRef, useState } from 'react';
import { SectionHead } from './StudioSections';

/*
 * "Why we built FreeTool.": a black band across the whole page, in both themes, with what other
 * sites ask for first, as large as the page. Each word is crossed
 * out in turn once in view, and "Done." is what is left (.why-* in index.css).
 */

const ASKED = ['Sign up', 'Upload', 'Pay'];

export const WhyFreeTool = () => {
  const [seen, setSeen] = useState(false);
  const row = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!row.current) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        setSeen(true);
        io.disconnect();
      },
      { threshold: 0.6 }
    );
    io.observe(row.current);
    return () => io.disconnect();
  }, []);

  return (
    <section className="bg-ft-ink text-white mb-28 md:mb-36 pt-12 pb-20 md:pt-16 md:pb-32">
      <div className="mx-auto max-w-[1920px] px-4 md:px-6">
        {/* "dark": the heading in its light-on-black colours */}
        <SectionHead
          className="dark"
          title={
            <>
              Why we built
              <br />
              FreeTool.
            </>
          }
          text="Most sites want your email, your files and your card first. We just give you the tool."
          href="/about/"
          link="About us"
        />

        <div
          ref={row}
          role="img"
          aria-label="No sign up, no upload, no payment. Just done."
          className={`why-row pt-10 md:pt-24 flex flex-col items-start md:flex-row md:items-baseline md:justify-between text-[19vw] md:text-[min(8.7vw,10.6rem)] font-light leading-[1.08] tracking-[-0.06em] whitespace-nowrap ${seen ? 'is-seen' : ''}`}
        >
          {ASKED.map((w, i) => (
            <span key={w} className="relative" style={{ '--i': i } as React.CSSProperties}>
              <span className="why-text">{w}</span>
              <span className="why-strike absolute left-0 right-[-0.06em] top-[0.56em] h-[0.055em] rounded-full bg-ft-orange" />
            </span>
          ))}
          <span className="why-done font-medium">Done.</span>
        </div>
      </div>
    </section>
  );
};
