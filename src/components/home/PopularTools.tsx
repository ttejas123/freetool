'use client';

import { useState } from 'react';
import { ArrowUpRight, MousePointerClick, X } from 'lucide-react';
import type { RegistryTool } from '@/tools/toolRegistry';
import { recordToolView } from '@/lib/toolStats';
import { PASTELS, Reveal, SectionTitle } from './StudioSections';
import { QUICK_TOOLS } from './QuickTools';
import { LiveArt } from './LiveArt';

/*
 * "Popular Tools." — a bento of large cards (wide/narrow, alternating per row).
 * At rest a card shows rank, category, the tool's pixel icon, name and one-line pitch.
 * Hover, focus or tap "Try it here" and the card turns into a working mini version
 * of the tool; "Open full tool" still goes to the full page.
 */

const SPANS = ['md:col-span-7', 'md:col-span-5', 'md:col-span-5', 'md:col-span-7'];

const PopularCard = ({ tool, index }: { tool: RegistryTool; index: number }) => {
  const Quick = QUICK_TOOLS[tool.id];
  const dark = index % 4 === 1;
  const href = `/${tool.path}/`;
  const [armed, setArmed] = useState(false); // widget mounted (on first hover/focus/tap)
  const [pinned, setPinned] = useState(false); // opened by tap; stays open until closed

  const ink = dark ? 'text-white' : 'text-ft-ink';
  // fade the at-rest face only once the widget is mounted, so the card is never blank
  const rest = pinned
    ? 'opacity-0'
    : Quick && armed
      ? 'transition-opacity duration-300 group-hover/card:opacity-0 group-focus-within/card:opacity-0'
      : '';
  const blurb = tool.description.replace(/<[^>]+>/g, '');
  const show = pinned
    ? 'opacity-100'
    : 'opacity-0 translate-y-2 pointer-events-none group-hover/card:opacity-100 group-hover/card:translate-y-0 group-hover/card:pointer-events-auto group-focus-within/card:opacity-100 group-focus-within/card:translate-y-0 group-focus-within/card:pointer-events-auto';

  return (
    <div className={`group/card ${SPANS[index % SPANS.length]}`}>
      <div
        className={`relative h-[440px] md:h-[480px] rounded-[10px] overflow-hidden ${dark ? 'bg-ft-ink' : PASTELS[index % PASTELS.length]} ${ink}`}
        onPointerEnter={() => setArmed(true)}
        // also on move: catches a pointer that was already over the card before the page hydrated
        onPointerMove={armed ? undefined : () => setArmed(true)}
        onFocus={() => setArmed(true)}
      >
        {/* dotted texture */}
        <div
          className="absolute inset-0 opacity-[0.12]"
          style={{ backgroundImage: 'radial-gradient(currentColor 1px, transparent 1px)', backgroundSize: '18px 18px' }}
          aria-hidden="true"
        />

        {/* at rest: the whole card opens the full tool */}
        <a href={href} onClick={() => recordToolView(tool.id)} aria-label={`Open ${tool.name}`} className={`group absolute inset-0 flex flex-col p-5 md:p-7 ${rest}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              {/* <span className="font-mono text-sm tabular-nums opacity-60">{String(index + 1).padStart(2, '0')}</span>
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.08em] ${dark ? 'bg-white/10' : 'bg-white/60'}`}>
                {tool.category}
              </span> */}
            </div>
            <span
              className={`w-10 h-10 grid place-items-center rounded-full transition-transform duration-300 group-hover/card:rotate-45 bg-[#5327BA] text-white`}
              aria-hidden="true"
            >
              <ArrowUpRight className="w-4 h-4" />
            </span>
          </div>

          {/* looping scene of the tool at work */}
          <div className="flex-1 grid place-items-center pointer-events-none">
            <LiveArt tool={tool} dark={dark} />
          </div>

          <div className="pr-0 md:pr-36">
            <h3 className="text-2xl md:text-[32px] font-medium tracking-[-0.03em] leading-[1.05]">{tool.name}</h3>
            {/* <p className="mt-2 text-sm leading-snug opacity-70 line-clamp-2 max-w-md">{blurb}</p> */}
          </div>
        </a>

        {Quick && !pinned && (
          <button
            type="button"
            onClick={() => {
              setArmed(true);
              setPinned(true);
            }}
            className={`absolute bottom-5 right-5 md:bottom-7 md:right-7 hidden md:inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium bg-[#5327BA] text-white shadow-lg shadow-[#5327BA]/30 ${rest}`}
          >
            <MousePointerClick className="w-3.5 h-3.5" /> Hover to try
          </button>
        )}
        {Quick && !pinned && (
          <button
            type="button"
            onClick={() => {
              setArmed(true);
              setPinned(true);
            }}
            className={`md:hidden absolute top-16 right-5 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium bg-[#5327BA] text-white`}
          >
            <MousePointerClick className="w-3.5 h-3.5" /> Try it here
          </button>
        )}

        {/* in use: the mini tool */}
        {Quick && armed && (
          <div className={`absolute inset-0 p-3 md:p-5 flex flex-col gap-3 transition-all duration-300 ease-out ${show}`}>
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs tabular-nums opacity-60">{String(index + 1).padStart(2, '0')}</span>
              <span className="text-sm font-medium truncate">{tool.name}</span>
              <span className="ml-auto flex items-center gap-1.5 shrink-0">
                {pinned && (
                  <button
                    type="button"
                    onClick={() => setPinned(false)}
                    aria-label="Close"
                    className={`w-8 h-8 grid place-items-center rounded-full ${dark ? 'bg-white/10 hover:bg-white/20' : 'bg-white/60 hover:bg-white'} transition-colors`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
                <a
                  href={href}
                  onClick={() => recordToolView(tool.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full pl-3 pr-1 py-1 text-xs font-medium transition-colors bg-[#5327BA] text-white hover:bg-[#46209d]`}
                >
                  Open full tool
                  <span className="w-6 h-6 grid place-items-center rounded-full bg-white text-[#5327BA]">
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </span>
                </a>
              </span>
            </div>
            <div className="flex-1 min-h-0 overflow-auto rounded-[12px] bg-white p-3 md:p-4 text-ft-ink shadow-[0_20px_50px_-20px_rgba(0,0,0,0.35)]">
              <Quick />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const PopularTools = ({ tools }: { tools: RegistryTool[] }) => (
  <section className="container mx-auto px-6 mb-28 md:mb-36">
    <Reveal className="mb-10 flex flex-col md:flex-row md:items-end md:justify-between gap-6">
      <SectionTitle>
        Popular
        <br />
        Tools.
      </SectionTitle>
      <div className="flex flex-col md:items-end gap-4 max-w-sm">
        <p className="text-sm leading-relaxed text-gray-600 dark:text-gray-400 md:text-right">
          The tools people open most. Hover a card to try it right here — no sign-up, nothing leaves your browser.
        </p>
        <a
          href="/#browse"
          className="group inline-flex items-center gap-2 rounded-full border border-gray-200 dark:border-white/15 pl-4 pr-1 py-1 text-sm text-gray-900 dark:text-white hover:border-gray-900 dark:hover:border-white transition-colors w-fit"
        >
          All tools
          <span className="w-7 h-7 grid place-items-center rounded-full bg-[#5327BA] text-white transition-transform duration-300 group-hover:rotate-45">
            <ArrowUpRight className="w-3.5 h-3.5" />
          </span>
        </a>
      </div>
    </Reveal>
    <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
      {tools.map((tool, i) => (
        <PopularCard key={tool.id} tool={tool} index={i} />
      ))}
    </div>
  </section>
);
