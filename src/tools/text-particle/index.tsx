'use client';

import { useState, useRef, useEffect } from 'react';
import { Check, CircleDot, Code2, Copy, Download, LayoutTemplate, Palette, RotateCcw, Sparkles, Type, Video } from 'lucide-react';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, PanelSection, ToolbarSegment, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Switch, SliderRow, OptionButton, ColourField, fieldClass, rowTitle } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { FONT_LIBRARY, FontPicker, googleFontsHref } from '@/components/tools/fonts';
import {
  createParticleText,
  type ParticleEngine,
  type ParticleSettings,
  type Intro,
  type Shape,
  type Background,
  type MouseMode,
  type ColorMode,
} from './engine';

/*
 * Text made of particles, in the Canva-style editor:
 *   panels Text / Styles / Motion / Colours / Dots / Share on the left, the live canvas in the middle,
 *   picture size, Replay, Video and Download (PNG) in the top bar.
 * The animation itself lives in ./engine.ts, which is also what the embed code ships.
 */

type Frame = 'wide' | 'square' | 'story' | 'banner';
type Settings = ParticleSettings & { frame: Frame };

// every style sets the full look, dot size and spacing included
const STYLES: { label: string; settings: Partial<Settings> }[] = [
  { label: 'Neon', settings: { intro: 'gather', colorMode: 'two', color: '#c8b6f9', accent: '#d4fbb6', highlight: 'motion', shape: 'dot', size: 2, gap: 4, glow: true, background: 'dark' } },
  { label: 'Ember', settings: { intro: 'rain', colorMode: 'two', color: '#ffd9b8', accent: '#ff5a36', highlight: 'motion', shape: 'dot', size: 2, gap: 4, glow: true, background: 'dark' } },
  { label: 'Ink', settings: { intro: 'swirl', colorMode: 'two', color: '#141414', accent: '#5b2be0', highlight: 'motion', shape: 'square', size: 2, gap: 4, glow: false, background: 'light' } },
  { label: 'Signal', settings: { intro: 'sweep', colorMode: 'two', color: '#ffffff', accent: '#8b6cf6', highlight: 'sweep', shape: 'dash', size: 2, gap: 4, glow: true, background: 'dark' } },
  { label: 'Prism', settings: { intro: 'gather', colorMode: 'rainbow', shape: 'dot', size: 2, gap: 4, glow: true, background: 'dark' } },
  { label: 'Ocean', settings: { intro: 'wave', colorMode: 'two', color: '#bae6fd', accent: '#2563eb', highlight: 'sweep', shape: 'dot', size: 3, gap: 5, glow: true, background: 'dark' } },
  { label: 'Sunset', settings: { intro: 'rise', colorMode: 'three', color: '#ffd166', accent: '#ef476f', third: '#7b2cbf', shape: 'dot', size: 3, gap: 5, glow: true, background: 'dark' } },
  { label: 'Gold', settings: { intro: 'spread', colorMode: 'two', color: '#fff3c4', accent: '#e0a526', highlight: 'sweep', shape: 'star', size: 6, gap: 8, glow: true, background: 'dark' } },
  { label: 'Candy', settings: { intro: 'bounce', colorMode: 'two', color: '#ff7ac6', accent: '#8b6cf6', highlight: 'sweep', shape: 'heart', size: 6, gap: 8, glow: false, background: 'light' } },
  { label: 'Matrix', settings: { intro: 'rain', colorMode: 'two', color: '#00ff41', accent: '#d4ffd9', highlight: 'motion', shape: 'square', size: 3, gap: 5, glow: true, background: 'dark' } },
  { label: 'Blueprint', settings: { intro: 'scatter', colorMode: 'two', color: '#1e3a8a', accent: '#60a5fa', highlight: 'sweep', shape: 'plus', size: 5, gap: 7, glow: false, background: 'light' } },
  { label: 'Mono', settings: { intro: 'fly', colorMode: 'two', color: '#ffffff', accent: '#9ca3af', highlight: 'motion', shape: 'ring', size: 5, gap: 7, glow: false, background: 'dark' } },
];
const CUSTOM = 'Custom';
const STYLE_KEYS: (keyof Settings)[] = ['intro', 'colorMode', 'color', 'accent', 'highlight', 'shape', 'glow', 'background'];
/** Detailed shapes need bigger dots to read. */
const DETAILED: Shape[] = ['ring', 'plus', 'cross', 'diamond', 'triangle', 'star', 'heart'];
/** Stars and hearts have the most detail, so they start biggest. Never shrinks a size you picked. */
const sizeFor = (shape: Shape, prev: { size: number; gap: number }) => {
  const size = shape === 'star' || shape === 'heart' ? 6 : 5;
  return { size: Math.max(prev.size, size), gap: Math.max(prev.gap, size + 2) };
};

const DEFAULTS: Settings = {
  text: 'FreeTool',
  words: false,
  interval: 3,
  font: 'Inter',
  intro: 'gather',
  colorMode: 'two',
  color: '#c8b6f9',
  accent: '#d4fbb6',
  third: '#ff5a36',
  highlight: 'motion',
  shape: 'dot',
  size: 2,
  gap: 4,
  mouse: 'push',
  burst: true,
  float: true,
  glow: true,
  background: 'dark',
  frame: 'wide',
};
const WORDS_EXAMPLE = 'Hello, Bonjour, Hola, Ciao';

const INTROS: { id: Intro; label: string }[] = [
  { id: 'gather', label: 'Gather' },
  { id: 'spread', label: 'Spread out' },
  { id: 'fly', label: 'Fly in' },
  { id: 'scatter', label: 'Scatter' },
  { id: 'rain', label: 'Rain' },
  { id: 'rise', label: 'Rise' },
  { id: 'bounce', label: 'Bounce' },
  { id: 'wave', label: 'Wave' },
  { id: 'swirl', label: 'Swirl' },
  { id: 'sweep', label: 'Sweep' },
];
const svgIcon = (d: React.ReactNode, fill = false) => (
  <svg viewBox="0 0 20 20" className="w-5 h-5" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={fill ? 0 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const SHAPES: { id: Shape; label: string; icon: React.ReactNode }[] = [
  { id: 'dot', label: 'Dots', icon: svgIcon(<circle cx="10" cy="10" r="4.5" />, true) },
  { id: 'square', label: 'Squares', icon: svgIcon(<rect x="5.5" y="5.5" width="9" height="9" rx="1" />, true) },
  { id: 'dash', label: 'Dashes', icon: svgIcon(<path d="M5 15 15 5" />) },
  { id: 'ring', label: 'Rings', icon: svgIcon(<circle cx="10" cy="10" r="5" />) },
  { id: 'plus', label: 'Plus', icon: svgIcon(<path d="M10 4v12M4 10h12" />) },
  { id: 'cross', label: 'Crosses', icon: svgIcon(<path d="m5.5 5.5 9 9M14.5 5.5l-9 9" />) },
  { id: 'diamond', label: 'Diamonds', icon: svgIcon(<path d="M10 3.5 15 10l-5 6.5L5 10z" />, true) },
  { id: 'triangle', label: 'Triangles', icon: svgIcon(<path d="M10 4 16 15H4z" />, true) },
  { id: 'star', label: 'Stars', icon: svgIcon(<path d="m10 3 2.1 4.6 5 .5-3.7 3.4 1 4.9L10 14l-4.4 2.4 1-4.9L2.9 8.1l5-.5z" />, true) },
  { id: 'heart', label: 'Hearts', icon: svgIcon(<path d="M10 16.5S3.5 12.6 3.5 8.2A3.2 3.2 0 0 1 10 6.6a3.2 3.2 0 0 1 6.5 1.6c0 4.4-6.5 8.3-6.5 8.3z" />, true) },
];
const COLOR_MODES: { id: ColorMode; label: string; short: string }[] = [
  { id: 'two', label: 'Two colours', short: 'Two' },
  { id: 'three', label: 'Three colours', short: 'Three' },
  { id: 'rainbow', label: 'Rainbow', short: 'Rainbow' },
];
const MOUSE: { id: MouseMode; label: string }[] = [
  { id: 'push', label: 'Push away' },
  { id: 'pull', label: 'Pull in' },
  { id: 'off', label: 'Off' },
];
const BACKGROUNDS: { id: Background; label: string }[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'none', label: 'Clear' },
];
const FRAMES: { id: Frame; label: string; w: number; h: number }[] = [
  { id: 'wide', label: 'Wide', w: 1920, h: 1080 },
  { id: 'square', label: 'Square', w: 1080, h: 1080 },
  { id: 'story', label: 'Story', w: 1080, h: 1920 },
  { id: 'banner', label: 'Banner', w: 1500, h: 500 },
];

const slug = (t: string) =>
  t.split(',')[0].trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'text';

const download = (href: string, name: string) => {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
};

/* ---------- page ---------- */

export default function TextParticle() {
  const [s, setS] = useState<Settings>(DEFAULTS);
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setS((prev) => ({ ...prev, [key]: value }));
  const [recording, setRecording] = useState(0); // seconds left, 0 = not recording
  const [copied, setCopied] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<ParticleEngine | null>(null);
  const settingsRef = useRef(s);

  useEffect(() => {
    settingsRef.current = s;
  }, [s]);

  useEffect(() => {
    if (!canvasRef.current) return;
    const engine = createParticleText(canvasRef.current, () => settingsRef.current);
    engineRef.current = engine;
    return () => engine.destroy();
  }, []);

  const replaySoon = () => requestAnimationFrame(() => engineRef.current?.replay());

  const style = STYLES.find((p) => STYLE_KEYS.every((k) => !(k in p.settings) || p.settings[k] === s[k]))?.label ?? CUSTOM;
  const pickStyle = (label: string) => {
    const p = STYLES.find((x) => x.label === label);
    if (!p) return;
    setS((prev) => ({ ...prev, ...p.settings }));
    replaySoon();
  };

  const frame = FRAMES.find((f) => f.id === s.frame) ?? FRAMES[0];

  // stars, hearts and the like need bigger, wider-spaced dots to be seen
  const pickShape = (shape: Shape) =>
    setS((prev) => ({
      ...prev,
      shape,
      ...(DETAILED.includes(shape) ? sizeFor(shape, prev) : {}),
    }));

  const savePng = () => {
    const out = engineRef.current?.renderAt(frame.w, frame.h);
    if (out) download(out.toDataURL('image/png'), `${slug(s.text)}-particles-${frame.w}x${frame.h}.png`);
  };

  const saveVideo = () => {
    const canvas = canvasRef.current;
    if (!canvas || recording || typeof MediaRecorder === 'undefined') return;
    const type = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) return;
    const words = s.words ? s.text.split(',').filter((w) => w.trim()).length : 1;
    const seconds = Math.min(16, Math.ceil(words > 1 ? 1.6 + words * (s.interval + 1.1) : 4));
    const stream = canvas.captureStream(60);
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const url = URL.createObjectURL(new Blob(chunks, { type }));
      download(url, `${slug(s.text)}-particles.${type.includes('mp4') ? 'mp4' : 'webm'}`);
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setRecording(0);
    };
    engineRef.current?.replay();
    rec.start();
    setRecording(seconds);
    let left = seconds;
    const tick = setInterval(() => {
      left -= 1;
      setRecording(Math.max(left, 0));
      if (left <= 0) {
        clearInterval(tick);
        rec.stop();
      }
    }, 1000);
  };

  // the embed snippet: the same engine, with these settings baked in
  const embedCode = () => {
    const { frame: _frame, ...settings } = s;
    void _frame;
    const ratio = `${frame.w} / ${frame.h}`;
    const fontHref = googleFontsHref([s.font]);
    return [
      ...(fontHref ? [`<link rel="stylesheet" href="${fontHref}">`] : []),
      `<div style="position:relative;width:100%;aspect-ratio:${ratio}">`,
      `  <canvas aria-label="${s.text.replace(/"/g, '&quot;')}" style="position:absolute;inset:0;width:100%;height:100%;touch-action:pan-y"></canvas>`,
      `</div>`,
      `<script>`,
      `(${createParticleText.toString()})(document.currentScript.previousElementSibling.querySelector('canvas'), ${JSON.stringify(settings)});`,
      `</script>`,
    ].join('\n');
  };
  const copyEmbed = async () => {
    try {
      await navigator.clipboard.writeText(embedCode());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked */
    }
  };

  const hint = [
    s.mouse === 'push' && 'Point at the text to push the dots away',
    s.mouse === 'pull' && 'Point at the text to pull the dots in',
    s.burst && 'click or tap to make them burst',
  ]
    .filter(Boolean)
    .join(', ');

  /* ---------- panels ---------- */

  const textPanel = (
    <>
      <PanelSection
        title="Your text"
        hint={s.words ? 'Separate words with commas. The dots flow from one to the next.' : 'A short word or name works best.'}
      >
        <input
          type="text"
          value={s.text}
          maxLength={s.words ? 120 : 24}
          onChange={(e) => set('text', e.target.value)}
          aria-label="Your text"
          placeholder={s.words ? WORDS_EXAMPLE : 'Type something'}
          className={cn(fieldClass, 'h-14 text-xl font-semibold tracking-[-0.02em]')}
        />
      </PanelSection>
      <PanelSection>
        <div className="flex items-center justify-between gap-4">
          <span>
            <span className={cn(rowTitle, 'block')}>Change between words</span>
            <span className="block mt-0.5 text-sm text-gray-500 dark:text-gray-400">Like {WORDS_EXAMPLE}</span>
          </span>
          <Switch
            checked={s.words}
            label="Change between words"
            onChange={() => {
              const on = !s.words;
              setS((prev) => ({
                ...prev,
                words: on,
                text:
                  on && !prev.text.includes(',')
                    ? `${prev.text.trim() || 'Hello'}, ${WORDS_EXAMPLE.split(', ').slice(1).join(', ')}`
                    : on
                      ? prev.text
                      : prev.text.split(',')[0].trim(),
              }));
            }}
          />
        </div>
        {s.words && (
          <div className="mt-2 -mb-5">
            <SliderRow id="tp-interval" title="Each word stays" value={s.interval} display={`${s.interval} s`} min={1} max={8} onChange={(v) => set('interval', v)} />
          </div>
        )}
      </PanelSection>
      <PanelSection title="Font" hint={`${FONT_LIBRARY.length} fonts. Each one is shown in its own style.`}>
        <FontPicker value={s.font} onChange={(f) => set('font', f)} />
      </PanelSection>
    </>
  );

  const stylesPanel = (
    <PanelSection hint="Pick one to start. You can change everything after.">
      <div className="grid grid-cols-2 gap-3">
        {STYLES.map((p) => {
          const st = { ...DEFAULTS, ...p.settings };
          const ink =
            st.colorMode === 'rainbow'
              ? 'linear-gradient(90deg,#ff6b6b,#ffd93d,#6bff95,#4dd8ff,#8b6cf6)'
              : `linear-gradient(90deg,${st.color},${st.accent})`;
          return (
            <button
              key={p.label}
              type="button"
              onClick={() => pickStyle(p.label)}
              aria-pressed={style === p.label}
              className={cn(
                'rounded-xl overflow-hidden border-[1.5px] text-left transition-colors',
                style === p.label ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
              )}
            >
              <span className="h-20 grid place-items-center" style={{ background: st.background === 'light' ? '#faf9ff' : '#17161c' }}>
                <span className="text-3xl font-extrabold tracking-[-0.04em] bg-clip-text text-transparent" style={{ backgroundImage: ink }}>
                  Aa
                </span>
              </span>
              <span className={cn('flex items-center justify-between gap-2 px-3 py-2 text-sm font-medium', style === p.label ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-700 dark:text-gray-300')}>
                {p.label}
                <span className="opacity-60 [&>svg]:w-4 [&>svg]:h-4" title={SHAPES.find((x) => x.id === st.shape)?.label}>
                  {SHAPES.find((x) => x.id === st.shape)?.icon}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </PanelSection>
  );

  const motionPanel = (
    <>
      <PanelSection title="How it appears" hint="Pick one to watch it play.">
        <div className="grid grid-cols-2 gap-2">
          {INTROS.map((i) => (
            <OptionButton
              key={i.id}
              selected={s.intro === i.id}
              onClick={() => {
                set('intro', i.id);
                replaySoon();
              }}
            >
              {i.label}
            </OptionButton>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Mouse" hint="What the dots do when you point at them">
        <div className="grid grid-cols-3 gap-2">
          {MOUSE.map((m) => (
            <OptionButton key={m.id} selected={s.mouse === m.id} onClick={() => set('mouse', m.id)} className="px-1 text-sm">
              {m.label}
            </OptionButton>
          ))}
        </div>
      </PanelSection>
      <PanelSection>
        <ul className="divide-y divide-gray-100 dark:divide-white/10 -my-3">
          {(
            [
              ['burst', 'Burst when clicked'],
              ['float', 'Float gently'],
            ] as const
          ).map(([key, label]) => (
            <li key={key} className="flex items-center justify-between gap-4 py-3">
              <span className="text-[15px] text-gray-800 dark:text-gray-200">{label}</span>
              <Switch checked={s[key]} onChange={() => set(key, !s[key])} label={label} />
            </li>
          ))}
        </ul>
      </PanelSection>
    </>
  );

  const coloursPanel = (
    <>
      <PanelSection title="Colours">
        <div className="grid grid-cols-3 gap-2">
          {COLOR_MODES.map((m) => (
            <OptionButton key={m.id} selected={s.colorMode === m.id} onClick={() => set('colorMode', m.id)} label={m.label} className="px-1 text-sm">
              {m.short}
            </OptionButton>
          ))}
        </div>
        {s.colorMode === 'rainbow' ? (
          <div className="mt-4 h-12 rounded-xl" style={{ background: 'linear-gradient(90deg,#ff6b6b,#ffd93d,#6bff95,#4dd8ff,#8b6cf6,#ff6bd6)' }} aria-hidden="true" />
        ) : (
          <div className="mt-4 grid gap-3">
            <ColourField id="tp-color" label={s.colorMode === 'three' ? 'Left' : 'Main'} value={s.color} onChange={(v) => set('color', v)} />
            <ColourField id="tp-accent" label={s.colorMode === 'three' ? 'Middle' : 'Highlight'} value={s.accent} onChange={(v) => set('accent', v)} />
            {s.colorMode === 'three' && <ColourField id="tp-third" label="Right" value={s.third} onChange={(v) => set('third', v)} />}
          </div>
        )}
      </PanelSection>
      {s.colorMode === 'two' && (
        <PanelSection title="Highlight" hint="Where the highlight colour shows">
          <div className="grid grid-cols-2 gap-2">
            <OptionButton selected={s.highlight === 'motion'} onClick={() => set('highlight', 'motion')}>
              Moving dots
            </OptionButton>
            <OptionButton selected={s.highlight === 'sweep'} onClick={() => set('highlight', 'sweep')}>
              Left to right
            </OptionButton>
          </div>
        </PanelSection>
      )}
      <PanelSection>
        <div className="flex items-center justify-between gap-4">
          <span className={rowTitle}>Glow</span>
          <Switch checked={s.glow} onChange={() => set('glow', !s.glow)} label="Glow" />
        </div>
      </PanelSection>
      <PanelSection title="Background">
        <div className="grid grid-cols-3 gap-2">
          {BACKGROUNDS.map((b) => (
            <OptionButton key={b.id} selected={s.background === b.id} onClick={() => set('background', b.id)}>
              {b.label}
            </OptionButton>
          ))}
        </div>
      </PanelSection>
    </>
  );

  const dotsPanel = (
    <>
      <PanelSection title="Shape">
        <div className="grid grid-cols-3 gap-2">
          {SHAPES.map((sh) => (
            <OptionButton key={sh.id} selected={s.shape === sh.id} onClick={() => pickShape(sh.id)} className="h-auto py-3 flex-col gap-1.5 px-1 text-sm">
              {sh.icon}
              {sh.label}
            </OptionButton>
          ))}
        </div>
      </PanelSection>
      <div className="divide-y divide-gray-100 dark:divide-white/10">
        <SliderRow id="tp-size" title="Dot size" value={s.size} display={`${s.size} px`} min={1} max={10} onChange={(v) => set('size', v)} />
        <SliderRow
          id="tp-gap"
          title="Spacing"
          value={s.gap}
          display={`${s.gap} px`}
          min={2}
          max={16}
          onChange={(v) => set('gap', v)}
          minLabel="More dots"
          maxLabel="Fewer dots"
        />
      </div>
    </>
  );

  const embedPanel = (
    <>
      <PanelSection title="Put it on your website" hint="Copy this code and paste it into any HTML page. It keeps your text, colours and settings.">
        <button type="button" onClick={copyEmbed} className={cn(toolbarPrimary, 'w-full h-12')}>
          {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          {copied ? 'Copied' : 'Copy embed code'}
        </button>
      </PanelSection>
      <PanelSection title="Save as video" hint="Records the intro (and every word, if they change) as a short clip. WebM, or MP4 in Safari.">
        <button type="button" onClick={saveVideo} disabled={recording > 0} className={cn(toolbarSecondary, 'w-full h-12')}>
          <Video className="w-4 h-4" />
          {recording > 0 ? `Recording… ${recording}s` : 'Record video'}
        </button>
      </PanelSection>
    </>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Text Particle Effect — Animated Particle Text Generator"
        description="Turn any word into animated particles. Morph between words, push or pull the dots with your mouse, burst them, pick colours and shapes, then save a PNG or video or copy the embed code."
      />
      <Editor
        tabs={[
          { id: 'text', label: 'Text', icon: Type, content: textPanel },
          { id: 'styles', label: 'Styles', icon: LayoutTemplate, content: stylesPanel },
          { id: 'motion', label: 'Motion', icon: Sparkles, content: motionPanel },
          { id: 'colours', label: 'Colours', icon: Palette, content: coloursPanel },
          { id: 'dots', label: 'Dots', icon: CircleDot, content: dotsPanel },
          { id: 'share', label: 'Share', icon: Code2, content: embedPanel },
        ]}
        aspect={frame.w / frame.h}
        canvasClassName={cn(s.background === 'none' && 'bg-[conic-gradient(#e5e7eb_25%,#ffffff_0_50%,#e5e7eb_0_75%,#ffffff_0)] bg-[length:18px_18px]')}
        toolbar={
          <>
            <ToolbarSegment
              label="Picture size"
              value={s.frame}
              onChange={(v) => set('frame', v)}
              options={FRAMES.map((f) => ({ value: f.id, label: f.label, title: `${f.w}×${f.h} px` }))}
            />
            <button type="button" onClick={() => engineRef.current?.replay()} className={toolbarSecondary} title="Play the intro again">
              <RotateCcw className="w-4 h-4" />
              <span className="hidden sm:inline">Replay</span>
            </button>
          </>
        }
        actions={
          <>
            <button type="button" onClick={saveVideo} disabled={recording > 0} className={toolbarSecondary} title="Record a short video">
              <Video className="w-4 h-4" />
              {recording > 0 ? `${recording}s` : <span className="hidden sm:inline">Video</span>}
            </button>
            <button type="button" onClick={savePng} className={toolbarPrimary}>
              <Download className="w-4 h-4" />
              Download
            </button>
          </>
        }
        canvas={
          <>
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={`"${s.text}" drawn with particles`}
              className="absolute inset-0 w-full h-full touch-pan-y cursor-crosshair"
            />
            {recording > 0 && (
              <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white">
                <span className="w-2 h-2 rounded-full bg-ft-orange animate-pulse" />
                Recording {recording}s
              </span>
            )}
          </>
        }
        footer={hint ? `${hint.charAt(0).toUpperCase() + hint.slice(1)}. PNG ${frame.w}×${frame.h} px.` : `PNG ${frame.w}×${frame.h} px.`}
      />
    </div>
  );
}
