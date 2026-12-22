'use client';

/*
 * Colour Palette & Image Extractor, in the Canva-style editor.
 *   Panels: Generate (16 kinds, seeds, length, locks, moods, describe it), Image (colours from
 *   pictures), Editor (every colour space), Export.
 *   Stage: the palette as big columns, the colour picker, the picture, or a live website,
 *   dashboard or app. Right panel: the selected colour in every format, with contrast.
 * All colour maths is in ./engine (CSS Color 4); nothing leaves the browser.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Blend, BookOpen, Check, Code2, Dices, Download, Eye, GitCompareArrows, ImageIcon, Layers, LayoutGrid, Moon, Paintbrush, Redo2, Shuffle, SlidersHorizontal, Sparkles, Sun, Undo2, X } from 'lucide-react';
import { useFilePaste } from '../../hooks/useFilePaste';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, PanelSection, ToolbarSegment, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Choice, Toggle } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { OptionButton, fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { formatColor, nearestName, toHex } from './engine/format';
import { toGamut } from './engine/gamut';
import { GENERATORS, generatePalette, getGenerator, type GeneratorId, type Season } from './engine/generate';
import { mix } from './engine/mix';
import { parseColor } from './engine/parse';
import { newSeed } from './engine/random';
import { color, convert, type Color } from './engine/spaces';
import { ColorDetails, copyText } from './ui/ColorDetails';
import { EditorPanel } from './ui/EditorPanel';
import { ImagePanel, ImageStage, useExtractor, type StageTool } from './ui/Extractor';
import { PaletteStrip, type Swatch } from './ui/PaletteStrip';
import { Picker, type PickerMode } from './ui/Picker';
import { PreviewComponent, type PaletteRole, type Preview } from './ui/Previews';
import { AccessPanel, AccessStage, CvdFilter, useAccess } from './ui/Access';
import { ComparePanel, CompareStage, useCompare } from './ui/Compare';
import { GradientPanel, GradientStage, useGradient } from './ui/Gradient';
import { ShadesPanel, ShadesStage, buildRows, slug, uniqueNames, useShades } from './ui/Shades';
import { swatchColor } from './ui/Extractor';
import { VISIONS } from './engine/cvd';
import { ExportPanel } from './ui/ExportPanel';
import { LibraryPanel, LibraryStage, useLibrary, type AnyPalette } from './ui/Library';
import { Showcase, type ShowcaseKind } from './ui/Showcase';
import { SystemPanel, SystemStage, useSystem, useSystemData } from './ui/System';
import { RecolorPanel, RecolorStage, useRecolor } from './ui/Recolor';
import { SendTo } from './ui/SendTo';

type View = 'palette' | Preview | ShowcaseKind;
const PREVIEWS: { value: Exclude<View, 'palette'>; label: string }[] = [
  { value: 'website', label: 'Website' },
  { value: 'dashboard', label: 'Dashboard' },
  { value: 'mobile', label: 'Mobile app' },
  { value: 'components', label: 'Buttons and forms' },
  { value: 'cards', label: 'Cards and navigation' },
  { value: 'charts', label: 'Charts' },
  { value: 'type', label: 'Typography' },
  { value: 'card', label: 'Business card' },
  { value: 'pack', label: 'Packaging' },
];

const MAX = 16;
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
// mood colours are listed in this role order
const ROLES: PaletteRole[] = ['primary', 'secondary', 'accent', 'surface', 'background'];
const ROLE_NAMES: Record<PaletteRole, string> = { primary: 'Primary', secondary: 'Secondary', accent: 'Accent', surface: 'Surface', background: 'Background' };
const GROUPS = ['Colour wheel', 'Mood', 'Theme'] as const;
const SEASONS: { value: Season; label: string }[] = [
  { value: 'spring', label: 'Spring' },
  { value: 'summer', label: 'Summer' },
  { value: 'autumn', label: 'Autumn' },
  { value: 'winter', label: 'Winter' },
];

let uid = 0;
/** Time for grouping undo steps (only called from event handlers). */
const clock = () => Date.now();
const mk = () => `c${++uid}`;
const ok = (c: Color) => convert(toGamut(c, 'srgb'), 'oklch');
const fromHexes = (list: string[]) => list.map((h) => ({ id: mk(), color: convert(parseColor(h)!, 'oklch'), locked: false }));
const moodRoles = (sw: Swatch[]) => Object.fromEntries(ROLES.map((r, i) => [r, sw[i]?.id])) as Partial<Record<PaletteRole, string>>;

/** A role in the previews: a palette colour (id), or a soft page tint made from the brand hue (id null). */
interface RoleSlot {
  id: string | null;
  color: Color;
}
/**
 * Which colour plays which part in the previews: the page is the lightest colour (darkest for dark
 * palettes), the brand the most colourful. When no colour is pale (or deep) enough for a page, a
 * near-white (or near-black) tint of the brand hue is used, so text stays readable.
 */
const autoRoles = (sw: Swatch[]): Record<PaletteRole, RoleSlot> => {
  const info = sw.map((s) => {
    const [L, C, H] = convert(s.color, 'oklch').coords;
    return { s, L, C, H: Number.isNaN(H) ? 0 : H };
  });
  const dark = info.reduce((a, x) => a + x.L, 0) / info.length < 0.42;
  const byL = [...info].sort((a, b) => (dark ? a.L - b.L : b.L - a.L));
  const pageOk = (x: (typeof info)[number] | undefined, k = 0) => !!x && x.C <= 0.08 + k / 4 && (dark ? x.L <= 0.3 + k : x.L >= 0.9 - k);
  const used = new Set<string>();
  const slot = (x: (typeof info)[number]): RoleSlot => {
    used.add(x.s.id);
    return { id: x.s.id, color: x.s.color };
  };
  const byC = [...info].sort((a, b) => b.C - a.C);
  const hue = byC[0].H;
  const tint = (L: number, C: number): RoleSlot => ({ id: null, color: ok(color('oklch', [L, C, hue])) });
  const background = pageOk(byL[0]) ? slot(byL[0]) : tint(dark ? 0.17 : 0.985, 0.01);
  const surface = sw.length >= 5 && pageOk(byL[1], 0.12) && background.id ? slot(byL[1]) : tint(dark ? 0.23 : 0.955, 0.02);
  const free = byC.filter((x) => !used.has(x.s.id));
  const pool = free.length ? free : byC;
  return { background, surface, primary: slot(pool[0]), secondary: slot(pool[1] ?? pool[0]), accent: slot(pool[2] ?? pool[1] ?? pool[0]) };
};

const START = (() => {
  const sw = fromHexes(MOODS[0].colors);
  return { sw, roles: moodRoles(sw) };
})();

export default function ColorPalette() {
  /* ---------- palette with undo ---------- */
  const [swatches, setSwatches] = useState<Swatch[]>(START.sw);
  const [selectedId, setSelectedId] = useState<string | null>(START.sw[0].id);
  const [overrides, setOverrides] = useState<Partial<Record<PaletteRole, string>>>(START.roles);
  const [hist, setHist] = useState({ undo: 0, redo: 0 });
  const cur = useRef<Swatch[]>(START.sw);
  const past = useRef<{ sw: Swatch[]; roles: Partial<Record<PaletteRole, string>> }[]>([]);
  const future = useRef<{ sw: Swatch[]; roles: Partial<Record<PaletteRole, string>> }[]>([]);
  const roleRef = useRef(overrides);
  const last = useRef({ tag: '', t: 0 });

  const sync = () => setHist({ undo: past.current.length, redo: future.current.length });
  /** Change the palette. Changes with the same tag within a moment are one undo step (slider drags). */
  const commit = (next: Swatch[], tag = '', roles?: Partial<Record<PaletteRole, string>>) => {
    const now = clock();
    if (!(tag && last.current.tag === tag && now - last.current.t < 700)) {
      past.current.push({ sw: cur.current, roles: roleRef.current });
      if (past.current.length > 100) past.current.shift();
    }
    future.current = [];
    last.current = { tag, t: now };
    cur.current = next;
    setSwatches(next);
    if (roles) {
      roleRef.current = roles;
      setOverrides(roles);
    }
    if (!next.some((s) => s.id === selectedId)) setSelectedId(next[0]?.id ?? null);
    sync();
  };
  const travel = (from: typeof past, to: typeof past) => {
    const step = from.current.pop();
    if (!step) return;
    to.current.push({ sw: cur.current, roles: roleRef.current });
    cur.current = step.sw;
    roleRef.current = step.roles;
    setSwatches(step.sw);
    setOverrides(step.roles);
    last.current = { tag: '', t: 0 };
    if (!step.sw.some((s) => s.id === selectedId)) setSelectedId(step.sw[0]?.id ?? null);
    sync();
  };
  const undo = () => travel(past, future);
  const redo = () => travel(future, past);

  const selected = swatches.find((s) => s.id === selectedId) ?? swatches[0];
  const at = (id: string) => swatches.findIndex((s) => s.id === id);
  const setColor = (id: string, c: Color) => commit(swatches.map((s) => (s.id === id ? { ...s, color: c } : s)), `edit-${id}`);
  const toggleLock = (id: string) => commit(swatches.map((s) => (s.id === id ? { ...s, locked: !s.locked } : s)));
  const remove = (id: string) => {
    if (swatches.length <= 2) return;
    const i = at(id);
    const next = swatches.filter((s) => s.id !== id);
    if (id === selectedId) setSelectedId(next[Math.min(i, next.length - 1)].id);
    commit(next);
  };
  const duplicate = (id: string) => {
    if (swatches.length >= MAX) return;
    const i = at(id);
    const copy = { ...swatches[i], id: mk(), locked: false };
    commit([...swatches.slice(0, i + 1), copy, ...swatches.slice(i + 1)]);
    setSelectedId(copy.id);
  };
  const move = (id: string, to: number) => {
    const s = swatches.find((x) => x.id === id)!;
    const rest = swatches.filter((x) => x.id !== id);
    commit([...rest.slice(0, to), s, ...rest.slice(to)], `move-${id}`);
  };
  const insert = (i: number) => {
    if (swatches.length >= MAX) return;
    const s = { id: mk(), color: ok(mix(swatches[i - 1].color, swatches[i].color, 0.5)), locked: false };
    commit([...swatches.slice(0, i), s, ...swatches.slice(i)]);
    setSelectedId(s.id);
  };
  /** New colours in place of the free ones; locked colours keep their places. */
  const applyColors = (list: Color[], roles: Partial<Record<PaletteRole, string>> = {}) => {
    const out: Swatch[] = list.slice(0, MAX).map((c) => ({ id: mk(), color: ok(c), locked: false }));
    swatches.forEach((s, i) => {
      if (!s.locked) return;
      if (i < out.length) out[i] = s;
      else out.push(s);
    });
    commit(out.slice(0, MAX), '', roles);
  };
  const addColors = (list: Color[]) => {
    const room = MAX - swatches.length;
    if (room <= 0) return;
    const add = list.slice(0, room).map((c) => ({ id: mk(), color: ok(c), locked: false }));
    commit([...swatches, ...add]);
    setSelectedId(add[0].id);
  };

  /* ---------- generator ---------- */
  const [kind, setKind] = useState<GeneratorId>('analogous');
  const [count, setCount] = useState(5);
  const [seed, setSeed] = useState('studio-101');
  const [season, setSeason] = useState<Season>('spring');
  const [useBase, setUseBase] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [notFound, setNotFound] = useState(false);
  const minCount = Math.max(2, swatches.reduce((m, s, i) => (s.locked ? i + 1 : m), 0));

  const generate = (o: { kind?: GeneratorId; count?: number; seed?: string; season?: Season; base?: Color | null } = {}) => {
    const k = o.kind ?? kind;
    const n = Math.max(minCount, Math.min(12, o.count ?? count));
    const s = o.seed ?? seed;
    const locked = Array.from({ length: n }, (_, i) => (swatches[i]?.locked ? swatches[i].color : null));
    const base = o.base !== undefined ? o.base : useBase ? selected.color : null;
    const cols = generatePalette(k, { count: n, seed: s, base, locked, season: o.season ?? season });
    commit(
      cols.map((c, i) => (swatches[i]?.locked ? swatches[i] : { id: swatches[i]?.id ?? mk(), color: c, locked: false })),
      '',
      {},
    );
  };
  const shuffle = () => {
    const s = newSeed();
    setSeed(s);
    generate({ seed: s });
  };
  const applyMood = (m: (typeof MOODS)[number]) => {
    const sw = fromHexes(m.colors);
    const kept = sw.map((s, i) => (swatches[i]?.locked ? swatches[i] : s));
    commit(kept, '', moodRoles(kept));
  };
  const describe = () => {
    const q = keyword.toLowerCase().trim();
    if (!q) return;
    const mood = MOODS.find((m) => m.label.toLowerCase() === q) ?? MOODS.find((m) => q.includes(m.label.toLowerCase()) || m.label.toLowerCase().includes(q));
    if (mood) {
      setNotFound(false);
      return applyMood(mood);
    }
    const gen = GENERATORS.find((g) => q.includes(g.id.replace('-', ' ')) || q.includes(g.name.toLowerCase()) || (g.id === 'dark-mode' && q.includes('dark')));
    if (gen) {
      setNotFound(false);
      setKind(gen.id);
      const s = newSeed();
      setSeed(s);
      return generate({ kind: gen.id, seed: s });
    }
    const c = parseColor(q);
    if (c) {
      setNotFound(false);
      return generate({ base: convert(c, 'oklch') });
    }
    setNotFound(true);
  };

  /* ---------- stage, tabs ---------- */
  const [tab, setTab] = useState<string | null>('generate');
  const [view, setView] = useState<View>('palette');
  const [lastPreview, setLastPreview] = useState<Exclude<View, 'palette'>>('website');
  const sys = useSystem();
  const lib = useLibrary();
  const [pickerMode, setPickerMode] = useState<PickerMode>('oklch');
  const [tool, setTool] = useState<StageTool>('pick');
  const [picked, setPicked] = useState<Color | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const ex = useExtractor();
  const sh = useShades();
  const ac = useAccess();
  const gs = useGradient();
  const cs = useCompare();
  const recolorFile = useRef<HTMLInputElement>(null);
  const STAGE_TABS = ['editor', 'image', 'recolor', 'shades', 'access', 'gradient', 'compare', 'system', 'library'];
  const pickColor = (c: Color) => {
    setPicked(c);
    lib.pushRecent([toHex(c, false)]);
  };
  const openTab = (id: string | null) => {
    setTab(id);
    if (id && STAGE_TABS.includes(id)) setView('palette');
  };

  const flash = (key: string) => {
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
  };
  const copySwatch = async (id: string) => {
    const s = swatches.find((x) => x.id === id);
    if (s && (await copyText(toHex(s.color).toUpperCase()))) {
      flash(id);
      lib.pushRecent([toHex(s.color, false)]);
    }
  };

  /* ---------- roles for the previews ---------- */
  const roles = useMemo(() => {
    const out = autoRoles(swatches);
    for (const r of ROLES) {
      const s = swatches.find((x) => x.id === overrides[r]);
      if (s) out[r] = { id: s.id, color: s.color };
    }
    return out;
  }, [swatches, overrides]);
  const previewColors = ROLES.map((role) => ({ role, hex: toHex(roles[role].color) }));
  const roleLabels = useMemo(() => {
    const m: Record<string, string> = {};
    for (const r of ROLES) {
      const id = roles[r].id;
      if (id) m[id] = m[id] ? `${m[id]} · ${ROLE_NAMES[r]}` : ROLE_NAMES[r];
    }
    return m;
  }, [roles]);
  const sysData = useSystemData(sys, roles.primary.color, roles.secondary.color, roles.accent.color);
  const themeTokens = sys.theme === 'light' ? sysData.light : sysData.dark;
  const applyLibrary = (p: AnyPalette) => {
    const cols = p.colors.map((h) => parseColor(h)).filter((c): c is Color => !!c);
    applyColors(cols);
    lib.pushRecent(p.colors);
  };
  const shownNames = swatches.map((s) => roleLabels[s.id]?.split(' · ')[0] ?? nearestName(s.color).name);
  const tokenNames = uniqueNames(shownNames.map(slug));
  const setRole = (r: PaletteRole, id: string) => commit(swatches, '', { ...overrides, [r]: id });
  const tinted = ROLES.filter((r) => !roles[r].id);

  /* ---------- export ---------- */
  const hexes = swatches.map((s) => toHex(s.color));
  // a stable palette for recolouring (only changes when a colour does)
  const paletteKey = hexes.map((h) => h.slice(0, 7).toLowerCase()).join(',');
  const rc = useRecolor(paletteKey);
  useFilePaste((files) => {
    if (!files.length) return;
    // pasting on the Recolour tab opens the picture there; anywhere else it goes to Image
    if (tab === 'recolor') return void rc.open(files[0]);
    void ex.add(files);
    openTab('image');
  });
  /** The Image tab's picture as a file, for tools that use one (PNG if the browser can't pass the original type on). */
  const sendPicture = async () => {
    const p = ex.active;
    if (!p) return null;
    const blob = await fetch(p.url).then((r) => r.blob());
    if (['image/png', 'image/jpeg', 'image/webp'].includes(blob.type)) return { blob, name: p.name };
    const c = new OffscreenCanvas(p.bitmap.width, p.bitmap.height);
    c.getContext('2d')!.drawImage(p.bitmap, 0, 0);
    return { blob: await c.convertToBlob({ type: 'image/png' }), name: p.name.replace(/\.[^.]+$/, '') + '.png' };
  };
  const roleValue = (r: PaletteRole) => (roles[r].id ? `var(--color-${at(roles[r].id!) + 1})` : toHex(roles[r].color));
  const formats = {
    hex: () => hexes.join(', '),
    rgb: () => swatches.map((s) => formatColor(s.color, s.color.alpha < 1 ? 'rgba' : 'rgb')).join('\n'),
    css: () => ':root {\n' + hexes.map((h, i) => `  --color-${i + 1}: ${h};`).join('\n') + '\n\n' + ROLES.map((r) => `  --color-${r}: ${roleValue(r)};`).join('\n') + '\n}',
    oklch: () => ':root {\n' + swatches.map((s, i) => `  --color-${i + 1}: ${formatColor(s.color, 'oklch')};`).join('\n') + '\n}',
    tailwind: () => 'colors: {\n' + hexes.map((h, i) => `  'palette-${i + 1}': '${h}',`).join('\n') + '\n' + ROLES.map((r) => `  ${r}: '${toHex(roles[r].color)}',`).join('\n') + '\n}',
  };
  const copyFormat = async (f: keyof typeof formats) => {
    if (await copyText(formats[f]())) flash(f);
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
    const w = W / swatches.length;
    const big = swatches.length <= 6;
    swatches.forEach((s, i) => {
      ctx.fillStyle = toHex(s.color);
      ctx.fillRect(i * w, 0, Math.ceil(w), 540);
      ctx.fillStyle = '#17161c';
      ctx.font = `600 ${big ? 34 : swatches.length <= 10 ? 24 : 17}px system-ui, sans-serif`;
      ctx.fillText(toHex(s.color, false).toUpperCase(), i * w + (big ? 32 : 14), 610, w - 20);
      ctx.fillStyle = '#6b7280';
      ctx.font = `400 ${big ? 24 : 16}px system-ui, sans-serif`;
      ctx.fillText(roleLabels[s.id]?.split(' · ')[0] ?? nearestName(s.color).name, i * w + (big ? 32 : 14), 650, w - 20);
    });
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = 'colour-palette.png';
    a.click();
  };

  /* ---------- keys ---------- */
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable="true"]')) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && k === 'y') {
        e.preventDefault();
        redo();
      } else if (mod && k === 'd') {
        e.preventDefault();
        duplicate(selected.id);
      } else if (mod || e.altKey) return;
      else if (e.key === ' ' && !t.closest('button, [role="slider"], a')) {
        e.preventDefault();
        shuffle();
      } else if (k === 'l') toggleLock(selected.id);
      else if (k === 'c') void copySwatch(selected.id);
      else if ((e.key === 'Delete' || e.key === 'Backspace') && !t.closest('[role="slider"]')) remove(selected.id);
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !t.closest('[role="slider"]')) {
        const i = at(selected.id) + (e.key === 'ArrowRight' ? 1 : -1);
        if (swatches[i]) setSelectedId(swatches[i].id);
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  /* ---------- panels ---------- */
  const mood = MOODS.find((m) => m.colors.length === swatches.length && m.colors.every((x, i) => x === hexes[i]))?.label;
  const def = getGenerator(kind);

  const generatePanel = (
    <>
      <PanelSection title="Style" hint={def.hint}>
        {GROUPS.map((g) => (
          <div key={g} className="mb-3 last:mb-0">
            <p className="mb-1.5 text-[13px] text-gray-500 dark:text-gray-400">{g}</p>
            <div className="grid grid-cols-2 gap-1.5">
              {GENERATORS.filter((x) => x.group === g).map((x) => (
                <OptionButton
                  key={x.id}
                  selected={kind === x.id}
                  onClick={() => {
                    setKind(x.id);
                    generate({ kind: x.id });
                  }}
                  className="h-9 px-2 text-[13px]"
                >
                  {x.name}
                </OptionButton>
              ))}
            </div>
          </div>
        ))}
        {kind === 'seasonal' && (
          <Choice
            value={season}
            options={SEASONS}
            onChange={(v) => {
              setSeason(v);
              generate({ season: v });
            }}
          />
        )}
      </PanelSection>
      <PanelSection title="Settings">
        <RangeField
          id="gen-count"
          label="Colours"
          value={Math.max(count, minCount)}
          min={2}
          max={12}
          hint="Locked colours stay, so the palette can't be shorter than the last locked one."
          onChange={(v) => {
            const n = Math.max(v, minCount);
            setCount(n);
            generate({ count: n });
          }}
        />
        <Toggle label="Build around the selected colour" checked={useBase} onChange={setUseBase} hint="The selected colour is the starting point. Otherwise the first locked colour is, or the seed picks one." />
        <label htmlFor="gen-seed" className="mt-2 block text-[15px] font-medium text-ft-ink dark:text-white">
          Seed
        </label>
        <div className="mt-1.5 flex gap-2">
          <input id="gen-seed" value={seed} onChange={(e) => setSeed(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && generate()} onBlur={() => generate()} spellCheck={false} className={cn(fieldClass, 'flex-1 min-w-0 font-mono text-[14px]')} />
          <button type="button" onClick={shuffle} className={cn(toolbarSecondary, 'h-12 w-12 px-0')} aria-label="New seed" title="New seed (Space)">
            <Dices className="w-4 h-4" />
          </button>
        </div>
        <p className="mt-1.5 text-[12px] text-gray-500 dark:text-gray-400">The same seed, style and length always give the same palette.</p>
      </PanelSection>
      <PanelSection title="Describe it" hint='A mood like "nature", a style like "pastel", or a colour like #7c3aed'>
        <div className="flex gap-2">
          <input
            type="text"
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              setNotFound(false);
            }}
            onKeyDown={(e) => e.key === 'Enter' && describe()}
            placeholder="Try nature or #7c3aed"
            aria-label="Mood, style or colour"
            className={cn(fieldClass, 'flex-1 min-w-0')}
          />
          <button type="button" onClick={describe} className={cn(toolbarPrimary, 'h-12')}>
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
                onClick={() => applyMood(m)}
                aria-pressed={on}
                className={cn('rounded-xl overflow-hidden border-[1.5px] text-left transition-colors', on ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white')}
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
    </>
  );

  const imagePanel = (
    <ImagePanel
      ex={ex}
      onUse={(list) => applyColors(list)}
      onAdd={addColors}
      picked={picked}
      onPicked={pickColor}
      onAddPicked={() => picked && addColors([picked])}
      onReplacePicked={() => picked && setColor(selected.id, ok(picked))}
    />
  );

  const primary = roles.primary.color;
  const background = roles.background.color;
  /* ---------- stage ---------- */
  const strip = (
    <PaletteStrip
      swatches={swatches}
      selected={selected.id}
      onSelect={setSelectedId}
      onLock={toggleLock}
      onCopy={(id) => void copySwatch(id)}
      onDuplicate={duplicate}
      onDelete={remove}
      onMove={move}
      onInsert={insert}
      copied={copied}
      roles={roleLabels}
    />
  );
  const shadeRows = buildRows(sh.s, swatches, tokenNames, selected, roles.primary.color);
  const pairText = swatches.some((s) => s.id === ac.s.textId) ? ac.s.textId! : (roles.primary.id ?? selected.id);
  const pairBg = swatches.some((s) => s.id === ac.s.bgId) ? ac.s.bgId! : (roles.background.id ?? swatches.find((s) => s.id !== pairText)!.id);
  const simulating = ac.s.vision !== 'normal' && !(view === 'palette' && tab === 'access' && ac.s.view === 'vision');
  const imageColors = ex.result?.swatches.map((x) => swatchColor(x.rgb)) ?? [];
  const stage0 =
    view !== 'palette' ? (
      <div className="absolute inset-0 bg-ft-mist/70 dark:bg-white/[0.03] p-3 sm:p-8">
        <div className="relative w-full h-full">
          {view === 'website' || view === 'dashboard' || view === 'mobile' ? (
            <PreviewComponent
              colors={
                sys.theme === 'light'
                  ? previewColors
                  : (
                      [
                        ['primary', 'primary.default'],
                        ['secondary', 'secondary.default'],
                        ['accent', 'accent.default'],
                        ['surface', 'bg.surface'],
                        ['background', 'bg.page'],
                      ] as const
                    ).map(([role, k]) => ({ role, hex: toHex(sysData.dark.get(k) ?? roles[role].color) }))
              }
              activePreview={view}
            />
          ) : (
            <Showcase kind={view} tokens={themeTokens} palette={swatches.map((s) => s.color)} text={sys.text} />
          )}
        </div>
      </div>
    ) : tab === 'editor' ? (
      <div className="absolute inset-0 bg-ft-mist/70 dark:bg-white/[0.03]">
        <Picker value={selected.color} onChange={(c) => setColor(selected.id, c)} mode={pickerMode} onMode={setPickerMode} />
      </div>
    ) : tab === 'image' && ex.active ? (
      <ImageStage picture={ex.active} region={ex.region} onRegion={ex.setRegion} tool={tool} onTool={setTool} onPick={pickColor} />
    ) : tab === 'recolor' ? (
      <div
        className="absolute inset-0 bg-ft-mist/70 dark:bg-white/[0.03]"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void rc.open(e.dataTransfer.files[0]);
        }}
      >
        <RecolorStage rc={rc} onOpen={() => recolorFile.current?.click()} />
      </div>
    ) : tab === 'shades' ? (
      <ShadesStage rows={shadeRows} cell={sh.cell} onCell={sh.setCell} />
    ) : tab === 'access' ? (
      <AccessStage ac={ac} swatches={swatches} names={shownNames} onPair={(t, b) => ac.set({ textId: t, bgId: b })} />
    ) : tab === 'gradient' ? (
      <GradientStage gs={gs} />
    ) : tab === 'compare' ? (
      <CompareStage cs={cs} swatches={swatches} names={shownNames} />
    ) : tab === 'system' ? (
      <SystemStage sys={sys} data={sysData} />
    ) : tab === 'library' ? (
      <LibraryStage lib={lib} onApply={applyLibrary} />
    ) : (
      <div className="absolute inset-0 p-3 sm:p-6 bg-ft-mist/70 dark:bg-white/[0.03]">
        <div className="relative w-full h-full">{strip}</div>
      </div>
    );

  const stage = (
    <>
      <CvdFilter vision={ac.s.vision} severity={ac.s.severity} />
      <div className="absolute inset-0" style={simulating ? { filter: 'url(#ft-cvd)' } : undefined}>
        {stage0}
      </div>
      {simulating && (
        <button type="button" onClick={() => ac.set({ vision: 'normal' })} className="absolute right-3 bottom-3 z-20 h-8 rounded-full bg-white/95 dark:bg-[#1a1a1f]/95 px-3 text-[12px] font-medium text-ft-ink dark:text-white ring-1 ring-black/10 inline-flex items-center gap-1.5" title="Stop simulating">
          <Eye className="w-3.5 h-3.5" /> {VISIONS.find((v) => v.id === ac.s.vision)!.name}
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </>
  );

  const details = (
    <>
      <ColorDetails color={selected.color} />
      <section className="mt-4">
        <h3 className="text-[15px] font-semibold text-ft-ink dark:text-white mb-1 flex items-center justify-between">
          In the previews
          {Object.keys(overrides).length > 0 && (
            <button type="button" onClick={() => commit(swatches, '', {})} className="text-[13px] font-medium text-ft-purple hover:underline">
              Auto
            </button>
          )}
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {ROLES.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={roles[r].id === selected.id}
              onClick={() => setRole(r, selected.id)}
              className={cn('h-8 rounded-lg border px-2.5 text-[13px] font-medium', roles[r].id === selected.id ? 'border-ft-purple bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet' : 'border-gray-200 text-gray-700 hover:border-gray-900 dark:border-white/15 dark:text-gray-300')}
              title={`Use this colour as the ${ROLE_NAMES[r].toLowerCase()} colour`}
            >
              {ROLE_NAMES[r]}
            </button>
          ))}
        </div>
        {tinted.length > 0 && <p className="mt-2 text-[12px] text-gray-500 dark:text-gray-400">No colour suits the {tinted.map((r) => ROLE_NAMES[r].toLowerCase()).join(' and ')}, so the previews use a soft tint of your main colour. Select a colour and pick a part to change it.</p>}
      </section>
    </>
  );

  const side = (
    <>
      <div className="hidden lg:block">{details}</div>
      <details className="lg:hidden group">
        <summary className="flex items-center gap-2 cursor-pointer list-none text-[15px] font-semibold text-ft-ink dark:text-white">
          <span className="w-6 h-6 rounded-md ring-1 ring-black/10" style={{ background: toHex(selected.color) }} />
          Colour details
          <span className="ml-auto text-[13px] font-normal text-gray-500 group-open:hidden">Show</span>
          <span className="ml-auto text-[13px] font-normal text-gray-500 hidden group-open:inline">Hide</span>
        </summary>
        <div className="mt-3">{details}</div>
      </details>
    </>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Colour Palette Generator — See It on a Real Website, Dashboard and App"
        description="Make colour palettes from 16 styles, a seed, a colour or your photos. Lock, reorder and edit colours in HEX, RGB, HSL, OKLCH, Lab, P3 and more, check contrast, and see it live on a website, dashboard and app."
      />
      <Editor
        hints="info"
        fill
        tab={tab}
        onTab={openTab}
        tabs={[
          { id: 'generate', label: 'Generate', icon: Sparkles, content: generatePanel },
          { id: 'image', label: 'Image', icon: ImageIcon, content: imagePanel },
          { id: 'editor', label: 'Editor', icon: SlidersHorizontal, content: <EditorPanel value={selected.color} onChange={(c) => setColor(selected.id, c)} /> },
          {
            id: 'recolor',
            label: 'Recolour',
            icon: Paintbrush,
            content: (
              <>
                <RecolorPanel rc={rc} imagePicture={ex.active} fileRef={recolorFile} />
                <input
                  ref={recolorFile}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    void rc.open(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </>
            ),
          },
          { id: 'shades', label: 'Shades', icon: Layers, content: <ShadesPanel sh={sh} rows={shadeRows} swatches={swatches} selected={selected} onAdd={(c) => addColors([c])} onReplace={(c) => setColor(selected.id, c)} /> },
          { id: 'access', label: 'Accessibility', icon: Eye, content: <AccessPanel ac={ac} swatches={swatches} names={shownNames} textId={pairText} bgId={pairBg} onApply={(id, c) => setColor(id, c)} /> },
          { id: 'gradient', label: 'Gradient', icon: Blend, content: <GradientPanel gs={gs} palette={swatches.map((s) => s.color)} /> },
          { id: 'compare', label: 'Compare', icon: GitCompareArrows, content: <ComparePanel cs={cs} swatches={swatches} names={shownNames} moods={MOODS} imageColors={imageColors} onRemove={remove} /> },
          { id: 'system', label: 'System', icon: LayoutGrid, content: <SystemPanel sys={sys} data={sysData} pick={selected.color} /> },
          { id: 'library', label: 'Library', icon: BookOpen, content: <LibraryPanel lib={lib} current={hexes.map((h) => h.slice(0, 7))} onApply={applyLibrary} onAddColor={(h) => addColors([parseColor(h)!])} /> },
          {
            id: 'export',
            label: 'Export',
            icon: Code2,
            content: (
              <>
                <ExportPanel data={{ names: tokenNames, colors: swatches.map((s) => s.color), title: 'FreeTool palette' }} onPng={savePng} onUse={(c) => applyColors(c)} onAdd={addColors} readable={{ fg: primary, bg: background }} swatches={swatches.map((s) => s.color)} />
                <PanelSection title="Open in another tool" hint={ex.active ? 'Your palette, and the picture from the Image tab for tools that use one, go to the tool inside this browser. Nothing is uploaded.' : 'Your palette goes to the tool inside this browser. Nothing is uploaded.'}>
                  <SendTo colors={hexes.map((h) => h.slice(0, 7).toLowerCase())} names={tokenNames} picture={ex.active ? sendPicture : null} />
                </PanelSection>
              </>
            ),
          },
        ]}
        aspect={16 / 10}
        side={side}
        sideLabel="Selected colour"
        toolbar={
          <>
            <ToolbarSegment
              label="View"
              value={view === 'palette' ? 'palette' : 'preview'}
              onChange={(v) => setView(v === 'palette' ? 'palette' : lastPreview)}
              options={[
                { value: 'palette', label: 'Palette' },
                { value: 'preview', label: 'Preview' },
              ]}
            />
            {view !== 'palette' && (
              <>
                <select
                  value={view}
                  onChange={(e) => {
                    const v = e.target.value as Exclude<View, 'palette'>;
                    setView(v);
                    setLastPreview(v);
                  }}
                  aria-label="Preview"
                  className={cn(toolbarSecondary, 'pr-8 max-w-[11rem] appearance-none bg-[length:14px] bg-[right_10px_center] bg-no-repeat')}
                  style={{ backgroundImage: "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%236b7280' stroke-width='2'><path d='m6 9 6 6 6-6'/></svg>\")" }}
                >
                  {PREVIEWS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <button type="button" onClick={() => sys.setTheme(sys.theme === 'light' ? 'dark' : 'light')} className={cn(toolbarSecondary, 'w-10 px-0')} aria-label={sys.theme === 'light' ? 'Show dark theme' : 'Show light theme'} title={sys.theme === 'light' ? 'Dark theme' : 'Light theme'}>
                  {sys.theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                </button>
              </>
            )}
            <button type="button" onClick={shuffle} className={toolbarSecondary} title="New colours: locked ones stay (Space)">
              <Shuffle className="w-4 h-4" />
              <span className="hidden 2xl:inline">Generate</span>
            </button>
            <span className="inline-flex">
              <button type="button" onClick={undo} disabled={!hist.undo} className={cn(toolbarSecondary, 'w-10 px-0 rounded-r-none')} aria-label="Undo" title="Undo (Ctrl+Z)">
                <Undo2 className="w-4 h-4" />
              </button>
              <button type="button" onClick={redo} disabled={!hist.redo} className={cn(toolbarSecondary, 'w-10 px-0 -ml-[1.5px] rounded-l-none')} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
                <Redo2 className="w-4 h-4" />
              </button>
            </span>
          </>
        }
        actions={
          <>
            <button type="button" onClick={() => void copyFormat('css')} className={toolbarSecondary} aria-label="Copy CSS" title="Copy CSS variables">
              {copied === 'css' ? <Check className="w-4 h-4" /> : <Code2 className="w-4 h-4" />}
              <span className="hidden 2xl:inline">{copied === 'css' ? 'Copied' : 'Copy CSS'}</span>
            </button>
            <button type="button" onClick={savePng} className={cn(toolbarPrimary, 'max-2xl:w-10 max-2xl:px-0')} aria-label="Download PNG card" title="Download a PNG of the palette">
              <Download className="w-4 h-4" />
              <span className="hidden 2xl:inline">Download</span>
            </button>
          </>
        }
        canvas={stage}
        footer={
          <span className="flex flex-wrap items-center gap-1.5">
            {swatches.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedId(s.id)}
                aria-label={`Select ${toHex(s.color)}`}
                aria-pressed={s.id === selected.id}
                className={cn('w-6 h-6 rounded-md ring-1 ring-black/10 transition', s.id === selected.id && 'ring-2 ring-ft-purple ring-offset-2 ring-offset-white dark:ring-offset-[#0b0b0b]')}
                style={{ background: toHex(s.color) }}
              />
            ))}
            <span className="ml-2 hidden md:inline">Space: new colours · L: lock · C: copy · ←/→: select</span>
          </span>
        }
      />
    </div>
  );
}
