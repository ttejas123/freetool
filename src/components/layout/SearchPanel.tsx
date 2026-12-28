'use client';

import { useLayoutEffect, useRef } from 'react';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import type { RegistryTool } from '@/tools/toolRegistry';
import type { SearchOutcome } from '@/utils/search';

/*
 * The big panel under the header while the search box is in use. On phones it fills the screen from the
 * header down; from md up it takes 40% of the screen height, full width: ideas to try on the left, tools on the right. The box itself stays in AppLayout.
 */

const EXAMPLES = ['my photo is too big to email', 'get text from a picture', 'combine pdf files into one', 'make a qr code for my link', 'create a strong password'];

/** Text with the words that matched the search marked. */
export const Highlighted = ({ text, isHit }: { text: string; isHit: SearchOutcome['isHit'] }) => (
  <>
    {text.split(/([\p{L}\p{N}]+)/u).map((part, i) =>
      i % 2 && isHit(part) ? (
        <mark key={i} className="rounded-sm bg-ft-lime px-0.5 text-ft-ink">
          {part}
        </mark>
      ) : (
        part
      ),
    )}
  </>
);

/** "Showing results for …" after a spelling fix. */
export const CorrectedNote = ({ corrected, className = '' }: { corrected: string | null; className?: string }) =>
  corrected ? (
    <p className={`text-sm text-gray-500 dark:text-gray-400 ${className}`}>
      Showing results for <strong className="font-semibold text-ft-purple dark:text-ft-violet">{corrected}</strong>
    </p>
  ) : null;

const firstSentence = (html: string) => {
  const text = html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  const end = text.search(/[.!?](\s|$)/);
  return end > 0 ? text.slice(0, end + 1) : text;
};

export const SEARCH_LIST_ID = 'header-search-results';
export const searchOptionId = (i: number) => `header-search-option-${i}`;

export const SearchPanel = ({
  query,
  tools,
  outcome,
  active,
  onActive,
  onExample,
  onClose,
}: {
  query: string;
  tools: RegistryTool[];
  outcome: SearchOutcome;
  /** Index of the tool picked with the arrow keys, or -1. */
  active: number;
  onActive: (i: number) => void;
  onExample: (text: string) => void;
  onClose: () => void;
}) => {
  const searching = !!query.trim();

  // The header's height changes as the page scrolls, so measure where the panel starts and let it run to
  // the bottom of the screen (used on phones; --panel-top feeds the height below).
  const panelRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const measure = () => el.style.setProperty('--panel-top', `${Math.max(0, el.getBoundingClientRect().top)}px`);
    measure();
    const header = el.closest('header');
    const ro = header ? new ResizeObserver(measure) : null;
    if (header) ro!.observe(header);
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    // On phones the panel covers the page, so the page behind it should not scroll.
    const phone = window.matchMedia('(max-width: 767px)').matches;
    const before = document.body.style.overflow;
    if (phone) document.body.style.overflow = 'hidden';
    return () => {
      if (phone) document.body.style.overflow = before;
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, []);

  return (
    <>
      {/* dims the page below; a click there closes the search */}
      <div aria-hidden="true" onClick={onClose} className="absolute inset-x-0 top-full h-screen bg-black/30" />
      <div
        ref={panelRef}
        data-search-panel
        className="absolute inset-x-0 top-full h-[calc(100dvh-var(--panel-top,72px))] md:h-[40dvh] md:min-h-[300px] md:max-h-[calc(100dvh-80px)] flex border-t border-gray-100 dark:border-white/10 bg-white dark:bg-[#0A0A0A] shadow-2xl"
      >
        <aside className="hidden lg:flex w-[300px] shrink-0 flex-col gap-1 overflow-y-auto border-r border-gray-100 dark:border-white/10 p-6">
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-ft-ink dark:text-white">
            <Sparkles className="w-4 h-4 text-ft-purple dark:text-ft-violet" /> Describe what you need
          </h2>
          {EXAMPLES.map((text) => (
            <button
              key={text}
              type="button"
              onClick={() => onExample(text)}
              className="rounded-xl px-3 py-2 text-left text-sm text-gray-600 dark:text-gray-300 hover:bg-ft-mist dark:hover:bg-white/5 hover:text-ft-ink dark:hover:text-white transition-colors"
            >
              “{text}”
            </button>
          ))}
        </aside>

        <div className="flex-1 min-w-0 overflow-y-auto overscroll-contain custom-scrollbar p-4 md:p-6">
          {/* Below lg the side column is hidden, so the same ideas show here as chips until something is typed */}
          {!searching && (
            <div className="lg:hidden mb-6">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ft-ink dark:text-white">
                <Sparkles className="w-4 h-4 text-ft-purple dark:text-ft-violet" /> Describe what you need
              </h2>
              <div className="flex flex-wrap gap-2">
                {EXAMPLES.map((text) => (
                  <button
                    key={text}
                    type="button"
                    onClick={() => onExample(text)}
                    className="rounded-full border border-gray-200 dark:border-white/10 px-3 py-1.5 text-left text-sm text-gray-600 dark:text-gray-300 hover:bg-ft-mist dark:hover:bg-white/5 hover:text-ft-ink dark:hover:text-white transition-colors"
                  >
                    “{text}”
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mb-3 flex items-baseline justify-between gap-4" aria-live="polite">
            {searching && outcome.corrected && tools.length > 0 ? (
              <CorrectedNote corrected={outcome.corrected} />
            ) : (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {!searching ? 'Suggested tools' : tools.length ? `${tools.length} ${tools.length === 1 ? 'tool' : 'tools'} found` : 'No tools found'}
              </p>
            )}
            <a
              href={searching && tools.length ? `/tools?search=${encodeURIComponent(query.trim())}` : '/tools'}
              className="shrink-0 inline-flex items-center gap-1 text-sm font-medium text-ft-purple dark:text-ft-violet hover:underline"
            >
              {searching && tools.length ? 'View all results' : 'All tools'} <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>

          {tools.length > 0 ? (
            <ul id={SEARCH_LIST_ID} role="listbox" aria-label="Tools" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
              {tools.map((tool, i) => (
                <li key={tool.id} role="presentation">
                  <a
                    id={searchOptionId(i)}
                    role="option"
                    aria-selected={i === active}
                    href={`/${tool.path}/`}
                    onMouseEnter={() => onActive(i)}
                    onClick={onClose}
                    className={`flex h-full items-start sm:items-center gap-3 rounded-[14px] border p-3 transition-colors ${
                      i === active ? 'border-ft-purple bg-ft-lilac dark:border-ft-violet dark:bg-ft-purple/20' : 'border-gray-200 dark:border-white/10'
                    }`}
                  >
                    <span className="w-10 h-10 shrink-0 grid place-items-center rounded-[10px] bg-ft-lavender text-ft-ink">
                      <tool.icon className="w-5 h-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ft-ink dark:text-white">
                        <Highlighted text={tool.name} isHit={outcome.isHit} />
                      </span>
                      <span className="block line-clamp-2 sm:line-clamp-1 text-xs text-gray-500 dark:text-gray-400">{firstSentence(tool.description)}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-sm text-gray-600 dark:text-gray-300">
              Try describing the task in other words, or{' '}
              <a href="/contact" className="font-medium text-ft-purple dark:text-ft-violet underline">
                ask us to build it
              </a>
              .
            </p>
          )}
        </div>
      </div>
    </>
  );
};
