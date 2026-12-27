'use client';

import { useEffect, useRef, useState } from 'react';
import { SERVICES } from '@/data/services';
import { ServiceArt } from '@/components/home/ServiceArt';

/*
 * /services, written for clients. On wide screens it is a split page: the words scroll on the left, and one
 * tall stage on the right stays put and shows the thing being described, working (the mock-ups in
 * ServiceArt). On smaller screens each service carries its own picture. Every service has its id as the
 * anchor (/services#web). What each covers comes from data/services.ts.
 */

const ink = 'text-gray-900 dark:text-white';
const muted = 'text-gray-500 dark:text-gray-400';
const hairline = 'border-gray-200 dark:border-white/10';
const underlined =
  'bg-[linear-gradient(currentColor,currentColor)] bg-no-repeat bg-[position:0_100%] bg-[length:100%_1px] hover:bg-[length:0%_1px] transition-[background-size] duration-500';

/** What the client gets, in their words; `more` says the list below it is only a start; the stage's colour. */
const PITCH: Record<string, { get: string; more: string; tone: string }> = {
  web: { get: 'Your business, online.', more: 'Any kind of website you have in mind, from one page to a full platform.', tone: 'bg-ft-lavender' },
  ecommerce: { get: 'A shop that never closes.', more: 'Whatever you sell, and however you want to sell it.', tone: 'bg-ft-lime' },
  mobile: { get: 'Your app, on every phone.', more: 'If it can run on a phone, we can build it.', tone: 'bg-ft-pink' },
  design: { get: 'A look people remember.', more: 'Anything people will see, on a screen or in print.', tone: 'bg-ft-sky' },
  'custom-software': { get: 'Software that works the way you do.', more: 'If your team does it by hand today, we can build a tool for it.', tone: 'bg-ft-yellow' },
  ai: { get: 'Answers for your customers, day and night.', more: 'Any task that repeats, we can help you automate.', tone: 'bg-ft-lavender' },
  backend: { get: 'The part nobody sees, done properly.', more: 'Whatever your product needs to run behind the scenes.', tone: 'bg-ft-lime' },
  growth: { get: 'Get found. Load faster.', more: 'Whatever is holding your site back, we’ll find it and fix it.', tone: 'bg-ft-pink' },
  support: { get: 'Someone to call when something breaks.', more: 'Any site or app, even if someone else built it.', tone: 'bg-ft-sky' },
};

const STEPS = [
  { title: 'You tell us the idea', line: 'A few lines are enough. We’ll ask the rest.' },
  { title: 'We show you a design', line: 'You see it and change it before we build.' },
  { title: 'We build it and launch', line: 'Then we can stay on to look after it.' },
];

const To = ({ id, children }: { id: string; children: React.ReactNode }) => (
  <a href={`#${id}`} className={underlined}>
    {children}
  </a>
);

export const Services = () => {
  const [active, setActive] = useState(SERVICES[0].id);
  const list = useRef<HTMLDivElement>(null);

  // the service crossing the middle of the screen is the one on stage
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setActive(e.target.id)),
      { rootMargin: '-50% 0px -50% 0px' },
    );
    list.current?.querySelectorAll('section[id]').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <div>
      <div className="lg:grid lg:grid-cols-2">
        <div ref={list} className="px-4 md:px-6 lg:pr-16 xl:pr-24">
          {/* What we do, in one sentence; each thing leads to its section */}
          <header className="pt-14 md:pt-20 pb-14 lg:pb-0 lg:min-h-[calc(100vh-64px)] lg:pt-0 flex flex-col justify-center">
            <h1 className={`text-[clamp(2.6rem,4.7vw,6rem)] font-light tracking-[-0.055em] leading-[1.08] text-pretty ${ink}`}>
              We make <To id="web">websites</To>, <To id="ecommerce">online shops</To>, <To id="mobile">apps</To> and{' '}
              <To id="else">anything else</To> you can think of.
            </h1>
            <div className="mt-10 md:mt-12 flex flex-wrap items-center gap-x-8 gap-y-5">
              <a
                href="/contact/"
                className="rounded-full bg-ft-ink text-white dark:bg-white dark:text-ft-ink px-8 py-4 text-lg font-light tracking-[-0.02em] hover:opacity-80 transition-opacity"
              >
                Start a project
              </a>
              <a href="#how" className={`pb-0.5 text-lg font-light ${ink} ${underlined}`}>
                How it works
              </a>
            </div>
          </header>

          {SERVICES.map((s) => (
            <section
              key={s.id}
              id={s.id}
              aria-labelledby={`${s.id}-title`}
              className={`scroll-mt-16 py-12 lg:py-20 lg:min-h-[82vh] flex flex-col justify-center border-t ${hairline}`}
            >
              {/* its picture, where there is no stage */}
              <div className={`group svc-play lg:hidden mb-8 h-[300px] md:h-[400px] flex items-center justify-center overflow-hidden text-ft-ink ${PITCH[s.id].tone}`}>
                <div className="scale-[1.35] md:scale-[1.8]">
                  <ServiceArt id={s.id} />
                </div>
              </div>
              <p className={`text-base md:text-lg font-light ${muted}`}>{s.title}</p>
              <h2 id={`${s.id}-title`} className={`mt-3 text-[clamp(2.25rem,3.9vw,5rem)] font-light tracking-[-0.05em] leading-[1.02] text-balance ${ink}`}>
                {PITCH[s.id].get}
              </h2>
              <p className={`mt-5 max-w-lg text-xl md:text-2xl font-light leading-[1.4] tracking-[-0.02em] text-pretty ${muted}`}>{PITCH[s.id].more}</p>
              <p className={`mt-9 text-[15px] ${muted}`}>For example</p>
              <ul className={`mt-3 grid sm:grid-cols-2 gap-x-8 gap-y-2.5 text-[17px] font-light leading-[1.45] ${ink}`}>
                {s.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <a
                href={`/contact/?service=${encodeURIComponent(s.title)}`}
                aria-label={`Tell us what you need: ${s.title}`}
                className={`mt-9 self-start pb-1 text-base md:text-lg ${ink} ${underlined}`}
              >
                Tell us what you need
              </a>
            </section>
          ))}
        </div>

        {/* The stage */}
        <div className="hidden lg:block" aria-hidden="true">
          <div className="sticky top-[var(--header-offset,64px)] h-[calc(100vh-var(--header-offset,64px))] transition-[top,height] duration-300 overflow-hidden text-ft-ink">
            {SERVICES.map((s) => {
              const on = active === s.id;
              return (
                <div
                  key={s.id}
                  data-on={on || undefined}
                  className={`group absolute inset-0 flex items-center justify-center transition-opacity duration-700 ${PITCH[s.id].tone} ${
                    on ? 'svc-play opacity-100' : 'opacity-0 pointer-events-none'
                  }`}
                >
                  <div
                    className={`transition-transform duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                      on ? 'scale-[2] xl:scale-[2.4] 2xl:scale-[2.9]' : 'scale-[1.7] xl:scale-[2] 2xl:scale-[2.5]'
                    }`}
                  >
                    <ServiceArt id={s.id} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Anything that is not above */}
      <section id="else" aria-labelledby="else-title" className={`scroll-mt-16 border-t ${hairline} px-4 md:px-6 py-20 md:py-32`}>
        <h2 id="else-title" className={`text-[clamp(2.75rem,8vw,10rem)] font-light tracking-[-0.06em] leading-[0.95] ${ink}`}>
          Something else
          <br />
          in mind?
        </h2>
        <p className={`mt-8 md:mt-10 max-w-2xl text-xl md:text-3xl font-light leading-[1.35] tracking-[-0.025em] text-pretty ${muted}`}>
          Good. If you can describe it, we can work out how to build it.{' '}
          <a href="/contact/" className={`${ink} ${underlined}`}>
            Describe it to us
          </a>
          .
        </p>
      </section>

      {/* How it works */}
      <section id="how" aria-labelledby="how-title" className="scroll-mt-16 bg-ft-ink text-white dark:bg-white dark:text-ft-ink px-4 md:px-6 py-16 md:py-24">
        <h2 id="how-title" className="text-lg font-light opacity-60">
          How it works
        </h2>
        <ol className="mt-8 md:mt-12 grid md:grid-cols-3 gap-x-12 gap-y-12">
          {STEPS.map((step) => (
            <li key={step.title}>
              <h3 className="text-[clamp(2rem,3.2vw,4rem)] font-light tracking-[-0.045em] leading-[1.05] text-balance">{step.title}</h3>
              <p className="mt-4 max-w-xs text-lg font-light leading-[1.5] opacity-70">{step.line}</p>
            </li>
          ))}
        </ol>
        <a href="/contact/" className="mt-12 md:mt-16 inline-block rounded-full bg-white text-ft-ink dark:bg-ft-ink dark:text-white px-8 py-4 text-lg font-light tracking-[-0.02em] hover:opacity-80 transition-opacity">
          Tell us your idea
        </a>
      </section>
    </div>
  );
};
