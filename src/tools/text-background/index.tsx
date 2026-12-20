'use client';

import { useState, useRef, useEffect } from 'react';
import { Download, LayoutTemplate, Palette, Shapes, Shuffle, Type } from 'lucide-react';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, PanelSection, ToolbarSegment, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Switch, SliderRow, OptionButton, ColourField, fieldClass, rowTitle } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { FONT_LIBRARY, FontPicker, fontStack, googleFontsHref, loadFont } from '@/components/tools/fonts';

/*
 * Repeating, tilted text pattern for backgrounds, in the Canva-style editor:
 *   panels Text / Styles / Colours / Layout on the left, the picture in the middle,
 *   picture shape + Download (PNG large, or SVG) in the top bar.
 * PNG and SVG come from the same layout (and the same random seed), so they always match.
 */

type MaskShape = 'none' | 'circle' | 'square' | 'diamond' | 'hexagon';
type Frame = 'square' | 'wide' | 'classic' | 'photo';
type HighlightMode = 'none' | 'alternate-row' | 'alternate-word' | 'random';

interface Options {
  text: string;
  font: string;
  size: number;
  spacing: number;
  tilt: number;
  wobble: boolean;
  color: string;
  highlight: string;
  bg: string;
  highlightMode: HighlightMode;
  mask: MaskShape;
  seed: number;
}


const FRAMES: { id: Frame; label: string; w: number; h: number; scale: number }[] = [
  { id: 'square', label: 'Square', w: 600, h: 600, scale: 2 }, // 1200×1200
  { id: 'wide', label: 'Wide', w: 640, h: 360, scale: 3 }, // 1920×1080
  { id: 'classic', label: 'Classic', w: 640, h: 480, scale: 2.5 }, // 1600×1200
  { id: 'photo', label: 'Photo', w: 600, h: 400, scale: 3 }, // 1800×1200
];

const PATTERNS: { id: HighlightMode; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'alternate-row', label: 'Every row' },
  { id: 'alternate-word', label: 'Every word' },
  { id: 'random', label: 'Random' },
];

const MASKS: { id: MaskShape; label: string; icon: React.ReactNode }[] = [
  { id: 'none', label: 'Full', icon: <span className="w-3.5 h-3.5 rounded-[3px] border-[1.5px] border-current" /> },
  { id: 'circle', label: 'Circle', icon: <span className="w-3.5 h-3.5 rounded-full bg-current" /> },
  { id: 'square', label: 'Square', icon: <span className="w-3 h-3 bg-current" /> },
  { id: 'diamond', label: 'Diamond', icon: <span className="w-2.5 h-2.5 bg-current rotate-45" /> },
  { id: 'hexagon', label: 'Hexagon', icon: <span className="text-base leading-none">⬢</span> },
];

const PRESETS: { label: string; options: Partial<Options> }[] = [
  { label: 'Forest', options: { text: 'NATURE', font: 'Bebas Neue', tilt: -15, size: 32, color: '#1a3a1a', highlight: '#5a9e35', bg: '#d4e8bf', spacing: 1.2, highlightMode: 'alternate-row' } },
  { label: 'Cyber', options: { text: 'CYBER_01', font: 'JetBrains Mono', tilt: 0, size: 18, color: '#00ff41', highlight: '#39ff14', bg: '#0d0d0d', spacing: 0.9, highlightMode: 'alternate-word' } },
  { label: 'Editorial', options: { text: 'LUXURY', font: 'EB Garamond', tilt: -8, size: 28, color: '#c8a96e', highlight: '#f0e0c0', bg: '#1a1208', spacing: 1.4, highlightMode: 'alternate-row' } },
  { label: 'Blueprint', options: { text: 'SYSTEM', font: 'Courier New', tilt: -45, size: 20, color: '#1b4f8a', highlight: '#5499d6', bg: '#e8f2fc', spacing: 1.1, highlightMode: 'none' } },
  { label: 'Retro', options: { text: 'GROOVY!', font: 'Righteous', tilt: 12, size: 36, color: '#ff6b35', highlight: '#ffcc00', bg: '#1e0a2e', spacing: 1.3, highlightMode: 'random' } },
  { label: 'Minimal', options: { text: 'studio.', font: 'Helvetica', tilt: 0, size: 16, color: '#888888', highlight: '#222222', bg: '#f5f5f5', spacing: 1.5, highlightMode: 'alternate-word' } },
];
const PRESET_KEYS: (keyof Options)[] = ['font', 'tilt', 'size', 'color', 'highlight', 'bg', 'spacing', 'highlightMode'];

const DEFAULTS: Options = {
  text: 'FREETOOL',
  font: 'Impact',
  size: 32,
  spacing: 1.2,
  tilt: -15,
  wobble: false,
  color: '#1a3a1a',
  highlight: '#5a9e35',
  bg: '#d4e8bf',
  highlightMode: 'alternate-row',
  mask: 'none',
  seed: 1,
};

/* ---------- layout + drawing ---------- */

/** Small seeded random generator, so "Random" and "Wobble" look the same in preview, PNG and SVG. */
const seeded = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Lets the SVG load its web font when it opens in a browser or design app that is online. */
const fontImport = (font: string) => {
  const href = googleFontsHref([font]);
  return href ? `@import url('${escapeXml(href)}');` : '';
};

const fontCss = (o: Options) => `bold ${o.size}px ${fontStack(o.font)}`;

type Item = { x: number; y: number; turn: number; lit: boolean };

/** Every word's place, in a frame centred on the picture and turned by the tilt. */
const layout = (o: Options, w: number, h: number, measure: (t: string) => number): Item[] => {
  const text = o.text || 'TEXT';
  const stepX = measure(text) + o.size * o.spacing;
  const stepY = o.size * 1.5 * o.spacing;
  const diag = Math.sqrt(w * w + h * h);
  const cols = Math.ceil(diag / stepX / 2) + 2;
  const rows = Math.ceil(diag / stepY / 2) + 2;
  const rand = seeded(o.seed);
  const items: Item[] = [];
  for (let row = -rows; row <= rows; row++) {
    const shift = Math.abs(row % 2) * (stepX / 2);
    for (let col = -cols; col <= cols; col++) {
      const turn = o.wobble ? (rand() - 0.5) * 0.08 : 0;
      const pick = rand();
      const lit =
        o.highlightMode === 'alternate-row'
          ? Math.abs(row % 2) === 0
          : o.highlightMode === 'alternate-word'
            ? Math.abs(col % 2) === 0
            : o.highlightMode === 'random'
              ? pick > 0.65
              : false;
      items.push({ x: col * stepX + shift - stepX / 2, y: row * stepY, turn, lit });
    }
  }
  return items;
};

/** Outline of the shape the pattern is cut to, as points (empty for the full picture). */
const maskPath = (mask: MaskShape, w: number, h: number): { circle?: [number, number, number]; points?: [number, number][] } => {
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) * 0.45;
  if (mask === 'circle') return { circle: [cx, cy, r] };
  if (mask === 'square') {
    const s = r * 0.95;
    return { points: [[cx - s, cy - s], [cx + s, cy - s], [cx + s, cy + s], [cx - s, cy + s]] };
  }
  if (mask === 'diamond') {
    const s = r * 1.1;
    return { points: [[cx, cy - s], [cx + s, cy], [cx, cy + s], [cx - s, cy]] };
  }
  if (mask === 'hexagon') {
    return {
      points: Array.from({ length: 6 }, (_, i) => {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        return [cx + r * 1.05 * Math.cos(a), cy + r * 1.05 * Math.sin(a)] as [number, number];
      }),
    };
  }
  return {};
};

const draw = (canvas: HTMLCanvasElement, o: Options, frame: (typeof FRAMES)[number], scale: number) => {
  const { w, h } = frame;
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = o.bg;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  const m = maskPath(o.mask, w, h);
  if (m.circle || m.points) {
    ctx.beginPath();
    if (m.circle) ctx.arc(m.circle[0], m.circle[1], m.circle[2], 0, Math.PI * 2);
    else m.points!.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.clip();
  }

  ctx.font = fontCss(o);
  ctx.textBaseline = 'middle';
  const items = layout(o, w, h, (t) => ctx.measureText(t).width);
  ctx.translate(w / 2, h / 2);
  ctx.rotate((o.tilt * Math.PI) / 180);
  const text = o.text || 'TEXT';
  for (const it of items) {
    ctx.fillStyle = it.lit ? o.highlight : o.color;
    if (it.turn) {
      ctx.save();
      ctx.translate(it.x, it.y);
      ctx.rotate(it.turn);
      ctx.fillText(text, 0, 0);
      ctx.restore();
    } else ctx.fillText(text, it.x, it.y);
  }
  ctx.restore();
};

const escapeXml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const toSvg = (o: Options, frame: (typeof FRAMES)[number]) => {
  const scale = frame.scale;
  const w = frame.w;
  const h = frame.h;
  const probe = document.createElement('canvas').getContext('2d');
  if (!probe) return '';
  probe.font = fontCss(o);
  const items = layout(o, w, h, (t) => probe.measureText(t).width);
  const text = escapeXml(o.text || 'TEXT');
  const m = maskPath(o.mask, w, h);
  const clip = m.circle
    ? `<clipPath id="shape"><circle cx="${m.circle[0]}" cy="${m.circle[1]}" r="${m.circle[2]}"/></clipPath>`
    : m.points
      ? `<clipPath id="shape"><polygon points="${m.points.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}"/></clipPath>`
      : '';
  const words = items
    .map(
      (it) =>
        `<text x="${it.x.toFixed(1)}" y="${it.y.toFixed(1)}"${it.lit ? ' class="hi"' : ''}${
          it.turn ? ` transform="rotate(${((it.turn * 180) / Math.PI).toFixed(2)} ${it.x.toFixed(1)} ${it.y.toFixed(1)})"` : ''
        }>${text}</text>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}" viewBox="0 0 ${w} ${h}">
<defs>${clip}<style>${fontImport(o.font)}text{font:bold ${o.size}px ${escapeXml(fontStack(o.font))};fill:${o.color};dominant-baseline:middle}.hi{fill:${o.highlight}}</style></defs>
<rect width="${w}" height="${h}" fill="${o.bg}"/>
<g${clip ? ' clip-path="url(#shape)"' : ''}><g transform="translate(${w / 2} ${h / 2}) rotate(${o.tilt})">${words}</g></g>
</svg>`;
};

const download = (href: string, name: string) => {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
};

/* ---------- page ---------- */

export default function TextBackground() {
  const [o, setO] = useState<Options>(DEFAULTS);
  const set = <K extends keyof Options>(key: K, value: Options[K]) => setO((prev) => ({ ...prev, [key]: value }));
  const [frameId, setFrameId] = useState<Frame>('square');
  const frame = FRAMES.find((f) => f.id === frameId) ?? FRAMES[0];
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // web fonts arrive a moment after they are picked: draw again once the font is ready
  const [fontReady, setFontReady] = useState('');
  useEffect(() => {
    let live = true;
    loadFont(o.font).then(() => live && setFontReady(o.font));
    return () => {
      live = false;
    };
  }, [o.font]);

  // redraw the preview (sharp on high-density screens)
  useEffect(() => {
    if (canvasRef.current) draw(canvasRef.current, o, frame, Math.min(window.devicePixelRatio || 1, 2) * 1.5);
  }, [o, frame, fontReady]);

  const preset = PRESETS.find((p) => PRESET_KEYS.every((k) => p.options[k] === o[k]))?.label;
  const name = (o.text || 'text').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'text';
  const outW = Math.round(frame.w * frame.scale);
  const outH = Math.round(frame.h * frame.scale);

  const savePng = () => {
    const c = document.createElement('canvas');
    draw(c, o, frame, frame.scale);
    download(c.toDataURL('image/png'), `${name}-background-${outW}x${outH}.png`);
  };
  const saveSvg = () => {
    const url = URL.createObjectURL(new Blob([toSvg(o, frame)], { type: 'image/svg+xml' }));
    download(url, `${name}-background.svg`);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const shuffle = () => set('seed', Math.floor(Math.random() * 1e9));
  const usesRandom = o.wobble || o.highlightMode === 'random';

  /* ---------- panels ---------- */

  const textPanel = (
    <>
      <PanelSection title="Your text" hint="It repeats across the whole picture.">
        <input
          type="text"
          value={o.text}
          maxLength={20}
          onChange={(e) => set('text', e.target.value)}
          aria-label="Your text"
          placeholder="Type a word"
          className={cn(fieldClass, 'h-14 text-xl font-semibold tracking-[-0.02em]')}
        />
      </PanelSection>
      <PanelSection title="Font" hint={`${FONT_LIBRARY.length} fonts. Each one is shown in its own style.`}>
        <FontPicker value={o.font} onChange={(f) => set('font', f)} />
      </PanelSection>
      <div className="[&>div]:border-b [&>div]:border-gray-100 dark:[&>div]:border-white/10">
        <SliderRow id="tb-size" title="Text size" value={o.size} display={`${o.size} px`} min={10} max={80} onChange={(v) => set('size', v)} />
      </div>
      <SliderRow
        id="tb-spacing"
        title="Spacing"
        value={Math.round(o.spacing * 10)}
        display={`${o.spacing.toFixed(1)}×`}
        min={6}
        max={25}
        onChange={(v) => set('spacing', v / 10)}
        minLabel="Tight"
        maxLabel="Loose"
      />
    </>
  );

  const stylesPanel = (
    <PanelSection hint="Pick one to start. You can change everything after.">
      <div className="grid grid-cols-2 gap-3">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => setO((prev) => ({ ...prev, ...p.options }))}
            aria-pressed={preset === p.label}
            className={cn(
              'rounded-xl overflow-hidden border-[1.5px] text-left transition-colors',
              preset === p.label ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
            )}
          >
            <span className="h-20 flex items-center justify-center overflow-hidden text-base font-bold" style={{ background: p.options.bg, color: p.options.highlight }}>
              <span className="truncate px-1" style={{ fontFamily: fontStack(p.options.font ?? 'Inter'), transform: `rotate(${(p.options.tilt ?? 0) * 0.4}deg)` }}>
                {p.options.text}
              </span>
            </span>
            <span className={cn('block px-3 py-2 text-sm font-medium', preset === p.label ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-700 dark:text-gray-300')}>
              {p.label}
            </span>
          </button>
        ))}
      </div>
    </PanelSection>
  );

  const coloursPanel = (
    <>
      <PanelSection title="Colours">
        <div className="grid gap-3">
          <ColourField id="tb-color" label="Text" value={o.color} onChange={(v) => set('color', v)} />
          <ColourField id="tb-highlight" label="Highlight" value={o.highlight} onChange={(v) => set('highlight', v)} />
          <ColourField id="tb-bg" label="Background" value={o.bg} onChange={(v) => set('bg', v)} />
        </div>
      </PanelSection>
      <PanelSection title="Highlight" hint="Which words use the highlight colour">
        <div className="grid grid-cols-2 gap-2">
          {PATTERNS.map((m) => (
            <OptionButton key={m.id} selected={o.highlightMode === m.id} onClick={() => set('highlightMode', m.id)}>
              {m.label}
            </OptionButton>
          ))}
        </div>
      </PanelSection>
    </>
  );

  const layoutPanel = (
    <>
      <div className="border-b border-gray-100 dark:border-white/10 pb-5 [&>div]:pt-1">
        <SliderRow id="tb-tilt" title="Tilt" value={o.tilt} display={`${o.tilt}°`} min={-90} max={90} onChange={(v) => set('tilt', v)} />
        <div className="-mt-1 grid grid-cols-5 gap-1.5">
          {[0, -15, -30, -45, 45].map((t) => (
            <OptionButton key={t} selected={o.tilt === t} onClick={() => set('tilt', t)} className="px-0 text-sm tabular-nums">
              {t}°
            </OptionButton>
          ))}
        </div>
      </div>
      <PanelSection>
        <div className="flex items-center justify-between gap-4">
          <span>
            <span className={cn(rowTitle, 'block')}>Wobble</span>
            <span className="block mt-0.5 text-sm text-gray-500 dark:text-gray-400">Turn each word a tiny bit, like it was stamped</span>
          </span>
          <Switch checked={o.wobble} onChange={() => set('wobble', !o.wobble)} label="Wobble" />
        </div>
      </PanelSection>
      <PanelSection title="Shape" hint="Cut the pattern into a shape">
        <div className="grid grid-cols-3 gap-2">
          {MASKS.map((m) => (
            <OptionButton key={m.id} selected={o.mask === m.id} onClick={() => set('mask', m.id)} className="h-auto py-3 flex-col gap-1.5 px-1 text-sm">
              {m.icon}
              {m.label}
            </OptionButton>
          ))}
        </div>
      </PanelSection>
    </>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Text Background Generator — Premium Repeating Text Patterns"
        description="Create tilted repeating text backgrounds. Pick a style, font, tilt, colours, highlight pattern and shape, then download a large PNG or an SVG."
      />
      <Editor
        tabs={[
          { id: 'text', label: 'Text', icon: Type, content: textPanel },
          { id: 'styles', label: 'Styles', icon: LayoutTemplate, content: stylesPanel },
          { id: 'colours', label: 'Colours', icon: Palette, content: coloursPanel },
          { id: 'layout', label: 'Layout', icon: Shapes, content: layoutPanel },
        ]}
        aspect={frame.w / frame.h}
        toolbar={
          <>
            <ToolbarSegment
              label="Picture shape"
              value={frameId}
              onChange={setFrameId}
              options={FRAMES.map((f) => ({ value: f.id, label: f.label, title: `${Math.round(f.w * f.scale)}×${Math.round(f.h * f.scale)} px` }))}
            />
            {usesRandom && (
              <button type="button" onClick={shuffle} className={toolbarSecondary} title="Shuffle the random parts">
                <Shuffle className="w-4 h-4" />
                <span className="hidden sm:inline">Shuffle</span>
              </button>
            )}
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
        canvas={
          <canvas ref={canvasRef} role="img" aria-label={`Repeating "${o.text}" pattern`} className="absolute inset-0 w-full h-full" />
        }
        footer={`PNG ${outW}×${outH} px · SVG stays sharp at any size · Made in your browser, nothing is uploaded`}
      />
    </div>
  );
}
