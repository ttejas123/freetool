'use client';

import { useEffect, useRef, useState } from 'react';
import { STAGES, UPCOMING, stageOf } from '@/data/roadmap';
import { Drawing } from '../roadmap/Drawing';
import { NotifyForm } from '../roadmap/NotifyForm';
import { Reveal, SectionHead } from './StudioSections';

/*
 * "Coming soon.": the coming tools as large titles. Pointing at a title (or a tap, or the keyboard) picks
 * it: the drawing beside the titles changes and draws itself, with what the tool does and the stage it is at,
 * and the email field below the titles signs up for that tool. Nothing else moves. A click holds the choice
 * until the mouse leaves the section, as other titles lie on the way to the field. The list is data/roadmap.ts.
 */

const HOVER_MS = 160; // a title only counts when the mouse rests on it, not on the way to the email field

// the site's orange, in light and dark
const LIT = 'text-ft-orange';
const LIT_HOVER = 'hover:text-ft-orange dark:hover:text-ft-orange';

/** Three short bars, filled up to the stage the tool is at. */
const Stage = ({ progress }: { progress: number }) => {
  const stage = stageOf(progress);
  return (
    <span className="flex shrink-0 items-center gap-3 text-base md:text-lg font-light">
      <span aria-hidden="true" className="flex gap-1">
        {STAGES.map((s, i) => (
          <span key={s} className={`h-1.5 w-5 rounded-full md:w-7 ${i <= STAGES.indexOf(stage) ? 'bg-ft-orange' : 'bg-current opacity-20'}`} />
        ))}
      </span>
      <span className="md:w-20">{stage}</span>
    </span>
  );
};

export const UpcomingTools = () => {
  const [id, setId] = useState(UPCOMING[0]?.id);
  const [done, setDone] = useState<string[]>([]);
  const form = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const tool = UPCOMING.find((t) => t.id === id);
  if (!tool) return null;

  const hover = (next: string) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      // someone typing their email keeps the tool they are signing up for
      if (!held.current && !form.current?.contains(document.activeElement)) setId(next);
    }, HOVER_MS);
  };

  return (
    <section id="upcoming" onPointerLeave={() => (held.current = false)} className="mx-auto max-w-[1920px] px-4 md:px-6 mb-28 md:mb-36 scroll-mt-24">
      <SectionHead
        title={
          <>
            Coming
            <br />
            soon.
          </>
        }
        text={<>New tools we&rsquo;re making. We&rsquo;ll email you when they&rsquo;re ready.</>}
        href="/roadmap/"
        link="Full roadmap"
      />

      <Reveal className="grid gap-x-3 gap-y-10 text-gray-900 lg:grid-cols-2 lg:grid-rows-[1fr_auto] dark:text-white">
        <ul className="flex flex-col items-start gap-3 md:gap-5" aria-label="Coming tools">
          {UPCOMING.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                aria-pressed={t.id === id}
                aria-controls="soon-tool"
                onPointerEnter={(e) => e.pointerType === 'mouse' && hover(t.id)}
                onPointerLeave={() => clearTimeout(timer.current)}
                onFocus={() => setId(t.id)}
                onClick={() => {
                  held.current = true;
                  setId(t.id);
                }}
                className={`cursor-pointer text-left text-[clamp(1.75rem,3.4vw,4rem)] font-light leading-[1.04] tracking-[-0.055em] transition-colors duration-300 ${
                  t.id === id ? LIT : `text-[#8b8f98] dark:text-gray-500 ${LIT_HOVER}`
                }`}
              >
                {t.name}
              </button>
            </li>
          ))}
        </ul>

        <div id="soon-tool" role="region" aria-label={tool.name} className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {/* the key makes each drawing draw itself again */}
          <Drawing key={tool.id} id={tool.id} className="h-[200px] md:h-[clamp(250px,23vw,430px)]" />
          <div className="mt-6 flex flex-wrap items-start justify-between gap-x-10 gap-y-3 md:mt-8 md:flex-nowrap">
            <p key={tool.id} className="anim-fade-up min-h-[2.8em] max-w-[22em] text-lg md:text-xl font-light leading-[1.4] tracking-[-0.02em] text-pretty">
              {tool.description}
            </p>
            <Stage progress={tool.progress} />
          </div>
        </div>

        <div ref={form} className="min-h-[88px] max-w-xl">
          {done.includes(tool.id) ? (
            <p role="status" className="anim-fade-up py-3 text-xl md:text-2xl font-light">
              Thank you. We&rsquo;ll write when {tool.name} is ready.
            </p>
          ) : (
            <NotifyForm key={tool.id} toolId={tool.id} line onDone={() => setDone((d) => [...d, tool.id])} />
          )}
        </div>
      </Reveal>
    </section>
  );
};
