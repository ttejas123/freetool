/*
 * Small helpers over @xmldom/xmldom (MIT): it works in Web Workers and Node, where the browser's
 * DOMParser is not available. Elements are matched by local name, so prefixes (w:, a:, text:…)
 * do not matter.
 */
import { DOMParser } from '@xmldom/xmldom';

export type El = Element;

export const parseXml = (text: string): Document => {
  const doc = new DOMParser({ errorHandler: { warning: () => {}, error: () => {}, fatalError: () => {} } }).parseFromString(text, 'text/xml') as unknown as Document;
  if (!doc || !doc.documentElement) throw new Error('This file has a part that is not valid XML.');
  return doc;
};

const local = (n: Node) => (n as Element).localName || (n.nodeName.includes(':') ? n.nodeName.split(':')[1] : n.nodeName);

/** Element children, optionally only those with this local name. */
export const kids = (el: El | null | undefined, name?: string): El[] => {
  const out: El[] = [];
  if (!el) return out;
  for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && (!name || local(n) === name)) out.push(n as El);
  return out;
};

export const kid = (el: El | null | undefined, name: string): El | null => {
  if (!el) return null;
  for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && local(n) === name) return n as El;
  return null;
};

/** The first element at this path of local names. */
export const path = (el: El | null | undefined, ...names: string[]): El | null => {
  let cur: El | null = el ?? null;
  for (const n of names) cur = kid(cur, n);
  return cur;
};

/** All descendants with this local name, in document order. */
export const all = (el: El | null | undefined, name: string): El[] => {
  const out: El[] = [];
  const walk = (e: El) => {
    for (let n = e.firstChild; n; n = n.nextSibling)
      if (n.nodeType === 1) {
        if (local(n) === name) out.push(n as El);
        walk(n as El);
      }
  };
  if (el) walk(el);
  return out;
};

/** An attribute by local name (w:val, r:id, val…). */
export const attr = (el: El | null | undefined, name: string): string | null => {
  if (!el) return null;
  const attrs = el.attributes;
  for (let i = 0; i < attrs.length; i++) {
    const a = attrs[i];
    const ln = a.localName || (a.name.includes(':') ? a.name.split(':')[1] : a.name);
    if (ln === name) return a.value;
  }
  return null;
};

/** An attribute with this exact qualified name (for names like r:id vs w:id). */
export const qattr = (el: El | null | undefined, qname: string): string | null => (el && el.hasAttribute(qname) ? el.getAttribute(qname) : null);

export const num = (v: string | null | undefined, fallback = 0) => {
  if (v === null || v === undefined || v === '') return fallback;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
};

export const localName = local;

/** Text content of an element. */
export const text = (el: El | null | undefined) => (el ? (el.textContent ?? '') : '');

/** Image type from the first bytes. */
export const sniffImage = (b: Uint8Array): string => {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57) return 'image/webp';
  if ((b[0] === 0x49 && b[1] === 0x49) || (b[0] === 0x4d && b[1] === 0x4d)) return 'image/tiff';
  if (b[0] === 0x01 && b[1] === 0x00 && b[2] === 0x00 && b[3] === 0x00) return 'image/emf';
  if ((b[0] === 0xd7 && b[1] === 0xcd) || (b[0] === 0x01 && b[1] === 0x00 && b[2] === 0x09)) return 'image/wmf';
  const head = new TextDecoder().decode(b.subarray(0, 256)).trimStart();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml';
  return 'application/octet-stream';
};

/** Pixel size of a PNG, JPEG, GIF, WebP or BMP picture; null when it cannot be read. */
export const imageSize = (im: { bytes: Uint8Array }): { w: number; h: number } | null => {
  const b = im.bytes;
  if (b.length < 30) return null;
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const l16 = (i: number) => b[i] | (b[i + 1] << 8);
  const l24 = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const l32 = (i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
  if (b[0] === 0x89 && b[1] === 0x50) return { w: ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0, h: ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0 };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: u16(i + 5), w: u16(i + 7) };
      i += 2 + u16(i + 2);
    }
    return null;
  }
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { w: l16(6), h: l16(8) };
  if (b[0] === 0x42 && b[1] === 0x4d) return { w: l32(18), h: Math.abs(l32(22) | 0) };
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) {
    const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (kind === 'VP8 ') return { w: l16(26) & 0x3fff, h: l16(28) & 0x3fff };
    if (kind === 'VP8L') return { w: 1 + (l16(21) & 0x3fff), h: 1 + (((l32(21) >>> 14) & 0x3fff) >>> 0) };
    if (kind === 'VP8X') return { w: 1 + l24(24), h: 1 + l24(27) };
  }
  return null;
};

/** Named colours used by Word highlighting and HTML. */
export const NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  blue: '#0000ff',
  cyan: '#00ffff',
  green: '#00ff00',
  magenta: '#ff00ff',
  red: '#ff0000',
  yellow: '#ffff00',
  white: '#ffffff',
  darkblue: '#000080',
  darkcyan: '#008080',
  darkgreen: '#008000',
  darkmagenta: '#800080',
  darkred: '#800000',
  darkyellow: '#808000',
  darkgray: '#808080',
  lightgray: '#c0c0c0',
  gray: '#808080',
  grey: '#808080',
  orange: '#ffa500',
  purple: '#800080',
  navy: '#000080',
  teal: '#008080',
  maroon: '#800000',
  olive: '#808000',
  silver: '#c0c0c0',
  lime: '#00ff00',
  aqua: '#00ffff',
  fuchsia: '#ff00ff',
};

/** #rrggbb from "FF0000", "#f00", "red", "rgb(255,0,0)"; null for auto/none/invalid. */
export const toHex = (v: string | null | undefined): string | null => {
  if (!v) return null;
  const s = v.trim().toLowerCase();
  if (!s || s === 'auto' || s === 'none' || s === 'transparent') return null;
  if (NAMED_COLORS[s]) return NAMED_COLORS[s];
  let m = /^#?([0-9a-f]{6})$/.exec(s);
  if (m) return `#${m[1]}`;
  m = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`;
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(s);
  if (m) return `#${[m[1], m[2], m[3]].map((x) => Math.min(255, Number(x)).toString(16).padStart(2, '0')).join('')}`;
  return null;
};
