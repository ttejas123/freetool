'use client';

import { useState } from 'react';
import { SHIPPED, STAGES, UPCOMING, stageOf, type Upcoming } from '@/data/roadmap';
import { toolRegistry } from '@/tools/toolRegistry';
import { Drawing } from '@/components/roadmap/Drawing';
import { NotifyForm } from '@/components/roadmap/NotifyForm';

/*
 * /roadmap, laid out like a printed journal: ink on the plain page, no cards and no colour.
 *   On the desk     what is being made, one wide spread each, the drawing changing sides
 *   After that      what is planned, in columns between thin rules
 *   Just finished   one sentence of links
 * The lists are in data/roadmap.ts, the drawings in components/roadmap/Drawing.tsx.
 */

const ink = 'text-gray-900 dark:text-white';
const muted = 'text-gray-500 dark:text-gray-400';
const hairline = 'border-gray-200 dark:border-white/10';
const link =
  'bg-[linear-gradient(currentColor,currentColor)] bg-no-repeat bg-[position:0_100%] transition-[background-size] duration-500';
const underlined = `${link} bg-[length:100%_1px] hover:bg-[length:0%_1px]`;
const underlineOnHover = `${link} bg-[length:0%_1px] hover:bg-[length:100%_1px]`;

/** A quiet link that turns into the email field. */
const Notify = ({ tool }: { tool: Upcoming }) => {
  const [state, setState] = useState<'closed' | 'open' | 'done'>('closed');
  return (
    <div className="min-h-[60px]">
      {state === 'open' ? (
        <NotifyForm toolId={tool.id} line onDone={() => setState('done')} />
      ) : state === 'done' ? (
        <p role="status" className={`py-3 text-lg font-light ${ink}`}>
          Thank you. We&rsquo;ll write when it&rsquo;s ready.
        </p>
      ) : (
        <button type="button" onClick={() => setState('open')} aria-label={`Tell me when ${tool.name} is ready`} className={`mt-3 pb-1 text-base md:text-lg ${ink} ${underlined}`}>
          Tell me when it&rsquo;s ready
        </button>
      )}
    </div>
  );
};

const Heading = ({ children }: { children: React.ReactNode }) => (
  <h2 className={`text-4xl md:text-6xl font-light tracking-[-0.045em] leading-[1] ${ink}`}>{children}</h2>
);

const Spread = ({ tool, flip }: { tool: Upcoming; flip: boolean }) => (
  <li className={`grid lg:grid-cols-12 items-center gap-x-16 gap-y-4 py-8 md:py-14 border-t ${hairline}`}>
    <Drawing id={tool.id} className={`aspect-[4/3] lg:aspect-auto lg:h-[min(72vh,680px)] lg:col-span-7 ${ink} ${flip ? 'lg:order-last' : ''}`} />
    <div className="lg:col-span-5">
      <h3 className={`text-[clamp(2.75rem,5.4vw,6rem)] font-light tracking-[-0.055em] leading-[0.95] ${ink}`}>{tool.name}</h3>
      <p className={`mt-6 max-w-md text-xl md:text-2xl font-light leading-[1.45] tracking-[-0.015em] text-pretty ${muted}`}>{tool.description}</p>
      <div className="mt-8 max-w-lg">
        <Notify tool={tool} />
      </div>
    </div>
  </li>
);

const Column = ({ tool }: { tool: Upcoming }) => (
  <li className={`flex flex-col py-10 md:py-0 md:px-8 lg:px-12 first:md:pl-0 last:md:pr-0 border-t md:border-t-0 md:border-l first:border-t-0 first:md:border-l-0 ${hairline}`}>
    <Drawing id={tool.id} className={`aspect-[4/3] md:aspect-auto md:h-[clamp(180px,21vw,400px)] ${ink}`} />
    <h3 className={`mt-8 text-3xl lg:text-[42px] font-light tracking-[-0.045em] leading-[1.02] text-balance ${ink}`}>{tool.name}</h3>
    <p className={`mt-4 mb-6 max-w-sm text-lg font-light leading-[1.5] text-pretty ${muted}`}>{tool.description}</p>
    <div className="mt-auto">
      <Notify tool={tool} />
    </div>
  </li>
);

export const Roadmap = () => {
  const planned = UPCOMING.filter((t) => stageOf(t.progress) === STAGES[0]);
  const making = UPCOMING.filter((t) => !planned.includes(t));
  return (
    <div className="pt-14 md:pt-20 pb-28 md:pb-44">
      <div className="mx-auto max-w-[1920px] px-4 md:px-6">
        <h1 className={`text-[clamp(3.25rem,9.6vw,11.5rem)] font-light tracking-[-0.065em] leading-[0.88] ${ink}`}>
          What we&rsquo;re
          <br />
          making next.
        </h1>

        {making.length > 0 && (
          <section className="mt-24 md:mt-40">
            <Heading>On the desk</Heading>
            <ul className={`mt-10 md:mt-14 border-b ${hairline}`}>
              {making.map((t, i) => (
                <Spread key={t.id} tool={t} flip={i % 2 === 1} />
              ))}
            </ul>
          </section>
        )}

        {planned.length > 0 && (
          <section className="mt-24 md:mt-40">
            <Heading>After that</Heading>
            <ul className="mt-6 md:mt-16 grid md:grid-cols-3">
              {planned.map((t) => (
                <Column key={t.id} tool={t} />
              ))}
            </ul>
          </section>
        )}

        <section className="mt-24 md:mt-44">
          <h2 className="sr-only">Just finished</h2>
          <p className={`text-[clamp(1.75rem,4.1vw,4.75rem)] font-light leading-[1.18] tracking-[-0.045em] ${muted}`}>
            Just finished:{' '}
            {SHIPPED.map((s, i) => (
              <span key={s.toolId}>
                {i > 0 && (i === SHIPPED.length - 1 ? ' and ' : ', ')}
                <a href={`/${toolRegistry.find((t) => t.id === s.toolId)?.path}/`} className={`${ink} ${underlineOnHover}`}>
                  {s.title}
                </a>
              </span>
            ))}
            . Something missing?{' '}
            <a href="/contact/" className={`${ink} ${underlined}`}>
              Tell us
            </a>
            .
          </p>
        </section>
      </div>
    </div>
  );
};
