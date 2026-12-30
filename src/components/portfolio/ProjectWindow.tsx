'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { motion, useDragControls, useReducedMotion } from 'framer-motion';
import type { Picture, Project } from '@/data/portfolioTypes';
import { Scene } from './Scenes';

/*
 * A project opened from its card, in a window like a desktop browser: the live site running inside it, the
 * screens on a board to drag and zoom, and the case study. It can be dragged, minimised and made full
 * screen. The page behind is switched off by views/Portfolio.tsx while it is open.
 */

export interface Opened {
  project: Project;
  /** Middle of the card, from the middle of the window: where it grows out of. */
  from: { x: number; y: number };
}

type Tab = 'live' | 'design' | 'story';

const EASE: [number, number, number, number] = [0.165, 0.84, 0.44, 1];
const ICONS = {
  lock: 'M4.5 7V5a3.5 3.5 0 0 1 7 0v2M3.5 7h9v6.5h-9z',
  reload: 'M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.8h-2.8',
  out: 'M6 3.5H3.5v9h9V10M9 3h4v4M13 3 7.5 8.5',
  desktop: 'M2 3h12v8H2zM6 13.5h4',
  phone: 'M5 1.8h6v12.4H5zM7.4 12.2h1.2',
  plus: 'M8 3.5v9M3.5 8h9',
  minus: 'M3.5 8h9',
  fit: 'M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10',
};

const Icon = ({ d, size = 16 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
    <path d={d} />
  </svg>
);

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, '');
const iconButton = 'grid h-9 w-9 shrink-0 place-items-center rounded-lg hover:bg-[color:var(--soft)]';

/** The real site in a frame, laid out at desktop width and scaled down to fit. */
const LiveSite = ({ url, title, phone, still }: { url: string; title: string; phone: boolean; still: boolean }) => {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const watch = new ResizeObserver(() => setSize({ w: node.clientWidth, h: node.clientHeight }));
    watch.observe(node);
    return () => watch.disconnect();
  }, []);

  const desktop = !phone && size.w >= 640;
  const scale = desktop ? Math.min(1, size.w / 1440) : 1;
  return (
    <div ref={box} className="absolute inset-0 flex justify-center overflow-hidden">
      {!loaded && (
        <motion.div
          className="absolute left-0 top-0 z-10 h-0.5 w-full origin-left bg-[color:var(--accent)]"
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 0.85 }}
          transition={{ duration: 4, ease: EASE }}
        />
      )}
      {size.w > 0 && (
        <iframe
          src={url}
          title={`${title}, live site`}
          onLoad={() => setLoaded(true)}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          referrerPolicy="strict-origin-when-cross-origin"
          className={`top-0 shrink-0 origin-top-left border-0 bg-white ${desktop ? 'absolute left-0' : 'relative'} ${still ? 'pointer-events-none' : ''}`}
          style={{ width: desktop ? size.w / scale : phone ? Math.min(390, size.w) : size.w, height: size.h / scale, transform: scale < 1 ? `scale(${scale})` : undefined }}
        />
      )}
    </div>
  );
};

/** The screens side by side on a dotted board: drag or scroll to move, pinch or ctrl + scroll to zoom. */
const Board = ({ frames, title }: { frames: Picture[]; title: string }) => {
  const outer = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const [view, setView] = useState({ x: 60, y: 90, z: 0.3 });
  const [smooth, setSmooth] = useState(false);
  const [active, setActive] = useState(-1);
  const [wide, setWide] = useState(true);
  const label = (i: number) => (i === 0 ? 'Cover' : `Screen ${i}`);

  const fit = useCallback((animate: boolean) => {
    if (!box.current || !row.current || !outer.current) return;
    const room = box.current.clientWidth;
    setSmooth(animate);
    setActive(-1);
    if (outer.current.clientWidth < 720) return setView({ z: (room - 32) / 720, x: 16, y: 40 });
    const w = row.current.scrollWidth;
    const z = Math.max(0.12, Math.min(1, (room - 80) / w));
    setView({ z, x: Math.max(40, (room - w * z) / 2), y: 88 });
  }, []);

  const focus = (i: number) => {
    const frame = row.current?.children[i] as HTMLElement | undefined;
    if (!box.current || !frame) return;
    const room = box.current.clientWidth;
    const z = Math.min(1.6, (room * 0.8) / frame.offsetWidth);
    touched.current = true;
    setSmooth(true);
    setActive(i);
    setView({ z, x: (room - frame.offsetWidth * z) / 2 - frame.offsetLeft * z, y: 72 - frame.offsetTop * z });
  };

  /** Zooms around a point of the board, its middle by default. */
  const zoomBy = useCallback((factor: number, at?: { x: number; y: number }) => {
    if (!box.current) return;
    const p = at ?? { x: box.current.clientWidth / 2, y: box.current.clientHeight / 2 };
    touched.current = true;
    setSmooth(!at);
    setView((v) => {
      const z = Math.max(0.08, Math.min(3, v.z * factor));
      return { z, x: p.x - ((p.x - v.x) * z) / v.z, y: p.y - ((p.y - v.y) * z) / v.z };
    });
  }, []);

  useEffect(() => {
    const node = box.current;
    if (!node || !outer.current) return;
    const watch = new ResizeObserver(() => {
      setWide((outer.current?.clientWidth ?? 0) >= 720);
      if (!touched.current) fit(false);
    });
    watch.observe(node);
    watch.observe(outer.current);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      touched.current = true;
      const r = node.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) return zoomBy(Math.exp(-e.deltaY * 0.008), { x: e.clientX - r.left, y: e.clientY - r.top });
      setSmooth(false);
      setView((v) => ({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey ? 0 : e.deltaY) }));
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => {
      watch.disconnect();
      node.removeEventListener('wheel', wheel);
    };
  }, [fit, zoomBy]);

  const drag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const last = pointers.current.get(e.pointerId);
    if (!last) return;
    const now = { x: e.clientX, y: e.clientY };
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const r = e.currentTarget.getBoundingClientRect();
      const before = Math.hypot(last.x - other.x, last.y - other.y) || 1;
      zoomBy(Math.hypot(now.x - other.x, now.y - other.y) / before, { x: (now.x + other.x) / 2 - r.left, y: (now.y + other.y) / 2 - r.top });
    } else {
      setView((v) => ({ ...v, x: v.x + now.x - last.x, y: v.y + now.y - last.y }));
    }
    pointers.current.set(e.pointerId, now);
  };
  const drop = (e: ReactPointerEvent<HTMLDivElement>) => pointers.current.delete(e.pointerId);

  return (
    <div ref={outer} className="absolute inset-0 flex">
      {wide && (
        <div className="w-[200px] shrink-0 overflow-y-auto border-r border-[color:var(--soft)] p-3 text-[13px]">
          <p className="px-2 pb-2.5 pt-1.5 opacity-70">Screens</p>
          {frames.map((f, i) => (
            <button key={f.src} type="button" onClick={() => focus(i)} aria-pressed={active === i} className={`block w-full rounded-md p-2 text-left hover:bg-[color:var(--bar)] ${active === i ? 'bg-[color:var(--soft)]' : ''}`}>
              {label(i)}
            </button>
          ))}
        </div>
      )}
      <div
        ref={box}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          touched.current = true;
          setSmooth(false);
        }}
        onPointerMove={drag}
        onPointerUp={drop}
        onPointerCancel={drop}
        className="relative min-w-0 flex-1 cursor-grab touch-none select-none overflow-hidden bg-[color:var(--canvas)] bg-[radial-gradient(var(--soft)_1px,transparent_1px)] bg-[length:24px_24px] active:cursor-grabbing"
      >
        <div
          ref={row}
          className={`absolute left-0 top-0 flex w-max origin-top-left items-start gap-20 ${wide ? '' : 'flex-col'} ${smooth ? 'transition-transform duration-[600ms] ease-[var(--ease)]' : ''}`}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}
        >
          {frames.map((f, i) => (
            <div key={f.src} className="relative w-[720px] shrink-0">
              <span className="absolute bottom-full left-0 whitespace-nowrap leading-none opacity-70" style={{ fontSize: 12 / view.z, paddingBottom: 8 / view.z }}>{label(i)}</span>
              <img src={f.src} width={f.w} height={f.h} alt={`${title}, ${label(i).toLowerCase()}`} draggable={false} decoding="async" className="pointer-events-none block h-auto w-full bg-[color:var(--soft)]" />
            </div>
          ))}
        </div>
        <div onPointerDown={(e) => e.stopPropagation()} className="absolute bottom-4 left-1/2 flex -translate-x-1/2 cursor-default items-center gap-0.5 rounded-xl border border-[color:var(--soft)] bg-[color:var(--bar)] p-1 text-[13px]">
          <button type="button" aria-label="Zoom out" className={iconButton} onClick={() => zoomBy(0.8)}><Icon d={ICONS.minus} /></button>
          <span className="min-w-11 text-center tabular-nums">{Math.round(view.z * 100)}%</span>
          <button type="button" aria-label="Zoom in" className={iconButton} onClick={() => zoomBy(1.25)}><Icon d={ICONS.plus} /></button>
          <button type="button" aria-label="Fit all screens" className={iconButton} onClick={() => fit(true)}><Icon d={ICONS.fit} /></button>
        </div>
      </div>
    </div>
  );
};

const Story = ({ project }: { project: Project }) => (
  <div tabIndex={0} aria-label={`${project.name}, about the project`} role="region" className="absolute inset-0 overflow-y-auto">
    <div className="mx-auto max-w-[1040px] px-[clamp(20px,4vw,48px)] pb-20 pt-[clamp(28px,5vw,64px)]">
      {project.scene && <div className="relative mb-[clamp(28px,4vw,48px)] aspect-[1.79] overflow-hidden"><Scene kind={project.scene} /></div>}
      <h2 className="mb-5 text-[clamp(36px,5vw,64px)] leading-[1.05] tracking-[-0.03em]">{project.name}</h2>
      <p className="max-w-[36em] text-[clamp(18px,2vw,24px)] leading-[1.35] tracking-[-0.01em]">{project.summary}</p>
      {project.details && (
        <dl className="my-10 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-x-6 gap-y-5 border-y border-[color:var(--soft)] py-5">
          {project.details.map(([name, value]) => (
            <div key={name}>
              <dt className="mb-1 opacity-70">{name}</dt>
              <dd className="text-base">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="max-w-[42em] space-y-[18px] text-[17px] leading-[1.55]">
        {project.story?.map((line) =>
          line.startsWith('# ') ? (
            <h3 key={line} className="pt-3.5 text-2xl">{line.slice(2)}</h3>
          ) : line.startsWith('- ') ? (
            <p key={line} className="!mt-2 flex gap-3"><span aria-hidden="true">•</span>{line.slice(2)}</p>
          ) : (
            <p key={line}>{line}</p>
          ),
        )}
      </div>
    </div>
  </div>
);

const tabsOf = (p: Project) => {
  const tabs: [Tab, string][] = [];
  if (p.site) tabs.push(['live', 'Live site']);
  if (p.cover) tabs.push(['design', 'Design']);
  if (p.summary) tabs.push(['story', 'Case study']);
  return tabs;
};

export default function ProjectWindow({ opened, small, onSmall, onClose }: { opened: Opened; small: boolean; onSmall: (small: boolean) => void; onClose: () => void }) {
  const { project, from } = opened;
  const reduced = useReducedMotion();
  const grip = useDragControls();
  const layer = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [moving, setMoving] = useState(false);
  const [phone, setPhone] = useState(false);
  const [version, setVersion] = useState(0);
  const tabs = tabsOf(project);
  const [tab, setTab] = useState<Tab>(tabs[0][0]);
  const embeds = project.site && !project.noEmbed;

  useEffect(() => {
    if (small) return;
    panel.current?.focus({ preventScroll: true });
    const root = document.documentElement;
    root.style.overflow = 'hidden';
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => {
      root.style.overflow = '';
      window.removeEventListener('keydown', key);
    };
  }, [small, onClose]);

  const away = reduced ? { opacity: 0 } : { opacity: 0, scale: 0.35, x: from.x, y: from.y };
  const down = reduced ? { opacity: 0 } : { opacity: 0, scale: 0.1, x: 0, y: window.innerHeight / 2 };

  const light = (color: string, label: string, onClick: () => void) => (
    <button type="button" aria-label={label} title={label} onClick={onClick} onPointerDown={(e) => e.stopPropagation()} className="grid h-7 w-6 place-items-center rounded">
      <span className="h-3 w-3 rounded-full" style={{ background: color }} />
    </button>
  );

  /** Left and right move between the tabs, as in any tab list. */
  const arrow = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const i = (tabs.findIndex(([id]) => id === tab) + step + tabs.length) % tabs.length;
    setTab(tabs[i][0]);
    (e.currentTarget.children[i] as HTMLElement).focus();
  };

  return (
    <div ref={layer} className={`folio-window fixed inset-0 z-[900] flex items-center justify-center ${small ? 'pointer-events-none' : ''}`}>
      <motion.div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-black/50" initial={{ opacity: 0 }} animate={{ opacity: small ? 0 : 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }} />
      <motion.div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={project.name}
        tabIndex={-1}
        inert={small}
        drag={!full && !small}
        dragListener={false}
        dragControls={grip}
        dragConstraints={layer}
        dragElastic={0.05}
        dragMomentum={false}
        onDragStart={() => setMoving(true)}
        onDragEnd={() => setMoving(false)}
        initial={away}
        animate={small ? down : { opacity: 1, scale: 1, x: 0, y: 0 }}
        exit={small ? { opacity: 0 } : { ...away, transition: { duration: 0.4, ease: EASE } }}
        transition={{ duration: reduced ? 0.01 : 0.55, ease: EASE }}
        className={`relative flex flex-col overflow-hidden bg-[color:var(--bg)] shadow-[0_0_0_1px_var(--soft),0_40px_100px_rgba(0,0,0,0.55)] !outline-none ${full ? 'h-full w-full' : 'h-[min(860px,calc(100dvh-48px))] w-[min(1280px,calc(100vw-24px))] rounded-xl'}`}
      >
        <div
          onPointerDown={(e) => grip.start(e)}
          onDoubleClick={() => setFull((v) => !v)}
          className={`flex h-11 shrink-0 touch-none select-none items-center gap-3 bg-[color:var(--bar)] pl-2.5 pr-3 ${full ? '' : 'cursor-grab active:cursor-grabbing'}`}
        >
          <div className="flex shrink-0" onDoubleClick={(e) => e.stopPropagation()}>
            {light('#FF5F57', 'Close', onClose)}
            {light('#FEBC2E', 'Minimize', () => onSmall(true))}
            {light('#28C840', full ? 'Exit full screen' : 'Full screen', () => setFull((v) => !v))}
          </div>
          <div role="tablist" aria-label={`${project.name}, views`} onKeyDown={arrow} className="flex min-w-0 flex-1 gap-0.5 self-end">
            {tabs.map(([id, name]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={id === tab}
                tabIndex={id === tab ? 0 : -1}
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={() => setTab(id)}
                className={`h-9 min-w-0 truncate rounded-t-[10px] px-3.5 ${id === tab ? 'bg-[color:var(--bg)]' : 'opacity-75 hover:opacity-100'}`}
              >
                {name}
              </button>
            ))}
          </div>
          <span className="whitespace-nowrap pr-1.5 opacity-75 max-[699px]:hidden">{project.name}</span>
        </div>

        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-[color:var(--soft)] px-3">
          {tab === 'live' && embeds && (
            <button type="button" aria-label="Reload" title="Reload" className={iconButton} onClick={() => setVersion((v) => v + 1)}><Icon d={ICONS.reload} /></button>
          )}
          <div className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg bg-[color:var(--bar)] px-3">
            <Icon d={ICONS.lock} size={13} />
            <span className="truncate">
              {tab === 'live' && project.site ? hostOf(project.site) : `${project.name}, ${{ live: '', design: 'view only', story: 'about the project' }[tab]}`}
            </span>
          </div>
          {tab === 'live' && embeds && (
            <button type="button" aria-label={phone ? 'Show desktop size' : 'Show phone size'} title={phone ? 'Desktop size' : 'Phone size'} className={`${iconButton} max-[699px]:hidden`} onClick={() => setPhone((v) => !v)}>
              <Icon d={phone ? ICONS.desktop : ICONS.phone} />
            </button>
          )}
          {project.site && (
            <a href={project.site} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[color:var(--accent)] px-3 font-medium text-[#0c0c0c]">
              Visit site <Icon d={ICONS.out} size={14} />
            </a>
          )}
        </div>

        <div className="relative min-h-0 flex-1">
          {/* The site stays loaded while another tab is open */}
          {project.site && (
            <div className={`absolute inset-0 ${tab === 'live' ? '' : 'invisible'}`}>
              {embeds ? (
                <LiveSite key={version} url={project.site} title={project.name} phone={phone} still={moving} />
              ) : (
                <a href={project.site} target="_blank" rel="noopener noreferrer" className="absolute inset-0 flex flex-col">
                  <span className="relative min-h-0 flex-1 overflow-hidden">
                    {project.cover && <img src={project.cover.src} alt="" className="absolute inset-0 h-full w-full object-cover" />}
                  </span>
                  <span className="px-6 py-5 text-base">{hostOf(project.site)} only opens in its own tab. Visit the site to use it.</span>
                </a>
              )}
            </div>
          )}
          {tab === 'design' && project.cover && <Board frames={[project.cover, ...(project.screens ?? [])]} title={project.name} />}
          {tab === 'story' && <Story project={project} />}
        </div>
      </motion.div>

      {small && (
        <motion.button
          type="button"
          autoFocus
          onClick={() => onSmall(false)}
          initial={{ opacity: 0, y: reduced ? 0 : 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: EASE }}
          aria-label={`Open ${project.name} again`}
          className="pointer-events-auto absolute bottom-6 left-6 flex h-[52px] max-w-[calc(100vw-260px)] items-center gap-2.5 rounded-[14px] border border-[color:var(--soft)] bg-[color:var(--bar)] pl-2 pr-4 max-[809px]:bottom-[88px] max-[809px]:max-w-[calc(100vw-48px)]"
        >
          {project.cover && <img src={project.cover.small ?? project.cover.src} alt="" className="h-9 w-[52px] shrink-0 rounded-lg object-cover" />}
          <span className="truncate">{project.name}</span>
        </motion.button>
      )}
    </div>
  );
}
