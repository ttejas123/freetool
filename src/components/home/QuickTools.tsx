'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Check, RefreshCw, ImagePlus, X } from 'lucide-react';

/*
 * Lightweight "use it right here" versions of popular tools, shown inside the
 * Popular Tools cards. Each one covers the tool's core job; the full page has the rest.
 * Everything runs locally in the browser, same as the full tools.
 */

/* ─── shared bits ────────────────────────────────────────────────────────── */

const input =
  'w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-ft-ink outline-none focus:border-ft-ink focus:bg-white transition-colors';
const area = `${input} font-mono text-[12px] leading-relaxed resize-none`;

const Btn = ({
  children,
  onClick,
  active = false,
  title,
}: {
  children: React.ReactNode;
  onClick: () => void;
  active?: boolean;
  title?: string;
}) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
      active ? 'bg-ft-ink text-white' : 'bg-gray-100 text-ft-ink hover:bg-gray-200'
    }`}
  >
    {children}
  </button>
);

const useCopy = () => {
  const [copied, setCopied] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const copy = (text: string, key = text) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(key);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(null), 1200);
  };
  return { copied, copy };
};

/** Read-only output with a copy button. */
const Output = ({ value, mono = true, className = '' }: { value: string; mono?: boolean; className?: string }) => {
  const { copied, copy } = useCopy();
  return (
    <div className={`relative rounded-lg bg-ft-ink text-white ${className}`}>
      <pre className={`px-3 py-2.5 pr-11 text-[12px] leading-relaxed whitespace-pre-wrap break-all overflow-auto max-h-full ${mono ? 'font-mono' : 'font-sans'}`}>
        {value || <span className="text-white/40">Output appears here</span>}
      </pre>
      <button
        type="button"
        onClick={() => copy(value)}
        disabled={!value}
        aria-label="Copy output"
        className="absolute top-2 right-2 w-7 h-7 grid place-items-center rounded-md bg-white/10 hover:bg-white/20 disabled:opacity-30 transition-colors"
      >
        {copied ? <Check className="w-3.5 h-3.5 text-ft-lime" /> : <Copy className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
};

const Stack = ({ children }: { children: React.ReactNode }) => <div className="flex flex-col gap-2.5 h-full min-h-0">{children}</div>;

/* ─── text helpers ───────────────────────────────────────────────────────── */

const toBase64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const fromBase64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.trim()), (c) => c.charCodeAt(0)));
const slugify = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
const words = (s: string) => s.trim().split(/[^A-Za-z0-9]+/).filter(Boolean);
const CASES: Array<[string, (s: string) => string]> = [
  ['UPPER_SNAKE', (s) => words(s).join('_').toUpperCase()],
  ['camelCase', (s) => words(s).map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('')],
  ['kebab-case', (s) => words(s).join('-').toLowerCase()],
  ['Title Case', (s) => words(s).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ')],
  ['UPPERCASE', (s) => s.toUpperCase()],
  ['lowercase', (s) => s.toLowerCase()],
];

/* ─── widgets ────────────────────────────────────────────────────────────── */

const SAMPLE_JSON = '{"tool":"JSON Formatter","runsIn":"browser","price":0,"tags":["format","validate"]}';

const JsonQuick = () => {
  const [text, setText] = useState(SAMPLE_JSON);
  const [mode, setMode] = useState<'format' | 'minify'>('format');
  const result = useMemo(() => {
    try {
      const parsed = JSON.parse(text);
      return { ok: true, out: mode === 'format' ? JSON.stringify(parsed, null, 2) : JSON.stringify(parsed) };
    } catch (e) {
      return { ok: false, out: '', error: (e as Error).message };
    }
  }, [text, mode]);
  return (
    <Stack>
      <textarea className={`${area} h-20 shrink-0`} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-label="JSON input" />
      <div className="flex items-center gap-2">
        <Btn onClick={() => setMode('format')} active={mode === 'format'}>Format</Btn>
        <Btn onClick={() => setMode('minify')} active={mode === 'minify'}>Minify</Btn>
        <span className={`ml-auto text-[11px] font-mono ${result.ok ? 'text-emerald-600' : 'text-rose-600'} truncate`}>
          {result.ok ? '✓ valid JSON' : `✗ ${result.error}`}
        </span>
      </div>
      <Output value={result.out} className="flex-1 min-h-0" />
    </Stack>
  );
};

const randomPassword = (length: number, sets: { upper: boolean; digits: boolean; symbols: boolean }) => {
  let pool = 'abcdefghijkmnopqrstuvwxyz';
  if (sets.upper) pool += 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  if (sets.digits) pool += '23456789';
  if (sets.symbols) pool += '!@#$%^&*-_=+?';
  const bytes = crypto.getRandomValues(new Uint32Array(length));
  return Array.from(bytes, (b) => pool[b % pool.length]).join('');
};

const PasswordQuick = () => {
  const [length, setLength] = useState(16);
  const [sets, setSets] = useState({ upper: true, digits: true, symbols: true });
  const [pw, setPw] = useState(() => randomPassword(16, { upper: true, digits: true, symbols: true }));
  const regen = (l = length, s = sets) => setPw(randomPassword(l, s));
  const score = Math.min(4, Math.floor(length / 6) + Object.values(sets).filter(Boolean).length - 1);
  const label = ['Weak', 'Fair', 'Good', 'Strong', 'Very strong'][Math.max(0, score)];
  const toggle = (k: keyof typeof sets) => {
    const next = { ...sets, [k]: !sets[k] };
    setSets(next);
    regen(length, next);
  };
  return (
    <Stack>
      <div className="flex items-center gap-2">
        <Output value={pw} className="flex-1" />
        <button
          type="button"
          onClick={() => regen()}
          aria-label="Generate new password"
          className="w-10 h-10 shrink-0 grid place-items-center rounded-lg bg-gray-100 hover:bg-gray-200 text-ft-ink transition-colors"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>
      <div className="flex items-center gap-2">
        <div className="flex-1 h-1.5 rounded-full bg-gray-100 overflow-hidden">
          <div className="h-full bg-ft-ink transition-all duration-300" style={{ width: `${((Math.max(0, score) + 1) / 5) * 100}%` }} />
        </div>
        <span className="text-[11px] text-gray-500 w-20 text-right">{label}</span>
      </div>
      <label className="flex items-center gap-3 text-xs text-gray-600">
        Length
        <input
          type="range"
          min={8}
          max={40}
          value={length}
          onChange={(e) => {
            const l = Number(e.target.value);
            setLength(l);
            regen(l);
          }}
          className="flex-1 accent-ft-ink"
        />
        <span className="font-mono w-6 text-right text-ft-ink">{length}</span>
      </label>
      <div className="flex flex-wrap gap-2">
        <Btn onClick={() => toggle('upper')} active={sets.upper}>A–Z</Btn>
        <Btn onClick={() => toggle('digits')} active={sets.digits}>0–9</Btn>
        <Btn onClick={() => toggle('symbols')} active={sets.symbols}>!@#</Btn>
      </div>
    </Stack>
  );
};

/* colour helpers */
const hexToHsl = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
};
const hslToHex = (h: number, s: number, l: number) => {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};
const rgbHex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** Most common distinct colours in an image (downscaled, 4-bit buckets). */
const extractPalette = (file: File): Promise<string[]> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const size = 64;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('no canvas'));
      ctx.drawImage(img, 0, 0, size, size);
      URL.revokeObjectURL(url);
      const { data } = ctx.getImageData(0, 0, size, size);
      const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) continue;
        const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
        const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
        bucket.n++;
        bucket.r += data[i];
        bucket.g += data[i + 1];
        bucket.b += data[i + 2];
        buckets.set(key, bucket);
      }
      const picked: Array<[number, number, number]> = [];
      for (const { n, r, g, b } of [...buckets.values()].sort((a, z) => z.n - a.n)) {
        const c: [number, number, number] = [r / n, g / n, b / n];
        if (picked.every((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) > 48)) picked.push(c);
        if (picked.length === 5) break;
      }
      resolve(picked.map((c) => rgbHex(...c)));
    };
    img.onerror = () => reject(new Error('Could not read that image'));
    img.src = url;
  });

const PaletteQuick = () => {
  const [base, setBase] = useState('#ff5a36');
  const [fromImage, setFromImage] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const { copied, copy } = useCopy();
  const palette = useMemo(() => {
    if (fromImage) return fromImage;
    const [h, s] = hexToHsl(base);
    return [88, 72, 56, 40, 24].map((l) => hslToHex(h, Math.max(s, 35), l));
  }, [base, fromImage]);

  return (
    <Stack>
      <div className="flex items-center gap-2 flex-wrap">
        <label className="inline-flex items-center gap-2 rounded-full bg-gray-100 hover:bg-gray-200 pl-1 pr-3 py-1 text-xs font-medium cursor-pointer transition-colors">
          <input
            type="color"
            value={base}
            onChange={(e) => {
              setBase(e.target.value);
              setFromImage(null);
            }}
            className="w-6 h-6 rounded-full border-0 bg-transparent cursor-pointer"
            aria-label="Base colour"
          />
          Base colour
        </label>
        <label className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 hover:bg-gray-200 px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors">
          <ImagePlus className="w-3.5 h-3.5" />
          From image
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setError('');
              extractPalette(file).then(setFromImage, (err: Error) => setError(err.message));
            }}
          />
        </label>
        {fromImage && (
          <button type="button" onClick={() => setFromImage(null)} className="text-xs text-gray-500 hover:text-ft-ink inline-flex items-center gap-1">
            <X className="w-3 h-3" /> clear
          </button>
        )}
      </div>
      {error && <p className="text-xs text-rose-600">{error}</p>}
      <div className="flex-1 min-h-[90px] flex rounded-lg overflow-hidden">
        {palette.map((hex) => (
          <button
            key={hex}
            type="button"
            onClick={() => copy(hex)}
            className="group/sw flex-1 flex items-end justify-center pb-2 transition-[flex] duration-300 hover:flex-[1.6]"
            style={{ background: hex }}
            aria-label={`Copy ${hex}`}
          >
            <span className="rounded bg-white/90 px-1.5 py-0.5 font-mono text-[10px] text-ft-ink">{copied === hex ? 'copied' : hex}</span>
          </button>
        ))}
      </div>
      <p className="text-[11px] text-gray-500">Click a swatch to copy its hex.</p>
    </Stack>
  );
};

export const STEPS: Record<string, (s: string) => string> = {
  Trim: (s) => s.trim(),
  lowercase: (s) => s.toLowerCase(),
  UPPERCASE: (s) => s.toUpperCase(),
  Slug: slugify,
  Base64: (s) => {
    try {
      return toBase64(s);
    } catch {
      return s;
    }
  },
  Reverse: (s) => [...s].reverse().join(''),
};

const PipelineQuick = () => {
  const [text, setText] = useState('  Hello FreeTool Pipeline!  ');
  const [steps, setSteps] = useState<string[]>(['Trim', 'Slug']);
  const out = steps.reduce((acc, s) => STEPS[s](acc), text);
  return (
    <Stack>
      <input className={`${input} font-mono text-[12px]`} value={text} onChange={(e) => setText(e.target.value)} aria-label="Pipeline input" />
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="font-mono text-[10px] uppercase tracking-wider text-gray-400">Input</span>
        {steps.map((s, i) => (
          <span key={`${s}-${i}`} className="inline-flex items-center gap-1.5">
            <span className="text-gray-300">→</span>
            <button
              type="button"
              onClick={() => setSteps(steps.filter((_, j) => j !== i))}
              className="inline-flex items-center gap-1 rounded-full bg-ft-ink text-white pl-2.5 pr-2 py-1 hover:bg-ft-orange transition-colors"
              title="Remove step"
            >
              {s} <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        <span className="text-gray-300">→</span>
        <span className="font-mono text-[10px] uppercase tracking-wider text-ft-orange">Output</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {Object.keys(STEPS).map((s) => (
          <Btn key={s} onClick={() => setSteps([...steps, s])} title={`Add ${s}`}>
            + {s}
          </Btn>
        ))}
      </div>
      <Output value={out} className="flex-1 min-h-[44px]" />
    </Stack>
  );
};

const SlugQuick = () => {
  const [text, setText] = useState('10 Free Tools That Just Work!');
  return (
    <Stack>
      <input className={input} value={text} onChange={(e) => setText(e.target.value)} aria-label="Text to slugify" />
      <Output value={slugify(text)} />
    </Stack>
  );
};

const Base64Quick = () => {
  const [text, setText] = useState('freetool.shop');
  const [mode, setMode] = useState<'encode' | 'decode'>('encode');
  let out = '';
  let error = '';
  try {
    out = mode === 'encode' ? toBase64(text) : fromBase64(text);
  } catch {
    error = 'Not valid Base64';
  }
  return (
    <Stack>
      <div className="flex gap-2">
        <Btn onClick={() => setMode('encode')} active={mode === 'encode'}>Encode</Btn>
        <Btn onClick={() => setMode('decode')} active={mode === 'decode'}>Decode</Btn>
        {error && <span className="ml-auto text-[11px] text-rose-600 self-center">{error}</span>}
      </div>
      <textarea className={`${area} h-20 shrink-0`} value={text} onChange={(e) => setText(e.target.value)} aria-label="Base64 input" />
      <Output value={out} className="flex-1 min-h-[44px]" />
    </Stack>
  );
};

const CaseQuick = () => {
  const [text, setText] = useState('hello world from freetool');
  const { copied, copy } = useCopy();
  return (
    <Stack>
      <input className={input} value={text} onChange={(e) => setText(e.target.value)} aria-label="Text to convert" />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 overflow-auto">
        {CASES.map(([name, fn]) => {
          const value = fn(text);
          return (
            <button
              key={name}
              type="button"
              onClick={() => copy(value, name)}
              className="text-left rounded-lg bg-gray-50 hover:bg-gray-100 px-3 py-1.5 transition-colors"
            >
              <span className="block text-[10px] uppercase tracking-wider text-gray-400">{copied === name ? 'Copied' : name}</span>
              <span className="block font-mono text-[12px] text-ft-ink truncate">{value || '—'}</span>
            </button>
          );
        })}
      </div>
    </Stack>
  );
};

const WordCountQuick = () => {
  const [text, setText] = useState('FreeTool runs in your browser. Paste any text here to count it.');
  const stats = [
    ['Words', text.trim() ? text.trim().split(/\s+/).length : 0],
    ['Characters', text.length],
    ['Sentences', (text.match(/[^.!?]+[.!?]+/g) || []).length],
    ['Read time', `${Math.max(1, Math.round((text.trim().split(/\s+/).length || 0) / 220))} min`],
  ] as const;
  return (
    <Stack>
      <textarea className={`${area} flex-1 min-h-[70px] font-sans text-sm`} value={text} onChange={(e) => setText(e.target.value)} aria-label="Text to count" />
      <div className="grid grid-cols-4 gap-1.5">
        {stats.map(([k, v]) => (
          <div key={k} className="rounded-lg bg-ft-ink text-white px-2 py-2 text-center">
            <div className="text-lg font-semibold leading-none">{v}</div>
            <div className="mt-1 text-[10px] text-white/60">{k}</div>
          </div>
        ))}
      </div>
    </Stack>
  );
};

const HashQuick = () => {
  const [text, setText] = useState('freetool');
  const [algo, setAlgo] = useState<'SHA-1' | 'SHA-256' | 'SHA-512'>('SHA-256');
  const [hash, setHash] = useState('');
  useEffect(() => {
    let live = true;
    crypto.subtle.digest(algo, new TextEncoder().encode(text)).then((buf) => {
      if (live) setHash([...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join(''));
    });
    return () => {
      live = false;
    };
  }, [text, algo]);
  return (
    <Stack>
      <div className="flex gap-2">
        {(['SHA-1', 'SHA-256', 'SHA-512'] as const).map((a) => (
          <Btn key={a} onClick={() => setAlgo(a)} active={algo === a}>
            {a}
          </Btn>
        ))}
      </div>
      <input className={input} value={text} onChange={(e) => setText(e.target.value)} aria-label="Text to hash" />
      <Output value={hash} className="flex-1 min-h-[44px]" />
    </Stack>
  );
};

const QrQuick = () => {
  const [text, setText] = useState('https://freetool.shop');
  return (
    <div className="flex gap-4 h-full items-center">
      <div className="flex-1 flex flex-col gap-2">
        <input className={input} value={text} onChange={(e) => setText(e.target.value)} aria-label="QR content" />
        <p className="text-[11px] text-gray-500">Type a link or any text. Right-click the code to save it.</p>
      </div>
      <div className="shrink-0 rounded-lg bg-white p-2 ring-1 ring-gray-200">
        <QRCodeSVG value={text || ' '} size={132} level="M" />
      </div>
    </div>
  );
};

const TimestampQuick = () => {
  const [value, setValue] = useState(() => String(Math.floor(Date.now() / 1000)));
  const parsed = useMemo(() => {
    const v = value.trim();
    if (!v) return null;
    const n = Number(v);
    const d = Number.isFinite(n) ? new Date(v.length > 11 ? n : n * 1000) : new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }, [value]);
  const rows: Array<[string, string]> = parsed
    ? [
        ['Unix (s)', String(Math.floor(parsed.getTime() / 1000))],
        ['ISO 8601', parsed.toISOString()],
        ['Local', parsed.toLocaleString()],
      ]
    : [];
  const { copied, copy } = useCopy();
  return (
    <Stack>
      <div className="flex gap-2">
        <input className={`${input} font-mono`} value={value} onChange={(e) => setValue(e.target.value)} aria-label="Timestamp or date" />
        <Btn onClick={() => setValue(String(Math.floor(Date.now() / 1000)))}>Now</Btn>
      </div>
      {parsed ? (
        rows.map(([k, v]) => (
          <button key={k} type="button" onClick={() => copy(v, k)} className="flex items-center justify-between rounded-lg bg-gray-50 hover:bg-gray-100 px-3 py-2 text-left transition-colors">
            <span className="text-[11px] uppercase tracking-wider text-gray-400">{copied === k ? 'Copied' : k}</span>
            <span className="font-mono text-[12px] text-ft-ink truncate ml-3">{v}</span>
          </button>
        ))
      ) : (
        <p className="text-xs text-rose-600">Enter a Unix timestamp or a date.</p>
      )}
    </Stack>
  );
};

const BmiQuick = () => {
  const [cm, setCm] = useState(170);
  const [kg, setKg] = useState(65);
  const bmi = kg / (cm / 100) ** 2;
  const [label, color] =
    bmi < 18.5 ? ['Underweight', 'text-sky-600'] : bmi < 25 ? ['Healthy', 'text-emerald-600'] : bmi < 30 ? ['Overweight', 'text-amber-600'] : ['Obese', 'text-rose-600'];
  const pos = Math.min(100, Math.max(0, ((bmi - 12) / 28) * 100));
  return (
    <Stack>
      {(
        [
          ['Height', cm, setCm, 120, 220, 'cm'],
          ['Weight', kg, setKg, 30, 160, 'kg'],
        ] as const
      ).map(([name, val, set, min, max, unit]) => (
        <label key={name} className="flex items-center gap-3 text-xs text-gray-600">
          <span className="w-12">{name}</span>
          <input type="range" min={min} max={max} value={val} onChange={(e) => set(Number(e.target.value))} className="flex-1 accent-ft-ink" />
          <span className="font-mono w-14 text-right text-ft-ink">
            {val} {unit}
          </span>
        </label>
      ))}
      <div className="flex items-baseline gap-3">
        <span className="text-4xl font-semibold tracking-tight text-ft-ink">{bmi.toFixed(1)}</span>
        <span className={`text-sm font-medium ${color}`}>{label}</span>
      </div>
      <div className="relative h-2 rounded-full overflow-hidden flex">
        <span className="flex-[6.5] bg-sky-400" />
        <span className="flex-[6.5] bg-emerald-400" />
        <span className="flex-[5] bg-amber-400" />
        <span className="flex-[10] bg-rose-400" />
        <span className="absolute top-[-2px] w-1 h-3 bg-ft-ink rounded transition-all duration-300" style={{ left: `calc(${pos}% - 2px)` }} />
      </div>
    </Stack>
  );
};

/** Tool id → quick widget. Tools without one just link to their page. */
export const QUICK_TOOLS: Partial<Record<string, () => React.ReactElement>> = {
  'json-formatter': JsonQuick,
  'password-generator': PasswordQuick,
  'color-palette': PaletteQuick,
  'pipeline-builder': PipelineQuick,
  'text-to-slug': SlugQuick,
  'base64-encoder': Base64Quick,
  'text-case-converter': CaseQuick,
  'word-counter': WordCountQuick,
  'hash-generator': HashQuick,
  'qr-generator': QrQuick,
  'timestamp-converter': TimestampQuick,
  'bmi-calculator': BmiQuick,
};
