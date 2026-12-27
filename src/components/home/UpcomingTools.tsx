'use client';

import { useEffect, useRef, useState } from 'react';
import { NotifyForm } from '../roadmap/NotifyForm';
import { SectionHead } from './StudioSections';

/*
 * "Coming soon.": the next tool written as large as the page, with one email field for it. The other
 * coming tools are on /roadmap. When PDF to Word is out, change TOOL_ID, the two words and the label.
 */

const TOOL_ID = 'pdf-to-word';
const word = 'block rounded-[0.2em] px-[0.24em] pt-[0.13em] pb-[0.17em] font-medium text-white';

export const UpcomingTools = () => {
  const [seen, setSeen] = useState(false);
  const [done, setDone] = useState(false);
  const row = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!row.current) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        setSeen(true);
        io.disconnect();
      },
      { threshold: 0.5 }
    );
    io.observe(row.current);
    return () => io.disconnect();
  }, []);

  return (
    <section id="upcoming" className="mx-auto max-w-[1920px] px-4 md:px-6 mb-28 md:mb-36 scroll-mt-24">
      <SectionHead
        title={
          <>
            Coming
            <br />
            soon.
          </>
        }
        text={<>New tools we&rsquo;re making. We&rsquo;ll email you when they&rsquo;re ready.</>}
        href="/roadmap/"
        link="Full roadmap"
      />

      <div
        ref={row}
        role="img"
        aria-label="PDF to Word"
        className={`soon-words flex items-center justify-between overflow-hidden text-[min(14vw,17rem)] leading-none tracking-[-0.06em] ${seen ? '' : 'soon-paused'}`}
      >
        <span className={`${word} bg-ft-orange`}>PDF</span>
        <svg viewBox="0 0 100 60" className="soon-draw w-[0.95em] fill-none stroke-gray-900 dark:stroke-white" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 30H92" pathLength="1" style={{ animationDelay: '200ms' }} />
          <path d="M70 8 93 30 70 52" pathLength="1" style={{ animationDelay: '600ms' }} />
        </svg>
        <span className={`${word} soon-slide bg-blue-600`} style={{ animationDelay: '700ms' }}>
          Word
        </span>
      </div>

      <div className="mt-8 md:mt-14 grid gap-3 md:grid-cols-2 md:gap-x-3">
        <h3 className="text-[clamp(1.75rem,2.7vw,3.25rem)] font-light tracking-[-0.045em] leading-[1.2] text-gray-900 dark:text-white">Our next tool.</h3>
        <div className="min-h-[80px]">
          {done ? (
            <p role="status" className="py-3 text-xl md:text-2xl font-light text-gray-900 dark:text-white anim-fade-up">
              Thank you. We&rsquo;ll write when it&rsquo;s ready.
            </p>
          ) : (
            <NotifyForm toolId={TOOL_ID} line onDone={() => setDone(true)} />
          )}
        </div>
      </div>
    </section>
  );
};
