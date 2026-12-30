'use client';

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { AnimatePresence } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import type { Notes, Portfolio as Person, Project } from '@/data/portfolioTypes';
import type { Opened } from '@/components/portfolio/ProjectWindow';
import { Dock, Line, LineGlyph, PlusButton, ProjectPicture, Reel, Rise, VLine, linkProps } from '@/components/portfolio/Parts';
import { folioFonts } from '@/components/portfolio/fonts';
import '@/components/portfolio/portfolio.css';

/*
 * One person's portfolio (/tejas, /khushboo, /sneha), after Sneha's Framer portfolio: big ruled type, thin
 * grid lines, project cards that open in a window, and a footer that fills with the first name. Dark by
 * default with its own light switch, apart from the rest of the site. The words are in data/portfolios.ts.
 */

const loadWindow = () => import('@/components/portfolio/ProjectWindow');
const ProjectWindow = dynamic(loadWindow, { ssr: false });

const SECTIONS = ['Work', 'Services', 'Experience', 'About', 'Contact'];

/* The light switch, kept in this browser */
const THEME_KEY = 'folio-theme';
const themeListeners = new Set<() => void>();
const readLight = () => {
  try { return localStorage.getItem(THEME_KEY) === 'light'; } catch { return false; }
};
const saveLight = (light: boolean) => {
  try { localStorage.setItem(THEME_KEY, light ? 'light' : 'dark'); } catch { /* private window: this visit only */ }
  themeListeners.forEach((run) => run());
};
const watchTheme = (run: () => void) => {
  themeListeners.add(run);
  return () => { themeListeners.delete(run); };
};
/** Runs before the first paint, so a saved light page never flashes dark. */
const THEME_SCRIPT = `try{if(localStorage.getItem('${THEME_KEY}')==='light')document.currentScript.parentElement.dataset.theme='light'}catch(e){}`;

/** Marks each [data-reveal] block once its top passes 80% of the window, which starts its motion. */
const useReveal = (root: React.RefObject<HTMLElement | null>) => {
  useEffect(() => {
    const blocks = root.current?.querySelectorAll('[data-reveal]') ?? [];
    const watch = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          // also when a jump down the page has already gone past it
          if (!e.isIntersecting && e.boundingClientRect.top > 0) continue;
          e.target.setAttribute('data-in', '');
          watch.unobserve(e.target);
        }
      },
      { rootMargin: '0px 0px -20% 0px' },
    );
    blocks.forEach((b) => watch.observe(b));
    return () => watch.disconnect();
  }, [root]);
};

/** A small orange dot that trails the mouse. */
const PointerDot = () => {
  const dot = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return;
    let frame = 0;
    const to = { x: 0, y: 0 };
    const now = { x: 0, y: 0 };
    let shown = false;
    const draw = () => {
      now.x += (to.x - now.x) * 0.2;
      now.y += (to.y - now.y) * 0.2;
      if (dot.current) dot.current.style.transform = `translate(${now.x}px, ${now.y}px)`;
      frame = Math.hypot(to.x - now.x, to.y - now.y) > 0.2 ? requestAnimationFrame(draw) : 0;
    };
    const move = (e: PointerEvent) => {
      to.x = e.clientX + 10;
      to.y = e.clientY + 10;
      if (!shown) {
        shown = true;
        Object.assign(now, to);
        if (dot.current) dot.current.style.opacity = '1';
      }
      if (!frame) frame = requestAnimationFrame(draw);
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => { window.removeEventListener('pointermove', move); cancelAnimationFrame(frame); };
  }, []);
  return <span ref={dot} aria-hidden="true" className="pointer-events-none fixed left-0 top-0 z-[950] h-2 w-2 rounded-full bg-[color:var(--accent)] opacity-0" />;
};

const Header = ({ first, light }: { first: string; light: boolean }) => {
  const [hidden, setHidden] = useState(false);
  const [menu, setMenu] = useState(false);

  // away while reading down, back on the way up
  useEffect(() => {
    let last = window.scrollY;
    const scroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - last) < 4) return;
      setHidden(y > 80 && y > last);
      if (y > last) setMenu(false);
      last = y;
    };
    window.addEventListener('scroll', scroll, { passive: true });
    return () => window.removeEventListener('scroll', scroll);
  }, []);

  const dot = (on: boolean, toLight: boolean) => (
    <button type="button" aria-pressed={on} aria-label={toLight ? 'Light page' : 'Dark page'} title={toLight ? 'Light' : 'Dark'} onClick={() => saveLight(toLight)} className="grid h-8 w-8 place-items-center">
      <span className={`h-4 w-4 rounded-full border border-[color:var(--ink)] transition-colors ${on ? 'bg-[color:var(--ink)]' : ''}`} />
    </button>
  );
  const links = SECTIONS.map((s) => (
    <a key={s} href={`#${s.toLowerCase()}`} onClick={() => setMenu(false)} className="folio-link">{s}</a>
  ));

  return (
    <header
      data-reveal
      onFocus={() => setHidden(false)}
      className={`folio-nav fixed inset-x-0 top-0 z-50 bg-[color:var(--bg)] px-6 transition-transform duration-500 ease-[var(--ease)] motion-reduce:transition-none ${hidden && !menu ? '-translate-y-full' : ''}`}
    >
      <div className="flex h-16 items-center justify-between min-[810px]:h-[72px]">
        <a href="#top" className="folio-link">{first} — Portfolio</a>
        <div className="absolute right-[72px] flex min-[810px]:left-1/2 min-[810px]:right-auto min-[810px]:-translate-x-1/2">
          {dot(!light, false)}
          {dot(light, true)}
        </div>
        <nav aria-label="Sections" className="hidden gap-6 min-[1100px]:flex">{links}</nav>
        <button type="button" aria-label={menu ? 'Close menu' : 'Open menu'} aria-expanded={menu} aria-controls="folio-menu" onClick={() => setMenu(!menu)} className="relative -mr-2 h-10 w-10 min-[1100px]:hidden">
          {[0, 1].map((i) => (
            <span
              key={i}
              className={`absolute left-2 h-px w-6 bg-[color:var(--ink)] transition-[top,rotate] duration-500 ease-[var(--ease)] ${menu ? `top-1/2 ${i ? '-rotate-45' : 'rotate-45'}` : i ? 'top-[56%]' : 'top-[42%]'}`}
            />
          ))}
        </button>
      </div>
      <div id="folio-menu" className={`grid transition-[grid-template-rows] duration-500 ease-[var(--ease)] min-[1100px]:hidden ${menu ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <nav aria-label="Menu" inert={!menu} className="overflow-hidden">
          <div className="flex flex-col items-start gap-3 pb-8 pt-6">{links}</div>
        </nav>
      </div>
      <Line className="!left-6 !right-6 bottom-0" />
    </header>
  );
};

const ProjectCard = ({ project, onOpen }: { project: Project; onOpen: (project: Project, card: HTMLElement) => void }) => {
  const open = (e: MouseEvent<HTMLElement>) => {
    // ctrl or cmd + click still opens the site in its own tab
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    onOpen(project, e.currentTarget);
  };
  const inside = (
    <>
      <span className="relative block aspect-[1.45] overflow-hidden bg-[color:var(--grid)]">
        <span className="absolute inset-0 block transition-transform duration-[600ms] ease-[var(--ease)] group-hover:scale-105 group-focus-visible:scale-105 motion-reduce:transition-none">
          <ProjectPicture project={project} />
        </span>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} aria-hidden="true" className="folio-strip absolute inset-y-0 bg-[color:var(--bg)]" style={{ left: `calc(${i * 25}% - 0.5px)`, width: 'calc(25% + 1px)', '--d': `${i * 0.08}s` } as CSSProperties} />
        ))}
      </span>
      <span className="block pt-6">
        <span className="folio-lead block decoration-1 underline-offset-[5px] transition-colors duration-300 group-hover:text-[color:var(--accent)] group-hover:underline group-focus-visible:text-[color:var(--accent)] group-focus-visible:underline">
          {project.name} — {project.short}
        </span>
        <span className="mt-2 block">{project.kind}</span>
      </span>
    </>
  );
  const look = 'group block w-full text-left';
  return (
    <li data-reveal className="relative bg-[color:var(--bg)]">
      {project.site ? (
        <a href={project.site} onClick={open} aria-haspopup="dialog" className={look}>{inside}</a>
      ) : (
        <button type="button" onClick={open} aria-haspopup="dialog" className={look}>{inside}</button>
      )}
    </li>
  );
};

/** The brands sliding by, twice over so that the loop has no end. */
const Ticker = ({ items }: { items: Person['brands']['items'] }) => {
  const cells = Array.from({ length: Math.ceil(8 / items.length) }, () => items).flat();
  return (
    <div className="folio-ticker-box folio-fade w-full overflow-hidden">
      <div className="folio-ticker flex w-max" style={{ '--t': `${(cells.length * 304) / 60}s` } as CSSProperties}>
        {[0, 1].map((copy) => (
          <ul key={copy} aria-hidden={copy === 1} className="flex shrink-0">
            {cells.map((b, i) => (
              <li key={i} aria-hidden={i >= items.length} className="mr-6 flex h-[124px] min-w-[280px] items-center justify-center">
                {b.logo ? (
                  <span role="img" aria-label={b.name} className="block bg-[color:var(--ink)]" style={{ width: b.w, height: b.h, mask: `url(${b.logo}) center / contain no-repeat`, WebkitMask: `url(${b.logo}) center / contain no-repeat` }} />
                ) : (
                  <span className="whitespace-nowrap text-[28px] font-semibold tracking-[-0.035em]">{b.name}</span>
                )}
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
};

/** A resume, with a face and lines of text, and an arrow that drops into a tray under the mouse. */
const ResumeGlyph = () => (
  <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d="M23 41H11a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h15l9 9v8M26 4v9h9" />
    <circle cx="16.5" cy="13" r="2.75" />
    <path d="M11.5 22c0-2.8 2.2-4.5 5-4.5s5 1.7 5 4.5M26 20h3M13 28h12M13 33.5h8" />
    <path d="M35 26v11M30.5 33l4.5 4.5 4.5-4.5" className="transition-transform duration-500 ease-[var(--ease)] group-hover:translate-y-[3px] motion-reduce:transition-none" />
    <path d="M28 40v1.5A2.5 2.5 0 0 0 30.5 44h9a2.5 2.5 0 0 0 2.5-2.5V40" />
  </svg>
);

const section = 'relative scroll-mt-16 min-[810px]:scroll-mt-[71px]';
const heading = 'folio-h2 pt-6 pb-12 min-[810px]:pb-20';

/** Long text that opens and closes under its own title, with a chevron that turns. */
const Fold = ({ title, open: start = false, className = '', children }: { title: ReactNode; open?: boolean; className?: string; children: ReactNode }) => {
  const [open, setOpen] = useState(start);
  const id = useId();
  return (
    <div className={className}>
      <h3>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="group flex w-full items-start justify-between gap-4 text-left transition-colors duration-300 hover:text-[color:var(--accent)]">
          <span className="folio-lead min-w-0">{title}</span>
          <ChevronDown aria-hidden="true" strokeWidth={1.25} className={`h-7 w-7 shrink-0 transition-transform duration-500 ease-[var(--ease)] motion-reduce:transition-none min-[1200px]:h-8 min-[1200px]:w-8 ${open ? '-rotate-180' : ''}`} />
        </button>
      </h3>
      <div id={id} inert={!open} className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[var(--ease)] motion-reduce:transition-none ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0'}`}>
        <div className="overflow-hidden"><div className="space-y-4 pt-4">{children}</div></div>
      </div>
    </div>
  );
};

/** What someone thinks about and studies: a ruled grid of cells, or rows like the jobs. */
const NotesSection = ({ notes }: { notes: Notes }) => (
  <section id={notes.id.toLowerCase()} className={`${section} pt-20`}>
    <h2 data-reveal className="folio-h2 pb-12"><Rise><i>{notes.title[0]}</i> {notes.title[1]}</Rise></h2>
    {notes.layout === 'cells' ? (
      <ul className="grid min-[560px]:grid-cols-2 min-[1100px]:grid-cols-4">
        {notes.items.map((item, i) => (
          <li key={item.title} data-reveal className="relative pb-10 pt-6 min-[560px]:px-4 min-[1100px]:px-6">
            <Line className="top-0" />
            <VLine d={(i % 4) * 0.12} className={`left-0 max-[559px]:hidden ${i % 2 ? '' : 'min-[560px]:max-[1099px]:hidden'} ${i % 4 ? '' : 'min-[1100px]:hidden'}`} />
            <Fold title={<Rise d={(i % 4) * 0.08}>{item.title}</Rise>}>
              <p>{item.text}</p>
              {item.more && <p className="opacity-70">{item.more}</p>}
            </Fold>
          </li>
        ))}
      </ul>
    ) : (
      <ul>
        {notes.items.map((item) => (
          <li key={item.title} data-reveal className="relative grid gap-2 pb-8 pt-6 min-[810px]:grid-cols-[1fr_3fr] min-[810px]:gap-0">
            <Line className="top-0" />
            <p className="min-[810px]:pr-6"><Rise>{item.label}</Rise></p>
            <Fold title={<Rise d={0.1}>{item.title}</Rise>} className="min-[810px]:pl-6"><p className="max-w-[44em]">{item.text}</p></Fold>
          </li>
        ))}
      </ul>
    )}
  </section>
);

/** Which project is open in the window, and the way back to its card. */
const useProjectWindow = () => {
  const opener = useRef<HTMLElement | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [small, setSmall] = useState(false);

  const open = (project: Project, card: HTMLElement) => {
    const r = card.getBoundingClientRect();
    opener.current = card;
    setSmall(false);
    setOpened({ project, from: { x: r.left + r.width / 2 - window.innerWidth / 2, y: r.top + r.height / 2 - window.innerHeight / 2 } });
  };
  const close = useCallback(() => {
    setOpened(null);
    setSmall(false);
  }, []);
  // fetched once the page has settled, so the first card opens at once
  useEffect(() => {
    const t = setTimeout(() => void loadWindow(), 2000);
    return () => clearTimeout(t);
  }, []);
  // once the page is switched on again, back to the card it came from
  useEffect(() => {
    if (!opened) opener.current?.focus({ preventScroll: true });
  }, [opened]);

  return { opened, small, setSmall, open, close };
};

export const Portfolio = ({ person }: { person: Person }) => {
  const { name, projects, services, links, email } = person;
  const first = name.split(' ')[0];
  // someone's extra sections are linked in the footer only, so the header stays as designed
  const footerLinks = [...SECTIONS.slice(0, 3), ...(person.notes ?? []).map((n) => n.id), ...SECTIONS.slice(3)];
  const light = useSyncExternalStore(watchTheme, readLight, () => false);
  const root = useRef<HTMLDivElement>(null);
  const { opened, small, setSmall, open, close } = useProjectWindow();
  useReveal(root);

  // a long list of points folds away; the first job starts open
  const longJobs = person.jobs.some((j) => j.points.length > 3);
  const mail = `mailto:${email}`;
  const reel = person.reel.flatMap((n) => projects.find((p) => p.name === n) ?? []);

  return (
    <div ref={root} id="top" data-theme={light ? 'light' : 'dark'} suppressHydrationWarning className={`folio ${folioFonts}`}>
      <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      <div inert={opened !== null && !small}>
        <Header first={first} light={light} />

        <section data-reveal className="relative pt-[200px] min-[810px]:pt-[220px] min-[1100px]:pt-[340px]">
          <div aria-hidden="true" className="folio-grid" />
          <h1 className="folio-display relative">
            <span className="relative block pb-2"><Rise d={0.3}>{name}</Rise><Line className="bottom-0" /></span>
            <span className="relative block pb-2"><Rise d={0.4}>{person.headline}</Rise><Line d={0.1} className="bottom-0" /></span>
          </h1>
          <div className="relative py-4 min-[810px]:py-6">
            <Reel projects={reel} />
            <Line d={0.2} className="bottom-0" />
          </div>
        </section>

        <section id="work" className={`${section} pb-20`}>
          <h2 data-reveal className={heading}><Rise><i>Selected</i> projects</Rise></h2>
          <div className="relative pb-10">
            <div aria-hidden="true" className="folio-grid !bottom-32" />
            <div data-reveal aria-hidden="true" className="absolute inset-y-0 left-1/2 max-[809px]:hidden"><VLine /></div>
            <ul className="relative grid gap-14 min-[810px]:grid-cols-2 min-[810px]:gap-x-12 min-[810px]:gap-y-20">
              {projects.map((p) => <ProjectCard key={p.name} project={p} onOpen={open} />)}
            </ul>
          </div>
          <div className="flex justify-center"><PlusButton href="#contact" label="Hire Me" /></div>
        </section>

        <section data-reveal className="relative pb-[60px] pt-10">
          <h2 className="folio-lead mb-6 text-center"><Rise>{person.brands.title}</Rise></h2>
          <Ticker items={person.brands.items} />
        </section>

        <section id="services" className={section}>
          <h2 data-reveal className={heading}><Rise><i>What</i> I do</Rise></h2>
          <div data-reveal className="relative grid min-[810px]:grid-cols-3">
            <Line className="top-0" />
            {services.map((s, i) => (
              <div key={s.title} className={`relative pb-12 pt-6 min-[810px]:pb-24 min-[810px]:pr-3 min-[1100px]:pr-6 ${i ? 'min-[810px]:pl-4 min-[1100px]:pl-6' : ''}`}>
                {i > 0 && <VLine d={i * 0.12} className="left-0 max-[809px]:hidden" />}
                <LineGlyph kind={s.glyph} />
                <h3 className="folio-h3 mt-6"><Rise d={i * 0.12}>{s.title}</Rise></h3>
                <ul className="folio-fade mt-6" style={{ '--d': `${0.2 + i * 0.12}s` } as CSSProperties}>
                  {s.items.map((item) => <li key={item}>{item}</li>)}
                </ul>
              </div>
            ))}
          </div>
          <div data-reveal className="flex flex-col items-center gap-12 pb-6 pt-20 min-[810px]:gap-[72px] min-[810px]:pb-10 min-[810px]:pt-[120px]">
            <h3 className="folio-lead"><Rise>Tools I work with</Rise></h3>
            <Dock tools={person.tools} />
          </div>
        </section>

        <section id="experience" className={`${section} pt-20`}>
          <h2 data-reveal className="folio-h2 pb-12"><Rise><i>Experience</i></Rise></h2>
          {person.jobs.map((job, i) => (
            <div key={job.role + job.company} data-reveal className="relative grid gap-4 pb-10 pt-6 min-[810px]:grid-cols-[1fr_1fr_2fr] min-[810px]:gap-0 min-[810px]:pb-16">
              <Line className="top-0" />
              <p className="folio-lead min-[810px]:pr-6"><Rise>{job.years}</Rise></p>
              <div className="min-[810px]:px-6">
                <h3 className="folio-lead"><Rise d={0.1}>{job.role}</Rise></h3>
                <p className="mt-2"><Rise d={0.15}>{job.company}</Rise></p>
              </div>
              <div className="folio-fade min-[810px]:pl-6" style={{ '--d': '0.2s' } as CSSProperties}>
                {longJobs ? (
                  <Fold title={job.mission ?? job.points[0]} open={i === 0}>
                    {job.points.slice(job.mission ? 0 : 1).map((point) => <p key={point}>{point}</p>)}
                    {job.stack && <p className="opacity-70">{job.stack}</p>}
                  </Fold>
                ) : (
                  <div className="space-y-4 min-[810px]:pr-6">{job.points.map((point) => <p key={point}>{point}</p>)}</div>
                )}
              </div>
            </div>
          ))}
        </section>

        {person.notes?.map((n) => <NotesSection key={n.id} notes={n} />)}

        <section id="about" className={`${section} pb-6 pt-20`}>
          <h2 data-reveal className="folio-h2">
            <Rise>{person.aboutTitle[0]}</Rise>{' '}
            <Rise d={0.1}>{person.aboutTitle[1]} <i>{person.aboutTitle[2]}</i>.</Rise>
          </h2>
          <div data-reveal className="relative grid gap-8 pb-6 pt-8 min-[810px]:grid-cols-2 min-[810px]:gap-12 min-[810px]:pt-12">
            <div className="folio-rise relative aspect-[0.9] overflow-hidden">
              <img src={person.portrait.src} width={person.portrait.w} height={person.portrait.h} alt={name} fetchPriority="low" decoding="async" className="h-full w-full object-cover grayscale" />
            </div>
            <div className="flex flex-col justify-between gap-12">
              <div className="folio-fade" style={{ '--d': '0.2s' } as CSSProperties}>
                <p className="folio-lead">{person.about}</p>
                {person.openTo && <p className="mt-4 max-w-[36em]">{person.openTo}</p>}
              </div>
              <dl className="relative grid grid-cols-2">
                <VLine d={0.2} className="left-1/2" />
                {person.facts.map(([value, label], i) => (
                  <div key={label} className={`relative flex flex-col-reverse justify-end pb-6 pt-6 min-[1100px]:pb-12 ${i % 2 ? 'pl-4 min-[810px]:pl-6' : 'pr-4'}`}>
                    <Line d={i * 0.06} className="top-0" />
                    <dt className="mt-2">{label}</dt>
                    <dd className="folio-h2"><Rise d={0.2 + i * 0.08}>{value}</Rise></dd>
                  </div>
                ))}
              </dl>
            </div>
            <Line className="bottom-0" />
          </div>
        </section>

        <section id="contact" className={`${section} pb-14 pt-[72px] text-center min-[810px]:pb-[65px] min-[810px]:pt-[104px]`}>
          <h2 data-reveal className="folio-display">
            <span className="relative block pb-2"><Rise d={0.3}>Let’s work together</Rise><Line className="bottom-0" /></span>{' '}
            <span className="relative block pb-2"><Rise d={0.4}>to bring your ideas</Rise><Line d={0.1} className="bottom-0" /></span>{' '}
            <span className="relative block pb-2"><Rise d={0.5}><i>to life.</i></Rise><Line d={0.2} className="bottom-0" /></span>
          </h2>
          <div className="flex justify-center pt-5"><PlusButton href={mail} label="Email Me" /></div>
        </section>

        <footer className="pb-[100px]">
          <div data-reveal className="folio-nav relative grid grid-cols-2 min-[810px]:h-[360px] min-[810px]:grid-cols-[25fr_19fr_19fr_37fr] min-[1100px]:h-[452px] min-[1100px]:grid-cols-4">
            <Line className="top-0" />
            <Line d={0.2} className="bottom-0" />
            <VLine className="left-0" />
            <VLine d={0.3} className="right-0" />
            <nav aria-label="Footer" className="folio-fade flex flex-col items-start gap-3.5 p-4 pb-8 min-[1100px]:p-6">
              {footerLinks.map((s) => <a key={s} href={`#${s.toLowerCase()}`} className="folio-link">{s}</a>)}
            </nav>
            <div className="relative">
              <VLine d={0.1} className="left-0" />
              <div className="folio-fade flex flex-col items-start gap-3.5 p-4 pb-8 min-[1100px]:p-6">
                {links.map((l) => <a key={l.label} {...linkProps(l.href)} className="folio-link">{l.label}</a>)}
              </div>
            </div>
            <div className="relative max-[809px]:col-span-2">
              <VLine d={0.2} className="left-0 max-[809px]:hidden" />
              <p className="folio-fade p-4 pb-8 min-[1100px]:p-6"><span className="block max-w-[6.5em]">{person.status}</span></p>
            </div>
            <div className="relative max-[809px]:col-span-2">
              <VLine d={0.3} className="left-0 max-[809px]:hidden" />
              <div className="folio-fade flex flex-col items-start gap-3.5 p-4 pb-8 min-[1100px]:p-6">
                <a href={mail} className="folio-link break-words">{email}</a>
                {person.place && <p>{person.place}</p>}
              </div>
            </div>
          </div>

          <div data-reveal className="grid min-[810px]:min-h-[280px] min-[810px]:grid-cols-[1fr_3fr] min-[1100px]:min-h-[380px] min-[1440px]:min-h-[469px]">
            <div className="relative flex min-h-[200px] flex-col">
              <VLine className="left-0" />
              <VLine className="right-0" />
              <Line className="bottom-0" />
              <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" stroke="currentColor" className="folio-wipe h-1/2 w-full flex-1 basis-0">
                <path d="M0 0 100 100M100 0 0 100M0 100H100" vectorEffect="non-scaling-stroke" />
              </svg>
              <p className="folio-nav folio-fade flex flex-1 basis-0 items-end p-4 min-[1100px]:p-6">© {name} 2026</p>
            </div>
            <div aria-hidden="true" className="flex flex-col justify-end pt-4 min-[810px]:pl-6 min-[810px]:pt-6">
              <div className="folio-wordmark" style={{ '--w': person.nameWidth } as CSSProperties}>
                <span className="folio-fade">{first}</span>
              </div>
            </div>
          </div>
        </footer>

        {person.cv && (
          <a
            href={person.cv}
            // a file on this site is saved; a link elsewhere opens in a new tab
            download={person.cv.startsWith('/') || undefined}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Download ${first}’s resume`}
            title="Download resume"
            className="folio-pill group fixed bottom-6 right-6 z-40 grid h-[72px] w-[72px] place-items-center rounded-full bg-[color:var(--accent)] text-[#0c0c0c] transition-colors duration-300 hover:bg-[color:var(--ink)] hover:text-[color:var(--bg)]"
          >
            <ResumeGlyph />
          </a>
        )}
      </div>

      <AnimatePresence>
        {opened && <ProjectWindow key={opened.project.name} opened={opened} small={small} onSmall={setSmall} onClose={close} />}
      </AnimatePresence>
      <PointerDot />
    </div>
  );
};
