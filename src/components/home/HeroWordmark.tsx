'use client';

import { useEffect, useRef } from 'react';
import { HEADER_LOGO_ID } from '../ui/Logo';

/*
 * The hero's big "FREETOOL" title and tagline (passed as children). They stay put; once
 * both have scrolled up past the header, the header's bird turns into the complete logo
 * (data-merged 0 → 1, animated by CSS). Scrolling back up turns it back into the bird.
 */
export const HeroWordmark = ({ children }: { children: React.ReactNode }) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    const logo = document.getElementById(HEADER_LOGO_ID);
    if (!el || !logo) return;
    const header = logo.closest('header');

    const io = new IntersectionObserver(
      ([entry]) => {
        // "passed" = the title + tagline are entirely above the header's bottom edge
        const passed = !entry.isIntersecting && entry.boundingClientRect.top < 0;
        const next = passed ? '1' : '0';
        if (logo.dataset.merged === next) return;
        logo.dataset.merged = next;
        // the header waits a little past this point before it hides, so the merge is seen
        if (passed) logo.dataset.mergedAt = String(window.scrollY);
      },
      { rootMargin: `-${header?.offsetHeight ?? 64}px 0px 0px 0px` }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      logo.dataset.merged = '1';
      delete logo.dataset.mergedAt;
    };
  }, []);

  return <div ref={ref}>{children}</div>;
};

/** The big "FREETOOL" title itself. */
export const HeroTitle = () => (
  <div
    aria-hidden="true"
    className="font-light text-gray-900 dark:text-white leading-none tracking-[0.32em] pl-[0.32em] text-[clamp(2.6rem,9vw,8.5rem)] anim-fade-up anim-delay-0"
  >
    FREETOOL
  </div>
);
