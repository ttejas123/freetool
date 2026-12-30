'use client';

import { useEffect, useRef, useState } from 'react';
import type { Portfolio as Person, Project } from '@/data/portfolios';

/*
 * One person's portfolio (/tejas, /khushboo, /sneha), after Sneha's own site: who they are on the left, a
 * wall of their work on the right. On a large screen each side scrolls by itself; on a phone the work
 * follows the text, with a switch at the top. The words are in data/portfolios.ts.
 */

const ink = 'text-ft-ink dark:text-white';
const muted = 'text-gray-600 dark:text-gray-400';
const rule = 'border-t border-gray-200 dark:border-white/10';
const pill =
  'inline-flex h-11 items-center rounded-full bg-ft-ink px-5 text-base font-medium tracking-[-0.03em] text-white transition-colors hover:bg-ft-purple dark:bg-white dark:text-ft-ink dark:hover:bg-ft-lavender';
const out = { target: '_blank', rel: 'noopener noreferrer' };

const Block = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className={`${rule} py-14 lg:py-16`}>
    <h2 className={`mb-5 text-lg font-medium tracking-[-0.03em] ${ink}`}>{title}</h2>
    {children}
  </section>
);

/** The words sliding by; the second copy closes the loop. */
const Strip = ({ words }: { words: string[] }) => (
  <div className={`${rule} overflow-hidden py-10 [mask-image:linear-gradient(90deg,transparent,#000_15%,#000_85%,transparent)]`}>
    <div className="folio-strip flex w-max">
      {[0, 1].map((copy) => (
        <ul key={copy} aria-hidden={copy === 1} className={`flex shrink-0 ${muted}`}>
          {[...words, ...words].map((w, i) => (
            <li key={i} aria-hidden={i >= words.length} className="pr-12 text-xl font-light tracking-[-0.03em]">{w}</li>
          ))}
        </ul>
      ))}
    </div>
  </div>
);

/** A project without a picture: the steps its data goes through, one under the other. */
const Flow = ({ project, dark }: { project: Project; dark: boolean }) => (
  <span className={`block p-6 md:p-7 ${dark ? 'bg-ft-ink text-white dark:bg-white/[0.07]' : 'bg-gray-100 text-ft-ink dark:bg-gray-200'}`}>
    <span className="flex items-start justify-between gap-4">
      <span className="text-xl md:text-2xl font-medium leading-[1.15] tracking-[-0.04em] text-balance">{project.name}</span>
      <span className={`shrink-0 pt-1 text-sm ${dark ? 'text-white/70' : 'text-gray-600'}`}>{project.kind}</span>
    </span>
    <span className="mt-10 block">
      {project.flow?.map((step, i) => (
        <span key={step} className="relative flex items-center gap-4 pb-5 text-base last:pb-0">
          {i > 0 && <span aria-hidden="true" className="absolute -top-[26px] left-[5px] h-8 w-px bg-current opacity-30" />}
          <span
            aria-hidden="true"
            style={{ transitionDelay: `${i * 90}ms` }}
            className="h-[11px] w-[11px] shrink-0 rounded-full border border-current transition-colors duration-300 group-hover:border-ft-orange group-hover:bg-ft-orange group-focus-visible:border-ft-orange group-focus-visible:bg-ft-orange"
          />
          {step}
        </span>
      ))}
    </span>
  </span>
);

const Tile = ({ project, dark }: { project: Project; dark: boolean }) => (
  <a href={project.href} {...out} className="group relative block overflow-hidden rounded-xl outline-offset-2">
    {project.image ? (
      <>
        {/* grey until the mouse is on it; a phone has no mouse, so there it is in colour and named */}
        <img
          src={project.image.src}
          width={project.image.w}
          height={project.image.h}
          alt=""
          loading="lazy"
          className="h-auto w-full bg-gray-100 transition-[filter,scale] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none [@media(hover:hover)]:grayscale group-hover:scale-[1.03] group-hover:grayscale-0 group-focus-visible:grayscale-0"
        />
        <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 bg-gradient-to-t from-black/85 to-transparent px-4 pb-3.5 pt-16 text-white transition-opacity duration-300 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
          <span className="text-lg font-medium tracking-[-0.03em]">{project.name}</span>
          <span className="truncate text-sm text-white/85">{project.kind}</span>
        </span>
      </>
    ) : (
      <Flow project={project} dark={dark} />
    )}
  </a>
);

/** Phones: jump between the text and the work. */
const Switch = ({ atWork }: { atWork: boolean }) => (
  <nav aria-label="Sections" className="fixed left-1/2 top-3 z-40 flex -translate-x-1/2 rounded-full bg-gray-100 p-1 lg:hidden dark:bg-[#1c1c1c]">
    {[
      ['#about', 'About', !atWork],
      ['#work', 'Work', atWork],
    ].map(([href, label, on]) => (
      <a
        key={String(href)}
        href={String(href)}
        aria-current={on ? 'true' : undefined}
        className={`rounded-full px-5 py-2 text-sm font-medium transition-colors ${on ? 'bg-white text-ft-ink dark:bg-white/15 dark:text-white' : muted}`}
      >
        {label}
      </a>
    ))}
  </nav>
);

export const Portfolio = ({ person: p }: { person: Person }) => {
  const work = useRef<HTMLDivElement>(null);
  const [atWork, setAtWork] = useState(false);
  const mail = `mailto:${p.email}`;

  useEffect(() => {
    if (!work.current) return;
    const io = new IntersectionObserver((seen) => setAtWork(seen[seen.length - 1].isIntersecting), { rootMargin: '-45% 0px -50%' });
    io.observe(work.current);
    return () => io.disconnect();
  }, []);

  return (
    <div className="bg-white font-normal lg:grid lg:h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:overflow-hidden dark:bg-[#050505]">
      <Switch atWork={atWork} />

      <div id="about" className="px-5 pt-20 lg:overflow-y-auto lg:px-6 lg:pt-6 [scrollbar-width:none]">
        <header className="pb-14">
          <div className="flex items-center gap-3.5">
            <img src={p.photo} alt="" width={56} height={56} className="h-14 w-14 rounded-lg object-cover object-top" />
            <div>
              <h1 className={`text-2xl font-medium leading-tight tracking-[-0.045em] ${ink}`}>{p.name}</h1>
              <p className={`text-base tracking-[-0.02em] ${muted}`}>{p.role}</p>
            </div>
          </div>
          <p className={`mt-8 max-w-[22em] text-xl leading-[1.3] tracking-[-0.03em] text-pretty ${ink}`}>{p.intro}</p>
          <p className={`mt-8 flex items-center gap-2 text-sm ${muted}`}>
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {p.status}
          </p>
          <div className="mt-8 flex flex-wrap gap-2">
            <a href={mail} className={pill}>Get in touch</a>
            {p.cv && <a href={p.cv} {...out} className={pill}>Download CV</a>}
          </div>
        </header>

        <Strip words={p.strip} />

        <Block title="About me.">
          <p className={`max-w-[34em] text-base leading-[1.5] tracking-[-0.015em] text-pretty ${muted}`}>{p.about}</p>
          <ul className="mt-7 grid gap-2">
            {p.facts.map(([value, label]) => (
              <li key={label} className={`flex gap-2.5 text-base tracking-[-0.02em] ${ink}`}>
                <span className="shrink-0 font-medium">{value}</span>
                <span aria-hidden="true" className="text-gray-300 dark:text-gray-600">•</span>
                <span>{label}</span>
              </li>
            ))}
          </ul>
        </Block>

        <Block title={p.offers.title}>
          <ol className="grid gap-6">
            {p.offers.items.map((o, i) => (
              <li key={o.title} className="grid grid-cols-[1.75rem_1fr] text-base tracking-[-0.02em]">
                <span aria-hidden="true" className={muted}>{i + 1}.</span>
                <span>
                  <span className={`block ${ink}`}>{o.title}</span>
                  <span className={`mt-1 block max-w-[32em] leading-[1.45] ${muted}`}>{o.text}</span>
                </span>
              </li>
            ))}
          </ol>
        </Block>

        <Block title="Stack.">
          <ul className="grid gap-4">
            {p.stack.map((s) => (
              <li key={s.name} className="text-base leading-[1.45] tracking-[-0.02em]">
                <span className={`block ${ink}`}>{s.name}</span>
                <span className={muted}>{s.note}</span>
              </li>
            ))}
          </ul>
        </Block>

        <Block title="Experience.">
          <ul className="grid gap-9">
            {p.jobs.map((j) => (
              <li key={j.company + j.years}>
                <h3 className={`text-base tracking-[-0.02em] ${ink}`}>{j.role}</h3>
                <p className={`text-sm ${muted}`}>{j.company} • {j.years}</p>
                <ul className={`mt-3 grid list-disc gap-1.5 pl-4 text-sm leading-[1.5] marker:text-gray-400 ${muted}`}>
                  {j.points.map((point) => <li key={point}>{point}</li>)}
                </ul>
              </li>
            ))}
          </ul>
        </Block>

        <Block title="Reach out.">
          <a href={mail} className={`break-all text-xl tracking-[-0.03em] underline decoration-gray-300 underline-offset-4 transition-colors hover:decoration-current ${ink}`}>{p.email}</a>
          <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2">
            {p.links.map((l) => (
              <li key={l.label}>
                <a href={l.href} {...out} className={`text-base transition-colors hover:text-ft-ink dark:hover:text-white ${muted}`}>{l.label}</a>
              </li>
            ))}
          </ul>
          <p className={`mt-12 text-sm lg:pb-16 ${muted}`}>
            Part of the team at <a href="/" className={`underline underline-offset-4 ${ink}`}>FreeTool</a>
          </p>
        </Block>
      </div>

      <div id="work" ref={work} className="scroll-mt-16 px-5 pb-28 lg:overflow-y-auto lg:py-5 lg:pl-3 lg:pr-5 [scrollbar-width:none]">
        <h2 className="sr-only">Work</h2>
        <div className="grid items-start gap-2 sm:grid-cols-2">
          {[0, 1].map((side) => (
            <div key={side} className="grid gap-2">
              {p.projects.map((project, i) => i % 2 === side && <Tile key={project.name} project={project} dark={i % 4 === 0 || i % 4 === 3} />)}
            </div>
          ))}
        </div>
      </div>

      <a href={mail} className={`${pill} fixed bottom-5 left-1/2 z-40 -translate-x-1/2 shadow-lg ring-1 ring-white/25 dark:ring-black/10`}>Start a project</a>
    </div>
  );
};
