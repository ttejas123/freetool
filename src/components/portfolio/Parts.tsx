'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Mail } from 'lucide-react';
import type { Glyph, Project, Tool } from '@/data/portfolioTypes';
import { Scene } from './Scenes';

/*
 * The small pieces of a portfolio page: text that rises into view, thin rules, the round plus button, the
 * moving service drawings, the dock of tools and the big changing picture at the top.
 */

const delay = (s: number) => ({ '--d': `${s}s` }) as CSSProperties;
const out = { target: '_blank', rel: 'noopener noreferrer' };
/** Links that leave the site open in a new tab; mail links do not. */
export const linkProps = (href: string) => (href.startsWith('http') ? { href, ...out } : { href });

/** Text that slides up from behind its own bottom edge. */
export const Rise = ({ children, d = 0, className = '' }: { children: ReactNode; d?: number; className?: string }) => (
  <span className={`folio-mask ${className}`} style={delay(d)}>
    <span>{children}</span>
  </span>
);

export const Line = ({ d = 0, className = '' }: { d?: number; className?: string }) => (
  <span aria-hidden="true" className={`folio-line ${className}`} style={delay(d)} />
);
export const VLine = ({ d = 0, className = '' }: { d?: number; className?: string }) => (
  <span aria-hidden="true" className={`folio-vline ${className}`} style={delay(d)} />
);

/** A round plus that opens up into its label. */
export const PlusButton = ({ href, label }: { href: string; label: string }) => (
  <a href={href} aria-label={label} className="group relative block h-14 w-14 text-[color:var(--bg)]">
    <span className="absolute left-1/2 top-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[color:var(--ink)] transition-[width,height] duration-500 ease-[var(--ease)] group-hover:h-[134px] group-hover:w-[134px] group-focus-visible:h-[134px] group-focus-visible:w-[134px]" />
    <svg viewBox="0 0 32 32" aria-hidden="true" className="absolute left-3 top-3 h-8 w-8 transition-opacity duration-300 group-hover:opacity-0 group-focus-visible:opacity-0">
      <path d="M16 4v24M4 16h24" stroke="currentColor" />
    </svg>
    <span aria-hidden="true" className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 scale-50 whitespace-nowrap text-[22px] leading-none tracking-[-0.015em] opacity-0 transition duration-500 ease-[var(--ease)] group-hover:scale-100 group-hover:opacity-100 group-focus-visible:scale-100 group-focus-visible:opacity-100">
      {label}
    </span>
  </a>
);

const move = (from: string, to: string, d = 0, origin = '20px 20px') =>
  ({ '--from': from, '--to': to, transform: from, transformOrigin: origin, animationDelay: `${d}s` }) as CSSProperties;

/** The line drawing over each service, always gently moving. */
export const LineGlyph = ({ kind }: { kind: Glyph }) => (
  <svg viewBox="0 0 40 40" aria-hidden="true" fill="none" stroke="currentColor" className="h-10 w-10 overflow-visible">
    {kind === 'fan' &&
      Array.from({ length: 6 }, (_, i) => (
        <line key={i} x1="20" y1="1" x2="20" y2="39" className="folio-glyph" style={move(`rotate(${i * 30}deg)`, `rotate(${i * 8 + 180}deg)`)} />
      ))}
    {kind === 'columns' &&
      Array.from({ length: 8 }, (_, i) => {
        const [a, b] = i % 2 ? [38, 20] : [28, 38];
        return <line key={i} x1={2 + i * 5.14} x2={2 + i * 5.14} y1="1" y2="39" className="folio-glyph" style={move(`scaleY(${a / 38})`, `scaleY(${b / 38})`, i * 0.12, '20px 39px')} />;
      })}
    {kind === 'wave' &&
      Array.from({ length: 8 }, (_, i) => {
        const s = Math.sin(((i + 0.5) / 8) * Math.PI);
        const [a, b] = [((5 + 14 * s) / 19).toFixed(3), ((19 - 13 * s) / 19).toFixed(3)];
        return <line key={i} x1={2 + i * 5.14} x2={2 + i * 5.14} y1="1" y2="39" className="folio-glyph" style={move(`scaleY(${a})`, `scaleY(${b})`)} />;
      })}
    {kind === 'rows' &&
      [38, 14, 28, 20, 34, 24].map((w, i, all) => (
        <line key={i} x1="1" x2="39" y1={3 + i * 7} y2={3 + i * 7} className="folio-glyph" style={move(`scaleX(${w / 38})`, `scaleX(${all[5 - i] / 38})`, 0, '1px 20px')} />
      ))}
  </svg>
);

/** The picture of a project, filling its box. */
export const ProjectPicture = ({ project, large, eager }: { project: Project; large?: boolean; eager?: boolean }) =>
  project.cover ? (
    <img
      src={large ? project.cover.src : (project.cover.small ?? project.cover.src)}
      srcSet={large && project.cover.small ? `${project.cover.small} 900w, ${project.cover.src} 1600w` : undefined}
      sizes={large ? '100vw' : undefined}
      alt=""
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      className="absolute inset-0 h-full w-full object-cover"
    />
  ) : project.scene ? (
    <Scene kind={project.scene} />
  ) : null;

/** The big picture at the top: the next project wipes in from the right every 2.5 seconds. */
export const Reel = ({ projects }: { projects: Project[] }) => {
  const box = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const at = (i: number) => projects[((i % projects.length) + projects.length) % projects.length];

  useEffect(() => {
    if (projects.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let seen = true;
    const watch = new IntersectionObserver(([e]) => { seen = e.isIntersecting; });
    if (box.current) watch.observe(box.current);
    const timer = setInterval(() => {
      if (seen && !document.hidden) setStep((v) => v + 1);
    }, 2500);
    return () => { clearInterval(timer); watch.disconnect(); };
  }, [projects.length]);

  // before, now, and the next one hidden so that it is ready in time
  return (
    <div ref={box} aria-hidden="true" className="folio-rise relative aspect-[1.79] w-full overflow-hidden bg-[color:var(--grid)]">
      {[step - 1, step, step + 1].filter((i) => i >= 0).map((i) => (
        <div key={i} className={`absolute inset-0 ${i === step && step > 0 ? 'folio-reel-in' : ''}`} style={{ zIndex: i === step ? 1 : 0, opacity: i > step ? 0 : 1 }}>
          <ProjectPicture project={at(i)} large eager />
        </div>
      ))}
    </div>
  );
};

/** Tiles of the tools, growing near the pointer like a desktop dock. Links come after the divider. */
export const Dock = ({ tools }: { tools: Tool[] }) => {
  const row = useRef<HTMLUListElement>(null);

  const swell = (x: number | null) => {
    if (!row.current || !matchMedia('(hover: hover) and (min-width: 810px) and (prefers-reduced-motion: no-preference)').matches) return;
    for (const tile of row.current.querySelectorAll<HTMLElement>('[data-tile]')) {
      // measured from the layout box, which the growing does not change
      const slot = tile.parentElement as HTMLElement;
      const left = row.current.getBoundingClientRect().left + slot.offsetLeft + slot.offsetWidth - tile.offsetWidth / 2;
      const near = x === null ? 0 : Math.max(0, 1 - Math.abs(x - left) / 170);
      tile.style.scale = String(1 + 0.5 * near * near);
      tile.style.zIndex = near > 0.6 ? '1' : '0';
    }
  };

  const firstLink = tools.findIndex((t) => t.href);
  return (
    <ul
      ref={row}
      onPointerMove={(e) => swell(e.clientX)}
      onPointerLeave={() => swell(null)}
      className="folio-fade relative flex max-w-full gap-1.5 rounded-[18px] border border-[rgba(128,128,128,0.3)] bg-[rgba(128,128,128,0.24)] p-2 min-[810px]:gap-2 min-[810px]:rounded-[28px] min-[810px]:p-3 min-[1100px]:gap-2.5"
    >
      {tools.map((tool, i) => {
        const tile = 'relative grid aspect-square w-full place-items-center rounded-[24%]';
        const face = (
          <>
            {tool.icon === 'mail' ? (
              <Mail aria-hidden="true" strokeWidth={1.8} className="h-[52%] w-[52%]" />
            ) : tool.icon ? (
              <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor" className="h-[52%] w-[52%]"><path d={tool.icon} /></svg>
            ) : (
              <span aria-hidden="true" className="text-[min(5vw,42px)] font-semibold leading-none tracking-[-0.03em]">{tool.text}</span>
            )}
            <span className="pointer-events-none absolute bottom-full left-1/2 mb-2.5 -translate-x-1/2 whitespace-nowrap rounded-lg bg-[color:var(--ink)] px-2.5 py-1.5 text-[13px] font-medium leading-none text-[color:var(--bg)] opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
              {tool.name}
            </span>
          </>
        );
        const colours = { background: tool.bg, color: tool.fg ?? '#fff' };
        return (
          <li key={tool.name} className={`relative w-[72px] min-w-0 shrink ${tool.href ? 'max-[809px]:hidden' : ''} ${i === firstLink ? 'min-[810px]:ml-px min-[810px]:border-l min-[810px]:border-[rgba(128,128,128,0.5)] min-[810px]:pl-2.5 min-[810px]:[width:83px]' : ''}`}>
            <span data-tile className="block origin-bottom transition-[scale] duration-200 ease-out">
              {tool.href ? (
                <a {...linkProps(tool.href)} aria-label={tool.name} className={`group ${tile}`} style={colours}>{face}</a>
              ) : (
                <span className={`group ${tile}`} style={colours}>{face}</span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
};
