'use client';

import { useState, useRef, useEffect } from 'react';
import chroma from 'chroma-js';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Code2, Download, ImageIcon, Layout, Lightbulb, Lock, LockOpen, Monitor, Palette, Settings, Shuffle, Trash2 } from 'lucide-react';
import { useFilePaste } from '../../hooks/useFilePaste';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, PanelSection, ToolbarSegment, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { ColourField, OptionButton, fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';

/*
 * Colour palettes for real screens, in the Canva-style editor:
 *   panels Colours / Ideas / From image / Export on the left, a live website, dashboard or app in the middle,
 *   preview type and Shuffle in the top bar, Copy CSS and Download (PNG swatch card) on the right.
 */

type PaletteRole = 'primary' | 'secondary' | 'accent' | 'surface' | 'background';
type Preview = 'website' | 'dashboard' | 'mobile';
type Harmony = 'analogous' | 'complementary' | 'triad' | 'mono';

interface ColorInfo {
  role: PaletteRole;
  hex: string;
}

const MOODS: { label: string; colors: string[] }[] = [
  { label: 'Studio', colors: ['#5b2be0', '#8b6cf6', '#d4fbb6', '#f3f1f8', '#ffffff'] },
  { label: 'Modern startup', colors: ['#2563eb', '#7c3aed', '#f59e0b', '#f8fafc', '#0f172a'] },
  { label: 'Nature', colors: ['#166534', '#15803d', '#84cc16', '#f0fdf4', '#064e3b'] },
  { label: 'Cyberpunk', colors: ['#f0abfc', '#818cf8', '#22d3ee', '#1e1b4b', '#09090b'] },
  { label: 'Minimalist', colors: ['#18181b', '#27272a', '#71717a', '#f4f4f5', '#ffffff'] },
  { label: 'Deep ocean', colors: ['#0c4a6e', '#0369a1', '#0ea5e9', '#f0f9ff', '#082f49'] },
  { label: 'Sunset', colors: ['#9d174d', '#be123c', '#fb923c', '#fff7ed', '#4c0519'] },
  { label: 'Lavender', colors: ['#7c3aed', '#a78bfa', '#ddd6fe', '#f5f3ff', '#1e1b4b'] },
  { label: 'Forest', colors: ['#064e3b', '#065f46', '#10b981', '#f0fdfa', '#022c22'] },
  { label: 'Candy', colors: ['#db2777', '#f472b6', '#facc15', '#fff1f7', '#ffffff'] },
];

const ROLES: PaletteRole[] = ['primary', 'secondary', 'accent', 'surface', 'background'];
const ROLE_LABELS: Record<PaletteRole, { name: string; use: string }> = {
  primary: { name: 'Primary', use: 'Brand and main buttons' },
  secondary: { name: 'Secondary', use: 'Second actions' },
  accent: { name: 'Accent', use: 'Small details' },
  surface: { name: 'Surface', use: 'Cards and panels' },
  background: { name: 'Background', use: 'The page' },
};

const HARMONIES: { id: Harmony; label: string }[] = [
  { id: 'analogous', label: 'Neighbours' },
  { id: 'complementary', label: 'Opposites' },
  { id: 'triad', label: 'Triad' },
  { id: 'mono', label: 'One hue' },
];

/** Five role colours from one seed. */
const fromSeed = (seed: chroma.Color, h: Harmony): string[] => {
  const hue = (d: number) => seed.set('hsl.h', `+${d}`);
  if (h === 'mono') return [seed.hex(), seed.brighten(1).hex(), seed.darken(1.2).hex(), seed.brighten(3).desaturate(1).hex(), seed.darken(3.2).hex()];
  if (h === 'triad') return [seed.hex(), hue(120).hex(), hue(240).hex(), seed.brighten(2.8).desaturate(1.5).hex(), seed.darken(3).hex()];
  if (h === 'complementary') return [seed.hex(), seed.brighten(0.8).hex(), hue(180).hex(), seed.brighten(2.6).desaturate(1.5).hex(), seed.darken(3).hex()];
  return [seed.hex(), hue(30).hex(), hue(-35 + 360).hex(), seed.brighten(2.5).hex(), seed.darken(3).hex()];
};

const contrastScore = (color: string, bg: string) => {
  const c = chroma.contrast(color, bg);
  if (c >= 7) return { label: 'AAA', pass: true, c };
  if (c >= 4.5) return { label: 'AA', pass: true, c };
  if (c >= 3) return { label: 'Large text', pass: true, c };
  return { label: 'Low', pass: false, c };
};

export default function ColorPalette() {
  const [colors, setColors] = useState<ColorInfo[]>(ROLES.map((role, i) => ({ role, hex: MOODS[0].colors[i] })));
  const [locked, setLocked] = useState<PaletteRole[]>([]);
  const [keyword, setKeyword] = useState('');
  const [harmony, setHarmony] = useState<Harmony>('analogous');
  const [preview, setPreview] = useState<Preview>('website');
  const [copied, setCopied] = useState<string | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [imageIndex, setImageIndex] = useState(0);
  const [picked, setPicked] = useState('#5b2be0');
  const [hover, setHover] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const pickRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const hexOf = (r: PaletteRole) => colors.find((c) => c.role === r)?.hex ?? '#000000';

  // locked colours stay when a new palette arrives
  const apply = (list: string[]) => setColors((prev) => ROLES.map((role, i) => (locked.includes(role) ? prev[i] : { role, hex: list[i] ?? prev[i].hex })));
  const setColor = (role: PaletteRole, hex: string) => {
    if (!chroma.valid(hex)) return;
    setColors((prev) => prev.map((c) => (c.role === role ? { ...c, hex: chroma(hex).hex() } : c)));
  };
  const toggleLock = (role: PaletteRole) => setLocked((l) => (l.includes(role) ? l.filter((r) => r !== role) : [...l, role]));

  const shuffle = () => apply(fromSeed(chroma.hsl(Math.random() * 360, 0.55 + Math.random() * 0.3, 0.45 + Math.random() * 0.1), harmony));

  const generate = () => {
    const q = keyword.toLowerCase().trim();
    if (!q) return;
    const mood = MOODS.find((m) => m.label.toLowerCase() === q) ?? MOODS.find((m) => q.includes(m.label.toLowerCase()) || m.label.toLowerCase().includes(q));
    if (mood) {
      setNotFound(false);
      return apply(mood.colors);
    }
    if (chroma.valid(q)) {
      setNotFound(false);
      return apply(fromSeed(chroma(q), harmony));
    }
    setNotFound(true);
  };

  /* from image */
  const extract = (src: string) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = 100;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, 100, 100);
      const d = ctx.getImageData(0, 0, 100, 100).data;
      const counts: Record<string, number> = {};
      for (let i = 0; i < d.length; i += 4) {
        const hex = chroma(d[i] & 0xf8, d[i + 1] & 0xf8, d[i + 2] & 0xf8).hex();
        counts[hex] = (counts[hex] || 0) + 1;
      }
      const distinct: string[] = [];
      for (const [hex] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
        if (distinct.length >= 5) break;
        if (distinct.every((x) => chroma.deltaE(x, hex) > 20)) distinct.push(hex);
      }
      if (!distinct.length) return;
      // strongest colours become primary/secondary/accent, the lightest the surface, the darkest the background
      const byL = [...distinct].sort((a, b) => chroma(b).luminance() - chroma(a).luminance());
      const vivid = [...distinct].sort((a, b) => chroma(b).get('hsl.s') - chroma(a).get('hsl.s'));
      apply([vivid[0], vivid[1] ?? vivid[0], vivid[2] ?? vivid[0], byL[0], byL[byL.length - 1]]);
      setPicked(vivid[0]);
    };
    img.src = src;
  };
  const addImage = (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const src = e.target?.result as string;
      setImages((prev) => {
        setImageIndex(prev.length);
        return [...prev, src];
      });
      extract(src);
    };
    reader.readAsDataURL(file);
  };
  useFilePaste((files) => files[0] && addImage(files[0]));

  const image = images[imageIndex];
  useEffect(() => {
    const canvas = pickRef.current;
    if (!image || !canvas) return;
    const img = new Image();
    img.onload = () => {
      const w = 600;
      canvas.width = w;
      canvas.height = Math.round((img.height / img.width) * w);
      canvas.getContext('2d', { willReadFrequently: true })?.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = image;
  }, [image]);
  const colourAt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget;
    const r = c.getBoundingClientRect();
    const px = c.getContext('2d', { willReadFrequently: true })?.getImageData(((e.clientX - r.left) * c.width) / r.width, ((e.clientY - r.top) * c.height) / r.height, 1, 1).data;
    return px ? chroma(px[0], px[1], px[2]).hex() : null;
  };

  /* export */
  const formats = {
    hex: () => colors.map((c) => c.hex).join(', '),
    rgb: () => colors.map((c) => `rgb(${chroma(c.hex).rgb().join(', ')})`).join('\n'),
    css: () => ':root {\n' + colors.map((c) => `  --color-${c.role}: ${c.hex};`).join('\n') + '\n}',
    tailwind: () => 'colors: {\n' + colors.map((c) => `  ${c.role}: '${c.hex}',`).join('\n') + '\n}',
  };
  const copy = async (f: keyof typeof formats) => {
    try {
      await navigator.clipboard.writeText(formats[f]());
      setCopied(f);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      /* clipboard blocked */
    }
  };
  const savePng = () => {
    const W = 1500;
    const H = 700;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    const w = W / colors.length;
    colors.forEach((col, i) => {
      ctx.fillStyle = col.hex;
      ctx.fillRect(i * w, 0, w, 540);
      ctx.fillStyle = '#17161c';
      ctx.font = '600 34px system-ui, sans-serif';
      ctx.fillText(col.hex.toUpperCase(), i * w + 32, 610);
      ctx.fillStyle = '#6b7280';
      ctx.font = '400 24px system-ui, sans-serif';
      ctx.fillText(ROLE_LABELS[col.role].name, i * w + 32, 650);
    });
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = 'colour-palette.png';
    a.click();
  };

  const mood = MOODS.find((m) => m.colors.every((x, i) => x === colors[i].hex))?.label;
  const bg = hexOf('background');
  const shades = [...chroma.scale(['white', picked]).colors(6).slice(1, 5), picked, ...chroma.scale([picked, 'black']).colors(6).slice(1, 5)];

  /* ---------- panels ---------- */

  const coloursPanel = (
    <PanelSection hint="Lock a colour to keep it when you shuffle.">
      <div className="grid gap-4">
        {colors.map((c) => {
          const score = c.role === 'background' ? null : contrastScore(c.hex, bg);
          const isLocked = locked.includes(c.role);
          return (
            <div key={c.role}>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-sm">
                  <span className="font-semibold text-ft-ink dark:text-white">{ROLE_LABELS[c.role].name}</span>
                  <span className="text-gray-500 dark:text-gray-400"> · {ROLE_LABELS[c.role].use}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  {score && (
                    <span
                      title={`Contrast on the background: ${score.c.toFixed(1)}:1`}
                      className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', score.pass ? 'bg-ft-lime text-[#2f5d12]' : 'bg-ft-pink text-[#9d174d]')}
                    >
                      {score.label}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => toggleLock(c.role)}
                    aria-pressed={isLocked}
                    aria-label={isLocked ? `Unlock ${ROLE_LABELS[c.role].name}` : `Lock ${ROLE_LABELS[c.role].name}`}
                    className={cn('w-7 h-7 rounded-lg grid place-items-center transition-colors', isLocked ? 'bg-ft-lilac text-ft-purple' : 'text-gray-400 hover:text-ft-ink hover:bg-ft-mist')}
                  >
                    {isLocked ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5" />}
                  </button>
                </span>
              </div>
              <ColourField id={`cp-${c.role}`} label="" value={c.hex} onChange={(v) => setColor(c.role, v)} />
            </div>
          );
        })}
      </div>
    </PanelSection>
  );

  const ideasPanel = (
    <>
      <PanelSection title="Describe it" hint='A mood like "nature", or a colour like #7c3aed'>
        <div className="flex gap-2">
          <input
            type="text"
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              setNotFound(false);
            }}
            onKeyDown={(e) => e.key === 'Enter' && generate()}
            placeholder="Try nature or #7c3aed"
            aria-label="Mood or colour"
            className={cn(fieldClass, 'flex-1 min-w-0')}
          />
          <button type="button" onClick={generate} className={cn(toolbarPrimary, 'h-12')}>
            Go
          </button>
        </div>
        {notFound && <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">No match. Try one of the moods below or a colour code.</p>}
      </PanelSection>
      <PanelSection title="Moods">
        <div className="grid grid-cols-2 gap-2">
          {MOODS.map((m) => {
            const on = mood === m.label;
            return (
              <button
                key={m.label}
                type="button"
                onClick={() => apply(m.colors)}
                aria-pressed={on}
                className={cn(
                  'rounded-xl overflow-hidden border-[1.5px] text-left transition-colors',
                  on ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
                )}
              >
                <span className="flex h-8">
                  {m.colors.map((x, i) => (
                    <span key={i} className="flex-1" style={{ background: x }} />
                  ))}
                </span>
                <span className={cn('block px-3 py-1.5 text-sm font-medium truncate', on ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-700 dark:text-gray-300')}>{m.label}</span>
              </button>
            );
          })}
        </div>
      </PanelSection>
      <PanelSection title="Shuffle style" hint="How Shuffle and colour codes pick the other colours">
        <div className="grid grid-cols-2 gap-2">
          {HARMONIES.map((h) => (
            <OptionButton key={h.id} selected={harmony === h.id} onClick={() => setHarmony(h.id)} className="text-sm">
              {h.label}
            </OptionButton>
          ))}
        </div>
        <button type="button" onClick={() => apply(fromSeed(chroma(hexOf('primary')), harmony))} className={cn(toolbarSecondary, 'mt-3 w-full')}>
          Build around my primary colour
        </button>
      </PanelSection>
    </>
  );

  const imagePanel = (
    <>
      <PanelSection hint="Add a photo to pull its colours. Then click the photo to pick any colour.">
        {image ? (
          <div className="relative">
            <canvas
              ref={pickRef}
              onPointerMove={(e) => setHover(colourAt(e))}
              onPointerLeave={() => setHover(null)}
              onClick={(e) => {
                const hex = colourAt(e as unknown as React.PointerEvent<HTMLCanvasElement>);
                if (hex) setPicked(hex);
              }}
              className="w-full h-auto rounded-xl cursor-crosshair ring-1 ring-black/5"
              aria-label="Click to pick a colour"
            />
            {hover && (
              <span className="absolute top-2 left-2 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2 py-1 text-xs font-mono font-semibold text-ft-ink shadow-sm">
                <span className="w-3.5 h-3.5 rounded-full ring-1 ring-black/10" style={{ background: hover }} />
                {hover}
              </span>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="w-full h-40 rounded-xl border-2 border-dashed border-gray-300 dark:border-white/20 flex flex-col items-center justify-center gap-2 text-sm text-gray-500 hover:border-ft-purple hover:bg-ft-lilac/40 transition-colors"
          >
            <ImageIcon className="w-7 h-7 text-ft-purple" strokeWidth={1.6} />
            Choose or paste a photo
          </button>
        )}
        {images.length > 0 && (
          <div className="mt-3 flex items-center gap-2">
            {images.map((src, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  setImageIndex(i);
                  extract(src);
                }}
                aria-label={`Photo ${i + 1}`}
                className={cn('w-10 h-10 rounded-lg bg-cover bg-center ring-2 transition', i === imageIndex ? 'ring-ft-purple' : 'ring-transparent')}
                style={{ backgroundImage: `url(${src})` }}
              />
            ))}
            <button type="button" onClick={() => fileRef.current?.click()} className={cn(toolbarSecondary, 'h-10 ml-auto')}>
              Add
            </button>
            <button
              type="button"
              onClick={() => {
                setImages([]);
                setImageIndex(0);
              }}
              className={cn(toolbarSecondary, 'h-10')}
              aria-label="Remove photos"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          onChange={(e) => {
            Array.from(e.target.files ?? []).forEach(addImage);
            e.target.value = '';
          }}
        />
      </PanelSection>
      <PanelSection title="Picked colour">
        <div className="flex items-center gap-3">
          <span className="w-12 h-12 rounded-xl ring-1 ring-black/10" style={{ background: picked }} />
          <span className="font-mono text-sm font-semibold text-ft-ink dark:text-white">{picked.toUpperCase()}</span>
        </div>
        <div className="mt-3 grid grid-cols-9 gap-1">
          {shades.map((s, i) => (
            <button key={i} type="button" onClick={() => setPicked(s)} title={s} aria-label={`Shade ${s}`} className="h-8 rounded-md ring-1 ring-black/5" style={{ background: s }} />
          ))}
        </div>
        <p className="mt-4 mb-2 text-sm text-gray-500 dark:text-gray-400">Use it as</p>
        <div className="grid grid-cols-3 gap-2">
          {ROLES.map((r) => (
            <OptionButton key={r} selected={hexOf(r) === picked} onClick={() => setColor(r, picked)} className="px-1 text-[13px]">
              {ROLE_LABELS[r].name}
            </OptionButton>
          ))}
        </div>
      </PanelSection>
    </>
  );

  const primaryScore = contrastScore(hexOf('primary'), bg);
  const exportPanel = (
    <>
      <PanelSection title="Copy as">
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ['hex', 'HEX list'],
              ['rgb', 'RGB'],
              ['css', 'CSS variables'],
              ['tailwind', 'Tailwind'],
            ] as const
          ).map(([f, label]) => (
            <button key={f} type="button" onClick={() => copy(f)} className={toolbarSecondary}>
              {copied === f ? <Check className="w-4 h-4" /> : <Code2 className="w-4 h-4" />}
              {copied === f ? 'Copied' : label}
            </button>
          ))}
        </div>
        <pre className="mt-3 max-h-40 overflow-auto rounded-xl bg-[#23222a] p-4 text-[12px] leading-relaxed text-white/90">{formats.css()}</pre>
      </PanelSection>
      <PanelSection title="Easy to read?" hint="Primary colour on the background">
        <div className="flex items-center gap-4 rounded-xl border border-gray-200 dark:border-white/10 p-4">
          <span className="w-12 h-12 rounded-xl grid place-items-center text-lg font-bold" style={{ background: bg, color: hexOf('primary') }}>
            Aa
          </span>
          <span>
            <span className="block text-2xl font-semibold tracking-[-0.03em] text-ft-ink dark:text-white">{primaryScore.c.toFixed(2)}:1</span>
            <span className={cn('text-sm font-medium', primaryScore.pass ? 'text-[#2f7d12]' : 'text-[#be123c]')}>
              {primaryScore.pass ? `Passes ${primaryScore.label}` : 'Too low for body text'}
            </span>
          </span>
        </div>
      </PanelSection>
    </>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Colour Palette Generator — See It on a Real Website, Dashboard and App"
        description="Make a colour palette from a mood, a colour or a photo, lock the colours you like, check contrast, and see it live on a website, dashboard and app. Copy as CSS or Tailwind."
      />
      <Editor
        tabs={[
          { id: 'colours', label: 'Colours', icon: Palette, content: coloursPanel },
          { id: 'ideas', label: 'Ideas', icon: Lightbulb, content: ideasPanel },
          { id: 'image', label: 'Image', icon: ImageIcon, content: imagePanel },
          { id: 'export', label: 'Export', icon: Code2, content: exportPanel },
        ]}
        aspect={16 / 10}
        toolbar={
          <>
            <ToolbarSegment
              label="Preview"
              value={preview}
              onChange={setPreview}
              options={[
                { value: 'website', label: 'Website' },
                { value: 'dashboard', label: 'Dashboard' },
                { value: 'mobile', label: 'App' },
              ]}
            />
            <button type="button" onClick={shuffle} className={toolbarSecondary} title="New colours (locked ones stay)">
              <Shuffle className="w-4 h-4" />
              <span className="hidden sm:inline">Shuffle</span>
            </button>
          </>
        }
        actions={
          <>
            <button type="button" onClick={() => copy('css')} className={toolbarSecondary}>
              {copied === 'css' ? <Check className="w-4 h-4" /> : <Code2 className="w-4 h-4" />}
              <span className="hidden sm:inline">{copied === 'css' ? 'Copied' : 'Copy CSS'}</span>
            </button>
            <button type="button" onClick={savePng} className={toolbarPrimary}>
              <Download className="w-4 h-4" />
              Download
            </button>
          </>
        }
        canvas={
          <PreviewComponent colors={colors} activePreview={preview} />
        }
        footer={
          <span className="inline-flex flex-wrap items-center justify-center gap-1.5">
            {colors.map((c) => (
              <span key={c.role} title={ROLE_LABELS[c.role].name} className="w-5 h-5 rounded-md ring-1 ring-black/10" style={{ background: c.hex }} />
            ))}
            <span className="ml-1">Lock a colour to keep it when you shuffle</span>
          </span>
        }
      />
    </div>
  );
}

// --- Sub-Components ---
/** Readable text for a fill. */
const ink = (hex: string) => (chroma(hex).luminance() < 0.45 ? '#ffffff' : '#17161c');

const DESIGN_W = 1000;
const DESIGN_H = 625;

/** Draws the preview at a fixed size and scales it to the picture box, so it looks the same on a phone and a desktop. */
const PreviewComponent = ({ colors, activePreview }: { colors: ColorInfo[]; activePreview: Preview }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(Math.min(e.contentRect.width / DESIGN_W, e.contentRect.height / DESIGN_H)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const get = (r: PaletteRole) => colors.find((c) => c.role === r)?.hex ?? '#000000';
  const p = get('primary');
  const s = get('secondary');
  const a = get('accent');
  const surf = get('surface');
  const bg = get('background');
  const text = ink(bg);
  const surfText = ink(surf);
  const line = text === '#ffffff' ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)';
  const surfLine = surfText === '#ffffff' ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)';

  const website = (
    <div className="w-full h-full px-14 py-10 flex flex-col" style={{ backgroundColor: bg, color: text }}>
      <nav className="flex justify-between items-center">
        <div className="font-bold text-xl flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg" style={{ backgroundColor: p }} />
          Brightside
        </div>
        <div className="flex items-center gap-7 text-[15px] font-medium">
          <span className="opacity-70">Features</span>
          <span className="opacity-70">Pricing</span>
          <span className="px-5 py-2.5 rounded-full" style={{ backgroundColor: s, color: ink(s) }}>
            Sign up
          </span>
        </div>
      </nav>
      <div className="mt-16 text-center">
        <h2 className="text-[52px] leading-[1.05] font-semibold tracking-[-0.04em]">
          Level up your <span style={{ color: p }}>workflow</span> today.
        </h2>
        <p className="mt-5 text-lg opacity-75">Everything you need to build, grow and keep going.</p>
        <div className="mt-8 flex justify-center gap-3">
          <span className="px-7 py-3.5 rounded-full font-semibold" style={{ backgroundColor: p, color: ink(p) }}>
            Get started
          </span>
          <span className="px-7 py-3.5 rounded-full font-semibold border" style={{ borderColor: line }}>
            Learn more
          </span>
        </div>
      </div>
      <div className="mt-auto grid grid-cols-3 gap-5">
        {[
          { icon: Monitor, title: 'Works everywhere', body: 'Phone, tablet or laptop.', dot: a },
          { icon: Settings, title: 'Fully managed', body: 'We look after the hard parts.', dot: s },
          { icon: Layout, title: 'Ready layouts', body: 'Start from a page you like.', dot: p },
        ].map(({ icon: Icon, title, body, dot }) => (
          <div key={title} className="p-6 rounded-2xl border" style={{ backgroundColor: surf, color: surfText, borderColor: surfLine }}>
            <div className="w-10 h-10 rounded-full mb-4 grid place-items-center" style={{ backgroundColor: dot, color: ink(dot) }}>
              <Icon className="w-5 h-5" />
            </div>
            <h3 className="font-semibold mb-1">{title}</h3>
            <p className="text-sm opacity-70">{body}</p>
          </div>
        ))}
      </div>
    </div>
  );

  const dashboard = (
    <div className="w-full h-full flex" style={{ backgroundColor: bg, color: text }}>
      <div className="w-56 p-6 flex flex-col gap-2 border-r" style={{ backgroundColor: surf, color: surfText, borderColor: surfLine }}>
        <div className="font-bold text-lg mb-6 flex items-center gap-2">
          <span className="w-6 h-6 rounded-md" style={{ backgroundColor: p }} />
          Admin
        </div>
        {['Overview', 'Analytics', 'Customers', 'Messages', 'Settings'].map((item, i) => (
          <div
            key={item}
            className={cn('flex items-center gap-3 text-sm px-3 py-2.5 rounded-xl', i !== 1 && 'opacity-70')}
            style={i === 1 ? { backgroundColor: p, color: ink(p) } : {}}
          >
            <Layout className="w-4 h-4" />
            {item}
          </div>
        ))}
      </div>
      <div className="flex-1 p-8 flex flex-col gap-6">
        <div className="flex justify-between items-center">
          <h2 className="text-3xl font-semibold tracking-[-0.03em]">Analytics</h2>
          <span className="px-4 py-2 rounded-full text-sm font-semibold" style={{ backgroundColor: s, color: ink(s) }}>
            Export
          </span>
        </div>
        <div className="grid grid-cols-3 gap-5">
          {[
            ['Revenue', '$24,500', 72],
            ['New users', '1,284', 48],
            ['Orders', '312', 60],
          ].map(([label, value, w], i) => (
            <div key={label} className="p-5 rounded-2xl border" style={{ backgroundColor: surf, color: surfText, borderColor: surfLine }}>
              <div className="text-sm opacity-65 mb-1">{label}</div>
              <div className="text-2xl font-semibold">{value}</div>
              <div className="mt-4 h-2 w-full rounded-full overflow-hidden" style={{ backgroundColor: surfLine }}>
                <div className="h-full rounded-full" style={{ backgroundColor: i === 0 ? p : a, width: `${w}%` }} />
              </div>
            </div>
          ))}
        </div>
        <div className="flex-1 rounded-2xl border p-6 flex flex-col" style={{ backgroundColor: surf, color: surfText, borderColor: surfLine }}>
          <div className="font-semibold mb-4">Traffic</div>
          <div className="flex-1 flex items-end gap-3">
            {[40, 70, 45, 90, 65, 80, 50, 85, 60, 95].map((h, i) => (
              <div key={i} className="flex-1 rounded-t-lg" style={{ height: `${h}%`, backgroundColor: i % 3 === 2 ? a : i % 2 === 0 ? p : s }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );

  const mobile = (
    <div className="w-full h-full grid place-items-center" style={{ backgroundColor: surf }}>
      <div className="w-[290px] h-[580px] rounded-[44px] border-[8px] border-[#17161c] relative overflow-hidden flex flex-col" style={{ backgroundColor: bg, color: text }}>
        <div className="absolute top-0 inset-x-0 flex justify-center">
          <div className="w-24 h-6 bg-[#17161c] rounded-b-2xl" />
        </div>
        <div className="mt-14 px-6 flex-1 flex flex-col">
          <div className="w-12 h-12 rounded-2xl mb-5 grid place-items-center" style={{ backgroundColor: p, color: ink(p) }}>
            <Palette className="w-6 h-6" />
          </div>
          <h2 className="text-2xl font-semibold tracking-[-0.03em]">Welcome back!</h2>
          <p className="text-sm opacity-65">Sign in to carry on.</p>
          <div className="mt-7 space-y-3">
            {['Email', 'Password'].map((x) => (
              <div key={x} className="h-12 rounded-xl border px-4 flex items-center text-sm" style={{ backgroundColor: surf, color: surfText, borderColor: surfLine }}>
                <span className="opacity-60">{x}</span>
              </div>
            ))}
          </div>
          <div className="mt-5 h-12 rounded-xl grid place-items-center font-semibold" style={{ backgroundColor: p, color: ink(p) }}>
            Sign in
          </div>
          <div className="mt-4 text-center text-sm" style={{ color: s === bg ? text : s }}>
            Forgot password?
          </div>
          <div className="mt-auto mb-5 p-4 rounded-2xl" style={{ backgroundColor: a, color: ink(a) }}>
            <div className="text-xs font-semibold">New here?</div>
            <div className="text-sm opacity-80">Make an account in a minute.</div>
          </div>
        </div>
        <div className="px-8 py-4 border-t flex justify-between" style={{ borderColor: line }}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="w-6 h-6 rounded-lg" style={{ backgroundColor: i === 0 ? p : text, opacity: i === 0 ? 1 : 0.25 }} />
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <div ref={boxRef} className="absolute inset-0 overflow-hidden">
      <AnimatePresence mode="wait">
        <motion.div
          key={activePreview}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="absolute left-0 top-0 origin-top-left"
          style={{ width: DESIGN_W, height: DESIGN_H, transform: `scale(${scale})` }}
        >
          {activePreview === 'website' ? website : activePreview === 'dashboard' ? dashboard : mobile}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
