'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Copy, PinIcon, Search } from 'lucide-react';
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

/*
 * /tools: every tool as a big illustrated card (the home page's original card design),
 * with category chips, search and sort. Opened from "+N more tools" on the home page.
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
    <div className="pt-28 md:pt-36 pb-28">
      <section className="mx-auto max-w-[1920px] px-3 md:px-4">
        {/* Hero: big two-line title, tagline bottom-right */}
        <div className="mb-10 md:mb-12 px-1 md:px-2 flex flex-col md:flex-row md:items-end justify-between gap-4 anim-fade-up">
          <h1 className="text-6xl md:text-[88px] font-medium tracking-[-0.05em] leading-[0.95] text-gray-900 dark:text-white">
            Every tool.
            <br />
            All free.
          </h1>
          <p className="text-base md:text-lg text-gray-500 dark:text-gray-400 md:pb-2">No logins, no uploads, no ads in your way.</p>
        </div>

        {/* Big search pill */}
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            document.getElementById('tools-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className="relative mb-6 md:mb-8"
        >
          <input
            type="search"
            placeholder={`Search ${toolRegistry.length}+ tools, or describe what you need`}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            aria-label="Search tools"
            className="w-full h-12 md:h-14 pl-5 md:pl-6 pr-14 md:pr-16 bg-ft-mist dark:bg-white/5 border border-transparent dark:border-white/10 rounded-full text-[15px] md:text-base text-ft-ink dark:text-white placeholder:text-ft-purple/90 dark:placeholder:text-ft-violet focus:outline-none focus:ring-2 focus:ring-ft-purple/25 transition-shadow [&::-webkit-search-cancel-button]:hidden"
          />
          <button
            type="submit"
            aria-label="Search"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 md:w-11 md:h-11 rounded-full bg-ft-purple text-white flex items-center justify-center transition-transform hover:scale-105"
          >
            <Search className="w-4 h-4 md:w-[18px] md:h-[18px]" />
          </button>
        </form>

        {/* Category chips */}
        <div className="flex gap-2.5 overflow-x-auto hide-scrollbar pb-1 mb-2 px-1 md:px-0">
          {[{ name: 'All' }, ...categories].map((cat) => {
            const active = category === cat.name;
            return (
              <button
                key={cat.name}
                type="button"
                onClick={() => setCategory(cat.name)}
                aria-pressed={active}
                className={`shrink-0 px-5 py-2.5 rounded-full text-[14px] md:text-[15px] font-medium transition-colors ${
                  active
                    ? 'bg-ft-ink text-white dark:bg-white dark:text-ft-ink'
                    : 'bg-gray-100 dark:bg-white/5 text-gray-800 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-white/10'
                }`}
              >
                {cat.name === 'All' ? 'All tools' : cat.name}
              </button>
            );
          })}
        </div>

        {/* Sticky bar: stays under the header while scrolling through the cards */}
        <div
          id="tools-results"
          className="sticky top-[var(--header-offset,64px)] scroll-mt-[var(--header-offset,64px)] transition-[top] duration-300 z-30 -mx-3 md:-mx-4 px-4 md:px-6 py-4 mb-6 bg-white/90 dark:bg-[#050505]/90 backdrop-blur-xl border-b border-gray-100 dark:border-white/5 flex items-center justify-between gap-4"
        >
          <div>
            <h2 className="text-2xl font-medium tracking-[-0.03em] text-gray-900 dark:text-white">
              {searchTerm.trim() ? `Results for “${searchTerm.trim()}”` : category === 'All' ? 'Everything' : category}
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {tools.length} {tools.length === 1 ? 'tool' : 'tools'}
            </p>
            {tools.length > 0 && <CorrectedNote corrected={outcome.corrected} className="mt-0.5" />}
          </div>
          <div className="flex items-center gap-2">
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
