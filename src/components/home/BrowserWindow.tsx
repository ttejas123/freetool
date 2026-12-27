'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { toolRegistry } from '@/tools/toolRegistry';
import { recordToolView } from '@/lib/toolStats';
import { PASTELS, PixelatedIcon, SectionHead } from './StudioSections';

/*
 * "Tools that live in your browser.": a browser window with every tool inside as a pixel icon. The tool
 * under the pointer has its address typed in the bar and its name set large below; left alone, the
 * window goes through them by itself. Its icon and the name light up in one of the site's colours. Phones show the first few, with their names.
 */

/** The first icons, and the only ones on phones: something for everyone before the developer tools. */
const FIRST = [
  'image-compressor', 'merge-pdf', 'remove-background', 'qr-generator', 'word-to-pdf', 'speech-to-text', 'image-to-gif', 'password-generator',
  'ocr-tool', 'unit-converter', 'color-palette', 'word-counter', 'json-formatter', 'diff-checker', 'notes-app', 'data-visualizer',
];
const TOOLS = [...toolRegistry].sort((a, b) => (FIRST.indexOf(a.id) + 1 || 99) - (FIRST.indexOf(b.id) + 1 || 99));
const REST_MS = 2600;
/** The colour a tool lights up in; six of them, so no two neighbours match. */
const COLOURS = [...PASTELS, 'bg-ft-orange'];
/** The same for the icons, which only light up from tablets on. */
const LIT = ['md:bg-ft-lavender', 'md:bg-ft-lime', 'md:bg-ft-pink', 'md:bg-ft-sky', 'md:bg-ft-yellow', 'md:bg-ft-orange'];

/** What a tool does in one short line: its description up to the first stop, colon or bracket. */
const pitch = (html: string) => `${html.replace(/<[^>]+>/g, '').trim().split(/[.:;]\s|\s\(|\.$/)[0]}.`;

/** The address, typed letter by letter whenever it changes. */
const Address = ({ path }: { path: string }) => {
  const [typed, setTyped] = useState({ path, chars: path.length });
  const chars = typed.path === path ? typed.chars : 0;
  useEffect(() => {
    if (chars >= path.length) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = setTimeout(() => setTyped({ path, chars: still ? path.length : chars + 1 }), 28);
    return () => clearTimeout(t);
  }, [path, chars]);
  return (
    <span className="truncate">
      <span className="text-gray-500 dark:text-gray-400">freetool.shop/</span>
      {path.slice(0, chars)}
      <span aria-hidden="true" className="task-caret ml-px inline-block h-[1em] w-px align-[-0.12em] bg-current" />
    </span>
  );
};

export const BrowserWindow = () => {
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  const [seen, setSeen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const tool = TOOLS[at];

  useEffect(() => {
    if (!box.current) return;
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.3 });
    io.observe(box.current);
    return () => io.disconnect();
  }, []);

  // left alone, it moves on by itself; the step keeps neighbours from following each other
  useEffect(() => {
    if (held || !seen || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const count = window.matchMedia('(min-width: 768px)').matches ? TOOLS.length : FIRST.length;
    const t = setInterval(() => setAt((n) => (n + 7) % count), REST_MS);
    return () => clearInterval(t);
  }, [held, seen]);

  return (
    <section className="mx-auto max-w-[1920px] px-4 md:px-6 mb-28 md:mb-36">
      <SectionHead
        title={
          <>
            Tools that live
            <br />
            in your browser.
          </>
        }
        text="No logins, no uploads, no ads in your way."
        href="/tools/"
        link="All tools"
      />

      <div
        ref={box}
        onMouseEnter={() => setHeld(true)}
        onMouseLeave={() => setHeld(false)}
        onFocus={() => setHeld(true)}
        onBlur={() => setHeld(false)}
        className="overflow-hidden rounded-[20px] border border-gray-300 dark:border-white/15 text-gray-900 dark:text-white"
      >
        {/* the bar */}
        <div className="flex items-center gap-4 md:gap-6 px-4 md:px-6 h-14 md:h-[68px] border-b border-gray-200 dark:border-white/10">
          <span className="flex gap-2" aria-hidden="true">
            {[0, 1, 2].map((n) => (
              <span key={n} className="w-3 h-3 rounded-full border border-gray-400 dark:border-white/40" />
            ))}
          </span>
          <span className="flex flex-1 min-w-0 items-center h-9 md:h-10 px-4 md:px-5 rounded-full bg-gray-100 dark:bg-white/[0.07] text-sm md:text-base" aria-hidden="true">
            <Address path={tool.path} />
          </span>
        </div>

        {/* the page: every tool */}
        <ul className="grid grid-cols-4 md:grid-cols-13 gap-y-2 md:gap-y-3 px-2 md:px-5 pt-6 md:py-7 pb-4">
          {TOOLS.map((t, i) => (
            <li key={t.id} className={i < FIRST.length ? '' : 'max-md:hidden'}>
              <a
                href={`/${t.path}/`}
                onClick={() => recordToolView(t.id)}
                onMouseEnter={() => setAt(i)}
                onFocus={() => setAt(i)}
                className={`flex flex-col items-center gap-2.5 py-3 md:aspect-[5/4] md:justify-center md:py-0 rounded-2xl transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-current ${
                  i === at ? `md:text-ft-ink ${LIT[i % LIT.length]}` : 'md:text-gray-400 md:dark:text-gray-600'
                }`}
              >
                <PixelatedIcon
                  icon={t.icon}
                  className={`w-9 h-9 md:w-[48%] md:h-auto md:aspect-square transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${i === at ? 'md:scale-[1.12]' : ''}`}
                />
                <span className="md:sr-only px-1 text-center text-xs leading-tight">{t.name}</span>
              </a>
            </li>
          ))}
        </ul>

        {/* the tool being looked at */}
        <a
          href={`/${tool.path}/`}
          onClick={() => recordToolView(tool.id)}
          className={`group hidden md:flex items-end justify-between gap-10 px-6 py-5 text-ft-ink transition-colors duration-500 ${COLOURS[at % COLOURS.length]}`}
        >
          <span className="shrink-0 pb-[0.06em] text-[clamp(2.25rem,3.9vw,4.75rem)] font-light tracking-[-0.055em] leading-[1.05]">{tool.name}</span>
          <span className="flex items-end gap-8">
            <span className="hidden lg:block max-w-[24rem] text-base font-light leading-snug text-right text-ft-ink/75"><span className="line-clamp-2">{pitch(tool.description)}</span></span>
            <ArrowUpRight className="w-8 h-8 shrink-0 transition-transform duration-300 group-hover:rotate-45" strokeWidth={1.25} aria-hidden="true" />
          </span>
        </a>
        <a href="/tools/" className="md:hidden flex items-center justify-between px-5 py-5 border-t border-gray-200 dark:border-white/10 text-xl font-light tracking-[-0.03em]">
          All {TOOLS.length} tools <ArrowUpRight className="w-5 h-5" strokeWidth={1.25} aria-hidden="true" />
        </a>
      </div>
    </section>
  );
};
