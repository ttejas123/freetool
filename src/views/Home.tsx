'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useInView } from '@/hooks/useInView';
import { toolRegistry, type RegistryTool } from '../tools/toolRegistry';
import { Copy, ChevronDown, Search, Flame, PinOff, PinIcon, ArrowUpRight } from 'lucide-react';
import { useSearchParams, usePathname, useRouter } from 'next/navigation';
import {
  getToolMetricsSync,
  recordToolView,
  fetchAllToolMetrics,
  getCachedMetrics,
  getPinnedTools,
  togglePinTool,
  type ToolMetric,
} from '../lib/toolStats';
import { toast } from '../store/toastStore';
import { trackPageView } from '../lib/analytics';
import { UpcomingTools } from '../components/home/UpcomingTools';
import {
  ToolsBento,
  ServicesRow,
  StudioStatement,
  SectionTitle,
  Eyebrow,
  ArrowDot,
  Reveal,
} from '../components/home/StudioSections';
import { PopularTools } from '../components/home/PopularTools';
import { ToolArt } from '../components/home/ToolArt';
import { HeroCollage } from '../components/home/HeroCollage';
import { getSearchResults } from '../utils/search';

/** Each category gets one of the studio pastels, so a tool's colour is stable everywhere. */
const PASTEL_BY_CATEGORY = ['bg-ft-lavender', 'bg-ft-lime', 'bg-ft-pink', 'bg-ft-sky', 'bg-ft-yellow'];
const categoryOrder = Array.from(new Set(toolRegistry.map((t) => t.category)));
const pastelFor = (category: string) =>
  PASTEL_BY_CATEGORY[Math.max(categoryOrder.indexOf(category), 0) % PASTEL_BY_CATEGORY.length];

/** Card tones: the first card is ink, the rest cycle through the pastels. */
const CARD_TONES = ['dark', 'bg-ft-lavender', 'bg-ft-lime', 'bg-ft-pink', 'bg-ft-yellow', 'bg-ft-sky'] as const;

const ToolCard = React.memo(
  ({
    tool,
    stats,
    globalRank,
    isPinned,
    onTogglePin,
    tone,
  }: {
    tool: RegistryTool;
    stats: ToolMetric | undefined;
    globalRank: number;
    tone: (typeof CARD_TONES)[number];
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
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            {/* <Eyebrow className={`text-[11px] ${dark ? 'text-white/80' : 'text-ft-ink/80'}`}>{tool.category}</Eyebrow>
            {globalRank <= 3 && (
              <span
                className={`inline-flex items-center gap-1 text-[9px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded ${
                  dark ? 'bg-white/10 text-white' : 'bg-white/70 text-ft-ink'
                }`}
              >
                <Flame className="w-2.5 h-2.5" /> Trending
              </span>
            )} */}
          </div>
          <div className="flex items-center gap-1">
            {/* Secondary actions: revealed on hover (always visible when pinned) */}
            <div className={`flex items-center transition-opacity ${isPinned ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'}`}>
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
        </div>

        <div className="flex-1 flex items-center justify-center py-8">
          <ToolArt tool={tool} />
        </div>

        <h3 className="text-2xl md:text-[26px] font-medium tracking-[-0.03em] leading-tight flex justify-center">{tool.name}</h3>
        {/* <p className={`text-[15px] mt-1 line-clamp-1 ${dark ? 'text-white/75' : 'text-ft-ink/70'}`}>{tool.description}</p> */}
      </a>
    );
  }
);

ToolCard.displayName = 'ToolCard';

/** Compact row used for pinned and recent tools. */
const MiniToolLink = ({ tool, children }: { tool: RegistryTool; children?: React.ReactNode }) => (
  <div className="relative group">
    <a
      href={`/${tool.path}`}
      className="flex items-center gap-4 p-3 pr-4 rounded-[14px] bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white/40 transition-colors h-full"
    >
      <div className={`w-10 h-10 shrink-0 rounded-lg flex items-center justify-center text-ft-ink ${pastelFor(tool.category)}`}>
        <tool.icon className="w-4 h-4" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-gray-900 dark:text-white truncate">{tool.name}</div>
        <Eyebrow className="text-gray-500">{tool.category}</Eyebrow>
      </div>
    </a>
    {children}
  </div>
);

/** Slides its child in from the right the first time it scrolls into view. */
const SlideInRight = ({ children, delayMs = 0 }: { children: React.ReactNode; delayMs?: number }) => {
  const ref = useInView({ threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
  return (
    <div ref={ref as React.RefObject<HTMLDivElement>} className="slide-in-right h-full" style={{ transitionDelay: `${delayMs}ms` }}>
      {children}
    </div>
  );
};

export const Home = () => {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const tab = searchParams.get('tab') || 'all';

  const [mounted, setMounted] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [sortBy, setSortBy] = useState<'newest' | 'views' | 'upvotes'>('newest');
  const [metrics, setMetrics] = useState<Record<string, ToolMetric>>({});
  const [recentTools, setRecentTools] = useState<RegistryTool[]>([]);
  const [pinnedToolIds, setPinnedToolIds] = useState<string[]>([]);

  useEffect(() => {
    // Defer state updates to avoid cascading render lint error during hydration
    const timer = setTimeout(() => {
      setMounted(true);

      // Load client-only data
      const query = searchParams.get('search') || '';
      setSearchTerm(query);
      setMetrics(getCachedMetrics());
      setPinnedToolIds(getPinnedTools());

      const saved = localStorage.getItem('recentTools');
      if (saved) {
        try {
          const ids = JSON.parse(saved);
          const tools = ids
            .map((id: string) => toolRegistry.find((t) => t.id === id))
            .filter((t: RegistryTool | undefined): t is RegistryTool => !!t);
          setRecentTools(tools);
        } catch (e) {
          console.error('Failed to load recent tools', e);
        }
      }
    }, 0);

    return () => clearTimeout(timer);
  }, [searchParams]);

  useEffect(() => {
    trackPageView('/');
  }, []);

  const queryFromUrl = searchParams.get('search');
  if (queryFromUrl !== null && queryFromUrl !== searchTerm) {
    setSearchTerm(queryFromUrl);
  }

  const handleLocalSearch = (val: string) => {
    setSearchTerm(val);
    const newParams = new URLSearchParams(searchParams.toString());
    if (val) newParams.set('search', val);
    else newParams.delete('search');
    router.replace(`${pathname}?${newParams.toString()}`, { scroll: false });
  };

  const handleTogglePin = (toolId: string) => {
    try {
      togglePinTool(toolId);
      setPinnedToolIds(getPinnedTools());
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'An error occurred');
    }
  };

  const pinnedTools = useMemo(() => {
    return pinnedToolIds.map((id) => toolRegistry.find((t) => t.id === id)).filter((t): t is RegistryTool => !!t);
  }, [pinnedToolIds]);

  useEffect(() => {
    const loadStats = async () => {
      const globalMetrics = await fetchAllToolMetrics();
      setMetrics(globalMetrics);
    };
    loadStats();
    const interval = setInterval(loadStats, 30000);
    return () => clearInterval(interval);
  }, []);

  const rankedTools = useMemo(() => {
    return [...toolRegistry].sort((a, b) => {
      const m1 = metrics[a.id] || { views: 0, upvotes: 0 };
      const m2 = metrics[b.id] || { views: 0, upvotes: 0 };
      const score1 = (Number(m1.views) || 0) + (Number(m1.upvotes) || 0) * 5;
      const score2 = (Number(m2.views) || 0) + (Number(m2.upvotes) || 0) * 5;
      return score2 - score1;
    });
  }, [metrics]);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(toolRegistry.map((t) => t.category)));
    return cats
      .map((cat) => ({
        name: cat,
        count: toolRegistry.filter((t) => t.category === cat).length,
      }))
      .sort((a, b) => b.count - a.count);
  }, []);

  const filteredTools = useMemo(() => {
    let tools = toolRegistry;
    const term = searchTerm.trim();

    if (term) {
      const results = getSearchResults(term, tools);
      tools = results.map((r) => r.tool);
    }

    if (selectedCategory !== 'All') {
      tools = tools.filter((t) => t.category === selectedCategory);
    }

    if (tab === 'top') {
      tools = [...tools].sort((a, b) => {
        const m1 = metrics[a.id] || { upvotes: 0 };
        const m2 = metrics[b.id] || { upvotes: 0 };
        return (Number(m2.upvotes) || 0) - (Number(m1.upvotes) || 0);
      });
    } else if (tab === 'featured') {
      tools = tools.filter((t) => ['pipeline-builder', 'diff-checker', 'color-palette'].includes(t.id));
    } else if (!term) {
      if (sortBy === 'views') {
        tools = [...tools].sort((a, b) => (Number(metrics[b.id]?.views) || 0) - (Number(metrics[a.id]?.views) || 0));
      } else if (sortBy === 'upvotes') {
        tools = [...tools].sort((a, b) => (Number(metrics[b.id]?.upvotes) || 0) - (Number(metrics[a.id]?.upvotes) || 0));
      }
    }
    return tools;
  }, [selectedCategory, tab, searchTerm, sortBy, metrics]);

  const scrollToListing = () => document.getElementById('tool-listing')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const pickCategory = (cat: string) => {
    setSelectedCategory(cat);
    scrollToListing();
  };

  return (
    <div className="flex-1 w-full bg-white dark:bg-[#050505] transition-colors duration-200 overflow-x-clip">
      {/* Hero */}
      <section className="pt-16 md:pt-24 mb-24 md:mb-22">
        <div className="container mx-auto px-6 text-center">
          <h1 className="sr-only">FreeTool: free tools that just work, right in your browser</h1>
          {/* <div
            aria-hidden="true"
            className="font-light text-gray-900 dark:text-white leading-none tracking-[0.32em] pl-[0.32em] text-[clamp(2.6rem,9vw,8.5rem)] anim-fade-up anim-delay-0"
          >
            FREETOOL
          </div> */}
          <p className="mt-6 text-lg md:text-xl text-gray-800 dark:text-gray-300 anim-fade-up anim-delay-1">
            that just work, right in your browser
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3 anim-fade-up anim-delay-2">
            <button
              onClick={scrollToListing}
              className="px-6 py-3 rounded-full bg-ft-ink dark:bg-white text-white dark:text-ft-ink text-[15px] font-medium hover:opacity-90 transition-opacity"
            >
              Browse tool
            </button>
            <a
              href="/contact"
              className="px-6 py-3 rounded-full bg-gray-100 dark:bg-white/10 text-gray-900 dark:text-white text-[15px] hover:bg-gray-200 dark:hover:bg-white/15 transition-colors"
            >
              Explore Services
            </a>
          </div>
        </div>

        <div className="mx-auto max-w-[1920px] px-3 md:px-4 mt-14 md:mt-16">
          <HeroCollage popular={rankedTools.slice(0, 4)} />
        </div>

        {/* <p className="text-center text-sm text-gray-500 dark:text-gray-400 mt-12">
          Used daily by developers, designers, marketers and students
        </p> */}
      </section>

      {/* Pinned & recent */}
      {mounted && (pinnedTools.length > 0 || recentTools.length > 0) && (
        <section className="container mx-auto px-6 mb-24 grid gap-10 md:grid-cols-2 anim-fade-up">
          {pinnedTools.length > 0 && (
            <div>
              <Eyebrow className="block mb-4 text-gray-500">Pinned</Eyebrow>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {pinnedTools.map((tool) => (
                  <MiniToolLink key={`pinned-${tool.id}`} tool={tool}>
                    <button
                      onClick={(e) => {
                        e.preventDefault();
                        handleTogglePin(tool.id);
                      }}
                      className="absolute top-1/2 -translate-y-1/2 right-3 p-1.5 rounded-md text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/5 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                      aria-label={`Unpin ${tool.name}`}
                    >
                      <PinOff className="w-4 h-4" />
                    </button>
                  </MiniToolLink>
                ))}
              </div>
            </div>
          )}
          {recentTools.length > 0 && (
            <div>
              <Eyebrow className="block mb-4 text-gray-500">Recently used</Eyebrow>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {recentTools.slice(0, 4).map((tool) => (
                  <MiniToolLink key={`recent-${tool.id}`} tool={tool} />
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      <ToolsBento onBrowseAll={scrollToListing} />

      <ServicesRow />

      <StudioStatement categories={categories.map((c) => c.name).sort()} onPick={pickCategory} />

      <PopularTools tools={rankedTools.slice(0, 4)} />

      {/* All tools */}
      <section className="container mx-auto px-6 mb-32" id="browse">
        <Reveal>
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <SectionTitle>
              All
              <br />
              tools.
            </SectionTitle>
            <p className="text-xs text-gray-500 dark:text-gray-400">{toolRegistry.length} tools, all free, all in your browser.</p>
          </div>
        </Reveal>

        {/* Category chips */}
        <div className="flex gap-2 overflow-x-auto hide-scrollbar pb-1 mb-2">
          {[{ name: 'All', count: toolRegistry.length }, ...categories].map((cat) => {
            const active = selectedCategory === cat.name;
            return (
              <button
                key={cat.name}
                onClick={() => pickCategory(cat.name)}
                className={`shrink-0 inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-[15px] font-medium transition-colors ${
                  active
                    ? 'bg-ft-ink text-white dark:bg-white dark:text-ft-ink'
                    : 'bg-gray-100 dark:bg-white/5 text-gray-800 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-white/10'
                }`}
              >
                {cat.name === 'All' ? 'All tools' : cat.name}
                <span className={`text-[10px] tabular-nums ${active ? 'opacity-60' : 'text-gray-400'}`}>{cat.count}</span>
              </button>
            );
          })}
        </div>

        {/* Sticky listing bar: stays under the header while scrolling through the tools */}
        <div
          id="tool-listing"
          className="sticky top-[var(--header-offset,64px)] transition-[top] duration-300 z-30 -mx-6 px-6 py-4 mb-8 bg-white/90 dark:bg-[#050505]/90 backdrop-blur-xl border-b border-gray-100 dark:border-white/5 flex flex-col md:flex-row md:items-center justify-between gap-4 scroll-mt-24"
        >
          <div>
            <h3 className="text-2xl font-medium tracking-[-0.03em] text-gray-900 dark:text-white">
              {selectedCategory === 'All' ? (tab === 'top' ? 'Trending tools' : 'Everything') : selectedCategory}
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {filteredTools.length} {filteredTools.length === 1 ? 'tool' : 'tools'}
            </p>
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto">
            <div className="relative flex-1 md:w-80">
              <input
                type="text"
                placeholder="Search tools, tags, use cases..."
                value={searchTerm}
                onChange={(e) => handleLocalSearch(e.target.value)}
                aria-label="Search tools"
                className="w-full pl-5 pr-12 py-3 bg-ft-mist dark:bg-white/5 border border-transparent dark:border-white/10 rounded-full text-sm focus:outline-none focus:ring-2 focus:ring-ft-purple/20 transition-all dark:text-white"
              />
              <span className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-ft-purple text-white flex items-center justify-center pointer-events-none">
                <Search className="w-4 h-4" />
              </span>
            </div>
            <div className="relative">
              <label htmlFor="sort-select" className="sr-only">
                Sort tools by
              </label>
              <select
                id="sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'newest' | 'views' | 'upvotes')}
                className="appearance-none pl-4 pr-10 py-3 bg-white dark:bg-transparent border border-gray-200 dark:border-white/10 rounded-full text-sm focus:outline-none cursor-pointer dark:text-white hover:border-gray-900 dark:hover:border-white/40 transition-colors"
              >
                <option value="newest">Newest</option>
                <option value="views">Popular</option>
                <option value="upvotes">Best rated</option>
              </select>
              <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 min-h-[400px]">
          {filteredTools.length > 0 ? (
            filteredTools.map((tool, index) => (
              <SlideInRight key={tool.id} delayMs={(index % 4) * 80}>
                <ToolCard
                  tool={tool}
                  stats={metrics[tool.id] || getToolMetricsSync(tool.id)}
                  globalRank={rankedTools.findIndex((t) => t.id === tool.id) + 1}
                  isPinned={pinnedToolIds.includes(tool.id)}
                  onTogglePin={handleTogglePin}
                  tone={index === 0 ? 'dark' : CARD_TONES[1 + ((index - 1) % (CARD_TONES.length - 1))]}
                />
              </SlideInRight>
            ))
          ) : (
            <div className="col-span-full flex flex-col items-center justify-center py-40 text-center anim-fade-up">
              <div className="w-16 h-16 bg-ft-mist dark:bg-white/5 rounded-2xl flex items-center justify-center mb-6">
                <Search className="w-7 h-7 text-gray-400" />
              </div>
              <h4 className="text-2xl font-medium tracking-[-0.03em] text-gray-900 dark:text-white mb-2">No tools found</h4>
              <p className="text-sm text-gray-500 dark:text-gray-400">Try a broader term or another category.</p>
            </div>
          )}
        </div>

        {/* Missing something? */}
        <Reveal className="mt-20">
          <div className="rounded-[18px] border border-gray-200 dark:border-white/10 bg-white dark:bg-[#0A0A0A] p-7 md:p-10 flex flex-col md:flex-row md:items-end justify-between gap-8">
            <div>
              <Eyebrow className="text-gray-600 dark:text-gray-400">( Missing something? )</Eyebrow>
              <h2 className="mt-3 text-4xl md:text-6xl font-medium tracking-[-0.05em] leading-[0.95] text-gray-900 dark:text-white">
                Can&rsquo;t find your tool?
                <br />
                We&rsquo;ll build it.
              </h2>
            </div>
            <div className="md:text-right flex flex-col md:items-end gap-5">
              <p className="text-sm text-gray-600 dark:text-gray-400 max-w-[280px]">
                Our roadmap is driven by requests. Tell us what slows you down and we&rsquo;ll aim to ship it in record time.
              </p>
              <a
                href="/contact"
                className="self-start md:self-auto inline-flex items-center gap-2 px-5 py-3 rounded-full bg-ft-ink dark:bg-white text-white dark:text-ft-ink text-sm font-medium hover:opacity-90 transition-opacity"
              >
                Request a tool <ArrowUpRight className="w-4 h-4" />
              </a>
            </div>
          </div>
        </Reveal>
      </section>

      {/* Upcoming Tools Section */}
      <UpcomingTools />

      {/* Why FreeTool (SEO copy) */}
      <section className="container mx-auto px-6 mb-28 border-t border-gray-100 dark:border-white/5 pt-24">
        <div className="max-w-3xl mb-14">
          <Eyebrow className="text-gray-500">The FreeTool advantage</Eyebrow>
          <SectionTitle className="mt-4 mb-5">Why we built FreeTool.</SectionTitle>
          <p className="text-lg text-gray-600 dark:text-gray-400">
            Navigating dozens of disjointed, ad-riddled websites to find a reliable JSON formatter or an image compressor wastes valuable developer
            time. FreeTool fixes this entirely.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {[
            {
              title: '100% free, zero ads, zero logins',
              bg: 'bg-ft-lavender',
              text: 'Unlike other online developer utilities, FreeTool functions completely free without paywalls or annoying subscriptions. Our mission is to democratize high-quality, professional-grade developer tools that simply work. We completely removed the friction of creating user accounts. You can just open a tool and use it.',
            },
            {
              title: 'Unmatched speed & performance',
              bg: 'bg-ft-lime',
              text: "Our entire platform utilizes pure client-side processing using cutting-edge WebAssembly and Web Workers. Because the majority of our tools don't even talk to an external backend server, processing is instantaneous. No upload limits, no waiting for server queues, just instant results generated right from your own CPU cache.",
            },
            {
              title: 'Uncompromising data privacy',
              bg: 'bg-ft-pink',
              text: "Security incidents shouldn't be the cost of formatting a JSON payload. FreeTool prioritizes zero-knowledge privacy. Because executions are client-side, your confidential API tokens, secret keys, or sensitive customer data never actually leave your machine's browser memory. When you use tools like our Password Generator or JSON formatter, you are completely protected.",
            },
            {
              title: 'Comprehensive utility suite',
              bg: 'bg-ft-sky',
              text: `With ${toolRegistry.length} integrated utilities spanning String Manipulation, Image Compression, PDF Merging, and CSS/SVG Art Generation, FreeTool is the only bookmark you need. Our integrated dashboard syncs perfectly with your workflow, allowing fast switching between tools without losing context.`,
            },
          ].map((item) => (
            <div key={item.title} className={`rounded-[18px] p-6 md:p-8 text-ft-ink ${item.bg}`}>
              <h3 className="text-xl md:text-2xl font-medium tracking-[-0.03em] mb-3">{item.title}</h3>
              <p className="text-[15px] leading-relaxed text-ft-ink/75">{item.text}</p>
            </div>
          ))}
        </div>
      </section>

    </div>
  );
};
