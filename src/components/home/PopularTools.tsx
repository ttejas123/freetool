'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import type { RegistryTool } from '@/tools/toolRegistry';
import { recordToolView } from '@/lib/toolStats';
import { PASTELS, PixelatedIcon, SectionHead } from './StudioSections';
import { ToolArt } from './ToolArt';
import { HowItWorks } from './HowItWorks';

/*
 * "Popular tools.": the most-opened tools as one group of cards, white in light mode and black in dark, in two uneven columns. Each card
 * has its tool's illustration, and folds down to its name. Once in view the cards slide
 * together, then their rows come in one by one out of a blur (.pop-* in index.css).
 */

/** Rows come in one after another: the nth thing in a card. */
const nth = (n: number) => ({ '--n': n }) as React.CSSProperties;

/** The tool's illustration. Under the mouse, or after a tap, a line drawing shows how the tool works instead. */
const Picture = ({ tool, tone }: { tool: RegistryTool; tone: string }) => {
  const [how, setHow] = useState(false);
  return (
    <div
      aria-hidden="true"
      style={nth(0)}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setHow(true)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setHow(false)}
      onPointerUp={(e) => e.pointerType !== 'mouse' && setHow(!how)}
      className={`pop-in relative grid h-44 place-items-center overflow-hidden rounded-xl text-ft-ink md:h-52 ${tone}`}
    >
      <div className={`transition-[opacity,scale] duration-300 motion-reduce:transition-none md:scale-110 ${how ? 'scale-95 opacity-0 md:scale-100' : ''}`}>
        <ToolArt tool={tool} />
      </div>
      {how && (
        <div className="absolute inset-0 grid place-items-center">
          <HowItWorks id={tool.id} />
        </div>
      )}
    </div>
  );
};

const Card = ({ tool, from, tone }: { tool: RegistryTool; from: string; tone: string }) => {
  const [open, setOpen] = useState(true);
  const body = `popular-${tool.id}`;
  return (
    <article style={{ '--from': from } as React.CSSProperties} className="pop-card rounded-[20px] border border-gray-200 bg-white text-ft-ink dark:border-white/10 dark:bg-ft-ink dark:text-white">
      <header style={nth(0)} className="pop-in flex items-center gap-2 p-3 pl-4 md:pl-5">
        <h3 className="min-w-0 flex-1">
          <button type="button" aria-expanded={open} aria-controls={body} onClick={() => setOpen(!open)} className="group flex w-full cursor-pointer items-center gap-4 rounded-lg text-left">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gray-100 dark:bg-white/[0.06] text-amber-700 dark:text-amber-400">
              <PixelatedIcon icon={tool.icon} className="h-6 w-6" />
            </span>
            <span className="min-w-0 flex-1 truncate text-lg md:text-xl font-normal leading-tight tracking-[-0.03em]">{tool.name}</span>
            <ChevronDown aria-hidden="true" className={`h-5 w-5 shrink-0 text-gray-600 dark:text-white/60 transition-[rotate,color] duration-500 group-hover:text-ft-ink dark:group-hover:text-white ${open ? 'rotate-180' : ''}`} strokeWidth={1.5} />
          </button>
        </h3>
        <a
          href={`/${tool.path}/`}
          aria-label={`Open ${tool.name}`}
          title={`Open ${tool.name}`}
          onClick={() => recordToolView(tool.id)}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-gray-600 dark:text-white/60 transition-[color,rotate] duration-300 hover:rotate-45 hover:text-ft-ink dark:hover:text-white"
        >
          <ArrowUpRight className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
        </a>
      </header>
      <div id={body} inert={!open} className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0'}`}>
        <div className="min-h-0 overflow-hidden">
          <div className="mx-4 border-t border-gray-200 dark:border-white/10 pb-4 pt-4 md:mx-5 md:pb-5">
            <Picture tool={tool} tone={tone} />
          </div>
        </div>
      </div>
    </article>
  );
};

/** Where each card slides in from, by its place in the ranking. */
const FROM = ['0 -28px', '28px 0', '0 32px', '-28px 12px'];

export const PopularTools = ({ tools: ranked }: { tools: RegistryTool[] }) => {
  const [kept, setKept] = useState<RegistryTool[] | null>(null);
  const [seen, setSeen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const tools = kept ?? ranked;
  // the ranking refreshes by itself; once someone uses a card, the cards stay where they are
  const keep = () => setKept((k) => k ?? ranked);

  useEffect(() => {
    if (!box.current) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        setSeen(true);
        io.disconnect();
      },
      { threshold: 0.2 }
    );
    io.observe(box.current);
    return () => io.disconnect();
  }, []);

  const card = (i: number) => tools[i] && <Card key={tools[i].id} tool={tools[i]} from={FROM[i]} tone={PASTELS[i % PASTELS.length]} />;

  return (
    <section className="mx-auto max-w-[1920px] px-4 md:px-6 mb-28 md:mb-36">
      <SectionHead title="Popular tools." text="The ones people open most." href="/tools/" link="All tools" />

      {/* first and last on the left, a step lower; the two between them on the right */}
      <div ref={box} onFocus={keep} onPointerDown={keep} className={`pop-cards grid grid-cols-1 items-start gap-2 lg:grid-cols-2 ${seen ? 'is-seen' : ''}`}>
        <div className="grid min-w-0 grid-cols-1 gap-2 lg:mt-20">{card(0)}{card(3)}</div>
        <div className="grid min-w-0 grid-cols-1 gap-2">{card(1)}{card(2)}</div>
      </div>
    </section>
  );
};
