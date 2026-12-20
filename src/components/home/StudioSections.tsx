'use client';

import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { toolRegistry } from '@/tools/toolRegistry';
import { recordToolView } from '@/lib/toolStats';
import { useInView } from '@/hooks/useInView';
import { SERVICES } from '@/data/services';
import { ServiceArt } from './ServiceArt';

/* ─── Shared bits ─────────────────────────────────────────────────────────── */

export const PASTELS = ['bg-ft-lavender', 'bg-ft-lime', 'bg-ft-pink', 'bg-ft-sky', 'bg-ft-yellow'] as const;

export const Eyebrow = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
  <span className={`text-[10px] font-medium uppercase tracking-[0.08em] ${className}`}>{children}</span>
);

export const ArrowDot = ({ inverted = false }: { inverted?: boolean }) => (
  <span
    className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center transition-transform duration-300 group-hover:rotate-45 ${
      inverted ? 'bg-white text-ft-ink' : 'bg-ft-ink text-white'
    }`}
    aria-hidden="true"
  >
    <ArrowUpRight className="w-4 h-4" />
  </span>
);

/** Section heading in the studio style: big, tight, ends with a period. */
export const SectionTitle = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
  <h2 className={`text-4xl md:text-5xl font-medium tracking-[-0.04em] leading-[0.95] text-gray-900 dark:text-white ${className}`}>
    {children}
  </h2>
);

/** Fades its children up once they scroll into view. */
export const Reveal = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => {
  const ref = useInView({ threshold: 0.1 });
  return (
    <div ref={ref as React.RefObject<HTMLDivElement>} className={`on-scroll ${className}`}>
      {children}
    </div>
  );
};

/** 5×5 pixel glyph, like the icons on the Services cards. */
export const PixelIcon = ({ pattern, className = 'w-10 h-10' }: { pattern: string[]; className?: string }) => (
  <svg viewBox="0 0 5 5" className={className} fill="currentColor" shapeRendering="crispEdges" aria-hidden="true">
    {pattern.flatMap((row, y) =>
      row.split('').map((c, x) => (c === '#' ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" /> : null))
    )}
  </svg>
);

/* ─── Pixelated icons ────────────────────────────────────────────────────── */

type IconComponent = React.ComponentType<React.SVGProps<SVGSVGElement> & { strokeWidth?: number | string }>;

const PIXEL_GRID = 12; // lucide icons are 24×24, so one pixel = 2 units
const SAMPLE = 8; // raster resolution per pixel cell
const pixelCache = new Map<string, Map<unknown, Array<[number, number]>>>();
const cacheFor = (grid: number) => {
  let m = pixelCache.get(String(grid));
  if (!m) pixelCache.set(String(grid), (m = new Map()));
  return m;
};

/**
 * Renders any lucide icon as studio-style pixel art: the icon is rasterised onto a
 * 12×12 grid in the browser and each filled cell becomes a square. Results are cached
 * per icon, so tools that share an icon only pay once.
 */
export const PixelatedIcon = ({
  icon: Icon,
  className = 'w-16 h-16',
  grid = PIXEL_GRID,
}: {
  icon: IconComponent;
  className?: string;
  /** Cells per side: 12 is chunky, 16 is sharper. */
  grid?: number;
}) => {
  const srcRef = React.useRef<HTMLSpanElement>(null);
  // start empty on both server and client (the cache only exists in the browser), fill in after mount
  const [cells, setCells] = React.useState<Array<[number, number]> | null>(null);

  React.useEffect(() => {
    const cached = cacheFor(grid).get(Icon);
    if (cached) {
      setCells(cached);
      return;
    }
    const svg = srcRef.current?.querySelector('svg');
    if (!svg) return;

    const size = grid * SAMPLE;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(size));
    clone.setAttribute('height', String(size));
    clone.setAttribute('stroke', '#000');
    clone.removeAttribute('class');

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, size, size);
      const { data } = ctx.getImageData(0, 0, size, size);
      const result: Array<[number, number]> = [];
      for (let cy = 0; cy < grid; cy++) {
        for (let cx = 0; cx < grid; cx++) {
          let alpha = 0;
          for (let y = 0; y < SAMPLE; y++) {
            for (let x = 0; x < SAMPLE; x++) {
              alpha += data[((cy * SAMPLE + y) * size + (cx * SAMPLE + x)) * 4 + 3];
            }
          }
          if (alpha / (SAMPLE * SAMPLE * 255) > 0.4) result.push([cx, cy]);
        }
      }
      cacheFor(grid).set(Icon, result);
      setCells(result);
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clone.outerHTML)}`;
    return () => {
      cancelled = true;
    };
  }, [Icon, grid]);

  return (
    <>
      <span ref={srcRef} className="hidden" aria-hidden="true">
        <Icon strokeWidth={2.25} strokeLinecap="square" strokeLinejoin="miter" />
      </span>
      <svg
        viewBox={`0 0 ${grid} ${grid}`}
        className={className}
        fill="currentColor"
        shapeRendering="crispEdges"
        aria-hidden="true"
      >
        {cells?.map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" />)}
      </svg>
    </>
  );
};

const findTool = (id: string) => toolRegistry.find((t) => t.id === id);

/* ─── Bento: "Tools that live in your browser." ──────────────────────────── */

type BentoCardProps = {
  toolId: string;
  label: string;
  title: string;
  blurb: string;
  className: string;
  dark?: boolean;
  children: React.ReactNode;
};

const BentoCard = ({ toolId, label, title, blurb, className, dark = false, children }: BentoCardProps) => {
  const tool = findTool(toolId);
  const href = tool ? `/${tool.path}/` : '/#browse';
  return (
    <a
      href={href}
      onClick={() => tool && recordToolView(tool.id)}
      className={`group relative flex flex-col rounded-[18px] p-5 md:p-6 overflow-hidden transition-transform duration-300 hover:-translate-y-1 min-h-[260px] ${
        dark ? 'bg-ft-ink text-white' : 'text-ft-ink'
      } ${className}`}
    >
      <div className="flex items-start justify-between">
        <Eyebrow className={dark ? 'text-white/80' : 'text-ft-ink/80'}>{label}</Eyebrow>
        <ArrowDot inverted={dark} />
      </div>
      <div className="flex-1 flex items-center justify-center py-6">{children}</div>
      <h3 className="text-xl md:text-[22px] font-medium tracking-[-0.02em] flex justify-center">{title}</h3>
      {/* <p className={`text-[13px] mt-0.5 ${dark ? 'text-white/70' : 'text-ft-ink/70'}`}>{blurb}</p> */}
    </a>
  );
};

export const JsonArt = () => (
  <div className="w-full max-w-[310px] -rotate-3 group-hover:rotate-0 transition-transform duration-500 bg-white rounded-lg shadow-2xl overflow-hidden text-ft-ink">
    <div className="flex items-center justify-between px-3 py-2">
      <span className="flex gap-1.5">
        <span className="w-2 h-2 rounded-full bg-ft-pink" />
        <span className="w-2 h-2 rounded-full bg-ft-yellow" />
        <span className="w-2 h-2 rounded-full bg-ft-lime" />
      </span>
      <span className="text-[9px] tracking-wider text-gray-500">FREE-TOOL.JSON</span>
    </div>
    <pre className="font-mono text-[11px] leading-[1.75] px-4 pb-3 m-0">
      {'{\n'}
      {'  '}&quot;tool&quot;: <span className="text-blue-600">&quot;JSON Formatter&quot;</span>,{'\n'}
      {'  '}&quot;runsIn&quot;: <span className="text-blue-600">&quot;browser&quot;</span>,{'\n'}
      {'  '}&quot;price&quot;: <span className="text-rose-500">0</span>{'\n'}
      {'}'}
    </pre>
    <div className="px-4 py-1.5 bg-gray-50 text-[9px] tracking-wider text-emerald-600">✓ VALID JSON — FORMATTED IN 2MS</div>
  </div>
);

export const PasswordArt = () => (
  <div className="flex flex-col items-center gap-2.5">
    <div className="bg-white text-ft-ink rounded-lg px-4 py-2 font-mono text-base md:text-lg tracking-tight shadow-sm">k9#Tq!2v·Lm4$</div>
    <div className="w-32 h-1 rounded-full bg-white/70 overflow-hidden">
      <div className="h-full w-[85%] bg-ft-ink rounded-full" />
    </div>
  </div>
);

export const QrArt = () => (
  <div className="w-20 h-20 bg-white rounded-xl shadow-sm p-3 rotate-3 group-hover:rotate-0 transition-transform">
    <PixelIcon pattern={['##.##', '#.#.#', '.#.#.', '#.###', '##.#.']} className="w-full h-full" />
  </div>
);

export const PaletteArt = () => (
  <div className="flex gap-2">
    {['bg-ft-ink', 'bg-ft-lavender', 'bg-ft-lime', 'bg-ft-sky', 'bg-ft-yellow'].map((c, i) => (
      <span
        key={c}
        className={`w-9 h-9 rounded-full border-2 border-white/60 ${c} transition-transform duration-300 group-hover:-translate-y-1`}
        style={{ transitionDelay: `${i * 40}ms` }}
      />
    ))}
  </div>
);

export const PdfArt = () => (
  <div className="relative w-28 h-20">
    {[-10, -3, 5].map((r, i) => (
      <div
        key={r}
        className="absolute top-0 w-14 h-[72px] bg-white rounded-md shadow-md border border-black/5 transition-transform duration-300 flex items-center justify-center"
        style={{ left: `${i * 18}px`, transform: `rotate(${r}deg)` }}
      >
        {i === 2 && <span className="text-[8px] italic text-gray-500">PDF</span>}
      </div>
    ))}
  </div>
);

export const PipelineArt = () => (
  <div className="flex items-center flex-wrap justify-center gap-y-2">
    {['Input', 'Parse', 'Hash', 'Export'].map((step, i, arr) => (
      <React.Fragment key={step}>
        <span
          className={`px-3.5 py-1.5 rounded-full text-[9px] font-medium uppercase tracking-wider ${
            i === arr.length - 1 ? 'bg-ft-ink text-white' : 'bg-white text-ft-ink'
          }`}
        >
          {step}
        </span>
        {i < arr.length - 1 && <span className="w-5 h-px bg-ft-ink/60 mx-1.5" />}
      </React.Fragment>
    ))}
  </div>
);

export const ToolsBento = () => {
  const featuredCount = 6;
  return (
    // same full width as the hero collage, so the two line up edge to edge
    <section className="mx-auto max-w-[1920px] px-3 md:px-4 mb-28 md:mb-36">
      <Reveal>
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8 px-1 md:px-2">
          <SectionTitle>
            Tools that live
            <br />
            in your browser.
          </SectionTitle>
          <p className="text-xs text-gray-500 dark:text-gray-400">No logins, no uploads, no ads in your way.</p>
        </div>
      </Reveal>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 lg:auto-rows-[minmax(280px,auto)] gap-3">
        <BentoCard
          toolId="json-formatter"
          label="Data"
          title="JSON Formatter"
          blurb="Format, validate and minify JSON instantly — with a deep tree view."
          className="sm:col-span-2 lg:row-span-2 min-h-[380px]"
          dark
        >
          <JsonArt />
        </BentoCard>
        <BentoCard toolId="password-generator" label="Security" title="Password Generator" blurb="Secure passwords, generated locally." className="bg-ft-lavender">
          <PasswordArt />
        </BentoCard>
        <BentoCard toolId="qr-generator" label="Media" title="QR Code Generator" blurb="Custom QR codes for links or text." className="bg-ft-lime">
          <QrArt />
        </BentoCard>
        <BentoCard toolId="color-palette" label="Design" title="Color Palette" blurb="Pull palettes straight from your images." className="bg-ft-pink">
          <PaletteArt />
        </BentoCard>
        <BentoCard toolId="merge-pdf" label="Document" title="Merge PDF" blurb="Many PDFs in, one PDF out." className="bg-ft-yellow">
          <PdfArt />
        </BentoCard>
        <BentoCard
          toolId="pipeline-builder"
          label="Developer"
          title="Pipeline Builder"
          blurb="Chain tools into a data pipeline — visually."
          className="bg-ft-sky sm:col-span-2"
        >
          <PipelineArt />
        </BentoCard>

        {/* Everything else */}
        {/* the whole card opens the full tools page */}
        <a
          href="/tools"
          className="group sm:col-span-2 flex flex-col justify-between rounded-[18px] p-5 md:p-6 min-h-[260px] border border-gray-200 dark:border-white/10 bg-white dark:bg-[#0A0A0A] transition-[transform,border-color] duration-300 hover:-translate-y-1 hover:border-gray-900 dark:hover:border-white/40"
        >
          <Eyebrow className="text-gray-700 dark:text-gray-300">Everything else</Eyebrow>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
            <div>
              <div className="text-4xl md:text-5xl font-medium tracking-[-0.04em] text-gray-900 dark:text-white mb-2">
                +{Math.max(toolRegistry.length - featuredCount, 0)} more tools.
              </div>
              <p className="text-[13px] text-gray-500 dark:text-gray-400 max-w-[240px]">
                Hashes, timestamps, slugs, OCR, speech-to-text and more.
              </p>
            </div>
            <span className="self-start sm:self-auto inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-ft-ink dark:bg-white text-white dark:text-ft-ink text-xs font-medium group-hover:opacity-90 transition-opacity">
              Browse all tools <ArrowUpRight className="w-3.5 h-3.5 transition-transform duration-300 group-hover:rotate-45" />
            </span>
          </div>
        </a>
      </div>
    </section>
  );
};

/* ─── Services. ──────────────────────────────────────────────────────────── */

const SERVICE_BGS = ['bg-ft-lavender', 'bg-ft-lime', 'bg-ft-pink', 'bg-ft-sky', 'bg-ft-yellow'];

const ServiceCard = ({ s, i, hidden = false }: { s: (typeof SERVICES)[number]; i: number; hidden?: boolean }) => (
  <a
    href={`/services#${s.id}`}
    tabIndex={hidden ? -1 : undefined}
    aria-hidden={hidden || undefined}
    className={`group relative shrink-0 w-[260px] h-[220px] md:w-[360px] md:h-[280px] rounded-[18px] p-4 md:p-6 flex flex-col text-ft-ink overflow-hidden transition-transform duration-300 hover:-translate-y-1 ${SERVICE_BGS[i % SERVICE_BGS.length]}`}
  >
    <div className="flex justify-end">
      <ArrowDot />
    </div>
    <div className="flex-1 flex items-center justify-center">
      <div className="scale-[0.75] md:scale-100">
        <ServiceArt id={s.id} />
      </div>
    </div>
    <h3 className="text-lg md:text-xl font-medium tracking-[-0.03em] leading-tight">{s.title}</h3>
  </a>
);

/** One row that drifts sideways forever (content doubled so the loop is seamless); pauses on hover. */
const ServiceMarquee = ({ items, reverse = false }: { items: Array<[(typeof SERVICES)[number], number]>; reverse?: boolean }) => (
  <div className="svc-marquee overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)]">
    <div className={`svc-track flex w-max gap-3 py-2 ${reverse ? 'svc-track-reverse' : ''}`}>
      {[false, true].map((copy) =>
        items.map(([s, i]) => <ServiceCard key={`${s.id}-${copy}`} s={s} i={i} hidden={copy} />)
      )}
    </div>
  </div>
);

/** Services as two drifting rows of illustrated cards. Details live on /services, each card jumps to its section. */
export const ServicesRow = () => {
  const indexed = SERVICES.map((s, i) => [s, i] as [(typeof SERVICES)[number], number]);
  const half = Math.ceil(indexed.length / 2);
  return (
    <section id="services" className="mb-28 md:mb-36 scroll-mt-24">
      <div className="container mx-auto px-6">
        <Reveal>
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <SectionTitle>Services.</SectionTitle>
              <p className="mt-3 max-w-md text-gray-600 dark:text-gray-400">
                Websites, stores, apps and the tools behind them, built by the FreeTool studio.
              </p>
            </div>
            <a
              href="/services"
              className="group self-start md:self-auto inline-flex items-center gap-2 text-xs text-gray-900 dark:text-white pb-1 border-b border-gray-900/40 dark:border-white/40 hover:border-gray-900 dark:hover:border-white transition-colors"
            >
              All services <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:rotate-45" />
            </a>
          </div>
        </Reveal>
      </div>
      <div className="flex flex-col gap-1">
        <ServiceMarquee items={indexed.slice(0, half)} />
        <ServiceMarquee items={indexed.slice(half)} reverse />
      </div>
    </section>
  );
};

/* ─── Studio statement ───────────────────────────────────────────────────── */

export const StudioStatement = ({ categories, onPick }: { categories: string[]; onPick: (cat: string) => void }) => (
  <section className="container mx-auto px-6 mb-28 md:mb-36">
    <Reveal className="max-w-3xl mx-auto text-center">
      <p className="text-3xl md:text-[2.6rem] font-medium tracking-[-0.035em] leading-[1.12] text-gray-900 dark:text-white">
        We&rsquo;re FreeTool<sup className="text-[0.5em] align-super">®</sup> — an independent software studio building websites and apps
        for businesses, and free, browser-based utilities for everyday work.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[10px] uppercase tracking-[0.08em] text-gray-500 dark:text-gray-400">
        {categories.map((cat, i) => (
          <React.Fragment key={cat}>
            {i > 0 && <span aria-hidden="true">/</span>}
            <button onClick={() => onPick(cat)} className="uppercase hover:text-gray-900 dark:hover:text-white transition-colors">
              {cat}
            </button>
          </React.Fragment>
        ))}
      </div>
    </Reveal>
  </section>
);
