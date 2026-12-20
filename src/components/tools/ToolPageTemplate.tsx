'use client';

import React, { useEffect, useState } from 'react';
import { ArrowLeft, Pin, PinOff } from 'lucide-react';
import { toolRegistry, type RegistryTool } from '@/tools/toolRegistry';
import { trackEvent } from '@/lib/analytics';
import { getPinnedTools, togglePinTool } from '@/lib/toolStats';
import { ArrowDot, PixelatedIcon } from '@/components/home/StudioSections';
import { toast } from '@/store/toastStore';
import { RichToolDescription } from '@/components/ui/RichToolDescription';
import { HowToUse } from '@/components/tools/HowToUse';
import { HOW_TO_USE } from '@/data/howToUse';

/*
 * The one frame every tool page shares, in the site's studio style:
 * an entrance ("← All tools" + Pin, then the pixel-icon tile, name and one short line),
 * the tool on a shared soft floor, a reading corner (guide + questions), then related tools.
 * Tools render only their working UI inside; they don't draw their own title.
 */

interface ToolPageTemplateProps {
  toolPath: string;
  children: React.ReactNode;
}

/** Same pixel-icon inks the home page uses, picked per tool so a tool always gets the same one. */
const INKS = ['text-ft-orange', 'text-ft-violet', 'text-ft-lime', 'text-white'];
const inkFor = (id: string) => INKS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % INKS.length];

/** First sentence of the (HTML) description: enough to say what the tool does. */
const pitch = (html: string) => {
  const text = html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  const end = text.search(/[.!?](\s|$)/);
  return end > 0 ? text.slice(0, end + 1) : text;
};

const RelatedCard = ({ tool }: { tool: RegistryTool }) => (
  <a
    href={`/${tool.path}`}
    className="group flex items-center gap-4 rounded-[18px] border border-gray-200 dark:border-white/10 p-4 md:p-5 transition-colors hover:border-gray-900 dark:hover:border-white"
  >
    <span className={`w-11 h-11 shrink-0 rounded-[12px] bg-[#232323] grid place-items-center ${inkFor(tool.id)}`} aria-hidden="true">
      <PixelatedIcon icon={tool.icon} className="w-6 h-6" />
    </span>
    <span className="min-w-0 flex-1">
      <span className="block text-base md:text-lg font-medium tracking-[-0.02em] text-gray-900 dark:text-white truncate">{tool.name}</span>
      <span className="block text-sm text-gray-500 dark:text-gray-400 truncate">{pitch(tool.description)}</span>
    </span>
    <ArrowDot />
  </a>
);

export function ToolPageTemplate({ toolPath, children }: ToolPageTemplateProps) {
  const tool = toolRegistry.find((t) => t.path === toolPath);
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    if (!tool) return;
    trackEvent('tool_opened', {
      tool: tool.id,
      category: tool.category,
    });
    // pins live in localStorage, which the server can't see: read them once after mount
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPinned(getPinnedTools().includes(tool.id));
  }, [tool]);

  if (!tool) return <>{children}</>;

  // Full-screen tools (e.g. Notes) keep the whole viewport to themselves.
  if (tool.fullScreen) {
    return <div className="flex flex-col flex-1 h-full w-full">{children}</div>;
  }

  // same category first, topped up with other tools so there are always four
  const related = [
    ...toolRegistry.filter((t) => t.category === tool.category && t.id !== tool.id),
    ...toolRegistry.filter((t) => t.category !== tool.category),
  ].slice(0, 4);

  const togglePin = () => {
    try {
      setPinned(togglePinTool(tool.id));
    } catch (err) {
      // more than 15 pins
      toast.error(err instanceof Error ? err.message : 'Could not pin this tool.');
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1920px] px-3 md:px-4 pt-5 md:pt-8 pb-8">
      {/* entrance: way back + pin on one line, then who this tool is */}
      <header className="px-1 md:px-2">
        <div className="flex items-center justify-between gap-4">
          <a
            href="/tools"
            className="group inline-flex items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" /> All tools
          </a>
          <button
            type="button"
            onClick={togglePin}
            aria-pressed={pinned}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
              pinned
                ? 'bg-ft-ink text-white dark:bg-white dark:text-ft-ink'
                : 'border border-gray-200 dark:border-white/15 text-gray-900 dark:text-white hover:border-gray-900 dark:hover:border-white'
            }`}
          >
            {pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
            {pinned ? 'Pinned' : 'Pin tool'}
          </button>
        </div>

        <div className="mt-6 md:mt-8 flex items-center gap-4 md:gap-5">
          <span
            className={`w-14 h-14 md:w-16 md:h-16 shrink-0 rounded-[14px] bg-[#232323] grid place-items-center ${inkFor(tool.id)}`}
            aria-hidden="true"
          >
            <PixelatedIcon icon={tool.icon} className="w-8 h-8 md:w-9 md:h-9" />
          </span>
          <div className="min-w-0">
            <h1 className="text-3xl md:text-5xl font-medium tracking-[-0.04em] leading-[0.95] text-gray-900 dark:text-white">{tool.name}.</h1>
            <p className="mt-2 text-base md:text-lg text-gray-500 dark:text-gray-400 max-w-3xl">{pitch(tool.description)}</p>
          </div>
        </div>
      </header>

      {/* workspace: every tool sits on the same soft floor, so all 40 read as one set */}
      <div id="tool" className="scroll-mt-24 mt-8 md:mt-10 rounded-[24px] bg-ft-mist dark:bg-white/[0.03] p-3 md:p-6 has-[[data-editor]]:bg-transparent has-[[data-editor]]:p-0 has-[[data-editor]]:rounded-none">{children}</div>

      {/* how to use: three illustrated steps */}
      {HOW_TO_USE[tool.id] && <HowToUse steps={HOW_TO_USE[tool.id]} />}

      {/* reading corner */}
      <RichToolDescription tool={tool} />

      {/* exit: where to go next */}
      <section className="mt-20 md:mt-28 px-1 md:px-2">
        <h2 className="mb-6 text-3xl md:text-4xl font-medium tracking-[-0.04em] leading-[0.95] text-gray-900 dark:text-white">
          More tools like this.
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {related.map((t) => (
            <RelatedCard key={t.id} tool={t} />
          ))}
        </div>
      </section>
    </div>
  );
}
