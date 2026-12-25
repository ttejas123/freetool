'use client';

import { useEffect, useRef } from 'react';
import { ArrowUpRight, Github, Linkedin, Twitter } from 'lucide-react';
import { toolRegistry } from '@/tools/toolRegistry';
import { useInView } from '@/hooks/useInView';

/*
 * /about: the same quiet, editorial style as /contact. A large statement, the story as plain
 * paragraphs, what we believe as a few large lines between hairlines, and two closing actions.
 * Ink on white (white on near-black in dark mode); the tool count comes from the registry.
 *
 * "How it started" and "What we believe" stack on scroll (open sections, no box): both stick under the header, the
 * beliefs card slides up over the story card, which shrinks and dims a little as it is covered.
 * Inside the beliefs card the heading rises from below and the list slides in from the right.
 */

const ink = 'text-gray-900 dark:text-white';
const muted = 'text-gray-500 dark:text-gray-400';
const hairline = 'border-gray-200 dark:border-white/10';

/*
 * The team. To add a photo, put it in public/images/team/ and set `photo` (e.g. '/images/team/tejas.jpg');
 * portrait 4:5 works best (at least 800 × 1000). Without a photo the tile shows the person's initials.
 * Add links as { x, github, linkedin }; only the ones given are shown.
 */
type Member = {
  name: string;
  role: string;
  tone: string;
  photo?: string;
  links?: { x?: string; github?: string; linkedin?: string };
};

const TEAM: Member[] = [
  {
    name: 'Tejas Thakare',
    role: 'Founder · Senior Software Engineer',
    tone: 'bg-ft-lavender',
    photo: '/images/team/tejas.jpg',
    links: {
      x: 'https://twitter.com/tejasthakare73',
      github: 'https://github.com/ttejas123',
      linkedin: 'https://www.linkedin.com/in/tejas-thakare-041281152/',
    },
  },
  { name: 'Khushboo Yadav', role: 'Software Engineer', tone: 'bg-ft-lime', photo: '/images/team/khushboo.jpg' },
  { name: 'Sneha Thakare', role: 'Designer', tone: 'bg-ft-pink', photo: '/images/team/sneha.jpg' },
];

const SOCIAL = [
  { key: 'x', label: 'X', icon: Twitter },
  { key: 'github', label: 'GitHub', icon: Github },
  { key: 'linkedin', label: 'LinkedIn', icon: Linkedin },
] as const;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

/** One person: a tall picture (photo or initials), then name, role and social icons. */
const Person = ({ m, delay }: { m: Member; delay: number }) => {
  const ref = useInView({ threshold: 0.15 });
  return (
    <li ref={ref as React.RefObject<HTMLLIElement>} className="on-scroll group" style={{ transitionDelay: `${delay}ms` }}>
      <div className={`relative aspect-[4/5] rounded-[18px] overflow-hidden ${m.tone}`}>
        {m.photo ? (
          <img
            src={m.photo}
            alt={m.name}
            loading="lazy"
            className="absolute inset-0 w-full h-full object-cover object-top grayscale transition-[transform,filter] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:grayscale-0 group-focus-within:grayscale-0 group-hover:scale-[1.03]"
          />
        ) : (
          <span
            aria-hidden="true"
            className="absolute inset-0 flex items-center justify-center text-[clamp(4rem,9vw,7rem)] font-light tracking-[-0.06em] text-ft-ink/80 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.04]"
          >
            {initials(m.name)}
          </span>
        )}
      </div>
      <div className="mt-5">
        <p className={`text-2xl md:text-[28px] font-light tracking-[-0.03em] leading-tight ${ink}`}>{m.name}</p>
        <p className={`mt-1 text-[15px] ${muted}`}>{m.role}</p>
        {m.links && (
          <ul className="flex items-center gap-1 mt-3 -ml-2" aria-label={`${m.name} elsewhere`}>
            {SOCIAL.filter((s) => m.links?.[s.key]).map(({ key, label, icon: Icon }) => (
              <li key={key}>
                <a
                  href={m.links![key]}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${m.name} on ${label}`}
                  className={`w-9 h-9 rounded-full flex items-center justify-center ${muted} hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/10 transition-colors`}
                >
                  <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
};

const BELIEFS = [
  {
    title: 'It runs in your browser.',
    line: 'Most tools work entirely on your device. Your files and text are not uploaded, stored or used to train anything.',
  },
  {
    title: 'It stays free.',
    line: 'No sign-up, no trial, no paywall halfway through a task. Useful tools should be there when you need them.',
  },
  {
    title: 'It gets out of the way.',
    line: 'Open a tool and start. Clear screens, sensible defaults and fast results, even on a slow connection.',
  },
  {
    title: 'It keeps getting better.',
    line: 'New tools and improvements come from what people ask for. If something is missing, we want to hear about it.',
  },
];

/* Open sections (no box): a solid page-colour background so the covered text doesn't show through. */
const card = 'sticky bg-white dark:bg-[#050505] overflow-x-clip';

/** Shrinks and dims the story card as the beliefs card slides over it (skipped under reduced motion). */
const useStack = () => {
  const under = useRef<HTMLElement>(null);
  const over = useRef<HTMLElement>(null);
  useEffect(() => {
    const a = under.current;
    const b = over.current;
    if (!a || !b || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (ra.bottom - rb.top) / ra.height));
      a.style.transform = `scale(${1 - 0.05 * p})`;
      a.style.opacity = String(1 - 0.35 * p);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);
  return { under, over };
};

/** A closing action: large light title, short note, and an arrow that turns on hover. */
const Action = ({ href, title, note }: { href: string; title: string; note: string }) => (
  <a href={href} className={`group flex items-start justify-between gap-6 py-8 border-t ${hairline}`}>
    <span>
      <span className={`block text-3xl md:text-5xl font-light tracking-[-0.04em] leading-tight ${ink}`}>{title}</span>
      <span className={`block mt-2 text-[15px] md:text-base ${muted}`}>{note}</span>
    </span>
    <span
      className="w-12 h-12 md:w-14 md:h-14 shrink-0 rounded-full bg-ft-ink text-white dark:bg-white dark:text-ft-ink flex items-center justify-center transition-transform duration-500 group-hover:rotate-45"
      aria-hidden="true"
    >
      <ArrowUpRight className="w-5 h-5" />
    </span>
  </a>
);

export const About = () => {
  const count = toolRegistry.length;
  const { under, over } = useStack();
  const beliefsTitle = useInView({ threshold: 0.2 });
  const beliefsList = useInView({ threshold: 0.15 });

  return (
    <div className="pt-28 md:pt-40 pb-28 md:pb-40">
      <div className="container mx-auto px-6">
        {/* Statement */}
        <section className="max-w-5xl">
          <h1 className={`mt-6 text-[clamp(3rem,8vw,7.5rem)] font-light tracking-[-0.055em] leading-[0.92] ${ink}`}>
            Small tools,
            <br />
            made with care.
          </h1>
          <p className={`mt-10 max-w-2xl text-xl md:text-2xl font-light leading-[1.45] tracking-[-0.015em] ${muted}`}>
            FreeTool is a growing set of free tools for everyday work with text, data, images and documents. Fast,
            private, and ready the moment you open them.
          </p>
        </section>

        {/* Story + beliefs: stacking cards */}
        <div className="mt-24 md:mt-40 flex flex-col gap-24 md:gap-40">
          <section
            ref={under as React.RefObject<HTMLElement>}
            className={`${card} top-[calc(var(--header-offset,64px)+16px)] origin-top will-change-transform grid lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] gap-6 lg:gap-24 py-6`}
          >
            <h2 className={`text-sm ${muted} lg:pt-3`}>How it started</h2>
            <div className={`space-y-6 md:space-y-8 text-2xl md:text-[32px] font-light leading-[1.35] tracking-[-0.025em] ${ink}`}>
              <p>
                FreeTool began as a small personal project by Tejas Thakare: a few utilities to stop doing the same
                tedious tasks by hand.
              </p>
              <p className={muted}>
                Each tool solved one real problem, and the collection kept growing. Today it covers formatting and
                comparing code, converting data, editing images and working with PDFs, all in the browser.
              </p>
              <p className={muted}>
                Alongside the tools, we work as a small studio, building websites, stores and apps for people who want
                the same care in their own product.
              </p>
            </div>
          </section>

          <section
            ref={over as React.RefObject<HTMLElement>}
            className={`${card} top-[calc(var(--header-offset,64px)+16px)] grid lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] gap-6 lg:gap-24 py-6`}
          >
            <h2 ref={beliefsTitle as React.RefObject<HTMLHeadingElement>} className={`on-scroll text-sm ${muted} lg:pt-10`}>
              What we believe
            </h2>
            <ul ref={beliefsList as React.RefObject<HTMLUListElement>} className="slide-in-right">
              {BELIEFS.map((b) => (
                <li
                  key={b.title}
                  className={`grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 md:gap-10 py-8 border-t ${hairline}`}
                >
                  <p className={`text-2xl md:text-[32px] font-light tracking-[-0.03em] leading-tight ${ink}`}>{b.title}</p>
                  <p className={`text-base md:text-lg leading-relaxed ${muted} md:pt-1`}>{b.line}</p>
                </li>
              ))}
              <li className={`border-t ${hairline}`} aria-hidden="true" />
            </ul>
          </section>
        </div>

        {/* Team */}
        <section className="mt-24 md:mt-40 grid lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] gap-6 lg:gap-24">
          <h2 className={`text-sm ${muted} lg:pt-1`}>The team</h2>
          <ul className="grid sm:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-12">
            {TEAM.map((m, i) => (
              <Person key={m.name} m={m} delay={i * 120} />
            ))}
          </ul>
        </section>

        {/* Count */}
        <section className="mt-24 md:mt-40">
          <a href="/tools" className="group inline-flex items-end gap-4 md:gap-6">
            <span className={`text-[clamp(5rem,16vw,14rem)] font-light tracking-[-0.06em] leading-[0.8] ${ink}`}>{count}</span>
            <span className={`pb-2 md:pb-4 text-xl md:text-3xl font-light tracking-[-0.02em] leading-tight ${ink}`}>
              tools,
              <br />
              <span className={muted}>and counting</span>
            </span>
            <ArrowUpRight
              className={`mb-3 md:mb-5 w-7 h-7 md:w-9 md:h-9 shrink-0 ${ink} transition-transform duration-500 group-hover:rotate-45`}
              aria-hidden="true"
            />
          </a>
        </section>

        {/* Closing actions */}
        <section className="mt-24 md:mt-40 grid lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] gap-6 lg:gap-24">
          <h2 className={`text-sm ${muted} lg:pt-10`}>Get in touch</h2>
          <div>
            <Action href="/contact" title="Missing a tool?" note="Tell us what you need and we'll try to build it." />
            <Action href="/services" title="Work with the studio" note="Websites, stores, apps and custom tools." />
            <div className={`border-t ${hairline}`} />
          </div>
        </section>
      </div>
    </div>
  );
};
