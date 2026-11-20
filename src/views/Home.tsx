'use client';

import { useState, useEffect, useMemo } from 'react';
import { useInView } from '@/hooks/useInView';
import { toolRegistry, type RegistryTool } from '../tools/toolRegistry';

import { 
  Copy,
  Code,
  Database,
  Globe,
  Type,
  Palette,
  FileText,
  Ruler,
  Activity,
  Camera,
  Wand2,
  Compass, 
  ChevronDown, 
  Eye, 
  ArrowUp, 
  Search, 
  Flame, 
  ArrowRight,
  Zap,
  Shield,
  Clock,
  Sparkles,
  Layers,
  Plus,
  Terminal,
  PinOff,
  Bookmark,
  PinIcon
} from 'lucide-react';
import { useSearchParams, usePathname, useRouter } from 'next/navigation';
import { getToolMetricsSync, recordToolView, fetchAllToolMetrics, getCachedMetrics, getPinnedTools, togglePinTool, type ToolMetric } from '../lib/toolStats';
import { toast } from '../store/toastStore';
import { trackPageView } from '../lib/analytics';
import { TypingText } from '../components/ui/TypingText';
import { Counter } from '../components/ui/Counter';
import { UpcomingTools } from '../components/home/UpcomingTools';
import { HeroArtwork } from '../components/home/HeroArtwork';

const getCategoryConfig = (category: string) => {
  const cat = category.toLowerCase();
  if (cat === 'all') return { 
    icon: Layers, 
    color: 'from-brand-500 to-blue-600', 
    lightColor: 'bg-brand-500/10 text-brand-500 border-brand-500/20',
    glow: 'shadow-brand-500/20'
  };
  if (cat.includes('programming')) return { 
    icon: Terminal, 
    color: 'from-indigo-600 to-emerald-500', 
    lightColor: 'bg-indigo-600/10 text-indigo-600 border-indigo-600/20',
    glow: 'shadow-indigo-600/20'
  };
  if (cat.includes('dev')) return { 
    icon: Code, 
    color: 'from-indigo-500 to-purple-600', 
    lightColor: 'bg-indigo-500/10 text-indigo-500 border-indigo-500/20',
    glow: 'shadow-indigo-500/20'
  };
  if (cat.includes('ai') || cat.includes('creative')) return { 
    icon: Wand2, 
    color: 'from-purple-500 to-pink-600', 
    lightColor: 'bg-purple-500/10 text-purple-500 border-purple-500/20',
    glow: 'shadow-purple-500/20'
  };
  if (cat.includes('data')) return { 
    icon: Database, 
    color: 'from-blue-500 to-cyan-600', 
    lightColor: 'bg-blue-500/10 text-blue-500 border-blue-500/20',
    glow: 'shadow-blue-500/20'
  };
  if (cat.includes('security')) return { 
    icon: Shield, 
    color: 'from-emerald-500 to-teal-600', 
    lightColor: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20',
    glow: 'shadow-emerald-500/20'
  };
  if (cat.includes('string') || cat.includes('text')) return { 
    icon: Type, 
    color: 'from-amber-500 to-orange-600', 
    lightColor: 'bg-amber-500/10 text-amber-500 border-amber-500/20',
    glow: 'shadow-amber-500/20'
  };
  if (cat.includes('media')) return { 
    icon: Camera, 
    color: 'from-pink-500 to-rose-600', 
    lightColor: 'bg-pink-500/10 text-pink-500 border-pink-500/20',
    glow: 'shadow-pink-500/20'
  };
  if (cat.includes('network')) return { 
    icon: Globe, 
    color: 'from-sky-500 to-blue-600', 
    lightColor: 'bg-sky-500/10 text-sky-500 border-sky-500/20',
    glow: 'shadow-sky-500/20'
  };
  if (cat.includes('health')) return { 
    icon: Activity, 
    color: 'from-red-500 to-orange-600', 
    lightColor: 'bg-red-500/10 text-red-500 border-red-500/20',
    glow: 'shadow-red-500/20'
  };
  if (cat.includes('design')) return { 
    icon: Palette, 
    color: 'from-violet-500 to-fuchsia-600', 
    lightColor: 'bg-violet-500/10 text-violet-500 border-violet-500/20',
    glow: 'shadow-violet-500/20'
  };
  if (cat.includes('writing') || cat.includes('document')) return { 
    icon: FileText, 
    color: 'from-orange-500 to-yellow-600', 
    lightColor: 'bg-orange-500/10 text-orange-500 border-orange-500/20',
    glow: 'shadow-orange-500/20'
  };
  if (cat.includes('time')) return { 
    icon: Clock, 
    color: 'from-sky-400 to-indigo-500', 
    lightColor: 'bg-sky-400/10 text-sky-400 border-sky-400/20',
    glow: 'shadow-sky-400/20'
  };
  if (cat.includes('math')) return { 
    icon: Ruler, 
    color: 'from-slate-500 to-slate-700', 
    lightColor: 'bg-slate-500/10 text-slate-500 border-slate-500/20',
    glow: 'shadow-slate-500/20'
  };
  return { 
    icon: Compass, 
    color: 'from-gray-500 to-gray-700', 
    lightColor: 'bg-gray-500/10 text-gray-500 border-gray-500/20',
    glow: 'shadow-gray-500/20'
  };
};

const getCategoryColor = (category: string) => {
  return getCategoryConfig(category).lightColor;
};

import { getSearchResults } from '../utils/search';
import React from 'react';

const ToolCard = React.memo(({ 
  tool, 
  stats, 
  globalRank, 
  catClass, 
  isPinned, 
  onTogglePin 
}: { 
  tool: RegistryTool; 
  stats: ToolMetric | undefined; 
  globalRank: number; 
  catClass: string; 
  isPinned: boolean; 
  onTogglePin: (id: string) => void;
}) => {
  const Icon = tool.icon;

  return (
    <div className="group relative hover:-translate-y-1 transition-transform duration-200">
      <a
        href={`/${tool.path}/`}
        onClick={() => recordToolView(tool.id)}
        className="group p-5 sm:p-6 rounded-[1.5rem] bg-white dark:bg-[#0A0A0A] border border-gray-100 dark:border-white/5 hover:border-brand-500/50 transition-all hover:shadow-2xl hover:shadow-brand-500/10 flex flex-col relative overflow-hidden h-full"
      >
        <div className="flex items-start justify-between mb-5">
          <div className={`w-11 h-11 flex items-center justify-center rounded-xl ${catClass.split(' ')[0]} ${catClass.split(' ')[1]} border ${catClass.split(' ')[2]} group-hover:scale-110 transition-transform shadow-sm`}>
            <Icon className="w-5 h-5" />
          </div>

          <div className="flex flex-col items-end gap-2">
             <div className="flex gap-2 transition-opacity">
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onTogglePin(tool.id);
                  }}
                  className={`p-2 rounded-lg bg-gray-100 dark:bg-white/5 transition-colors ${
                    isPinned ? 'text-brand-500' : 'text-gray-500 hover:text-brand-500'
                  }`}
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
                  className="p-2 rounded-lg bg-gray-100 dark:bg-white/5 text-gray-500 hover:text-brand-500 transition-colors"
                  aria-label={`Copy link for ${tool.name}`}
                >
                   <Copy className="w-3.5 h-3.5" />
                </button>
             </div>
             <div className="flex flex-col items-end gap-1.5">
              {globalRank <= 3 && (
                <div className="flex items-center gap-1 text-[8px] font-bold text-amber-500 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/20 uppercase tracking-tighter">
                  <Flame className="w-2.5 h-2.5" />
                  TRENDING
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="mb-4 flex-1">
          <h3 className="text-lg font-bold text-gray-900 dark:text-white group-hover:text-brand-500 transition-colors leading-snug">
            {tool.name}
          </h3>
          <p className="text-[13px] text-gray-500 dark:text-gray-400 line-clamp-2 mt-2 leading-relaxed">
            {tool.description}
          </p>
        </div>

        <div className="flex items-center justify-between pt-5 border-t border-gray-50 dark:border-white/5">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 text-[11px] text-gray-400 font-medium">
              <Eye className="w-3.5 h-3.5" />
              <span className="tabular-nums"><Counter value={stats?.views || 0} duration={1} /></span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-gray-400 font-medium">
              <ArrowUp className="w-3.5 h-3.5 text-brand-500" />
              <span className="text-gray-600 dark:text-gray-300 tabular-nums">{stats?.upvotes || 0}</span>
            </div>
          </div>
          <div className="text-[9px] font-black px-2 py-0.5 rounded-md bg-gray-50 dark:bg-white/5 text-gray-400 uppercase tracking-widest border border-transparent group-hover:border-brand-500/20 group-hover:text-brand-500 transition-all">
            {tool.category}
          </div>
        </div>
      </a>
    </div>
  );
});

ToolCard.displayName = 'ToolCard';

/** Slides its child in from the right the first time it scrolls into view. */
const SlideInRight = ({ children, delayMs = 0 }: { children: React.ReactNode; delayMs?: number }) => {
  const ref = useInView({ threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
  return (
    <div
      ref={ref as React.RefObject<HTMLDivElement>}
      className="slide-in-right h-full"
      style={{ transitionDelay: `${delayMs}ms` }}
    >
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
          const tools = ids.map((id: string) => toolRegistry.find(t => t.id === id)).filter((t: RegistryTool | undefined): t is RegistryTool => !!t);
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
    return pinnedToolIds
      .map(id => toolRegistry.find(t => t.id === id))
      .filter((t): t is RegistryTool => !!t);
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

  const aggregateStats = useMemo(() => {
    const vals = Object.values(metrics);
    return {
       totalViews: vals.reduce((acc: number, curr: ToolMetric) => acc + (Number(curr.views) || 0), 0),
       totalUsers: vals.reduce((acc: number, curr: ToolMetric) => acc + (Number(curr.uniqueUsers) || 0), 0)
    };
  }, [metrics]);

  const rankedTools = useMemo(() => {
    return [...toolRegistry].sort((a, b) => {
        const m1 = metrics[a.id] || { views: 0, upvotes: 0 };
        const m2 = metrics[b.id] || { views: 0, upvotes: 0 };
        const score1 = (Number(m1.views) || 0) + ((Number(m1.upvotes) || 0) * 5);
        const score2 = (Number(m2.views) || 0) + ((Number(m2.upvotes) || 0) * 5);
        return score2 - score1;
    });
  }, [metrics]);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(toolRegistry.map(t => t.category)));
    return cats.map(cat => ({
      name: cat,
      count: toolRegistry.filter(t => t.category === cat).length
    })).sort((a, b) => b.count - a.count);
  }, []);

  const filteredTools = useMemo(() => {
    let tools = toolRegistry;
    const term = searchTerm.trim();
    
    if (term) {
      const results = getSearchResults(term, tools);
      tools = results.map(r => r.tool);
    }
    
    if (selectedCategory !== 'All') {
       tools = tools.filter(t => t.category === selectedCategory);
    }
    
    if (tab === 'top') {
       tools = [...tools].sort((a, b) => {
           const m1 = metrics[a.id] || { upvotes: 0 };
           const m2 = metrics[b.id] || { upvotes: 0 };
           return (Number(m2.upvotes) || 0) - (Number(m1.upvotes) || 0);
       });
    } else if (tab === 'featured') {
       tools = tools.filter(t => ['pipeline-builder', 'diff-checker', 'color-palette'].includes(t.id));
    } else if (!term) {
        if (sortBy === 'views') {
            tools = [...tools].sort((a, b) => (Number(metrics[b.id]?.views) || 0) - (Number(metrics[a.id]?.views) || 0));
        } else if (sortBy === 'upvotes') {
            tools = [...tools].sort((a, b) => (Number(metrics[b.id]?.upvotes) || 0) - (Number(metrics[a.id]?.upvotes) || 0));
        }
    }
    return tools;
  }, [selectedCategory, tab, searchTerm, sortBy, metrics]);



  const statsRef = useInView();

  return (
    <div className="flex-1 w-full bg-transparent transition-colors duration-200 overflow-x-clip">

      {/* Hero Section */}
      <section className="relative pt-20 md:pt-24 pb-40 overflow-hidden">
        <div className="container mx-auto px-6 relative z-10">
          <div className="text-center">
            <div className="inline-flex items-center gap-2.5 text-[11px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-[0.25em] mb-6 anim-fade-up anim-delay-0">
              <span className="w-2 h-2 rounded-full bg-brand-500" aria-hidden="true" />
              Independent software studio
            </div>

            <h1 className="text-5xl sm:text-6xl md:text-7xl lg:text-[6.5rem] font-black tracking-[-0.06em] leading-[0.92] mb-6 anim-fade-up anim-delay-1">
              <span className="block text-gray-900 dark:text-white">We build software.</span>
              <span className="block text-gray-500 dark:text-gray-400">We make tools.</span>
            </h1>

            <p className="text-lg text-gray-500 dark:text-gray-400 max-w-xl mx-auto leading-relaxed anim-fade-up anim-delay-2">
              Websites and apps for businesses. Free utilities for everyday work.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 md:grid-cols-2 gap-4 max-w-6xl mx-auto text-left anim-fade-up anim-delay-3">
            {/* Card: Build with us */}
            <div className="rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-[#0A0A0A] overflow-hidden flex flex-col">
              <div className="relative h-56 md:h-64 bg-[#030712] overflow-hidden">
                <HeroArtwork />
              </div>
              <div className="p-6 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-2xl md:text-[2rem] font-black tracking-[-0.05em] leading-tight text-gray-900 dark:text-white">Build with us</h2>
                  <p className="text-sm md:text-base text-gray-500 dark:text-gray-400 mt-1">Websites, apps and custom software.</p>
                </div>
                <a
                  href="/contact"
                  className="shrink-0 px-5 py-2.5 rounded-full bg-brand-500 hover:bg-brand-600 text-white text-sm font-bold transition-colors"
                >
                  Explore services
                </a>
              </div>
            </div>

            {/* Card: Use free tools */}
            <div className="rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-[#0A0A0A] overflow-hidden flex flex-col">
              <div
                className="relative h-56 md:h-64 bg-gray-50 dark:bg-white/[0.03] flex items-center justify-center px-6 overflow-hidden"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, rgb(128 128 128 / 0.12) 1px, transparent 1px), linear-gradient(to bottom, rgb(128 128 128 / 0.12) 1px, transparent 1px)',
                  backgroundSize: '24px 24px',
                }}
                aria-hidden="true"
              >
                <div className="w-full max-w-sm bg-white dark:bg-[#111] rounded-lg border border-gray-200 dark:border-white/10 shadow-xl overflow-hidden">
                  <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100 dark:border-white/10">
                    <span className="flex gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-gray-400" />
                      <span className="w-1.5 h-1.5 rounded-full bg-gray-400" />
                      <span className="w-1.5 h-1.5 rounded-full bg-gray-400" />
                    </span>
                    <span className="font-mono text-[11px] text-gray-500">free-tool.json</span>
                  </div>
                  <pre className="font-mono text-xs leading-[1.7] text-gray-800 dark:text-gray-200 px-3 py-3 m-0">
                    {'{'}{'\n'}
                    {'  '}<span className="font-semibold text-gray-900 dark:text-white">&quot;tool&quot;</span>: <span className="text-brand-500">&quot;JSON Formatter&quot;</span>,{'\n'}
                    {'  '}<span className="font-semibold text-gray-900 dark:text-white">&quot;runsIn&quot;</span>: <span className="text-brand-500">&quot;browser&quot;</span>,{'\n'}
                    {'  '}<span className="font-semibold text-gray-900 dark:text-white">&quot;price&quot;</span>: <span className="text-brand-500">0</span>{'\n'}
                    {'}'}
                  </pre>
                  <div className="px-3 py-1.5 border-t border-gray-100 dark:border-white/10 bg-gray-50 dark:bg-white/5 font-mono text-[11px] text-gray-500">
                    ✓ Valid JSON
                  </div>
                </div>
              </div>
              <div className="p-6 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-2xl md:text-[2rem] font-black tracking-[-0.05em] leading-tight text-gray-900 dark:text-white">Use free tools</h2>
                  <p className="text-sm md:text-base text-gray-500 dark:text-gray-400 mt-1">Format, convert and work with data.</p>
                </div>
                <button
                  onClick={() => document.getElementById('browse')?.scrollIntoView({ behavior: 'smooth' })}
                  className="shrink-0 px-5 py-2.5 rounded-full border-2 border-gray-900 dark:border-white text-gray-900 dark:text-white text-sm font-bold hover:bg-gray-900 hover:text-white dark:hover:bg-white dark:hover:text-black transition-colors"
                >
                  Browse tools
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Trust Stats Bar */}
      <div className="relative z-20 -mt-24 mb-32">
        <div className="container mx-auto px-6">
          <div
            ref={statsRef as React.RefObject<HTMLDivElement>}
            className="glass shadow-2xl rounded-[3rem] p-12 grid grid-cols-2 md:grid-cols-4 gap-12 text-center on-scroll"
          >
            <div>
              <div className="text-5xl font-black text-gray-900 dark:text-white mb-2 tabular-nums">
                <Counter value={aggregateStats.totalUsers || 10000} suffix="+" />
              </div>
              <div className="text-[11px] text-gray-400 uppercase tracking-[0.3em] font-black">Active Users</div>
            </div>
            <div>
              <div className="text-5xl font-black text-gray-900 dark:text-white mb-2 tabular-nums">
                <Counter value={aggregateStats.totalViews || 1000000} suffix="+" />
              </div>
              <div className="text-[11px] text-gray-400 uppercase tracking-[0.3em] font-black">Ops / Month</div>
            </div>
            <div>
              <div className="text-5xl font-black text-gray-900 dark:text-white mb-2 tabular-nums">
                <Counter value={toolRegistry.length} />
              </div>
              <div className="text-[11px] text-gray-400 uppercase tracking-[0.3em] font-black">Live Tools</div>
            </div>
            <div>
              <div className="text-5xl font-black text-gray-900 dark:text-white mb-2">100%</div>
              <div className="text-[11px] text-gray-400 uppercase tracking-[0.3em] font-black">Privacy First</div>
            </div>
          </div>
        </div>
      </div>

      {/* Recently Used & Pinned Tools Section */}
      {mounted && (recentTools.length > 0 || pinnedTools.length > 0) && (
          <section className="container mx-auto px-6 mb-32 anim-fade-up">
             {pinnedTools.length > 0 && (
               <div className="mb-20">
                 <div className="flex items-center gap-4 mb-10">
                   <div className="px-3 py-1 bg-brand-500/10 text-brand-500 text-[10px] font-black rounded-lg uppercase tracking-widest border border-brand-500/20">
                     FAVORITES
                   </div>
                   <h2 className="text-3xl font-black text-gray-900 dark:text-white">Pinned Tools</h2>
                 </div>
                 <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                    {pinnedTools.map(tool => (
                      <div key={`pinned-${tool.id}`} className="relative group">
                        <a
                          href={`/${tool.path}`}
                          className="flex items-center gap-5 p-4 rounded-[1.5rem] bg-white dark:bg-[#0A0A0A] border border-gray-100 dark:border-white/5 hover:border-brand-500/50 transition-all shadow-sm hover:shadow-xl h-full"
                        >
                           <div className={`w-11 h-11 flex items-center justify-center rounded-xl ${getCategoryColor(tool.category).split(' ')[0]} ${getCategoryColor(tool.category).split(' ')[1]} text-gray-400 group-hover:scale-110 transition-transform shadow-sm`}>
                             <tool.icon className="w-5 h-5 text-current" />
                           </div>
                           <div className="flex-1 overflow-hidden">
                             <div className="font-extrabold text-sm text-gray-900 dark:text-white group-hover:text-brand-500 transition-colors truncate">{tool.name}</div>
                             <div className="text-[10px] text-gray-400 font-bold uppercase tracking-widest">{tool.category}</div>
                           </div>
                        </a>
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            handleTogglePin(tool.id);
                          }}
                          className="absolute -top-2 -right-2 w-8 h-8 rounded-full bg-white dark:bg-gray-800 shadow-lg border border-gray-100 dark:border-white/10 flex items-center justify-center text-brand-500 opacity-0 group-hover:opacity-100 transition-opacity hover:scale-110 active:scale-95"
                          aria-label={`Unpin ${tool.name}`}
                        >
                          <PinOff className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                 </div>
               </div>
             )}

             {recentTools.length > 0 && (
               <div>
                 <div className="flex items-center gap-4 mb-10">
                   <div className="px-3 py-1 bg-gray-500/10 text-gray-500 text-[10px] font-black rounded-lg uppercase tracking-widest border border-gray-500/20">
                     HISTORY
                   </div>
                   <h2 className="text-3xl font-black text-gray-900 dark:text-white">Recent Activity</h2>
                 </div>
                 <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                    {recentTools.slice(0, 4).map(tool => (
                      <a
                        key={`recent-${tool.id}`}
                        href={`/${tool.path}`}
                        className="flex items-center gap-5 p-4 rounded-[1.5rem] bg-white dark:bg-[#0A0A0A] border border-gray-100 dark:border-white/5 hover:border-brand-500/50 transition-all shadow-sm hover:shadow-xl h-full"
                      >
                         <div className={`w-11 h-11 flex items-center justify-center rounded-xl ${getCategoryColor(tool.category).split(' ')[0]} ${getCategoryColor(tool.category).split(' ')[1]} text-gray-400 group-hover:scale-110 transition-transform shadow-sm`}>
                           <tool.icon className="w-5 h-5 text-current" />
                         </div>
                         <div className="flex-1 overflow-hidden">
                           <div className="font-extrabold text-sm text-gray-900 dark:text-white group-hover:text-brand-500 transition-colors truncate">{tool.name}</div>
                           <div className="text-[10px] text-gray-400 font-bold uppercase tracking-widest">{tool.category}</div>
                         </div>
                      </a>
                    ))}
                 </div>
               </div>
             )}
          </section>
      )}

      <section className="container mx-auto px-6 mb-40" id="browse">
        <div className="flex flex-col md:flex-row items-end justify-between mb-16 px-2 gap-8">
           <div className="max-w-xl text-left border-l-4 border-brand-500 pl-8">
             <h2 className="text-5xl font-black text-gray-900 dark:text-white mb-4 leading-none">Discover</h2>
             <p className="text-lg text-gray-500 dark:text-gray-400 font-medium">Explore professional-grade utilities across specialized domains.</p>
           </div>
           <div className="flex items-center gap-2 text-xs font-bold text-gray-400 uppercase tracking-widest bg-gray-100 dark:bg-white/5 px-4 py-2 rounded-full border border-gray-200 dark:border-white/10">
              <Sparkles className="w-3.5 h-3.5 text-brand-500" />
              <span>{toolRegistry.length} Tools Available</span>
           </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 mb-24">
           {/* All Tools Card */}
           <button
             onClick={() => {
               setSelectedCategory('All');
               document.getElementById('tool-listing')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
             }}
             className={`relative overflow-hidden group p-6 rounded-[1.5rem] border-2 transition-all flex flex-col items-start text-left min-h-[160px] hover:-translate-y-1 hover:scale-[1.02] active:scale-[0.98] ${
               selectedCategory === 'All'
                 ? 'bg-gray-900 border-gray-900 text-white dark:bg-white dark:border-white dark:text-black shadow-2xl'
                 : 'bg-white dark:bg-[#0A0A0A] border-gray-100 dark:border-white/5 hover:border-brand-500/50'
             }`}
           >
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center mb-6 ${selectedCategory === 'All' ? 'bg-brand-500 text-white' : 'bg-gray-100 dark:bg-white/5 text-gray-400'} group-hover:scale-110 transition-transform`}>
                <Layers className="w-5 h-5" />
              </div>
              <div>
                <span className="block text-xs font-black uppercase tracking-widest mb-1">Standard</span>
                <span className="text-lg font-black leading-none">All Utils</span>
              </div>
              {selectedCategory === 'All' && (
                <div className="absolute top-4 right-4 w-2 h-2 rounded-full bg-brand-500" />
              )}
           </button>

           {categories.map((cat) => {
             const config = getCategoryConfig(cat.name);
             const Icon = config.icon;
             const isActive = selectedCategory === cat.name;

             return (
               <button
                  key={cat.name}
                  onClick={() => {
                    setSelectedCategory(cat.name);
                    document.getElementById('tool-listing')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className={`relative overflow-hidden group p-6 rounded-[1.5rem] border-2 transition-all flex flex-col items-start text-left min-h-[160px] hover:-translate-y-1 hover:scale-[1.02] active:scale-[0.98] ${
                    isActive
                      ? `bg-white dark:bg-[#0A0A0A] border-transparent shadow-2xl ${config.glow}`
                      : 'bg-white dark:bg-[#0A0A0A] border-gray-100 dark:border-white/5 hover:border-gray-200 dark:hover:border-white/10'
                  }`}
               >
                  {isActive && (
                    <div className={`absolute -right-4 -top-4 w-24 h-24 bg-gradient-to-br ${config.color} opacity-20 blur-2xl rounded-full`} />
                  )}

                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center mb-6 transition-all duration-300 ${
                    isActive
                      ? `bg-gradient-to-br ${config.color} text-white shadow-lg`
                      : 'bg-gray-100 dark:bg-white/5 text-gray-400 group-hover:bg-gray-200 dark:group-hover:bg-white/10'
                  }`}>
                    <Icon className="w-5 h-5" />
                  </div>

                  <div className="relative z-10">
                    <span className={`block text-[9px] font-black uppercase tracking-widest mb-1 ${isActive ? 'text-brand-500' : 'text-gray-400'}`}>
                      {cat.count} Tools
                    </span>
                    <span className={`text-lg font-black leading-none ${isActive ? 'text-gray-900 dark:text-white' : 'text-gray-600 dark:text-gray-300'}`}>
                      {cat.name}
                    </span>
                  </div>

                  {isActive && (
                    <div className={`absolute top-4 right-4 w-2 h-2 rounded-full bg-gradient-to-br ${config.color}`} />
                  )}
               </button>
             );
           })}
        </div>

        {/* Sticky listing bar: stays under the header while scrolling through the tools */}
        <div id="tool-listing" className="sticky top-[var(--header-offset,64px)] transition-[top] duration-300 z-30 -mx-6 px-8 py-4 mb-12 bg-white/85 dark:bg-[#050505]/85 backdrop-blur-xl border-b border-gray-100 dark:border-white/5 flex flex-col md:flex-row items-center justify-between gap-4 md:gap-8 scroll-mt-24">
           <div className="flex flex-col">
              <h3 className="text-4xl font-black text-gray-900 dark:text-white capitalize leading-tight">
                {selectedCategory === 'All' ? tab === 'top' ? 'Trending Tools' : 'Global collection' : `${selectedCategory}`}
              </h3>
              <p className="text-sm text-gray-400 font-medium mt-1">
                Showing {filteredTools.length} {filteredTools.length === 1 ? 'utility' : 'utilities'} match your profile.
              </p>
           </div>
           
           <div className="flex items-center gap-4 w-full md:w-auto">
             <div className="relative flex-1 md:w-96 group">
                <Search className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400 group-focus-within:text-brand-500 transition-colors" />
                <input 
                  type="text" 
                  placeholder="Search tools, tags, use cases..."
                  value={searchTerm}
                  onChange={(e) => handleLocalSearch(e.target.value)}
                  className="w-full pl-14 pr-6 py-4 bg-gray-100/50 dark:bg-white/5 border border-transparent dark:border-white/10 rounded-2xl text-base focus:outline-none focus:ring-4 focus:ring-brand-500/10 transition-all dark:text-white shadow-inner"
                />
             </div>
             <div className="relative group">
                <label htmlFor="sort-select" className="sr-only">Sort tools by</label>
                <select 
                  id="sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'newest' | 'views' | 'upvotes')}
                  className="appearance-none pl-6 pr-14 py-4 bg-gray-100/50 dark:bg-white/5 border border-transparent dark:border-white/10 rounded-2xl text-sm font-black uppercase tracking-widest focus:outline-none cursor-pointer dark:text-white shadow-inner hover:bg-gray-200/50 dark:hover:bg-white/10 transition-all"
                >
                  <option value="newest">Newest</option>
                  <option value="views">Popular</option>
                  <option value="upvotes">Best Rated</option>
                </select>
                <ChevronDown className="absolute right-6 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400 pointer-events-none group-hover:text-brand-500 transition-colors" />
             </div>
           </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8 min-h-[400px]">
            {filteredTools.length > 0 ? (
              filteredTools.map((tool, index) => (
                <SlideInRight key={tool.id} delayMs={(index % 4) * 80}>
                  <ToolCard
                    tool={tool}
                    stats={metrics[tool.id] || getToolMetricsSync(tool.id)}
                    globalRank={rankedTools.findIndex(t => t.id === tool.id) + 1}
                    catClass={getCategoryColor(tool.category)}
                    isPinned={pinnedToolIds.includes(tool.id)}
                    onTogglePin={handleTogglePin}
                  />
                </SlideInRight>
              ))
            ) : (
              <div className="col-span-full flex flex-col items-center justify-center py-48 text-center anim-fade-up">
                <div className="w-24 h-24 bg-gray-100 dark:bg-white/5 rounded-[2rem] flex items-center justify-center mb-10">
                   <Search className="w-10 h-10 text-gray-300" />
                </div>
                <h4 className="text-3xl font-black text-gray-900 dark:text-white mb-4">No tools found</h4>
                <p className="text-gray-500 dark:text-gray-400 font-medium">Try searching for broader terms or categories.</p>
              </div>
            )}
        </div>
      </section>

      {/* Upcoming Tools Section */}
      <UpcomingTools />

      {/* Why Choose FreeTool SEO Section */}
      <section className="container mx-auto px-6 mb-32 border-t border-gray-100 dark:border-white/5 pt-32">
        <div className="max-w-4xl mx-auto text-center mb-16">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-brand-500/10 text-brand-500 text-[10px] font-black mb-8 border border-brand-500/20 uppercase tracking-[0.2em]">
             <Zap className="w-4 h-4" />
             <span>The FreeTool Advantage</span>
          </div>
          <h2 className="text-4xl md:text-5xl font-black text-gray-900 dark:text-white mb-6">
            Why We Built FreeTool Software Utilities
          </h2>
          <p className="text-xl text-gray-500 dark:text-gray-400 font-medium">
            Navigating dozens of disjointed, ad-riddled websites to find a reliable JSON formatter or an image compressor wastes valuable developer time. FreeTool fixes this entirely.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-12 font-medium text-gray-600 dark:text-gray-400">
           <div>
             <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">100% Free, Zero Ads, Zero Logins</h3>
             <p className="mb-6 leading-relaxed">
               Unlike other online developer utilities, FreeTool functions completely free without paywalls or annoying subscriptions. Our mission is to democratize high-quality, professional-grade developer tools that simply work. We completely removed the friction of creating user accounts. You can just open a tool and use it.
             </p>
             <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Unmatched Speed & Performance</h3>
             <p className="leading-relaxed">
               Our entire platform utilizes pure client-side processing using cutting-edge WebAssembly and Web Workers. Because the majority of our tools don't even talk to an external backend server, processing is instantaneous. No upload limits, no waiting for server queues, just instant results generated right from your own CPU cache.
             </p>
           </div>
           <div>
             <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Uncompromising Data Privacy</h3>
             <p className="mb-6 leading-relaxed">
               Security incidents shouldn't be the cost of formatting a JSON payload. FreeTool prioritizes zero-knowledge privacy. Because executions are client-side, your confidential API tokens, secret keys, or sensitive customer data never actually leave your machine's browser memory. When you use tools like our Password Generator or JSON formatter, you are completely protected.
             </p>
             <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Comprehensive Utility Suite</h3>
             <p className="leading-relaxed">
               With over 25+ integrated utilities spanning String Manipulation, Image Compression, PDF Merging, and CSS/SVG Art Generation, FreeTool is the only bookmark you need. Our integrated dashboard syncs perfectly with your workflow, allowing fast switching between tools without losing context.
             </p>
           </div>
        </div>
      </section>

      {/* Call to Action Section */}
      <section className="container mx-auto px-6 mb-40">
         <div className="relative p-16 md:p-28 rounded-[4rem] bg-gray-900 dark:bg-white overflow-hidden shadow-[0_50px_100px_-20px_rgba(59,130,246,0.3)]">
            <div className="absolute top-0 right-0 w-[50%] h-full bg-brand-500/20 skew-x-12 translate-x-1/2 pointer-events-none"></div>
            <div className="relative z-10 max-w-2xl text-left">
               <h2 className="text-5xl md:text-7xl font-black text-white dark:text-black mb-8 leading-[0.9] tracking-tighter">
                 Missing a tool?<br />We build fast.
               </h2>
               <p className="text-white/50 dark:text-black/50 text-xl mb-14 font-medium leading-relaxed">
                 Our roadmap is driven by our community. Submit your request today and we'll aim to ship it in record time.
               </p>
               <a
                 href="/contact"
                 className="inline-flex items-center gap-4 px-12 py-6 bg-brand-500 text-white rounded-2xl font-black text-2xl hover:scale-105 active:scale-95 transition-all shadow-2xl"
               >
                 Request a Tool
                 <Plus className="w-8 h-8" />
               </a>
            </div>
         </div>
      </section>
    </div>
  );
};
