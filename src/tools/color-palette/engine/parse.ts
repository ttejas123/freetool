/*
 * Parses colour text: hex (#rgb, #rgba, #rrggbb, #rrggbbaa, with or without #), the CSS named
 * colours, and rgb(a), hsl(a), hwb, lab, lch, oklab, oklch and color() in modern or legacy
 * (comma) syntax, with "none", percentages and angle units. Also hsv() and cmyk() for convenience.
 * It only reads text: nothing is ever evaluated.
 */
import { NAMED } from './names';
import { color, type Color, type Space } from './spaces';

const HEX = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export const parseHex = (s: string): Color | null => {
  const m = HEX.exec(s.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length <= 4) h = [...h].map((c) => c + c).join('');
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
  return color('srgb', [n(0), n(2), n(4)], h.length === 8 ? n(6) : 1);
};

type Unit = 'num' | 'pct' | 'angle' | 'none';
interface Tok {
  v: number;
  u: Unit;
}
const token = (raw: string): Tok | null => {
  const s = raw.trim().toLowerCase();
  if (s === 'none') return { v: NaN, u: 'none' };
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg|rad|grad|turn)?$/.exec(s);
  if (!m) return null;
  const v = parseFloat(m[1]);
  if (!Number.isFinite(v)) return null;
  switch (m[2]) {
    case '%':
      return { v, u: 'pct' };
    case 'deg':
      return { v, u: 'angle' };
    case 'rad':
      return { v: (v * 180) / Math.PI, u: 'angle' };
    case 'grad':
      return { v: v * 0.9, u: 'angle' };
    case 'turn':
      return { v: v * 360, u: 'angle' };
    default:
      return { v, u: 'num' };
  }
};

/** Number for a channel: percentages are scaled so 100% = `full`. */
const num = (t: Tok, full: number) => (t.u === 'none' ? NaN : t.u === 'pct' ? (t.v / 100) * full : t.v);
const hue = (t: Tok) => (t.u === 'pct' ? NaN : t.v);
const alphaOf = (t?: Tok) => (t ? Math.min(1, Math.max(0, t.u === 'pct' ? t.v / 100 : Number.isNaN(t.v) ? 0 : t.v)) : 1);
const z = (v: number) => (Number.isNaN(v) ? 0 : v);

const COLOR_SPACES: Record<string, Space> = { srgb: 'srgb', 'srgb-linear': 'srgb-linear', 'display-p3': 'display-p3', xyz: 'xyz-d65', 'xyz-d65': 'xyz-d65', 'xyz-d50': 'xyz-d50' };

export const parseColor = (input: string): Color | null => {
  const s = input.trim().toLowerCase();
  if (!s) return null;
  if (s === 'transparent') return color('srgb', [0, 0, 0], 0);
  if (NAMED[s]) return parseHex(NAMED[s]);
  const hex = parseHex(s);
  if (hex) return hex;
  const m = /^([a-z0-9-]+)\(\s*(.*?)\s*\)$/.exec(s);
  if (!m) return null;
  const fn = m[1];
  let body = m[2];
  let space: string | null = null;
  if (fn === 'color') {
    const sp = /^([a-z0-9-]+)\s+(.*)$/.exec(body);
    if (!sp || !COLOR_SPACES[sp[1]]) return null;
    space = sp[1];
    body = sp[2];
  }
  // split "a b c / alpha" or legacy "a, b, c, alpha"
  let parts: string[];
  let alphaRaw: string | undefined;
  if (body.includes(',')) {
    parts = body.split(',').map((p) => p.trim());
    if (parts.length === 4 && fn !== 'cmyk') alphaRaw = parts.pop();
  } else {
    const [main, a, extra] = body.split('/');
    if (extra !== undefined) return null;
    parts = main.trim().split(/\s+/);
    alphaRaw = a?.trim();
  }
  const toks = parts.map(token);
  if (toks.some((t) => !t)) return null;
  const T = toks as Tok[];
  const A = alphaRaw !== undefined ? token(alphaRaw) : undefined;
  if (A === null) return null;
  const alpha = alphaOf(A);

  if (fn === 'cmyk') {
    if (T.length !== 4) return null;
    const [c, mm, y, k] = T.map((t) => z(num(t, 1)));
    return color('srgb', [(1 - c) * (1 - k), (1 - mm) * (1 - k), (1 - y) * (1 - k)], alpha);
  }
  if (T.length !== 3) return null;
  const [a, b, c] = T;
  switch (fn) {
    case 'rgb':
    case 'rgba':
      return color('srgb', [z(num(a, 255)) / 255, z(num(b, 255)) / 255, z(num(c, 255)) / 255], alpha);
    case 'hsl':
    case 'hsla':
      return color('hsl', [hue(a), z(num(b, 100)), z(num(c, 100))], alpha);
    case 'hwb':
      return color('hwb', [hue(a), z(num(b, 100)), z(num(c, 100))], alpha);
    case 'hsv':
    case 'hsb':
      return color('hsv', [hue(a), z(num(b, 100)), z(num(c, 100))], alpha);
    case 'lab':
      return color('lab', [z(num(a, 100)), z(num(b, 125)), z(num(c, 125))], alpha);
    case 'lch':
      return color('lch', [z(num(a, 100)), z(num(b, 150)), hue(c)], alpha);
    case 'oklab':
      return color('oklab', [z(num(a, 1)), z(num(b, 0.4)), z(num(c, 0.4))], alpha);
    case 'oklch':
      return color('oklch', [z(num(a, 1)), z(num(b, 0.4)), hue(c)], alpha);
    case 'color':
      return color(COLOR_SPACES[space!], [z(num(a, 1)), z(num(b, 1)), z(num(c, 1))], alpha);
  }
  return null;
};

/**
 * Finds colours in pasted text (CSS variables, SCSS, JSON, Tailwind configs...). Only reads the
 * text with patterns; never runs it. Returns each colour with the name it was given, if any.
 */
export const findColors = (text: string, max = 200) => {
  const out: { name: string | null; value: string; color: Color }[] = [];
  const seen = new Set<string>();
  const re = /(?:(--?[\w-]+|\$[\w-]+|["']?[\w.-]+["']?)\s*[:=]\s*["']?)?(#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\))/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text.slice(0, 500000))) && out.length < max) {
    const c = parseColor(m[2]);
    if (!c) continue;
    const name = m[1] ? m[1].replace(/^["']|["']$/g, '') : null;
    const key = `${name}|${m[2].toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, value: m[2], color: c });
  }
  return out;
};
