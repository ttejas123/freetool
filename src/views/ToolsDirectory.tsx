'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Copy, PinIcon, Search, X } from 'lucide-react';
import { useInView } from '@/hooks/useInView';
import { toolRegistry, type RegistryTool } from '@/tools/toolRegistry';
import {
  fetchAllToolMetrics,
  getCachedMetrics,
  getPinnedTools,
  getToolMetricsSync,
  recordToolView,
  togglePinTool,
  type ToolMetric,
} from '@/lib/toolStats';
import { toast } from '@/store/toastStore';
import { trackPageView } from '@/lib/analytics';
import { useToolSearch } from '@/utils/searchAi';
import { CorrectedNote } from '@/components/layout/SearchPanel';
import { ArrowDot } from '@/components/home/StudioSections';
import { ToolArt } from '@/components/home/ToolArt';
import { TaskSearch } from '@/components/home/TaskSearch';

/*
 * /tools: every tool as a big illustrated card (the home page's original card design),
 * with category tabs, search (the hero, TaskSearch) and sort. Opened from "+N more tools" on the home page.
 * Once the big category words scroll away, the sticky bar shows the same categories as small tabs.
 */

/** Card tones: the first card is ink, the rest cycle through the pastels. */
const CARD_TONES = ['dark', 'bg-ft-lavender', 'bg-ft-lime', 'bg-ft-pink', 'bg-ft-yellow', 'bg-ft-sky'] as const;
type Tone = (typeof CARD_TONES)[number];
type Sort = 'popular' | 'newest' | 'upvotes';

const ToolCard = React.memo(
  ({
    tool,
    stats,
    tone,
    isPinned,
    onTogglePin,
  }: {
    tool: RegistryTool;
    stats: ToolMetric | undefined;
    tone: Tone;
    isPinned: boolean;
    onTogglePin: (id: string) => void;
  }) => {
    const dark = tone === 'dark';
    const actionBtn = `p-1.5 rounded-full transition-colors ${
      dark ? 'text-white/60 hover:text-white hover:bg-white/10' : 'text-ft-ink/50 hover:text-ft-ink hover:bg-black/5'
    }`;

    return (
      <a
        href={`/${tool.path}/`}
        onClick={() => recordToolView(tool.id)}
        title={`${stats?.views || 0} views · ${stats?.upvotes || 0} upvotes`}
        className={`group relative flex flex-col h-full min-h-[280px] md:min-h-[330px] rounded-[18px] p-6 md:p-7 transition-transform duration-300 hover:-translate-y-1 ${
          dark ? 'bg-ft-ink text-white' : `${tone} text-ft-ink`
        }`}
      >
        <div className="flex items-start justify-end gap-1">
          {/* secondary actions: revealed on hover (always visible when pinned) */}
          <div
            className={`flex items-center transition-opacity ${
              isPinned ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
            }`}
          >
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onTogglePin(tool.id);
              }}
              className={actionBtn}
              aria-label={isPinned ? `Unpin ${tool.name}` : `Pin ${tool.name}`}
            >
              <PinIcon className={`w-3.5 h-3.5 ${isPinned ? 'fill-current' : ''}`} />
            </button>
            <button
              onClick={async (e) => {
                e.preventDefault();
                e.stopPropagation();
                try {
                  await navigator.clipboard.writeText(`${window.location.origin}/${tool.path}`);
                  toast.success('Link copied to clipboard!');
                } catch {
                  toast.error('Failed to copy link');
                }
              }}
              className={actionBtn}
              aria-label={`Copy link for ${tool.name}`}
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>
          <ArrowDot inverted={dark} />
        </div>

        <div className="flex-1 flex items-center justify-center py-8">
          <ToolArt tool={tool} />
        </div>

        <h3 className="text-2xl md:text-[26px] font-medium tracking-[-0.03em] leading-tight flex justify-center text-center">
          {tool.name}
        </h3>
      </a>
    );
  }
);
ToolCard.displayName = 'ToolCard';

/** Slides its child in from the right the first time it scrolls into view. */
const SlideInRight = ({ children, delayMs = 0 }: { children: React.ReactNode; delayMs?: number }) => {
  const ref = useInView({ threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
  return (
    <div ref={ref as React.RefObject<HTMLDivElement>} className="slide-in-right h-full" style={{ transitionDelay: `${delayMs}ms` }}>
      {children}
    </div>
  );
};

export const ToolsDirectory = () => {
  const [category, setCategory] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<Sort>('popular');
  const [metrics, setMetrics] = useState<Record<string, ToolMetric>>({});
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);

  useEffect(() => {
    trackPageView('/tools');
    // client-only data, deferred so hydration matches the server render
    const t = setTimeout(() => {
      setMetrics(getCachedMetrics());
      setPinnedIds(getPinnedTools());
      const params = new URLSearchParams(window.location.search);
      setSearchTerm(params.get('search') ?? '');
      const cat = params.get('category');
      if (cat && toolRegistry.some((tool) => tool.category === cat)) setCategory(cat);
    }, 0);
    fetchAllToolMetrics().then(setMetrics);
    return () => clearTimeout(t);
  }, []);

  const handleTogglePin = (id: string) => {
    try {
      togglePinTool(id);
      setPinnedIds(getPinnedTools());
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'An error occurred');
    }
  };

  const categories = useMemo(
    () =>
      Array.from(new Set(toolRegistry.map((t) => t.category)))
        .map((name) => ({ name, count: toolRegistry.filter((t) => t.category === name).length }))
        .sort((a, b) => b.count - a.count),
    []
  );

  const tabs = [{ name: 'All', count: toolRegistry.length }, ...categories];

  // True once the big category words have gone up behind the header.
  const wordsRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = wordsRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => setStuck(!entry.isIntersecting && entry.boundingClientRect.top < 64),
      { rootMargin: '-64px 0px 0px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Keep the chosen small tab in the middle of its strip.
  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = stripRef.current;
    const tab = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !tab) return;
    const offset = tab.getBoundingClientRect().left - strip.getBoundingClientRect().left;
    strip.scrollBy({ left: offset - (strip.clientWidth - tab.offsetWidth) / 2, behavior: stuck ? 'smooth' : 'auto' });
  }, [category, stuck]);

  /** From the sticky bar: change the list, then go back to its first card. */
  const showFromTop = (change: () => void) => {
    change();
    // after the new list is on the page, whose height may be very different
    requestAnimationFrame(() => document.getElementById('tools-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const outcome = useToolSearch(searchTerm, toolRegistry, !!searchTerm);

  const tools = useMemo(() => {
    const term = searchTerm.trim();
    let list = term ? outcome.results.map((r) => r.tool) : toolRegistry;
    if (category !== 'All') list = list.filter((t) => t.category === category);
    if (term) return list; // keep search relevance order
    // same numbers the cards show: live stats when loaded, otherwise the per-tool fallback
    const stat = (t: RegistryTool) => metrics[t.id] ?? getToolMetricsSync(t.id);
    const views = (t: RegistryTool) => Number(stat(t).views) || 0;
    const upvotes = (t: RegistryTool) => Number(stat(t).upvotes) || 0;
    // tools are appended to the registry as they ship, so a higher index = newer
    const age = new Map(toolRegistry.map((t, i) => [t.id, i]));
    const newer = (a: RegistryTool, b: RegistryTool) => (age.get(b.id) ?? 0) - (age.get(a.id) ?? 0);
    if (sortBy === 'popular')
      return [...list].sort((a, b) => views(b) + upvotes(b) * 5 - (views(a) + upvotes(a) * 5) || newer(a, b));
    if (sortBy === 'upvotes') return [...list].sort((a, b) => upvotes(b) - upvotes(a) || views(b) - views(a) || newer(a, b));
    return [...list].sort(newer); // newest first
  }, [searchTerm, outcome, category, sortBy, metrics]);

  return (
    <div className="pb-28">
      <TaskSearch
        value={searchTerm}
        onChange={setSearchTerm}
        best={outcome.results[0]}
        onSubmit={() => document.getElementById('tools-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
      />

      <section className="mx-auto max-w-[1920px] px-3 md:px-4">
        {/* Categories: large words with room around them; one swipeable line on phones */}
        <div className="-mx-3 md:-mx-4 px-4 md:px-6 pt-6 md:pt-12 pb-10 md:pb-20 overflow-x-auto md:overflow-visible hide-scrollbar">
          <div ref={wordsRef} className="flex w-max md:w-auto md:flex-wrap gap-x-7 md:gap-x-10 2xl:gap-x-14 md:gap-y-5 2xl:gap-y-7">
            {tabs.map((cat) => {
              const active = category === cat.name;
              return (
                <button
                  key={cat.name}
                  type="button"
                  onClick={(e) => {
                    setCategory(cat.name);
                    e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
                  }}
                  aria-pressed={active}
                  className={`group shrink-0 flex items-start text-[1.65rem] md:text-[clamp(1.9rem,2.5vw,3.25rem)] font-light tracking-[-0.045em] leading-[1.25] transition-colors duration-300 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current ${
                    active ? 'text-gray-900 dark:text-white' : 'text-gray-400 dark:text-gray-500 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  <span
                    className={`bg-[linear-gradient(currentColor,currentColor)] bg-no-repeat bg-[position:0_100%] transition-[background-size] duration-500 motion-reduce:transition-none ${
                      active ? 'bg-[length:100%_1px]' : 'bg-[length:0%_1px]'
                    }`}
                  >
                    {cat.name === 'All' ? 'All tools' : cat.name}
                  </span>
                  {/* always takes its space, so nothing moves when the choice changes */}
                  <span className={`ml-1.5 mt-1 w-[2ch] text-left text-xs md:text-sm tracking-normal tabular-nums transition-opacity duration-300 ${active ? '' : 'opacity-0 group-hover:opacity-100'}`}>
                    {cat.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sticky bar: stays under the header while scrolling through the cards */}
        <div id="tools-results" className="scroll-mt-16" />
        <div
          className="sticky top-[var(--header-offset,64px)] transition-[top] duration-300 z-30 -mx-3 md:-mx-4 px-4 md:px-6 py-4 mb-6 bg-white/90 dark:bg-[#050505]/90 backdrop-blur-xl border-b border-gray-100 dark:border-white/5 flex items-center justify-between gap-4"
        >
          {/* Title and tabs share one cell, so the bar keeps its height when they swap */}
          <div className="grid min-w-0 flex-1 items-center">
            <div
              inert={stuck}
              className={`[grid-area:1/1] min-w-0 transition-opacity duration-300 motion-reduce:transition-none ${stuck ? 'opacity-0' : ''}`}
            >
              <h2 className="truncate text-2xl font-medium tracking-[-0.03em] text-gray-900 dark:text-white">
                {searchTerm.trim() ? `Results for “${searchTerm.trim()}”` : category === 'All' ? 'Everything' : category}
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                {tools.length} {tools.length === 1 ? 'tool' : 'tools'}
              </p>
              {tools.length > 0 && <CorrectedNote corrected={outcome.corrected} className="mt-0.5" />}
            </div>

            <div
              inert={!stuck}
              className={`[grid-area:1/1] min-w-0 flex items-center gap-4 transition-opacity duration-300 motion-reduce:transition-none ${stuck ? '' : 'opacity-0'}`}
            >
              {searchTerm.trim() && (
                <button
                  type="button"
                  onClick={() => showFromTop(() => setSearchTerm(''))}
                  aria-label={`Clear search “${searchTerm.trim()}”`}
                  className="shrink-0 flex items-center gap-1.5 rounded-full border border-gray-200 dark:border-white/10 px-3 py-1.5 text-sm text-gray-900 dark:text-white hover:border-gray-900 dark:hover:border-white/40 transition-colors"
                >
                  <span className="max-w-[6rem] md:max-w-[12rem] truncate">{searchTerm.trim()}</span>
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <div
                ref={stripRef}
                role="group"
                aria-label="Filter by category"
                className="min-w-0 flex-1 flex gap-x-6 md:gap-x-7 px-4 -ml-4 overflow-x-auto hide-scrollbar [mask-image:linear-gradient(to_right,transparent,#000_16px,#000_calc(100%-32px),transparent)]"
              >
                {tabs.map((cat) => {
                  const active = category === cat.name;
                  return (
                    <button
                      key={cat.name}
                      type="button"
                      onClick={() => showFromTop(() => setCategory(cat.name))}
                      aria-pressed={active}
                      className={`shrink-0 py-2 whitespace-nowrap text-[15px] tracking-[-0.01em] border-b transition-colors duration-300 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current ${
                        active
                          ? 'border-current text-gray-900 dark:text-white'
                          : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                      }`}
                    >
                      {cat.name === 'All' ? 'All tools' : cat.name}
                      {active && <span className="ml-1.5 text-xs tabular-nums text-gray-500 dark:text-gray-400">{searchTerm.trim() ? tools.length : cat.count}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="shrink-0 flex items-center gap-2">
            <div className="relative">
              <label htmlFor="tools-sort" className="sr-only">
                Sort tools by
              </label>
              <select
                id="tools-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as Sort)}
                className="appearance-none pl-4 pr-10 py-3 bg-white dark:bg-transparent border border-gray-200 dark:border-white/10 rounded-full text-sm focus:outline-none cursor-pointer dark:text-white hover:border-gray-900 dark:hover:border-white/40 transition-colors"
              >
                <option value="popular">Popular</option>
                <option value="newest">Newest</option>
                <option value="upvotes">Best rated</option>
              </select>
              <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 min-h-[400px]">
          {tools.length > 0 ? (
            tools.map((tool, index) => (
              <SlideInRight key={tool.id} delayMs={(index % 4) * 80}>
                <ToolCard
                  tool={tool}
                  stats={metrics[tool.id] || getToolMetricsSync(tool.id)}
                  tone={index === 0 ? 'dark' : CARD_TONES[1 + ((index - 1) % (CARD_TONES.length - 1))]}
                  isPinned={pinnedIds.includes(tool.id)}
                  onTogglePin={handleTogglePin}
                />
              </SlideInRight>
            ))
          ) : (
            <div className="col-span-full flex flex-col items-center justify-center py-40 text-center anim-fade-up">
              <div className="w-16 h-16 bg-ft-mist dark:bg-white/5 rounded-2xl flex items-center justify-center mb-6">
                <Search className="w-7 h-7 text-gray-400" />
              </div>
              <h3 className="text-2xl font-medium tracking-[-0.03em] text-gray-900 dark:text-white mb-2">No tools found</h3>
              <p className="text-sm text-gray-500 dark:text-gray-400">Try describing the task in other words, or another category.</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
