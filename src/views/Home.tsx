'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { toolRegistry, type RegistryTool } from '../tools/toolRegistry';
import { PinOff, ArrowUpRight } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import {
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
  Eyebrow,
  Reveal,
} from '../components/home/StudioSections';
import { PopularTools } from '../components/home/PopularTools';
import { AllTools } from '../components/home/AllTools';
import { WhyFreeTool } from '../components/home/WhyFreeTool';
import { HeroCollage } from '../components/home/HeroCollage';
import { TodayInTech } from '../components/home/TodayInTech';
import { FromTheBlog } from '../components/home/FromTheBlog';
import type { BlogSummary } from '../data/blogs';
import { HeroTitle, HeroWordmark } from '../components/home/HeroWordmark';

/** Each category gets one of the studio pastels, so a tool's colour is stable everywhere. */
const PASTEL_BY_CATEGORY = ['bg-ft-lavender', 'bg-ft-lime', 'bg-ft-pink', 'bg-ft-sky', 'bg-ft-yellow'];
const categoryOrder = Array.from(new Set(toolRegistry.map((t) => t.category)));
const pastelFor = (category: string) =>
  PASTEL_BY_CATEGORY[Math.max(categoryOrder.indexOf(category), 0) % PASTEL_BY_CATEGORY.length];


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

export const Home = ({ posts }: { posts: BlogSummary[] }) => {
  const searchParams = useSearchParams();

  const [mounted, setMounted] = useState(false);
  const [metrics, setMetrics] = useState<Record<string, ToolMetric>>({});
  const [recentTools, setRecentTools] = useState<RegistryTool[]>([]);
  const [pinnedToolIds, setPinnedToolIds] = useState<string[]>([]);

  useEffect(() => {
    // Defer state updates to avoid cascading render lint error during hydration
    const timer = setTimeout(() => {
      setMounted(true);

      // Load client-only data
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

  // Old links searched on the home page (/?search=…); searching now lives on /tools.
  useEffect(() => {
    const q = searchParams.get('search');
    if (q) window.location.replace(`/tools?search=${encodeURIComponent(q)}`);
  }, [searchParams]);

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


  const scrollToListing = () => document.getElementById('browse')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  /** A category picked in the studio statement opens the tools page filtered to it. */
  const pickCategory = (cat: string) => {
    window.location.href = `/tools?category=${encodeURIComponent(cat)}`;
  };

  return (
    <div className="flex-1 w-full bg-white dark:bg-[#050505] transition-colors duration-200 overflow-x-clip">
      {/* Hero */}
      <section className="pt-16 md:pt-24 mb-24 md:mb-22">
        <div className="container mx-auto px-6 text-center">
          <h1 className="sr-only">FreeTool: free, private, instant tools that run right in your browser</h1>
          <HeroWordmark>
            <HeroTitle />
            <p className="mt-6 text-lg md:text-xl text-gray-800 dark:text-gray-300 anim-fade-up anim-delay-1">
              Create. Convert. Optimize
            </p>
          </HeroWordmark>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3 anim-fade-up anim-delay-2">
            <button
              onClick={scrollToListing}
              className="px-6 py-3 rounded-full bg-ft-ink dark:bg-white text-white dark:text-ft-ink text-[15px] font-medium hover:opacity-90 transition-opacity"
            >
              Browse tool
            </button>
            <a
              href="/services"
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

      <AllTools allTools={rankedTools} />

      <ServicesRow />

      <StudioStatement categories={categories.map((c) => c.name).sort()} onPick={pickCategory} />

      <PopularTools tools={rankedTools.slice(0, 4)} />

      <ToolsBento />

      <TodayInTech />

      <FromTheBlog posts={posts} />

      <section className="mx-auto max-w-[1920px] px-3 md:px-4 mb-32">
        {/* Missing something? */}
        <Reveal>
          <div className="rounded-[18px] bg-ft-ink text-white dark:ring-1 dark:ring-white/10 p-7 md:p-10 flex flex-col md:flex-row md:items-end justify-between gap-8">
            <div>
              <h2 className="text-4xl md:text-6xl font-medium tracking-[-0.05em] leading-[0.95] text-white">
                Can&rsquo;t find your tool?
                <br />
                We&rsquo;ll build it.
              </h2>
            </div>
            <div className="flex md:justify-end">
              <a
                href="/contact"
                className="group self-start md:self-auto inline-flex items-center gap-2 px-5 py-3 rounded-full bg-ft-purple text-white text-sm font-medium hover:opacity-90 transition-opacity"
              >
                Request a tool <ArrowUpRight className="w-4 h-4 transition-transform duration-300 group-hover:rotate-45" />
              </a>
            </div>
          </div>
        </Reveal>
      </section>

      {/* Upcoming Tools Section */}
      <UpcomingTools />

      {/* Why FreeTool */}
      <WhyFreeTool />

    </div>
  );
};
