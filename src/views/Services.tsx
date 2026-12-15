'use client';

import { Check } from 'lucide-react';
import { SERVICES } from '@/data/services';
import { ServiceArt } from '@/components/home/ServiceArt';
import { ArrowDot, Eyebrow, PASTELS, Reveal } from '@/components/home/StudioSections';

/** All studio services on one page. Each section has the service id as its anchor (/services#web). */
export const Services = () => (
  <div className="pt-28 md:pt-36 pb-28">
    {/* Intro */}
    <section className="container mx-auto px-6 mb-16 md:mb-20">
      <Eyebrow className="text-gray-500 dark:text-gray-400">What we build</Eyebrow>
      <h1 className="mt-4 text-5xl md:text-7xl font-medium tracking-[-0.045em] leading-[0.95] text-gray-900 dark:text-white">
        Services.
      </h1>
      <p className="mt-6 max-w-2xl text-lg md:text-xl leading-relaxed text-gray-700 dark:text-gray-300">
        An independent software studio for websites, stores, apps and the tools behind them. Pick what you need below, or
        tell us about your project and we&rsquo;ll shape it together.
      </p>

      {/* Jump links */}
      <nav aria-label="Services" className="mt-10 flex flex-wrap gap-2">
        {SERVICES.map((s) => (
          <a
            key={s.id}
            href={`#${s.id}`}
            className="px-4 py-2 rounded-full border border-gray-200 dark:border-white/15 text-sm text-gray-900 dark:text-white hover:border-gray-900 dark:hover:border-white transition-colors"
          >
            {s.title}
          </a>
        ))}
      </nav>
    </section>

    {/* One block per service */}
    <div className="container mx-auto px-6 flex flex-col gap-4 md:gap-5">
      {SERVICES.map((s, i) => (
        <Reveal key={s.id}>
          <section
            id={s.id}
            className="scroll-mt-28 grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-6 md:gap-10 rounded-[24px] border border-gray-200 dark:border-white/10 p-4 md:p-5"
          >
            <div
              className={`group rounded-[18px] min-h-[240px] md:min-h-[340px] flex items-center justify-center text-ft-ink overflow-hidden ${PASTELS[i % PASTELS.length]}`}
            >
              <div className="scale-100 md:scale-125 lg:scale-[1.4]">
                <ServiceArt id={s.id} />
              </div>
            </div>

            <div className="flex flex-col py-2 md:py-4 md:pr-4">
              <Eyebrow className="text-gray-500 dark:text-gray-400">{String(i + 1).padStart(2, '0')}</Eyebrow>
              <h2 className="mt-2 text-3xl md:text-4xl font-medium tracking-[-0.04em] leading-tight text-gray-900 dark:text-white">
                {s.title}
              </h2>
              <p className="mt-2 text-gray-600 dark:text-gray-400">{s.blurb}</p>

              <ul className="mt-6 grid sm:grid-cols-2 gap-x-6 gap-y-3">
                {s.items.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-[15px] text-gray-800 dark:text-gray-200">
                    <Check className="w-4 h-4 mt-0.5 shrink-0 text-gray-400" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>

              <a
                href={`/contact?service=${encodeURIComponent(s.title)}`}
                className="group mt-8 md:mt-auto md:pt-8 inline-flex items-center gap-3 self-start text-sm font-medium text-gray-900 dark:text-white"
              >
                Start a {s.title.toLowerCase()} project
                <ArrowDot />
              </a>
            </div>
          </section>
        </Reveal>
      ))}
    </div>

    {/* Closing CTA */}
    <section className="container mx-auto px-6 mt-20 md:mt-28">
      <a
        href="/contact"
        className="group flex flex-col md:flex-row md:items-center justify-between gap-6 rounded-[24px] bg-ft-ink text-white p-8 md:p-12 dark:ring-1 dark:ring-white/10"
      >
        <div>
          <p className="text-3xl md:text-5xl font-medium tracking-[-0.04em] leading-tight">Not sure where to start?</p>
          <p className="mt-3 text-white/70">Tell us what you&rsquo;re building and we&rsquo;ll help you plan it.</p>
        </div>
        <ArrowDot inverted />
      </a>
    </section>
  </div>
);
