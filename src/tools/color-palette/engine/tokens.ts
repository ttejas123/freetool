/*
 * Design system: semantic colour tokens (surfaces, text, borders, brand, states, focus, disabled,
 * success / warning / error / info) for a light and a dark theme, built on 50–950 scales of the
 * palette. Tokens point at a scale step, a fixed colour, another token, or "readable text on" a
 * token. Includes WCAG checks and exports (CSS, DTCG JSON, Tokens Studio JSON, Tailwind 4).
 */
import { bestText, contrast } from './contrast';
import { cssColor, formatColor, toHex } from './format';
import { neutralScale, semanticScale, tonalScale, type Scale } from './scales';
import { convert, type Color } from './spaces';

export type Theme = 'light' | 'dark';
export const SCALE_KEYS = ['primary', 'secondary', 'accent', 'neutral', 'success', 'warning', 'error', 'info'] as const;
export type ScaleKey = (typeof SCALE_KEYS)[number];
export type TokenValue = { kind: 'step'; scale: ScaleKey; step: number } | { kind: 'color'; color: Color } | { kind: 'ref'; token: string } | { kind: 'text-on'; token: string };
export interface Token {
  /** Stable id (previews use it). */
  key: string;
  /** Exported name, dots make groups: "text.muted". */
  name: string;
  light: TokenValue;
  dark: TokenValue;
}
export type Scales = Record<ScaleKey, Scale>;

export const buildScales = (primary: Color, secondary: Color, accent: Color, harmony = 0.2): Scales => ({
  primary: tonalScale(primary),
  secondary: tonalScale(secondary),
  accent: tonalScale(accent),
  neutral: neutralScale(primary, 0.3),
  success: semanticScale('success', primary, harmony),
  warning: semanticScale('warning', primary, harmony),
  error: semanticScale('error', primary, harmony),
  info: semanticScale('info', primary, harmony),
});

const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const at = (s: Scale, step: number) => s.colors[STEPS.indexOf(step)] ?? s.colors[5];
const step = (scale: ScaleKey, n: number): TokenValue => ({ kind: 'step', scale, step: n });
const WHITE_V: TokenValue = { kind: 'color', color: convert({ space: 'srgb', coords: [1, 1, 1], alpha: 1 }, 'oklch') };

/** First step from `from` moving darker (+1) or lighter (−1) that reaches `ratio` against `bg`. */
const pick = (scales: Scales, scale: ScaleKey, from: number, dir: 1 | -1, bg: Color, ratio: number) => {
  let i = STEPS.indexOf(from);
  for (; i >= 0 && i < STEPS.length; i += dir) if (contrast(scales[scale].colors[i], bg) >= ratio) return STEPS[i];
  return dir > 0 ? 950 : 50;
};
const anchorStep = (s: Scale) => STEPS[s.anchor >= 0 ? s.anchor : 5];
const shift = (n: number, by: number) => STEPS[Math.min(10, Math.max(0, STEPS.indexOf(n) + by))];

/** The starting token set for these scales. */
export const defaultTokens = (scales: Scales): Token[] => {
  const pageL = at(scales.neutral, 50);
  const pageD = at(scales.neutral, 950);
  // dark cards (neutral 900) are lighter than the dark page, so light text has less contrast there
  const cardD = at(scales.neutral, 900);
  const t = (key: string, light: TokenValue, dark: TokenValue): Token => ({ key, name: key, light, dark });
  const brand = (k: 'primary' | 'secondary' | 'accent') => {
    const l = anchorStep(scales[k]);
    const d = contrast(at(scales[k], l), pageD) >= 3 ? l : pick(scales, k, l, -1, pageD, 3);
    return { l, d };
  };
  const p = brand('primary');
  const s = brand('secondary');
  const a = brand('accent');
  const out: Token[] = [
    t('bg.page', step('neutral', 50), step('neutral', 950)),
    t('bg.surface', WHITE_V, step('neutral', 900)),
    t('bg.subtle', step('neutral', 100), step('neutral', 800)),
    t('text.default', step('neutral', 900), step('neutral', 50)),
    t('text.muted', step('neutral', pick(scales, 'neutral', 500, 1, pageL, 4.6)), step('neutral', pick(scales, 'neutral', 500, -1, cardD, 4.6))),
    t('text.link', step('primary', pick(scales, 'primary', p.l, 1, pageL, 4.5)), step('primary', pick(scales, 'primary', p.d, -1, pageD, 4.5))),
    t('border.default', step('neutral', 200), step('neutral', 800)),
    t('border.strong', step('neutral', pick(scales, 'neutral', 400, 1, pageL, 3)), step('neutral', pick(scales, 'neutral', 600, -1, cardD, 3))),
    t('primary.default', step('primary', p.l), step('primary', p.d)),
    t('primary.hover', step('primary', shift(p.l, 1)), step('primary', shift(p.d, -1))),
    t('primary.active', step('primary', shift(p.l, 2)), step('primary', shift(p.d, -2))),
    t('primary.subtle', step('primary', 50), step('primary', 950)),
    t('primary.on', { kind: 'text-on', token: 'primary.default' }, { kind: 'text-on', token: 'primary.default' }),
    t('secondary.default', step('secondary', s.l), step('secondary', s.d)),
    t('secondary.hover', step('secondary', shift(s.l, 1)), step('secondary', shift(s.d, -1))),
    t('secondary.on', { kind: 'text-on', token: 'secondary.default' }, { kind: 'text-on', token: 'secondary.default' }),
    t('accent.default', step('accent', a.l), step('accent', a.d)),
    t('accent.on', { kind: 'text-on', token: 'accent.default' }, { kind: 'text-on', token: 'accent.default' }),
    t('focus.ring', step('primary', pick(scales, 'primary', 500, 1, pageL, 3)), step('primary', pick(scales, 'primary', 400, -1, pageD, 3))),
    t('disabled.bg', step('neutral', 100), step('neutral', 800)),
    t('disabled.text', step('neutral', 400), step('neutral', 600)),
  ];
  for (const k of ['success', 'warning', 'error', 'info'] as const) {
    const subL = at(scales[k], 50);
    const subD = at(scales[k], 950);
    out.push(
      t(`${k}.default`, step(k, pick(scales, k, 600, 1, pageL, 3)), step(k, pick(scales, k, 400, -1, pageD, 3))),
      t(`${k}.subtle`, step(k, 50), step(k, 950)),
      t(`${k}.text`, step(k, pick(scales, k, 700, 1, subL, 4.5)), step(k, pick(scales, k, 300, -1, subD, 4.5))),
    );
  }
  return out;
};

/** Every token's colour for a theme (references followed; loops resolve to grey). */
export const resolveTokens = (tokens: Token[], scales: Scales, theme: Theme) => {
  const byKey = new Map(tokens.map((t) => [t.key, t]));
  const out = new Map<string, Color>();
  const grey = convert({ space: 'srgb', coords: [0.5, 0.5, 0.5], alpha: 1 }, 'oklch');
  const get = (key: string, seen: Set<string>): Color => {
    if (out.has(key)) return out.get(key)!;
    const t = byKey.get(key);
    if (!t || seen.has(key)) return grey;
    seen.add(key);
    const v = t[theme];
    const c = v.kind === 'step' ? at(scales[v.scale], v.step) : v.kind === 'color' ? v.color : v.kind === 'ref' ? get(v.token, seen) : bestText(get(v.token, seen));
    out.set(key, c);
    return c;
  };
  tokens.forEach((t) => get(t.key, new Set()));
  return out;
};

export interface Check {
  label: string;
  fg: string;
  bg: string;
  ratio: number;
}
export const CHECKS: Check[] = [
  { label: 'Body text on page', fg: 'text.default', bg: 'bg.page', ratio: 4.5 },
  { label: 'Body text on cards', fg: 'text.default', bg: 'bg.surface', ratio: 4.5 },
  { label: 'Muted text on cards', fg: 'text.muted', bg: 'bg.surface', ratio: 4.5 },
  { label: 'Links', fg: 'text.link', bg: 'bg.page', ratio: 4.5 },
  { label: 'Primary button text', fg: 'primary.on', bg: 'primary.default', ratio: 4.5 },
  { label: 'Primary button hover', fg: 'primary.on', bg: 'primary.hover', ratio: 4.5 },
  { label: 'Secondary button text', fg: 'secondary.on', bg: 'secondary.default', ratio: 4.5 },
  { label: 'Primary button edge', fg: 'primary.default', bg: 'bg.page', ratio: 3 },
  { label: 'Focus ring', fg: 'focus.ring', bg: 'bg.page', ratio: 3 },
  { label: 'Input borders', fg: 'border.strong', bg: 'bg.surface', ratio: 3 },
  { label: 'Success message', fg: 'success.text', bg: 'success.subtle', ratio: 4.5 },
  { label: 'Warning message', fg: 'warning.text', bg: 'warning.subtle', ratio: 4.5 },
  { label: 'Error message', fg: 'error.text', bg: 'error.subtle', ratio: 4.5 },
  { label: 'Info message', fg: 'info.text', bg: 'info.subtle', ratio: 4.5 },
];

export const runChecks = (tokens: Token[], scales: Scales, theme: Theme) => {
  const r = resolveTokens(tokens, scales, theme);
  const has = new Set(tokens.map((t) => t.key));
  return CHECKS.filter((c) => has.has(c.fg) && has.has(c.bg)).map((c) => {
    const v = contrast(r.get(c.fg)!, r.get(c.bg)!);
    return { ...c, value: v, pass: v >= c.ratio };
  });
};

/** Moves a failing token (fg) to the nearest step of its scale that passes, if it uses a step. */
export const fixToken = (tokens: Token[], scales: Scales, theme: Theme, check: Check): Token[] => {
  const r = resolveTokens(tokens, scales, theme);
  const tok = tokens.find((t) => t.key === check.fg);
  const v = tok?.[theme];
  if (!tok || !v || v.kind !== 'step') return tokens;
  const bg = r.get(check.bg)!;
  const i0 = STEPS.indexOf(v.step);
  const order = STEPS.map((_, i) => i).sort((a, b) => Math.abs(a - i0) - Math.abs(b - i0));
  const best = order.find((i) => contrast(scales[v.scale].colors[i], bg) >= check.ratio);
  if (best === undefined) return tokens;
  return tokens.map((t) => (t.key === tok.key ? { ...t, [theme]: { ...v, step: STEPS[best] } } : t));
};

/* ---------- names and exports ---------- */

export const cleanName = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[-.]+|[-.]+$/g, '') || 'token';
const cssVar = (name: string) => `--${name.replace(/\./g, '-')}`;
const primName = (scale: ScaleKey, n: number) => `${scale}-${n}`;

const valueCss = (v: TokenValue, tokens: Token[], theme: Theme, resolved: Map<string, Color>, key: string, prefix = '--') => {
  if (v.kind === 'step') return `var(${prefix}${primName(v.scale, v.step)})`;
  if (v.kind === 'ref') {
    const t = tokens.find((x) => x.key === v.token);
    return t ? `var(${cssVar(t.name)})` : cssColor(resolved.get(key)!);
  }
  return cssColor(resolved.get(key)!);
};

/** CSS custom properties: primitives, then light tokens, then dark (system setting and [data-theme]). */
export const tokensCss = (tokens: Token[], scales: Scales) => {
  const used = usedSteps(tokens);
  const prim = SCALE_KEYS.flatMap((k) => STEPS.filter((n) => used.has(`${k}-${n}`)).map((n) => `  --${primName(k, n)}: ${cssColor(at(scales[k], n))};`));
  const block = (theme: Theme, indent: string) => {
    const r = resolveTokens(tokens, scales, theme);
    return tokens.map((t) => `${indent}${cssVar(t.name)}: ${valueCss(t[theme], tokens, theme, r, t.key)};`).join('\n');
  };
  return `:root {\n${prim.join('\n')}\n\n${block('light', '  ')}\n}\n\n@media (prefers-color-scheme: dark) {\n  :root:not([data-theme="light"]) {\n${block('dark', '    ')}\n  }\n}\n\n[data-theme="dark"] {\n${block('dark', '  ')}\n}\n`;
};

const usedSteps = (tokens: Token[]) => {
  const s = new Set<string>();
  tokens.forEach((t) => [t.light, t.dark].forEach((v) => v.kind === 'step' && s.add(`${v.scale}-${v.step}`)));
  return s;
};

const nest = (obj: Record<string, unknown>, path: string[], leaf: unknown) => {
  let o = obj;
  path.slice(0, -1).forEach((p) => {
    o[p] = (o[p] as Record<string, unknown>) ?? {};
    o = o[p] as Record<string, unknown>;
  });
  o[path[path.length - 1]] = leaf;
};

/** W3C Design Tokens (DTCG) JSON: primitives plus light and dark sets with references. */
export const tokensDtcg = (tokens: Token[], scales: Scales, studio = false) => {
  const T = studio ? 'type' : '$type';
  const V = studio ? 'value' : '$value';
  const root: Record<string, unknown> = {};
  const prim: Record<string, unknown> = {};
  SCALE_KEYS.forEach((k) => STEPS.forEach((n) => nest(prim, [k, String(n)], { [T]: 'color', [V]: toHex(at(scales[k], n)) })));
  root.primitives = prim;
  for (const theme of ['light', 'dark'] as Theme[]) {
    const r = resolveTokens(tokens, scales, theme);
    const set: Record<string, unknown> = {};
    tokens.forEach((t) => {
      const v = t[theme];
      const ref = (p: string) => (studio ? `{${p}}` : `{primitives.${p}}`);
      const target = tokens.find((x) => v.kind === 'ref' && x.key === v.token);
      const value = v.kind === 'step' ? ref(`${v.scale}.${v.step}`) : target ? `{${studio ? '' : theme + '.'}${target.name}}` : toHex(r.get(t.key)!);
      nest(set, t.name.split('.'), { [T]: 'color', [V]: value });
    });
    root[theme] = set;
  }
  if (studio) root.$metadata = { tokenSetOrder: ['primitives', 'light', 'dark'] };
  return JSON.stringify(root, null, 2);
};

/** Tailwind CSS 4: primitives in @theme, semantic tokens as variables that switch with the theme. */
export const tokensTailwind4 = (tokens: Token[], scales: Scales) => {
  const used = usedSteps(tokens);
  const prim = SCALE_KEYS.flatMap((k) => STEPS.filter((n) => used.has(`${k}-${n}`)).map((n) => `  --color-${primName(k, n)}: ${formatColor(at(scales[k], n), 'oklch')};`));
  const block = (theme: Theme) => {
    const r = resolveTokens(tokens, scales, theme);
    return tokens.map((t) => `  ${cssVar(t.name)}: ${valueCss(t[theme], tokens, theme, r, t.key, '--color-')};`).join('\n');
  };
  return `@import "tailwindcss";\n\n@theme {\n${prim.join('\n')}\n}\n\n:root {\n${block('light')}\n}\n\n[data-theme="dark"] {\n${block('dark')}\n}\n\n@theme inline {\n${tokens.map((t) => `  --color-${t.name.replace(/\./g, '-')}: var(${cssVar(t.name)});`).join('\n')}\n}\n`;
};
