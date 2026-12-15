'use client';

import { useEffect, useRef } from 'react';
import { HEADER_LOGO_ID } from '../ui/Logo';

/*
 * The hero's big "FREETOOL" title and tagline (passed as children). They stay put; once
 * both have scrolled up past the header, the header's bird turns into the complete logo
 * (--logo-merge 0 → 1, animated by CSS). Scrolling back up turns it back into the bird.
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
        logo.style.setProperty('--logo-merge', passed ? '1' : '0');
      },
      { rootMargin: `-${header?.offsetHeight ?? 64}px 0px 0px 0px` }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      logo.style.setProperty('--logo-merge', '1');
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
