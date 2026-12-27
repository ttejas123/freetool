'use client';

import { Plus, ArrowUpRight } from 'lucide-react';
import { toolRegistry, type RegistryTool } from '@/tools/toolRegistry';
import { recordToolView } from '@/lib/toolStats';
import { useEffect, useState } from 'react';
import { SERVICES } from '@/data/services';
import { HeroVideo } from './HeroVideo';
import { ServiceArt } from './ServiceArt';
import { ToolArt } from './ToolArt';

/*
 * Hero collage: a 5-column bento under the FREETOOL wordmark. One idea per tile, flat
 * colour blocks (ink, orange, violet, stone), and a looping video centrepiece.
 * Ambient motion: the centrepiece video and the services slider; the rest reacts to hover.
 */

const tile = 'relative rounded-[18px] overflow-hidden';

/* Tones for the four popular-tool tiles, in source order (c3r1, c4r1, c1r2, c3r2). */
const POPULAR_TONES = [
  { bg: 'bg-ft-stone', text: 'text-ft-ink' },
  { bg: 'bg-ft-violet', text: 'text-ft-ink' },
  { bg: 'bg-ft-orange', text: 'text-white' },
  { bg: 'bg-ft-violet', text: 'text-ft-ink' },
];

/**
 * A popular tool: the tool's illustrated art, centred. No visible name (it's in aria-label).
 */
const PopularTile = ({ tool, rank, bg }: { tool: RegistryTool; rank: number; bg?: string }) => {
  const tone = bg ? { bg, text: 'text-ft-ink' } : POPULAR_TONES[(rank - 1) % POPULAR_TONES.length];
  return (
    <a
      href={`/${tool.path}/`}
      onClick={() => recordToolView(tool.id)}
      aria-label={tool.name}
      className={`${tile} group ${tone.bg} ${tone.text} flex items-center justify-center anim-fade-up anim-delay-${2 + rank}`}
    >
      <div className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
        <div className="w-[150%] shrink-0 flex items-center justify-center scale-[0.56] xl:scale-[0.62] origin-center transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[0.6] xl:group-hover:scale-[0.66]">
          <ToolArt tool={tool} />
        </div>
      </div>
      <ArrowUpRight
        aria-hidden="true"
        className="absolute top-4 right-4 w-4 h-4 opacity-60 transition-transform duration-300 group-hover:rotate-45 group-hover:opacity-100"
      />
    </a>
  );
};

/* ─── Services slider (orange tile) ──────────────────────────────────────── */

const SLIDE_MS = 3200;
const EASE = 'ease-[cubic-bezier(0.22,1,0.36,1)]';

/**
 * Every service in turn: "WE BUILD" label, the service's illustration (ServiceArt) and its
 * title. Auto-advances; hovering pauses it and plays the illustration's "working" animation
 * (each slide is a `group`). Stays still under prefers-reduced-motion.
 */
const ServicesTile = ({ bg = 'bg-ft-orange' }: { bg?: string }) => {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % SERVICES.length), SLIDE_MS);
    return () => window.clearInterval(id);
  }, [paused]);

  return (
    <div
      className={`${tile} ${bg} anim-fade-up anim-delay-3`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      role="region"
      aria-roledescription="carousel"
      aria-label="Our services"
    >
      {SERVICES.map((s, i) => {
        const state = i === index ? 'now' : i < index ? 'past' : 'next';
        const move =
          state === 'now' ? 'translate-y-0 opacity-100' : state === 'past' ? '-translate-y-4 opacity-0' : 'translate-y-4 opacity-0';
        return (
          <a
            key={s.id}
            href={`/services#${s.id}`}
            tabIndex={state === 'now' ? 0 : -1}
            aria-hidden={state !== 'now'}
            aria-label={`We build: ${s.title}. ${s.blurb}`}
            className={`group absolute inset-0 px-4 pt-4 flex flex-col text-ft-ink ${state === 'now' ? 'z-1' : 'pointer-events-none'}`}
          >
            <div className="relative z-1 flex items-start justify-between gap-2">
              <span className="font-mono text-[11px] font-medium uppercase tracking-[0.14em]">We build</span>
              <ArrowUpRight className="w-4 h-4 transition-transform duration-300 group-hover:rotate-45" aria-hidden="true" />
            </div>
            {/* illustration sits on the tile's bottom edge, overhanging a little so it reads as flush */}
            <div className={`flex-1 min-h-0 flex items-end justify-center transition-all duration-700 ${EASE} ${move}`}>
              <div className="translate-y-5 scale-[0.9] xl:scale-105 origin-bottom">
                <ServiceArt id={s.id} />
              </div>
            </div>
          </a>
        );
      })}
    </div>
  );
};

/** Statement tile → all tools: one line of copy and a row of overlapping rings. */
const StatementTile = () => (
  <a
    href="/tools"
    aria-label={`Browse all ${toolRegistry.length}+ free tools`}
    className={`${tile} group bg-ft-ink text-white hover:[--ring-spread:6px] col-span-2 row-span-2 xl:col-span-1 p-5 flex flex-col anim-fade-up anim-delay-5`}
  >
    <p className="text-[19px] xl:text-[21px] font-medium leading-[1.2] tracking-[-0.03em]">
      {toolRegistry.length}+ free tools that run right in your browser.
    </p>
    <span className="mt-3 inline-flex items-center gap-1 text-[13px] text-gray-400 group-hover:text-white transition-colors">
      Browse all <ArrowUpRight className="w-4 h-4 transition-transform duration-300 group-hover:rotate-45" aria-hidden="true" />
    </span>
    <svg viewBox="0 0 300 92" aria-hidden="true" className="absolute left-0 bottom-8 w-[118%] max-w-none h-auto overflow-visible">
      {[0, 1, 2, 3].map((i) => (
        <circle
          key={i}
          cx={46 + i * 70}
          cy="46"
          r="40"
          fill="none"
          stroke="#ff5a36"
          strokeWidth="6"
          className="transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: `translateX(calc(var(--ring-spread, 0px) * ${i}))` }}
        />
      ))}
    </svg>
  </a>
);

export const HeroCollage = ({ popular }: { popular: RegistryTool[] }) => {
  const newest = toolRegistry[toolRegistry.length - 1];
  const pill =
    'inline-flex items-center gap-1.5 self-start px-3 py-1 rounded-full border border-white/70 text-white text-[12px] hover:bg-white hover:text-ft-ink transition-colors';

  return (
    /*
     * The video tile always has the video's own 16:10 shape, so it fills edge to edge:
     * - phones: the full-width first row, 100cqw / 1.6 tall;
     * - md–lg (4 columns): 3 columns × 2 rows, with two tiles stacked beside it;
     * - xl (5 columns, 1fr 3fr 1fr 1fr 1fr): the 3fr column × 2 rows, small tiles close to square.
     * The first two rows are sized from the container width so the tile stays exactly 16:10.
     */
    <div className="@container">
    <div className="grid grid-flow-row-dense grid-cols-2 md:grid-cols-4 xl:grid-cols-[1fr_3fr_1fr_1fr_1fr] grid-rows-[calc(100cqw_/_1.6)] md:grid-rows-[repeat(2,calc((((100cqw_-_24px)_*_3_/_4_+_16px)_/_1.6_-_8px)_/_2))] xl:grid-rows-[repeat(2,calc(((100cqw_-_32px)_*_3_/_7_/_1.6_-_8px)_/_2))] auto-rows-[150px] md:auto-rows-[170px] gap-2">
      {/* Tags */}
      <div className={`${tile} bg-ft-ink p-4 flex flex-col gap-2 anim-fade-up anim-delay-1`}>
        <a href={`/${newest.path}/`} className={pill}>
          <Plus className="w-3 h-3" /> New tool
        </a>
        <a href="/json-formatter/" className={pill}>
          <Plus className="w-3 h-3" /> JSON Formatter
        </a>
        <a href="/tools" className={pill}>
          +{toolRegistry.length} free tools
        </a>
      </div>

      {/* Centrepiece video */}
      <HeroVideo className={`${tile} col-span-2 md:col-span-3 md:row-span-2 xl:col-span-1 order-first xl:order-none anim-fade-up anim-delay-2`} />

      {/* Row 1: services in the grey card (column 3), popular #2 (column 4) */}
      <ServicesTile bg="bg-ft-stone" />
      <PopularTile tool={popular[1]} rank={2} />

      {/* Tall statement tile → all tools (column 5) */}
      <StatementTile />

      {/* Row 2: popular #3 (column 1), #4 (column 3), #1 in the orange card (column 4) */}
      {popular.slice(2, 4).map((t, i) => <PopularTile key={t.id} tool={t} rank={i + 3} />)}
      <PopularTile tool={popular[0]} rank={1} bg="bg-ft-orange" />
    </div>
    </div>
  );
};
