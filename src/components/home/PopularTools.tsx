'use client';

import { useState } from 'react';
import { ArrowUpRight, MousePointerClick, X } from 'lucide-react';
import type { RegistryTool } from '@/tools/toolRegistry';
import { recordToolView } from '@/lib/toolStats';
import { PASTELS, PixelatedIcon, Reveal, SectionTitle } from './StudioSections';
import { QUICK_TOOLS } from './QuickTools';
import { ToolGlyph, hasToolGlyph } from './ServiceGlyph';

/*
 * "Popular Tools." — large cards. At rest a card shows the tool's pixel icon (a link to the
 * full page). Hover, focus or tap "Try it here" and the card turns into a working mini
 * version of the tool; the ↗ button still opens the full page.
 */

const PopularCard = ({ tool, index }: { tool: RegistryTool; index: number }) => {
  const Quick = QUICK_TOOLS[tool.id];
  const dark = index % 4 === 1;
  const href = `/${tool.path}/`;
  const [armed, setArmed] = useState(false); // widget mounted (on first hover/focus/tap)
  const [pinned, setPinned] = useState(false); // opened by tap; stays open until closed

  const show = pinned
    ? 'opacity-100'
    : 'opacity-0 translate-y-2 pointer-events-none group-hover/card:opacity-100 group-hover/card:translate-y-0 group-hover/card:pointer-events-auto group-focus-within/card:opacity-100 group-focus-within/card:translate-y-0 group-focus-within/card:pointer-events-auto';

  return (
    <div className="group/card">
      <div
        className={`relative min-h-[380px] md:min-h-0 md:aspect-[4/3] rounded-[6px] overflow-hidden ${dark ? 'bg-ft-ink' : PASTELS[index % PASTELS.length]}`}
        onPointerEnter={() => setArmed(true)}
        // also on move: catches a pointer that was already over the card before the page hydrated
        onPointerMove={armed ? undefined : () => setArmed(true)}
        onFocus={() => setArmed(true)}
      >
        {/* dotted texture */}
        <div
          className="absolute inset-0 opacity-[0.12]"
          style={{ backgroundImage: 'radial-gradient(currentColor 1px, transparent 1px)', backgroundSize: '18px 18px', color: dark ? '#fff' : '#141414' }}
          aria-hidden="true"
        />

        {/* at rest: the icon opens the full tool */}
        <a href={href} onClick={() => recordToolView(tool.id)} aria-label={`Open ${tool.name}`} className="absolute inset-0 flex items-center justify-center">
          {hasToolGlyph(tool.id) ? (
            <ToolGlyph
              id={tool.id}
              className={`w-1/4 h-1/4 max-w-[160px] transition-transform duration-700 ease-out group-hover/card:scale-110 ${dark ? 'text-white' : 'text-ft-ink'}`}
            />
          ) : (
            <PixelatedIcon
              icon={tool.icon}
              className={`w-1/5 h-1/5 max-w-[140px] transition-transform duration-700 ease-out group-hover/card:scale-110 ${dark ? 'text-white' : 'text-ft-ink'}`}
            />
          )}
        </a>

        {Quick && !pinned && (
          <button
            type="button"
            onClick={() => {
              setArmed(true);
              setPinned(true);
            }}
            className={`absolute bottom-4 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-opacity group-hover/card:opacity-0 ${
              dark ? 'bg-white text-ft-ink' : 'bg-ft-ink text-white'
            }`}
          >
            <MousePointerClick className="w-3.5 h-3.5" /> Try it here
          </button>
        )}

        {/* in use: the mini tool */}
        {Quick && armed && (
          <div className={`absolute inset-0 p-3 md:p-5 flex flex-col gap-3 transition-all duration-300 ease-out ${show}`}>
            <div className={`flex items-center gap-3 ${dark ? 'text-white' : 'text-ft-ink'}`}>
              <span className="text-[10px] uppercase tracking-[0.08em] opacity-70">Try it here</span>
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
                  className={`inline-flex items-center gap-1.5 rounded-full pl-3 pr-1 py-1 text-xs font-medium transition-colors ${
                    dark ? 'bg-white text-ft-ink hover:bg-ft-lime' : 'bg-ft-ink text-white hover:bg-ft-purple'
                  }`}
                >
                  Open full tool
                  <span className={`w-6 h-6 grid place-items-center rounded-full ${dark ? 'bg-ft-ink text-white' : 'bg-white text-ft-ink'}`}>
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

      <div className="flex items-center justify-between mt-2 text-[10px] uppercase tracking-[0.08em] text-gray-900 dark:text-gray-200">
        <a href={href} onClick={() => recordToolView(tool.id)} className="hover:underline underline-offset-4">
          {tool.name}
        </a>
        <span className="text-gray-500">_{tool.category}</span>
      </div>
    </div>
  );
};

export const PopularTools = ({ tools }: { tools: RegistryTool[] }) => (
  <section className="container mx-auto px-6 mb-28 md:mb-36">
    <Reveal>
      <SectionTitle className="mb-8">
        Popular
        <br />
        Tools.
      </SectionTitle>
    </Reveal>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-3 gap-y-8">
      {tools.map((tool, i) => (
        <PopularCard key={tool.id} tool={tool} index={i} />
      ))}
    </div>
  </section>
);
