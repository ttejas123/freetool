'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { Circle, Download, Palette, Pause, Play, RotateCcw, Video, Wind } from 'lucide-react';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, PanelSection, ToolbarSegment, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { SliderRow, OptionButton, ColourField, fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';

/*
 * Live particle art, in the Canva-style editor:
 *   panels Flow / Colours / Particles on the left, the animation in the middle (point at it to push or pull),
 *   picture size, Play/Pause and Reset in the top bar, Record and Download (PNG) on the right.
 */

// ── Types ──────────────────────────────────────────────────────────────────
type PatternType =
  | 'flower' | 'vortex' | 'lissajous' | 'wave'
  | 'spiral' | 'noise'  | 'starfield'  | 'rain' | 'text';

type ParticleShape = 'circle' | 'dot' | 'square' | 'star' | 'line';
type ColorMode     = 'single' | 'rainbow' | 'neon' | 'fire' | 'ocean' | 'studio' | 'sunset' | 'mono';
type HoverMode     = 'repel'  | 'attract' | 'none';

interface Particle {
  x: number; y: number;
  vx: number; vy: number;
  tx: number; ty: number;   // target (used in text mode)
  size: number;
  hue: number;
  alpha: number;
  phase: number;            // individual phase seed
  speed: number;            // individual speed factor
}

// ── Flow field functions — return angle (radians) given position ──────────
function flowAngle(
  pattern: PatternType,
  x: number, y: number,
  t: number, w: number, h: number,
): number {
  const cx = w / 2, cy = h / 2;
  const dx = x - cx, dy = y - cy;
  switch (pattern) {
    case 'flower': {
      const r = Math.sqrt(dx * dx + dy * dy);
      const a = Math.atan2(dy, dx);
      return a + 1.2 + Math.sin(r * 0.025 - t) * 2.5;
    }
    case 'vortex':
      return Math.atan2(dy, dx) + Math.PI / 2 + Math.sin(t * 0.5) * 0.3;
    case 'lissajous': {
      const nx = dx / (w * 0.4), ny = dy / (h * 0.4);
      return Math.atan2(3 * Math.cos(2 * nx * Math.PI + t) * Math.PI / h,
                        2 * Math.cos(3 * ny * Math.PI) * Math.PI / w) + t * 0.1;
    }
    case 'wave':
      return Math.sin(x * 0.018 + t) * Math.PI * 0.6 + Math.PI;
    case 'spiral': {
      const r2 = Math.sqrt(dx * dx + dy * dy);
      const a2 = Math.atan2(dy, dx);
      return a2 + Math.PI / 2 - r2 * 0.008 + t * 0.3;
    }
    case 'noise': {
      const v1 = Math.sin(x * 0.012 + t * 0.7) * Math.cos(y * 0.009 - t * 0.5);
      const v2 = Math.sin((x + y) * 0.008 + t * 0.3);
      return (v1 + v2) * Math.PI;
    }
    case 'starfield': {
      // radial outward
      return Math.atan2(dy, dx);
    }
    case 'rain':
      // mostly down, with a slow sideways sway
      return Math.PI / 2 + Math.sin(x * 0.006 + t * 0.4) * 0.35;
    default:
      return 0;
  }
}

// ── Get text pixel positions ───────────────────────────────────────────────
function getTextPoints(text: string, w: number, h: number, count: number): [number, number][] {
  const off = document.createElement('canvas');
  off.width = w; off.height = h;
  const ctx = off.getContext('2d')!;
  ctx.font = `900 100px system-ui, Arial, sans-serif`;
  const fSize = Math.min(h * 0.32, (100 * w * 0.86) / Math.max(1, ctx.measureText(text).width));
  ctx.font = `900 ${fSize}px system-ui, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(text, w / 2, h / 2);
  const d = ctx.getImageData(0, 0, w, h).data;
  const pts: [number, number][] = [];
  const step = Math.max(3, Math.round(Math.min(w, h) / 220));
  for (let y = 0; y < h; y += step)
    for (let x = 0; x < w; x += step)
      if (d[(y * w + x) * 4 + 3] > 128) pts.push([x, y]);

  // Shuffle & limit
  for (let i = pts.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pts[i], pts[j]] = [pts[j], pts[i]];
  }
  return pts.slice(0, count);
}

// ── Particle color getter ─────────────────────────────────────────────────

/**
 * The stage context. Half-float pixels where the browser has them, so long trails fade all the way
 * to the background instead of leaving faint marks (8-bit pixels round the last steps of a fade away).
 * Browsers without it ignore the option.
 */
const stageContext = (canvas: HTMLCanvasElement) =>
  canvas.getContext('2d', { colorType: 'float16' } as CanvasRenderingContext2DSettings) as CanvasRenderingContext2D;

const STUDIO = ['#c8b6f9', '#d4fbb6', '#ffc8e8', '#bfe3ff', '#fff3c4'];
function particleColor(
  p: Particle, mode: ColorMode, baseColor: string, t: number,
): string {
  switch (mode) {
    case 'rainbow': return `hsla(${(p.hue + t * 30) % 360},90%,65%,${p.alpha})`;
    case 'neon': {
      const h = (p.hue + t * 20) % 360;
      return `hsla(${h},100%,70%,${p.alpha})`;
    }
    case 'fire': {
      const h = 10 + (p.phase * 40) % 30;
      return `hsla(${h},100%,${50 + p.phase * 20}%,${p.alpha})`;
    }
    case 'ocean': {
      const h = 185 + (p.hue % 60);
      return `hsla(${h},80%,55%,${p.alpha})`;
    }
    case 'studio':
      return STUDIO[Math.floor(p.hue / 72) % STUDIO.length];
    case 'sunset': {
      const h = (330 + (p.hue % 70)) % 360;
      return `hsla(${h},95%,${60 + p.phase * 12}%,${p.alpha})`;
    }
    case 'mono':
      return `hsla(0,0%,${70 + p.phase * 30}%,${p.alpha})`;
    default: return baseColor;
  }
}

// ── Draw a particle ────────────────────────────────────────────────────────
function drawParticle(
  ctx: CanvasRenderingContext2D,
  p: Particle,
  shape: ParticleShape,
  color: string,
) {
  const s = p.size;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.globalAlpha = p.alpha;
  switch (shape) {
    case 'circle':
      ctx.beginPath();
      ctx.arc(p.x, p.y, s, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'dot':
      ctx.fillRect(p.x - 0.75, p.y - 0.75, 1.5, 1.5);
      break;
    case 'square':
      ctx.fillRect(p.x - s, p.y - s, s * 2, s * 2);
      break;
    case 'star': {
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const outer = (Math.PI / 2.5) * i - Math.PI / 2;
        const inner = outer + Math.PI / 5;
        ctx.lineTo(p.x + Math.cos(outer) * s, p.y + Math.sin(outer) * s);
        ctx.lineTo(p.x + Math.cos(inner) * s * 0.4, p.y + Math.sin(inner) * s * 0.4);
      }
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'line': {
      const len = s * 3;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(p.x - len / 2, p.y);
      ctx.lineTo(p.x + len / 2, p.y);
      ctx.stroke();
      break;
    }
  }
  ctx.globalAlpha = 1;
}

// ── Options ────────────────────────────────────────────────────────────────
type Frame = 'square' | 'wide' | 'story';
const FRAMES: { id: Frame; label: string; w: number; h: number }[] = [
  { id: 'square', label: 'Square', w: 1080, h: 1080 },
  { id: 'wide', label: 'Wide', w: 1920, h: 1080 },
  { id: 'story', label: 'Story', w: 1080, h: 1920 },
];

const PATTERNS: { id: PatternType; label: string }[] = [
  { id: 'flower', label: 'Flower' },
  { id: 'vortex', label: 'Vortex' },
  { id: 'spiral', label: 'Spiral' },
  { id: 'lissajous', label: 'Knot' },
  { id: 'wave', label: 'Wave' },
  { id: 'noise', label: 'Drift' },
  { id: 'rain', label: 'Rain' },
  { id: 'starfield', label: 'Stars' },
  { id: 'text', label: 'Text' },
];

const SHAPES: { id: ParticleShape; label: string; icon: React.ReactNode }[] = [
  { id: 'circle', label: 'Circles', icon: <span className="w-2.5 h-2.5 rounded-full bg-current" /> },
  { id: 'dot', label: 'Specks', icon: <span className="w-1 h-1 rounded-full bg-current" /> },
  { id: 'square', label: 'Squares', icon: <span className="w-2.5 h-2.5 bg-current" /> },
  { id: 'star', label: 'Stars', icon: <span className="text-sm leading-none">★</span> },
  { id: 'line', label: 'Lines', icon: <span className="w-3.5 h-[2px] rounded-full bg-current" /> },
];

const COLOR_MODES: { id: ColorMode; label: string; preview: string }[] = [
  { id: 'rainbow', label: 'Rainbow', preview: 'linear-gradient(90deg,#ff6b6b,#ffd93d,#6bff95,#4dd8ff,#8b6cf6)' },
  { id: 'studio', label: 'Studio', preview: 'linear-gradient(90deg,#c8b6f9,#d4fbb6,#ffc8e8,#bfe3ff,#fff3c4)' },
  { id: 'neon', label: 'Neon', preview: 'linear-gradient(90deg,#39ff14,#00e5ff,#ff006e)' },
  { id: 'sunset', label: 'Sunset', preview: 'linear-gradient(90deg,#ff4d8d,#ff7a59,#ffb347)' },
  { id: 'fire', label: 'Fire', preview: 'linear-gradient(90deg,#ff2a00,#ff6a00,#ffb000)' },
  { id: 'ocean', label: 'Ocean', preview: 'linear-gradient(90deg,#00e0ff,#00b4d8,#0077b6)' },
  { id: 'mono', label: 'Mono', preview: 'linear-gradient(90deg,#9ca3af,#ffffff)' },
  { id: 'single', label: 'One colour', preview: '' },
];

const BACKGROUNDS = ['#05050f', '#17161c', '#14112b', '#0b1f1a', '#ffffff', '#faf9ff'];

const withAlpha = (hex: string, a: number) => hex + Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, '0');

// ── Main Component ─────────────────────────────────────────────────────────
export default function LiveParticles() {
  const [pattern, setPattern] = useState<PatternType>('flower');
  const [shape, setShape] = useState<ParticleShape>('circle');
  const [colorMode, setColorMode] = useState<ColorMode>('rainbow');
  const [baseColor, setBaseColor] = useState('#c8b6f9');
  const [bgColor, setBgColor] = useState('#05050f');
  const [density, setDensity] = useState(1800);
  const [particleSize, setParticleSize] = useState(1.2);
  const [speed, setSpeed] = useState(1.0);
  const [trail, setTrail] = useState(80); // 0 = no trail, 100 = longest
  const [hoverMode, setHoverMode] = useState<HoverMode>('repel');
  const [customText, setCustomText] = useState('FREETOOL');
  const [frameId, setFrameId] = useState<Frame>('square');
  const frame = FRAMES.find((f) => f.id === frameId) ?? FRAMES[0];

  const [isPlaying, setIsPlaying] = useState(true);
  const [recording, setRecording] = useState(0); // seconds recorded, 0 = not recording
  const [isRecording, setIsRecording] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animRef = useRef<number>(0);
  const playingRef = useRef(true);
  const timeRef = useRef(0);
  const mouseRef = useRef<{ x: number; y: number; active: boolean }>({ x: -999, y: -999, active: false });
  const particlesRef = useRef<Particle[]>([]);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const sizeRef = useRef({ W: frame.w, H: frame.h, k: Math.min(frame.w, frame.h) / 700 });

  const settingsRef = useRef({ pattern, shape, colorMode, baseColor, bgColor, speed, hoverMode, trail });
  useEffect(() => {
    settingsRef.current = { pattern, shape, colorMode, baseColor, bgColor, speed, hoverMode, trail };
  }, [pattern, shape, colorMode, baseColor, bgColor, speed, hoverMode, trail]);

  // ── Init particles ────────────────────────────────────────────────────────
  const initParticles = useCallback((pat: PatternType, txt: string, count: number, sz: number) => {
    const { W, H, k } = sizeRef.current;
    const pts = pat === 'text' && txt ? getTextPoints(txt, W, H, count) : null;
    particlesRef.current = Array.from({ length: count }, (_, i) => {
      const [tx, ty] = pts ? (pts[i % pts.length] ?? [W / 2, H / 2]) : [Math.random() * W, Math.random() * H];
      return {
        x: pat === 'text' ? Math.random() * W : tx,
        y: pat === 'text' ? Math.random() * H : ty,
        tx,
        ty,
        vx: (Math.random() - 0.5) * 0.5,
        vy: (Math.random() - 0.5) * 0.5,
        size: sz * k * (0.6 + Math.random() * 0.8),
        hue: Math.random() * 360,
        alpha: 0.6 + Math.random() * 0.4,
        phase: Math.random(),
        speed: 0.6 + Math.random() * 0.8,
      };
    });
  }, []);

  // ── Animation tick ────────────────────────────────────────────────────────
  const tick = useCallback(function loop() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = stageContext(canvas);
    const { W, H, k } = sizeRef.current;
    const { pattern: pType, shape: pShape, colorMode: pCMode, baseColor: pBColor, bgColor: pBgColor, speed: pSpeed, hoverMode: pHMode, trail: pTrail } = settingsRef.current;

    timeRef.current += 0.016 * pSpeed;
    const t = timeRef.current;

    // trail: paint the background with some see-through, so the last frames fade out
    ctx.fillStyle = withAlpha(pBgColor, 1 - (pTrail / 100) * 0.94);
    ctx.fillRect(0, 0, W, H);

    const mx = mouseRef.current.x;
    const my = mouseRef.current.y;
    const mActive = mouseRef.current.active;
    const HOVER_R = 100 * k;
    const move = pSpeed * k;

    for (const p of particlesRef.current) {
      let ax = 0, ay = 0;

      if (pType === 'text') {
        const spring = 0.04;
        ax = (p.tx - p.x) * spring;
        ay = (p.ty - p.y) * spring;
        ax += Math.sin(p.x * 0.02 + t) * 0.3 * k;
        ay += Math.cos(p.y * 0.02 + t) * 0.3 * k;
      } else if (pType === 'starfield') {
        const angle = flowAngle(pType, p.x, p.y, t, W, H);
        const spd = p.speed * move * (0.5 + p.phase * 1.5);
        p.x += Math.cos(angle) * spd;
        p.y += Math.sin(angle) * spd;
        if (p.x < 0 || p.x > W || p.y < 0 || p.y > H) {
          const a2 = Math.random() * Math.PI * 2;
          const r = Math.random() * 30 * k;
          p.x = W / 2 + Math.cos(a2) * r;
          p.y = H / 2 + Math.sin(a2) * r;
        }
        drawParticle(ctx, p, pShape, particleColor(p, pCMode, pBColor, t));
        continue;
      } else {
        const angle = flowAngle(pType, p.x / k, p.y / k, t, W / k, H / k);
        const spd = p.speed * move;
        ax = Math.cos(angle) * spd;
        ay = Math.sin(angle) * spd;
      }

      if (mActive && pHMode !== 'none') {
        const ddx = p.x - mx, ddy = p.y - my;
        const dist = Math.sqrt(ddx * ddx + ddy * ddy);
        if (dist < HOVER_R && dist > 0) {
          const force = (HOVER_R - dist) / HOVER_R;
          const forceAmt = (pHMode === 'repel' ? force * 4 : -force * 3) * k;
          ax += (ddx / dist) * forceAmt;
          ay += (ddy / dist) * forceAmt;
        }
      }

      p.vx = p.vx * 0.85 + ax * 0.15;
      p.vy = p.vy * 0.85 + ay * 0.15;
      p.x += p.vx;
      p.y += p.vy;

      if (p.x < 0) p.x = W;
      if (p.x > W) p.x = 0;
      if (p.y < 0) p.y = H;
      if (p.y > H) p.y = 0;

      drawParticle(ctx, p, pShape, particleColor(p, pCMode, pBColor, t));
    }

    if (playingRef.current) animRef.current = requestAnimationFrame(loop);
  }, []);

  // start again when the picture size or the particles change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    cancelAnimationFrame(animRef.current);
    sizeRef.current = { W: frame.w, H: frame.h, k: Math.min(frame.w, frame.h) / 700 };
    canvas.width = frame.w;
    canvas.height = frame.h;
    initParticles(pattern, customText, density, particleSize);
    const ctx = stageContext(canvas);
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, frame.w, frame.h);
    playingRef.current = true;
    animRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animRef.current);
  }, [pattern, density, particleSize, customText, initParticles, tick, bgColor, frame]);

  // playing again after any restart above
  useEffect(() => {
    setIsPlaying(true);
  }, [pattern, density, particleSize, customText, bgColor, frame]);

  // ── Controls ──────────────────────────────────────────────────────────────
  const togglePlay = () => {
    if (playingRef.current) {
      cancelAnimationFrame(animRef.current);
      playingRef.current = false;
      setIsPlaying(false);
    } else {
      playingRef.current = true;
      setIsPlaying(true);
      animRef.current = requestAnimationFrame(tick);
    }
  };

  const reset = () => {
    const canvas = canvasRef.current;
    initParticles(pattern, customText, density, particleSize);
    const ctx = canvas ? stageContext(canvas) : null;
    if (ctx) {
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, frame.w, frame.h);
    }
  };

  const startRecording = () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined') return;
    const mime = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
    if (!mime) return;
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
    chunksRef.current = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      stream.getTracks().forEach((tr) => tr.stop());
      const blob = new Blob(chunksRef.current, { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `particles-${frame.w}x${frame.h}.${mime.includes('mp4') ? 'mp4' : 'webm'}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    };
    recorderRef.current = recorder;
    recorder.start(100);
    setIsRecording(true);
    setRecording(0);
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    recorderRef.current = null;
    setIsRecording(false);
  };

  // recording timer
  useEffect(() => {
    if (!isRecording) return;
    const id = setInterval(() => setRecording((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [isRecording]);

  const snapshot = () => {
    const c = canvasRef.current;
    if (!c) return;
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `particles-${pattern}-${frame.w}x${frame.h}.png`;
    a.click();
  };

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const { W, H } = sizeRef.current;
    mouseRef.current = { x: ((e.clientX - rect.left) * W) / rect.width, y: ((e.clientY - rect.top) * H) / rect.height, active: true };
  }, []);
  const handlePointerLeave = useCallback(() => {
    mouseRef.current.active = false;
  }, []);

  /* ---------- panels ---------- */

  const flowPanel = (
    <>
      <PanelSection hint="How the particles move.">
        <div className="grid grid-cols-3 gap-2">
          {PATTERNS.map((p) => (
            <OptionButton key={p.id} selected={pattern === p.id} onClick={() => setPattern(p.id)} className="px-1 text-sm">
              {p.label}
            </OptionButton>
          ))}
        </div>
        {pattern === 'text' && (
          <div className="mt-4">
            <input
              type="text"
              value={customText}
              maxLength={12}
              onChange={(e) => setCustomText(e.target.value.toUpperCase())}
              aria-label="Your text"
              placeholder="Type a word"
              className={cn(fieldClass, 'h-14 text-xl font-semibold tracking-[-0.02em]')}
            />
          </div>
        )}
      </PanelSection>
      <PanelSection title="Mouse" hint="What the particles do when you point at them">
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['repel', 'Push away'],
              ['attract', 'Pull in'],
              ['none', 'Off'],
            ] as const
          ).map(([id, label]) => (
            <OptionButton key={id} selected={hoverMode === id} onClick={() => setHoverMode(id)} className="px-1 text-sm">
              {label}
            </OptionButton>
          ))}
        </div>
      </PanelSection>
      <div className="border-t border-gray-100 dark:border-white/10">
        <SliderRow id="lp-speed" title="Speed" value={Math.round(speed * 10)} display={`${speed.toFixed(1)}×`} min={1} max={30} onChange={(v) => setSpeed(v / 10)} minLabel="Calm" maxLabel="Fast" />
      </div>
    </>
  );

  const coloursPanel = (
    <>
      <PanelSection title="Colours">
        <div className="grid grid-cols-2 gap-2">
          {COLOR_MODES.map((c) => {
            const on = colorMode === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setColorMode(c.id)}
                aria-pressed={on}
                className={cn(
                  'rounded-xl border-[1.5px] p-2 text-left transition-colors',
                  on ? 'border-ft-purple ring-4 ring-ft-purple/15 bg-ft-lilac/40' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
                )}
              >
                <span className="block h-5 rounded-md ring-1 ring-black/5" style={{ background: c.preview || baseColor }} />
                <span className={cn('block mt-1.5 text-sm font-medium', on ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-700 dark:text-gray-300')}>{c.label}</span>
              </button>
            );
          })}
        </div>
        {colorMode === 'single' && (
          <div className="mt-4">
            <ColourField id="lp-colour" label="Particle colour" value={baseColor} onChange={setBaseColor} />
          </div>
        )}
      </PanelSection>
      <PanelSection title="Background">
        <div className="grid grid-cols-6 gap-2 mb-3">
          {BACKGROUNDS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setBgColor(c)}
              aria-label={`Background ${c}`}
              aria-pressed={bgColor === c}
              className={cn('aspect-square rounded-xl border-[1.5px] transition-colors', bgColor === c ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10')}
              style={{ background: c }}
            />
          ))}
        </div>
        <ColourField id="lp-bg" label="Your colour" value={bgColor} onChange={setBgColor} />
      </PanelSection>
      <div className="border-t border-gray-100 dark:border-white/10">
        <SliderRow id="lp-trail" title="Trail length" value={trail} display={trail ? `${trail}%` : 'Off'} min={0} max={100} onChange={setTrail} minLabel="None" maxLabel="Long" />
      </div>
    </>
  );

  const particlesPanel = (
    <>
      <PanelSection title="Shape">
        <div className="grid grid-cols-5 gap-1.5">
          {SHAPES.map((s) => (
            <OptionButton key={s.id} selected={shape === s.id} onClick={() => setShape(s.id)} label={s.label} className="h-auto py-3 flex-col gap-2 px-0 text-[11px]">
              <span className="h-3.5 grid place-items-center">{s.icon}</span>
              {s.label}
            </OptionButton>
          ))}
        </div>
      </PanelSection>
      <div className="divide-y divide-gray-100 dark:divide-white/10">
        <SliderRow id="lp-density" title="How many" value={density} display={density.toLocaleString()} min={300} max={4000} onChange={(v) => setDensity(Math.round(v / 100) * 100)} minLabel="Few" maxLabel="Lots" />
        <SliderRow id="lp-size" title="Size" value={Math.round(particleSize * 10)} display={`${particleSize.toFixed(1)}`} min={5} max={80} onChange={(v) => setParticleSize(Math.round(v / 5) / 2)} minLabel="Tiny" maxLabel="Big" />
      </div>
    </>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Live Particle Canvas — Interactive Animated Particle Patterns"
        description="Create animated particle art: flower, vortex, rain, stars, your own text and more. Pick colours and trails, play with your mouse, record a video or save a PNG."
      />
      <Editor
        tabs={[
          { id: 'flow', label: 'Flow', icon: Wind, content: flowPanel },
          { id: 'colours', label: 'Colours', icon: Palette, content: coloursPanel },
          { id: 'particles', label: 'Particles', icon: Circle, content: particlesPanel },
        ]}
        aspect={frame.w / frame.h}
        toolbar={
          <>
            <ToolbarSegment label="Picture size" value={frameId} onChange={setFrameId} options={FRAMES.map((f) => ({ value: f.id, label: f.label, title: `${f.w}×${f.h} px` }))} />
            <button type="button" onClick={togglePlay} className={toolbarSecondary} aria-label={isPlaying ? 'Pause' : 'Play'} title={isPlaying ? 'Pause' : 'Play'}>
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
            <button type="button" onClick={reset} className={toolbarSecondary} aria-label="Start again" title="Start again">
              <RotateCcw className="w-4 h-4" />
            </button>
          </>
        }
        actions={
          <>
            <button
              type="button"
              onClick={isRecording ? stopRecording : startRecording}
              className={cn(toolbarSecondary, isRecording && 'border-red-500 text-red-600 dark:text-red-400')}
            >
              {isRecording ? <span className="w-2.5 h-2.5 rounded-[3px] bg-current" /> : <Video className="w-4 h-4" />}
              <span className="hidden sm:inline">{isRecording ? `Stop · ${recording}s` : 'Record'}</span>
            </button>
            <button type="button" onClick={snapshot} className={toolbarPrimary}>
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
              aria-label={`${pattern} particle animation`}
              className="absolute inset-0 w-full h-full cursor-crosshair touch-none"
              style={{ background: bgColor }}
              onPointerMove={handlePointerMove}
              onPointerLeave={handlePointerLeave}
            />
            {isRecording && (
              <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" /> Recording {recording}s
              </span>
            )}
          </>
        }
        footer={`Point at the animation to ${hoverMode === 'attract' ? 'pull particles in' : hoverMode === 'repel' ? 'push particles away' : 'see it up close'} · PNG ${frame.w}×${frame.h} px · Video WebM`}
      />
    </div>
  );
}
