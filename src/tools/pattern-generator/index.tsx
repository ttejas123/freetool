'use client';

import { useState, useRef, useEffect, useMemo } from 'react';
import { Download, Grid3x3, Palette, Shuffle, SlidersHorizontal } from 'lucide-react';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, PanelSection, ToolbarSegment, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { SliderRow, OptionButton, ColourField } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';

/*
 * Seamless geometric patterns, in the Canva-style editor:
 *   panels Pattern / Colours / Adjust on the left, the picture in the middle,
 *   picture size and Shuffle in the top bar, SVG and Download (PNG) on the right.
 * Every pattern is built once as SVG path data, which the canvas draws (Path2D) and the SVG export writes,
 * so the PNG and the SVG always match and the SVG is a real vector file.
 */

type PatternType =
  | 'hexagons' | 'grid' | 'dots' | 'circles' | 'triangles' | 'diamonds' | 'chevron'
  | 'waves' | 'checker' | 'stripes' | 'crosses' | 'scales' | 'bricks' | 'rings';
type Frame = 'square' | 'wide' | 'story' | 'banner';

type Options = {
  type: PatternType;
  fg: string;
  bg: string;
  size: number; // cell size on a 600 px picture
  weight: number; // line weight, % of the cell
  rotation: number;
  opacity: number;
};

const PATTERNS: { id: PatternType; label: string }[] = [
  { id: 'hexagons', label: 'Hexagons' },
  { id: 'grid', label: 'Grid' },
  { id: 'dots', label: 'Dots' },
  { id: 'circles', label: 'Circles' },
  { id: 'rings', label: 'Rings' },
  { id: 'triangles', label: 'Triangles' },
  { id: 'diamonds', label: 'Diamonds' },
  { id: 'checker', label: 'Checks' },
  { id: 'stripes', label: 'Stripes' },
  { id: 'chevron', label: 'Zigzag' },
  { id: 'waves', label: 'Waves' },
  { id: 'scales', label: 'Scales' },
  { id: 'bricks', label: 'Bricks' },
  { id: 'crosses', label: 'Plus' },
];

const SCHEMES: { label: string; fg: string; bg: string }[] = [
  { label: 'Lilac', fg: '#5b2be0', bg: '#f0ebff' },
  { label: 'Lime', fg: '#2f5d12', bg: '#d4fbb6' },
  { label: 'Sky', fg: '#0b5cad', bg: '#dceeff' },
  { label: 'Blush', fg: '#c0266d', bg: '#ffe1ee' },
  { label: 'Sun', fg: '#b45309', bg: '#fff3c4' },
  { label: 'Ink', fg: '#ffffff', bg: '#17161c' },
  { label: 'Neon', fg: '#d4fbb6', bg: '#17161c' },
  { label: 'Night', fg: '#8b6cf6', bg: '#14112b' },
  { label: 'Ember', fg: '#ff5a36', bg: '#1e0f0a' },
  { label: 'Paper', fg: '#17161c', bg: '#faf9ff' },
  { label: 'Mint', fg: '#0f766e', bg: '#e3fbf3' },
  { label: 'Sand', fg: '#7c5a3a', bg: '#f5ece0' },
];

const FRAMES: { id: Frame; label: string; w: number; h: number }[] = [
  { id: 'square', label: 'Square', w: 1200, h: 1200 },
  { id: 'wide', label: 'Wide', w: 1920, h: 1080 },
  { id: 'story', label: 'Story', w: 1080, h: 1920 },
  { id: 'banner', label: 'Banner', w: 1500, h: 500 },
];

const DEFAULTS: Options = { type: 'hexagons', fg: '#5b2be0', bg: '#f0ebff', size: 40, weight: 8, rotation: 0, opacity: 100 };

/* ---------- geometry ---------- */

const n = (v: number) => Math.round(v * 10) / 10;
const circle = (x: number, y: number, r: number) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(r * 2)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-r * 2)} 0`;
const poly = (pts: number[][]) => 'M' + pts.map((p) => `${n(p[0])} ${n(p[1])}`).join('L') + 'Z';

/**
 * Path data for a pattern centred on 0,0, covering a circle of radius `reach`.
 * `fill` says whether the path is filled (shapes) or stroked (lines).
 */
const geometry = (type: PatternType, s: number, reach: number): { d: string; fill: boolean } => {
  const out: string[] = [];
  const steps = (step: number, offset = 0) => {
    const list: number[] = [];
    const k = Math.ceil(reach / step) + 1;
    for (let i = -k; i <= k; i++) list.push(i * step + offset);
    return list;
  };
  const rows = (step: number) => steps(step).map((y, i) => [y, i] as const);

  switch (type) {
    case 'grid':
      for (const x of steps(s)) out.push(`M${n(x)} ${n(-reach)}V${n(reach)}`);
      for (const y of steps(s)) out.push(`M${n(-reach)} ${n(y)}H${n(reach)}`);
      return { d: out.join(''), fill: false };
    case 'dots':
      for (const x of steps(s)) for (const y of steps(s)) out.push(circle(x, y, s * 0.2));
      return { d: out.join(''), fill: true };
    case 'circles':
      for (const x of steps(s)) for (const y of steps(s)) out.push(circle(x, y, s * 0.42));
      return { d: out.join(''), fill: false };
    case 'rings':
      for (const [y, i] of rows(s * 0.866)) for (const x of steps(s, i % 2 ? s / 2 : 0)) out.push(circle(x, y, s * 0.5));
      return { d: out.join(''), fill: false };
    case 'hexagons': {
      const r = s * 0.55;
      const colStep = r * 1.5;
      const rowStep = r * Math.sqrt(3);
      steps(colStep).forEach((x, i) => {
        for (const y of steps(rowStep, i % 2 ? rowStep / 2 : 0)) {
          const pts: number[][] = [];
          for (let k = 0; k < 6; k++) pts.push([x + r * Math.cos((Math.PI / 3) * k), y + r * Math.sin((Math.PI / 3) * k)]);
          out.push(poly(pts));
        }
      });
      return { d: out.join(''), fill: false };
    }
    case 'triangles': {
      const th = (s * Math.sqrt(3)) / 2;
      for (const [y, i] of rows(th)) {
        for (const x of steps(s, i % 2 ? s / 2 : 0)) {
          const k = 0.82;
          out.push(poly([[x, y - (th * k) / 2], [x + (s * k) / 2, y + (th * k) / 2], [x - (s * k) / 2, y + (th * k) / 2]]));
        }
      }
      return { d: out.join(''), fill: true };
    }
    case 'diamonds':
      for (const [y, i] of rows(s / 2)) for (const x of steps(s, i % 2 ? s / 2 : 0)) out.push(poly([[x, y - s * 0.36], [x + s * 0.36, y], [x, y + s * 0.36], [x - s * 0.36, y]]));
      return { d: out.join(''), fill: true };
    case 'checker':
      for (const [y, i] of rows(s / 2)) {
        for (const x of steps(s, i % 2 ? s / 2 : 0)) out.push(`M${n(x)} ${n(y)}h${n(s / 2)}v${n(s / 2)}h${n(-s / 2)}Z`);
      }
      return { d: out.join(''), fill: true };
    case 'stripes':
      for (const x of steps(s)) out.push(`M${n(x)} ${n(-reach)}h${n(s / 2)}V${n(reach)}h${n(-s / 2)}Z`);
      return { d: out.join(''), fill: true };
    case 'chevron':
      for (const y of steps(s / 2)) {
        const xs = steps(s / 2);
        out.push('M' + xs.map((x, i) => `${n(x)} ${n(y + (i % 2 ? -s / 4 : s / 4))}`).join('L'));
      }
      return { d: out.join(''), fill: false };
    case 'waves':
      for (const y of steps(s * 0.5)) {
        const xs = steps(s / 2);
        let d = `M${n(xs[0])} ${n(y)}Q${n(xs[0] + s / 4)} ${n(y - s * 0.4)} ${n(xs[0] + s / 2)} ${n(y)}`;
        for (let i = 2; i < xs.length; i++) d += `T${n(xs[i])} ${n(y)}`;
        out.push(d);
      }
      return { d: out.join(''), fill: false };
    case 'scales': {
      const r = s / 2;
      for (const [y, i] of rows(r)) for (const x of steps(s, i % 2 ? r : 0)) out.push(`M${n(x - r)} ${n(y)}A${n(r)} ${n(r)} 0 0 0 ${n(x + r)} ${n(y)}`);
      return { d: out.join(''), fill: false };
    }
    case 'bricks':
      for (const [y, i] of rows(s / 2)) {
        out.push(`M${n(-reach)} ${n(y)}H${n(reach)}`);
        for (const x of steps(s, i % 2 ? s / 2 : 0)) out.push(`M${n(x)} ${n(y)}v${n(s / 2)}`);
      }
      return { d: out.join(''), fill: false };
    case 'crosses':
      for (const [y, i] of rows(s / 2)) {
        for (const x of steps(s, i % 2 ? s / 2 : 0)) out.push(`M${n(x - s * 0.18)} ${n(y)}h${n(s * 0.36)}M${n(x)} ${n(y - s * 0.18)}v${n(s * 0.36)}`);
      }
      return { d: out.join(''), fill: false };
  }
};

/** Everything needed to draw the pattern at w×h. */
const build = (o: Options, w: number, h: number) => {
  const s = o.size * (Math.min(w, h) / 600);
  const reach = Math.hypot(w, h) / 2 + s * 2;
  const g = geometry(o.type, s, reach);
  return { ...g, s, lineWidth: Math.max(1, (s * o.weight) / 100) };
};

const draw = (canvas: HTMLCanvasElement, o: Options, w: number, h: number) => {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const g = build(o, w, h);
  ctx.fillStyle = o.bg;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate((o.rotation * Math.PI) / 180);
  ctx.globalAlpha = o.opacity / 100;
  const path = new Path2D(g.d);
  if (g.fill) {
    ctx.fillStyle = o.fg;
    ctx.fill(path);
  } else {
    ctx.strokeStyle = o.fg;
    ctx.lineWidth = g.lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(path);
  }
  ctx.restore();
};

const toSvg = (o: Options, w: number, h: number) => {
  const g = build(o, w, h);
  const paint = g.fill
    ? `fill="${o.fg}"`
    : `fill="none" stroke="${o.fg}" stroke-width="${n(g.lineWidth)}" stroke-linecap="round" stroke-linejoin="round"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<rect width="100%" height="100%" fill="${o.bg}"/>
<g transform="translate(${w / 2} ${h / 2}) rotate(${o.rotation})" opacity="${o.opacity / 100}"><path ${paint} d="${g.d}"/></g>
</svg>`;
};

/** A small live sample of a pattern for its tile. */
const Sample = ({ o, size = 72 }: { o: Options; size?: number }) => {
  const s = 18;
  const g = geometry(o.type, s, size);
  const lw = Math.max(1, (s * o.weight) / 100);
  return (
    <svg viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`} className="w-full h-full" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <rect x={-size} y={-size} width={size * 2} height={size * 2} fill={o.bg} />
      <path d={g.d} fill={g.fill ? o.fg : 'none'} stroke={g.fill ? 'none' : o.fg} strokeWidth={lw} strokeLinecap="round" strokeLinejoin="round" opacity={o.opacity / 100} />
    </svg>
  );
};

const download = (href: string, name: string) => {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
};

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

/* ---------- page ---------- */

export default function PatternGenerator() {
  const [o, setO] = useState<Options>(DEFAULTS);
  const set = <K extends keyof Options>(key: K, value: Options[K]) => setO((prev) => ({ ...prev, [key]: value }));
  const [frameId, setFrameId] = useState<Frame>('square');
  const frame = FRAMES.find((f) => f.id === frameId) ?? FRAMES[0];
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (canvasRef.current) draw(canvasRef.current, o, frame.w, frame.h);
  }, [o, frame]);

  const scheme = SCHEMES.find((c) => c.fg === o.fg && c.bg === o.bg)?.label;
  const name = `${o.type}-pattern-${frame.w}x${frame.h}`;
  const stroked = useMemo(() => !geometry(o.type, 10, 10).fill, [o.type]);

  const savePng = () => {
    const c = canvasRef.current;
    if (c) download(c.toDataURL('image/png'), `${name}.png`);
  };
  const saveSvg = () => {
    const url = URL.createObjectURL(new Blob([toSvg(o, frame.w, frame.h)], { type: 'image/svg+xml' }));
    download(url, `${name}.svg`);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const shuffle = () => {
    const c = pick(SCHEMES);
    setO((prev) => ({
      ...prev,
      type: pick(PATTERNS).id,
      fg: c.fg,
      bg: c.bg,
      size: 20 + Math.floor(Math.random() * 60),
      rotation: pick([0, 0, 15, 30, 45]),
    }));
  };

  /* ---------- panels ---------- */

  const patternPanel = (
    <PanelSection hint={`${PATTERNS.length} patterns that repeat without seams.`}>
      <div className="grid grid-cols-3 gap-2">
        {PATTERNS.map((p) => {
          const on = o.type === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => set('type', p.id)}
              aria-pressed={on}
              className={cn(
                'rounded-xl overflow-hidden border-[1.5px] text-left transition-colors',
                on ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
              )}
            >
              <span className="block h-16">
                <Sample o={{ ...o, type: p.id, rotation: 0 }} />
              </span>
              <span className={cn('block px-2 py-1.5 text-[13px] font-medium truncate', on ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-700 dark:text-gray-300')}>
                {p.label}
              </span>
            </button>
          );
        })}
      </div>
    </PanelSection>
  );

  const coloursPanel = (
    <>
      <PanelSection title="Colour sets" hint="Pick one, or set your own below.">
        <div className="grid grid-cols-4 gap-2">
          {SCHEMES.map((c) => {
            const on = scheme === c.label;
            return (
              <button
                key={c.label}
                type="button"
                onClick={() => setO((prev) => ({ ...prev, fg: c.fg, bg: c.bg }))}
                aria-pressed={on}
                aria-label={c.label}
                title={c.label}
                className={cn(
                  'h-14 rounded-xl border-[1.5px] grid place-items-center transition-colors',
                  on ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
                )}
                style={{ background: c.bg }}
              >
                <span className="w-5 h-5 rounded-full" style={{ background: c.fg }} />
              </button>
            );
          })}
        </div>
      </PanelSection>
      <PanelSection title="Your colours">
        <div className="grid gap-3">
          <ColourField id="pg-fg" label="Pattern" value={o.fg} onChange={(v) => set('fg', v)} />
          <ColourField id="pg-bg" label="Background" value={o.bg} onChange={(v) => set('bg', v)} />
        </div>
      </PanelSection>
    </>
  );

  const adjustPanel = (
    <div className="divide-y divide-gray-100 dark:divide-white/10 -mt-4">
      <SliderRow id="pg-size" title="Pattern size" value={o.size} display={`${o.size}`} min={10} max={120} onChange={(v) => set('size', v)} minLabel="Small" maxLabel="Large" />
      {stroked && (
        <SliderRow id="pg-weight" title="Line weight" value={o.weight} display={`${o.weight}%`} min={2} max={25} onChange={(v) => set('weight', v)} minLabel="Thin" maxLabel="Bold" />
      )}
      <div className="pb-5">
        <SliderRow id="pg-rotation" title="Rotation" value={o.rotation} display={`${o.rotation}°`} min={0} max={90} onChange={(v) => set('rotation', v)} />
        <div className="-mt-1 grid grid-cols-4 gap-1.5">
          {[0, 15, 30, 45].map((r) => (
            <OptionButton key={r} selected={o.rotation === r} onClick={() => set('rotation', r)} className="px-0 text-sm tabular-nums">
              {r}°
            </OptionButton>
          ))}
        </div>
      </div>
      <SliderRow id="pg-opacity" title="Pattern strength" value={o.opacity} display={`${o.opacity}%`} min={10} max={100} onChange={(v) => set('opacity', v)} minLabel="Soft" maxLabel="Strong" />
    </div>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Pattern Generator — Geometric SVG Pattern Maker"
        description="Create seamless geometric patterns: hexagons, grids, waves, scales, bricks and more. Pick colours, size and rotation, then download a PNG or a real vector SVG. Free and browser-based."
      />
      <Editor
        tabs={[
          { id: 'pattern', label: 'Pattern', icon: Grid3x3, content: patternPanel },
          { id: 'colours', label: 'Colours', icon: Palette, content: coloursPanel },
          { id: 'adjust', label: 'Adjust', icon: SlidersHorizontal, content: adjustPanel },
        ]}
        aspect={frame.w / frame.h}
        toolbar={
          <>
            <ToolbarSegment
              label="Picture size"
              value={frameId}
              onChange={setFrameId}
              options={FRAMES.map((f) => ({ value: f.id, label: f.label, title: `${f.w}×${f.h} px` }))}
            />
            <button type="button" onClick={shuffle} className={toolbarSecondary} title="Try a random pattern">
              <Shuffle className="w-4 h-4" />
              <span className="hidden sm:inline">Shuffle</span>
            </button>
          </>
        }
        actions={
          <>
            <button type="button" onClick={saveSvg} className={toolbarSecondary}>
              SVG
            </button>
            <button type="button" onClick={savePng} className={toolbarPrimary}>
              <Download className="w-4 h-4" />
              Download
            </button>
          </>
        }
        canvas={<canvas ref={canvasRef} role="img" aria-label={`${o.type} pattern`} className="absolute inset-0 w-full h-full" />}
        footer={`PNG ${frame.w}×${frame.h} px · SVG stays sharp at any size · Made in your browser, nothing is uploaded`}
      />
    </div>
  );
}
