'use client';

import { useState } from 'react';
import { toolRegistry } from '@/tools/toolRegistry';
import { useInView } from '@/hooks/useInView';
import { Door, Growing, Inside, OneLine, Untangled } from '@/components/about/Drawings';

/*
 * /about, in the same printed style as /roadmap: large light type, ink drawings on the plain page,
 * thin rules, no cards and no colour.
 *   Opening          the headline over one unbroken line, edge to edge
 *   How it started   one spread; one square per tool in the registry, each opening it
 *   What we believe  three columns
 *   Who makes it     the team, in black and white
 *   Closing          one sentence of links
 */

const ink = 'text-gray-900 dark:text-white';
const muted = 'text-gray-500 dark:text-gray-400';
const hairline = 'border-gray-200 dark:border-white/10';
const underlined =
  'bg-[linear-gradient(currentColor,currentColor)] bg-no-repeat bg-[position:0_100%] bg-[length:100%_1px] hover:bg-[length:0%_1px] transition-[background-size] duration-500';

/* Photos live in public/images/team/ (portrait, at least 800 × 1000). The photo and name open `site`; `links` follow it. */
const TEAM: { name: string; role: string; line: string; photo: string; site: string; links: { label: string; name: string; href: string }[] }[] = [
  {
    name: 'Tejas Thakare',
    role: 'Founder, Senior Software Engineer',
    line: 'Builds the systems behind busy, realtime products.',
    photo: '/images/team/tejas.jpg',
    site: 'https://www.tejasthakare.site/',
    links: [
      { label: 'X', name: 'X (Twitter)', href: 'https://twitter.com/tejasthakare73' },
      { label: 'GH', name: 'GitHub', href: 'https://github.com/ttejas123' },
      { label: 'IN', name: 'LinkedIn', href: 'https://www.linkedin.com/in/tejas-thakare-041281152/' },
    ],
  },
  {
    name: 'Khushboo Yadav',
    role: 'Full Stack Developer',
    line: 'Turns ideas into polished, fast websites and apps.',
    photo: '/images/team/khushboo.jpg',
    site: 'https://khushboo.freetool.shop/',
    links: [
      { label: 'GH', name: 'GitHub', href: 'https://github.com/yadav-khush' },
      { label: 'IN', name: 'LinkedIn', href: 'https://www.linkedin.com/in/yadav-khush' },
    ],
  },
  {
    name: 'Sneha Thakare',
    role: 'UI/UX Designer',
    line: 'Designs clean, clear products and brands.',
    photo: '/images/team/sneha.jpg',
    site: 'https://sneha-ui-ux-designer.framer.website/',
    links: [
      { label: 'IN', name: 'LinkedIn', href: 'https://www.linkedin.com/in/sneha-thakare-90a53330b/' },
      { label: 'IG', name: 'Instagram', href: 'https://www.instagram.com/uixplore_sneha/' },
    ],
  },
];

const BELIEFS = [
  { title: 'It stays with you.', line: 'Most tools run in your browser, so your files never leave your device.', art: Inside },
  { title: 'It stays free.', line: 'No sign-up, no trial, no paywall halfway through.', art: Door },
  { title: 'It stays simple.', line: 'Open a tool and start. That’s all.', art: Untangled },
];

const Heading = ({ children }: { children: React.ReactNode }) => (
  <h2 className={`text-4xl md:text-6xl font-light tracking-[-0.045em] leading-[1] ${ink}`}>{children}</h2>
);

const Started = () => {
  const [active, setActive] = useState<number | null>(null);
  return (
    <div className={`mt-10 md:mt-14 py-8 md:py-14 border-y ${hairline} grid lg:grid-cols-12 items-center gap-x-16 gap-y-10`}>
      <div className="lg:col-span-7" onMouseLeave={() => setActive(null)}>
        <Growing tools={toolRegistry} active={active ?? 0} onActive={setActive} className={`aspect-[4/3] lg:aspect-auto lg:h-[min(72vh,680px)] ${ink}`} />
      </div>
      <div className="lg:col-span-5">
        <p className={`max-w-xl text-[clamp(1.75rem,2.7vw,3.25rem)] font-light leading-[1.2] tracking-[-0.04em] text-pretty ${muted}`}>
          <span className={ink}>Tejas made one small tool to skip a boring task.</span> Then another. Now there are {toolRegistry.length}, free for
          everyone.
        </p>
        <p className="mt-8 h-9 text-lg md:text-xl font-light">
          {active === null ? (
            <a href="/tools/" className={`pb-1 ${ink} ${underlined}`}>
              See them all
            </a>
          ) : (
            <span className={ink}>{toolRegistry[active].name}</span>
          )}
        </p>
      </div>
    </div>
  );
};

const Person = ({ m, delay }: { m: (typeof TEAM)[number]; delay: number }) => {
  const ref = useInView({ threshold: 0.1 });
  return (
    <li ref={ref as React.RefObject<HTMLLIElement>} className="on-scroll group md:nth-[3n+2]:mt-28" style={{ transitionDelay: `${delay}ms` }}>
      <a href={m.site} target="_blank" rel="noopener noreferrer" className="block">
        <div className="aspect-[4/5] overflow-hidden">
          <img
            src={m.photo}
            alt=""
            loading="lazy"
            className="w-full h-full object-cover object-top grayscale transition-[scale,filter] duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:grayscale-0 group-focus-within:grayscale-0 group-hover:scale-[1.02]"
          />
        </div>
        <h3 className={`mt-6 text-3xl lg:text-[42px] font-light tracking-[-0.045em] leading-[1.02] ${ink}`}>{m.name}</h3>
      </a>
      <p className={`mt-3 text-lg font-light ${ink}`}>{m.role}</p>
      <p className={`mt-1 max-w-sm text-lg font-light leading-[1.5] text-pretty ${muted}`}>{m.line}</p>
      <div className={`mt-5 flex items-center justify-between gap-6 ${ink}`}>
        <a href={m.site} target="_blank" rel="noopener noreferrer" aria-label={`${m.name}, portfolio`} className={`pb-1 text-base ${underlined}`}>
          Portfolio
        </a>
        {/* short labels between slashes, as in the footer */}
        <ul className="flex items-center gap-2 text-[13px] font-medium">
          {m.links.map((l, i) => (
            <li key={l.label} className="flex items-center gap-2">
              {i > 0 && <span aria-hidden="true">/</span>}
              <a href={l.href} target="_blank" rel="noopener noreferrer" aria-label={`${m.name} on ${l.name}`} className="py-2 hover:text-ft-purple transition-colors">
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
};

export const About = () => (
  <div className="pt-14 md:pt-20 pb-28 md:pb-44">
    <div className="mx-auto max-w-[1920px] px-4 md:px-6">
      <h1 className={`text-[clamp(3.25rem,9.6vw,11.5rem)] font-light tracking-[-0.065em] leading-[0.88] ${ink}`}>
        Small tools,
        <br />
        made with care.
      </h1>
    </div>
    <OneLine className={`mt-14 md:mt-20 h-[120px] md:h-[clamp(200px,18.05vw,420px)] ${ink}`} />
    <div className="mx-auto max-w-[1920px] px-4 md:px-6">

      <section className="mt-24 md:mt-40">
        <Heading>How it started</Heading>
        <Started />
      </section>

      <section className="mt-24 md:mt-40">
        <Heading>What we believe</Heading>
        <ul className="mt-6 md:mt-16 grid md:grid-cols-3">
          {BELIEFS.map(({ title, line, art: Art }) => (
            <li key={title} className={`py-10 md:py-0 md:px-8 lg:px-12 first:md:pl-0 last:md:pr-0 border-t md:border-t-0 md:border-l first:border-t-0 first:md:border-l-0 ${hairline}`}>
              <Art className={`aspect-[4/3] md:aspect-auto md:h-[clamp(180px,21vw,400px)] ${ink}`} />
              <h3 className={`mt-8 text-3xl lg:text-[42px] font-light tracking-[-0.045em] leading-[1.02] ${ink}`}>{title}</h3>
              <p className={`mt-4 max-w-sm text-lg font-light leading-[1.5] text-pretty ${muted}`}>{line}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-24 md:mt-40">
        <Heading>Who makes it</Heading>
        <ul className="mt-10 md:mt-16 grid sm:grid-cols-2 md:grid-cols-3 gap-x-4 md:gap-x-6 gap-y-14">
          {TEAM.map((m, i) => (
            <Person key={m.name} m={m} delay={i * 120} />
          ))}
        </ul>
      </section>

      <section className="mt-24 md:mt-44">
        <h2 className="sr-only">Get in touch</h2>
        <p className={`text-[clamp(1.75rem,4.1vw,4.75rem)] font-light leading-[1.18] tracking-[-0.045em] ${muted}`}>
          Missing a tool?{' '}
          <a href="/contact/" className={`${ink} ${underlined}`}>
            Tell us
          </a>
          . Need a website, store or app of your own?{' '}
          <a href="/services/" className={`${ink} ${underlined}`}>
            We make those too
          </a>
          .
        </p>
      </section>
    </div>
  </div>
);
