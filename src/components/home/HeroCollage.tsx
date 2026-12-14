'use client';

import {
  Plus,
  ArrowUpRight,
  Table,
  Lock,
  Palette,
  Pipette,
  CaseSensitive,
  Hash,
  Workflow,
  Braces,
  KeyRound,
  QrCode,
  Image as ImageIcon,
  Link2,
} from 'lucide-react';
import { SERVICES } from '@/data/services';
import { useEffect, useState } from 'react';
import { toolRegistry, type RegistryTool } from '@/tools/toolRegistry';
import { recordToolView } from '@/lib/toolStats';
import { PixelatedIcon } from './StudioSections';
import { ToolArt } from './ToolArt';
import { ToolScene } from './ToolScene';
import { ServiceGlyph } from './ServiceGlyph';

/*
 * Hero collage: a 5-column bento of illustrated tiles under the FREETOOL wordmark.
 * All artwork is inline SVG/CSS so it stays sharp and costs no image requests.
 */

const tile = 'relative rounded-[18px] overflow-hidden';

/* Tones for the four popular-tool tiles, in grid order (matches the mock: stone, violet / violet, orange). */
const POPULAR_TONES = [
  { bg: 'bg-ft-stone', text: 'text-ft-ink', icon: 'text-ft-orange' },
  { bg: 'bg-ft-violet', text: 'text-ft-ink', icon: 'text-white' },
  { bg: 'bg-ft-violet', text: 'text-ft-ink', icon: 'text-white' },
  { bg: 'bg-ft-orange', text: 'text-white', icon: 'text-white' },
];

const PopularTile = ({ tool, rank }: { tool: RegistryTool; rank: number }) => {
  const tone = POPULAR_TONES[(rank - 1) % POPULAR_TONES.length];
  return (
    <a
      href={`/${tool.path}/`}
      onClick={() => recordToolView(tool.id)}
      className={`${tile} group ${tone.bg} ${tone.text} p-4 flex flex-col anim-fade-up anim-delay-${2 + rank}`}
    >
      <div className="flex justify-end w-full gap-2">
        {/* <span className="text-[10px] font-medium uppercase tracking-[0.08em] opacity-80">#{rank} Popular</span> */}
        <ArrowUpRight className="w-4 h-4 opacity-70 transition-transform duration-300 group-hover:rotate-45" />
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center" aria-hidden="true">
        <div className="w-[150%] shrink-0 flex items-center justify-center scale-[0.66] xl:scale-[0.72] origin-center">
          <ToolArt tool={tool} />
        </div>
      </div>
      <div className="text-[15px] font-medium tracking-[-0.02em] leading-tight truncate">{tool.name}</div>
    </a>
  );
};

/* ─── Services slider (orange tile) ──────────────────────────────────────── */

const SLIDE_MS = 3200;
const EASE = 'ease-[cubic-bezier(0.22,1,0.36,1)]';

/**
 * One service at a time: "WE BUILD" label, a big pixel icon and the title, both in a
 * deep orange tone, with dash indicators at the bottom. Auto-advances; pauses on
 * hover/focus and stays still under prefers-reduced-motion.
 */
const ServicesSlider = () => {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % SERVICES.length), SLIDE_MS);
    return () => window.clearInterval(id);
  }, [paused]);

  return (
    <div
      className={`${tile} bg-ft-orange anim-fade-up anim-delay-2`}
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
            href={`/contact?service=${encodeURIComponent(s.title)}`}
            tabIndex={state === 'now' ? 0 : -1}
            aria-hidden={state !== 'now'}
            aria-label={`We build: ${s.title}. ${s.blurb}`}
            className={`group absolute inset-0 px-4 pt-4 pb-7 flex flex-col ${state === 'now' ? 'z-[1]' : 'pointer-events-none'}`}
          >
            <div className="flex items-start justify-between gap-2 text-ft-ink">
              <span className="font-mono text-[11px] font-medium uppercase tracking-[0.14em]">We build</span>
              <ArrowUpRight className="w-4 h-4 transition-transform duration-300 group-hover:rotate-45" />
            </div>
            <div className="flex-1 flex flex-col items-center justify-center gap-6 text-center text-[#8a2610]">
              <div className={`transition-all duration-700 ${EASE} ${move}`}>
                <ServiceGlyph
                  id={s.glyph}
                  className="w-14 h-14 xl:w-16 xl:h-16 transition-transform duration-500 group-hover:scale-110"
                />
              </div>
              <div
                className={`text-[19px] xl:text-[22px] font-semibold tracking-[-0.03em] leading-tight transition-all duration-700 delay-75 ${EASE} ${move}`}
              >
                {s.title}
              </div>
            </div>
          </a>
        );
      })}

      {/* dash indicators */}
      {/* <div className="absolute inset-x-0 bottom-3 z-10 flex justify-center gap-1">
        {SERVICES.map((s, i) => (
          <button
            key={s.id}
            onClick={() => setIndex(i)}
            aria-label={`Show ${s.title}`}
            aria-current={i === index}
            className="py-1.5"
          >
            <span
              className={`block h-[3px] w-3 transition-colors duration-300 ${
                i === index ? 'bg-ft-ink' : 'bg-[#8a2610]/40 hover:bg-[#8a2610]/70'
              }`}
            />
          </button>
        ))}
      </div> */}
    </div>
  );
};

/* ─── Icon wall (5th column) ─────────────────────────────────────────────── */

const WALL_ICONS = [Table, Lock, Palette, Pipette, CaseSensitive, Hash, Workflow, Braces, KeyRound, QrCode, ImageIcon, Link2];
const WALL_COLORS = ['text-ft-orange', 'text-ft-violet', 'text-white'];

/** One wall column: all 12 icons (offset per column), rendered twice so a -50% shift loops seamlessly. */
const WallColumn = ({ offset, up }: { offset: number; up: boolean }) => {
  const icons = WALL_ICONS.map((_, i) => (i + offset) % WALL_ICONS.length);
  return (
    <div className={`flex flex-col ${up ? 'anim-wall-up' : 'anim-wall-down'}`}>
      {[...icons, ...icons].map((idx, i) => {
        const Icon = WALL_ICONS[idx];
        return (
          // pb instead of gap keeps the doubled list exactly 2× one copy, so the loop has no jump
          <div key={i} className="pb-2">
            <div className={`w-[58px] h-[58px] rounded-[12px] bg-[#232323] flex items-center justify-center ${WALL_COLORS[idx % WALL_COLORS.length]}`}>
              <PixelatedIcon icon={Icon} className="w-8 h-8" />
            </div>
          </div>
        );
      })}
    </div>
  );
};

const IconWall = () => (
  <a
    href="/tools"
    aria-label={`Browse all ${toolRegistry.length}+ free tools`}
    className={`${tile} bg-ft-ink col-span-2 row-span-2 lg:col-span-1 anim-fade-up anim-delay-5`}
  >
    <div className="absolute inset-x-0 top-0 bottom-[88px] flex justify-center gap-2 overflow-hidden pt-2" aria-hidden="true">
      {[0, 1, 2, 3].map((c) => (
        <WallColumn key={c} offset={c * 3} up={c % 2 === 0} />
      ))}
      <div className="absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-ft-ink to-transparent pointer-events-none" />
      <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-ft-ink to-transparent pointer-events-none" />
    </div>
    <div className="absolute inset-x-0 bottom-0 h-[88px] bg-ft-ink border-t border-[#2A2A2A] px-5 flex items-center gap-3">
      <span className="text-[54px] font-extrabold leading-none text-ft-orange tracking-[-0.04em]">40+</span>
      <span className="font-mono text-[12px] tracking-[0.12em] text-gray-400">FREE TOOLS</span>
    </div>
  </a>
);

export const HeroCollage = ({ popular }: { popular: RegistryTool[] }) => {
  const newest = toolRegistry[toolRegistry.length - 1];
  const pill =
    'inline-flex items-center gap-1.5 self-start px-3 py-1 rounded-full border border-white/70 text-white text-[12px] hover:bg-white hover:text-ft-ink transition-colors';

  return (
    <div className="grid grid-flow-row-dense grid-cols-2 md:grid-cols-4 lg:grid-cols-[1fr_2fr_1fr_1fr_1fr] auto-rows-[150px] md:auto-rows-[170px] xl:auto-rows-[190px] gap-2">
      {/* Tags */}
      <div className={`${tile} bg-ft-ink p-4 flex flex-col gap-2 anim-fade-up anim-delay-1`}>
        <a href={`/${newest.path}/`} className={pill}>
          <Plus className="w-3 h-3" /> New tool
        </a>
        <a href="/json-formatter/" className={pill}>
          <Plus className="w-3 h-3" /> JSON Formatter
        </a>
        <a href="/#browse" className={pill}>
          +{toolRegistry.length} free tools
        </a>
      </div>

      {/* Feature scene: a tool turning IN into OUT, cycling through tools */}
      <ToolScene
        className={`${tile} col-span-2 md:col-span-2 lg:col-span-1 row-span-2 order-first lg:order-none anim-fade-up anim-delay-2`}
      />


      {/* Most popular tools (columns 3–4) */}
      {popular.slice(0, 2).map((t, i) => <PopularTile key={t.id} tool={t} rank={i + 1} />)}

      {/* Icon wall → all tools */}
      <IconWall />

      {/* Services: auto-sliding, one service per slide */}
      <ServicesSlider />


      {popular.slice(2, 4).map((t, i) => <PopularTile key={t.id} tool={t} rank={i + 3} />)}
    </div>
  );
};
