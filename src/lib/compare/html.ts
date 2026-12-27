/*
 * HTML comparison on the parsed document (parse5, the HTML standard's parsing rules): elements
 * added and removed, attribute, class and inline-style changes, text changes, links, image
 * sources, SEO tags and accessibility attributes.
 *
 * Previews are built by `sanitizeHtml`: scripts, frames, plugins, event handlers, javascript: and
 * data:text URLs, <base> and meta refresh are removed, and a Content-Security-Policy that blocks
 * every network request (unless images are allowed) is added. The preview iframe is also
 * sandboxed without scripts, so markup can never run code here.
 */
import { diffArrays } from 'diff';

type P5Node = {
  nodeName: string;
  tagName?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: P5Node[];
  value?: string;
  data?: string;
  content?: P5Node;
  sourceCodeLocation?: { startLine: number } | null;
  parentNode?: P5Node | null;
};

export interface HtmlChange {
  kind: 'element added' | 'element removed' | 'attribute' | 'class' | 'style' | 'text' | 'link' | 'image' | 'seo' | 'accessibility';
  /** CSS-like path: html > body > div#main > p:nth-of-type(2) */
  path: string;
  name?: string;
  from?: string;
  to?: string;
  lineA?: number;
  lineB?: number;
}

export interface HtmlDiff {
  changes: HtmlChange[];
  counts: Record<HtmlChange['kind'], number>;
  seo: { name: string; from?: string; to?: string }[];
  equal: boolean;
  truncated: boolean;
}

const A11Y = /^(?:aria-[\w-]+|role|alt|lang|tabindex|title|for|scope|headers|accesskey|autocomplete)$/;
const URL_ATTRS: Record<string, 'link' | 'image'> = { href: 'link', src: 'image', srcset: 'image', poster: 'image', action: 'link', 'xlink:href': 'link' };
const VOID_TEXT = new Set(['script', 'style', 'template']);

const load = async () => (await import('parse5')) as unknown as { parse: (html: string, o?: unknown) => P5Node; serialize: (n: P5Node) => string };

const isEl = (n: P5Node) => !!n.tagName;
const attrsOf = (n: P5Node) => new Map((n.attrs ?? []).map((a) => [a.name, a.value]));
const children = (n: P5Node) => (n.tagName === 'template' && n.content ? n.content.childNodes : n.childNodes) ?? [];

const elLabel = (n: P5Node, idx: number, sameTag: number) => {
  const at = attrsOf(n);
  const id = at.get('id');
  if (id) return `${n.tagName}#${id}`;
  return sameTag > 1 ? `${n.tagName}:nth-of-type(${idx})` : n.tagName!;
};

/** Text of a node and its descendants, spaces collapsed. */
const textOf = (n: P5Node, depth = 0): string => {
  if (depth > 200) return '';
  if (n.nodeName === '#text') return n.value ?? '';
  if (n.tagName && VOID_TEXT.has(n.tagName)) return '';
  return children(n)
    .map((c) => textOf(c, depth + 1))
    .join('');
};

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

const styleMap = (s: string) =>
  new Map(
    s
      .split(';')
      .map((d) => d.split(':'))
      .filter((p) => p.length >= 2 && p[0].trim())
      .map((p) => [p[0].trim().toLowerCase(), p.slice(1).join(':').trim()] as [string, string]),
  );

/** Signature used to align sibling elements: tag plus id, or tag plus the first class. */
const sig = (n: P5Node) => {
  if (!isEl(n)) return n.nodeName === '#text' ? `#text` : n.nodeName;
  const at = attrsOf(n);
  return `${n.tagName}${at.get('id') ? '#' + at.get('id') : ''}${at.get('name') ? '[' + at.get('name') + ']' : ''}`;
};

/** SEO-relevant tags of a document: title, meta description and robots, canonical, Open Graph, Twitter, h1. */
const seoOf = (doc: P5Node): Map<string, string> => {
  const out = new Map<string, string>();
  const h1: string[] = [];
  const walk = (n: P5Node, depth = 0) => {
    if (depth > 300) return;
    if (n.tagName === 'title') out.set('title', squash(textOf(n)));
    if (n.tagName === 'meta') {
      const a = attrsOf(n);
      const key = a.get('name') ?? a.get('property') ?? a.get('itemprop') ?? (a.has('charset') ? 'charset' : a.get('http-equiv') ? `http-equiv ${a.get('http-equiv')}` : null);
      if (key) out.set(`meta ${key.toLowerCase()}`, a.get('content') ?? a.get('charset') ?? '');
    }
    if (n.tagName === 'link') {
      const a = attrsOf(n);
      const rel = (a.get('rel') ?? '').toLowerCase();
      if (rel === 'canonical' || rel === 'alternate' || rel === 'amphtml' || rel === 'manifest' || rel === 'icon') out.set(`link ${rel}${a.get('hreflang') ? ' ' + a.get('hreflang') : ''}`, a.get('href') ?? '');
    }
    if (n.tagName === 'html') {
      const lang = attrsOf(n).get('lang');
      if (lang !== undefined) out.set('html lang', lang);
    }
    if (n.tagName === 'h1') h1.push(squash(textOf(n)));
    for (const c of children(n)) walk(c, depth + 1);
  };
  walk(doc);
  if (h1.length) out.set('h1', h1.join(' | '));
  return out;
};

const MAX_CHANGES = 20_000;

export const compareHtml = async (a: string, b: string): Promise<HtmlDiff> => {
  const { parse } = await load();
  const da = parse(a, { sourceCodeLocationInfo: true });
  const db = parse(b, { sourceCodeLocationInfo: true });
  const changes: HtmlChange[] = [];
  let truncated = false;
  const push = (c: HtmlChange) => {
    if (changes.length >= MAX_CHANGES) truncated = true;
    else changes.push(c);
  };
  const line = (n: P5Node) => n.sourceCodeLocation?.startLine;

  const compareAttrs = (x: P5Node, y: P5Node, path: string) => {
    const ax = attrsOf(x);
    const ay = attrsOf(y);
    for (const name of new Set([...ax.keys(), ...ay.keys()])) {
      const from = ax.get(name);
      const to = ay.get(name);
      if (from === to) continue;
      if (name === 'class') {
        const cx = new Set((from ?? '').split(/\s+/).filter(Boolean));
        const cy = new Set((to ?? '').split(/\s+/).filter(Boolean));
        const removed = [...cx].filter((c) => !cy.has(c));
        const added = [...cy].filter((c) => !cx.has(c));
        if (removed.length || added.length) push({ kind: 'class', path, name: 'class', from: removed.join(' ') || undefined, to: added.join(' ') || undefined, lineA: line(x), lineB: line(y) });
        continue;
      }
      if (name === 'style') {
        const sx = styleMap(from ?? '');
        const sy = styleMap(to ?? '');
        for (const p of new Set([...sx.keys(), ...sy.keys()])) if (sx.get(p) !== sy.get(p)) push({ kind: 'style', path, name: p, from: sx.get(p), to: sy.get(p), lineA: line(x), lineB: line(y) });
        continue;
      }
      const kind = URL_ATTRS[name] ? (x.tagName === 'img' || x.tagName === 'source' || x.tagName === 'video' || name === 'srcset' || name === 'poster' ? 'image' : URL_ATTRS[name]) : A11Y.test(name) ? 'accessibility' : 'attribute';
      push({ kind, path, name, from, to, lineA: line(x), lineB: line(y) });
    }
  };

  const walk = (x: P5Node, y: P5Node, path: string, depth: number) => {
    if (depth > 300 || truncated) return;
    compareAttrs(x, y, path);
    const kx = children(x).filter((c) => isEl(c) || (c.nodeName === '#text' && squash(c.value ?? '')));
    const ky = children(y).filter((c) => isEl(c) || (c.nodeName === '#text' && squash(c.value ?? '')));
    const parts = diffArrays(kx.map(sig), ky.map(sig), { timeout: 2000 }) ?? [{ value: kx.map(sig), removed: true, added: false, count: kx.length }, { value: ky.map(sig), added: true, removed: false, count: ky.length }];
    let ix = 0;
    let iy = 0;
    const tagCount = (list: P5Node[], tag: string) => list.filter((c) => c.tagName === tag).length;
    const nth = (list: P5Node[], n: P5Node) => list.filter((c) => c.tagName === n.tagName).indexOf(n) + 1;
    const childPath = (list: P5Node[], n: P5Node) => (isEl(n) ? `${path} > ${elLabel(n, nth(list, n), tagCount(list, n.tagName!))}` : path);
    const pair = (cx: P5Node, cy: P5Node) => {
      if (isEl(cx) && isEl(cy)) {
        if (cx.tagName && VOID_TEXT.has(cx.tagName)) {
          const tx = squash(children(cx).map((t) => t.value ?? '').join(''));
          const ty = squash(children(cy).map((t) => t.value ?? '').join(''));
          compareAttrs(cx, cy, childPath(ky, cy));
          if (tx !== ty) push({ kind: 'text', path: childPath(ky, cy), name: `<${cx.tagName}> content`, from: tx.slice(0, 500), to: ty.slice(0, 500), lineA: line(cx), lineB: line(cy) });
          return;
        }
        walk(cx, cy, childPath(ky, cy), depth + 1);
      } else if (cx.nodeName === '#text' && cy.nodeName === '#text') {
        const tx = squash(cx.value ?? '');
        const ty = squash(cy.value ?? '');
        if (tx !== ty) push({ kind: 'text', path, from: tx, to: ty, lineA: line(cx) ?? line(x), lineB: line(cy) ?? line(y) });
      }
    };
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      const n = part.count ?? part.value.length;
      if (!part.added && !part.removed) {
        for (let k = 0; k < n; k++) pair(kx[ix++], ky[iy++]);
        continue;
      }
      const next = parts[p + 1];
      if (part.removed && next?.added) {
        // same-tag elements on both sides pair up as changes; the rest are added or removed
        const rem = kx.slice(ix, ix + n);
        const add = ky.slice(iy, iy + (next.count ?? next.value.length));
        ix += rem.length;
        iy += add.length;
        p++;
        const used = new Set<number>();
        for (const r of rem) {
          const j = add.findIndex((c, k) => !used.has(k) && (c.tagName ?? c.nodeName) === (r.tagName ?? r.nodeName));
          if (j >= 0) {
            used.add(j);
            pair(r, add[j]);
          } else push(isEl(r) ? { kind: 'element removed', path: childPath(kx, r), name: r.tagName, from: squash(textOf(r)).slice(0, 200), lineA: line(r) } : { kind: 'text', path, from: squash(r.value ?? ''), lineA: line(r) });
        }
        add.forEach((c, k) => {
          if (!used.has(k)) push(isEl(c) ? { kind: 'element added', path: childPath(ky, c), name: c.tagName, to: squash(textOf(c)).slice(0, 200), lineB: line(c) } : { kind: 'text', path, to: squash(c.value ?? ''), lineB: line(c) });
        });
        continue;
      }
      for (let k = 0; k < n; k++) {
        if (part.removed) {
          const r = kx[ix++];
          push(isEl(r) ? { kind: 'element removed', path: childPath(kx, r), name: r.tagName, from: squash(textOf(r)).slice(0, 200), lineA: line(r) } : { kind: 'text', path, from: squash(r.value ?? ''), lineA: line(r) });
        } else {
          const c = ky[iy++];
          push(isEl(c) ? { kind: 'element added', path: childPath(ky, c), name: c.tagName, to: squash(textOf(c)).slice(0, 200), lineB: line(c) } : { kind: 'text', path, to: squash(c.value ?? ''), lineB: line(c) });
        }
      }
    }
  };
  const htmlA = children(da).find((n) => n.tagName === 'html') ?? da;
  const htmlB = children(db).find((n) => n.tagName === 'html') ?? db;
  walk(htmlA, htmlB, 'html', 0);

  const sa = seoOf(da);
  const sb = seoOf(db);
  const seo: HtmlDiff['seo'] = [];
  for (const k of new Set([...sa.keys(), ...sb.keys()])) if (sa.get(k) !== sb.get(k)) seo.push({ name: k, from: sa.get(k), to: sb.get(k) });
  for (const s of seo) push({ kind: 'seo', path: s.name, name: s.name, from: s.from, to: s.to });
  const counts = { 'element added': 0, 'element removed': 0, attribute: 0, class: 0, style: 0, text: 0, link: 0, image: 0, seo: 0, accessibility: 0 } as Record<HtmlChange['kind'], number>;
  for (const c of changes) counts[c.kind]++;
  return { changes, counts, seo, equal: !changes.length, truncated };
};

/* ---------------- safe preview ---------------- */

const DROP = new Set(['script', 'noscript', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'base', 'portal', 'fencedframe']);
const URLISH = /^(?:href|src|srcset|action|formaction|poster|background|xlink:href|data|codebase|cite|ping|manifest)$/i;

export interface SanitizeOptions {
  /** Let <img> load https images (other requests stay blocked). */
  remoteImages?: boolean;
}

/** HTML safe to show in a sandboxed iframe: no scripts, no handlers, no network unless images are allowed. */
export const sanitizeHtml = async (html: string, o: SanitizeOptions = {}): Promise<string> => {
  const { parse, serialize } = await load();
  const doc = parse(html);
  const clean = (n: P5Node, depth = 0) => {
    if (depth > 400) {
      n.childNodes = [];
      return;
    }
    const kids = children(n);
    for (let i = kids.length - 1; i >= 0; i--) {
      const c = kids[i];
      if (c.tagName && DROP.has(c.tagName)) {
        kids.splice(i, 1);
        continue;
      }
      if (c.tagName === 'meta') {
        const eq = (attrsOf(c).get('http-equiv') ?? '').toLowerCase();
        if (eq === 'refresh' || eq === 'content-security-policy' || eq === 'set-cookie') {
          kids.splice(i, 1);
          continue;
        }
      }
      if (c.tagName === 'link') {
        // stylesheets and preloads would make requests; icons and canonical links are harmless but useless here
        kids.splice(i, 1);
        continue;
      }
      if (c.attrs) {
        c.attrs = c.attrs.filter((a) => {
          const name = a.name.toLowerCase();
          if (name.startsWith('on')) return false;
          if (name === 'srcdoc' || name === 'formaction') return false;
          if (URLISH.test(name)) {
            // eslint-disable-next-line no-control-regex -- browsers ignore control characters inside URL schemes
            const v = a.value.replace(/[\s\u0000-\u001f]+/g, '').toLowerCase();
            if (v.startsWith('javascript:') || v.startsWith('vbscript:') || (v.startsWith('data:') && !/^data:image\/(?:png|jpe?g|gif|webp|avif);/.test(v))) return false;
          }
          // remote images and media stay out unless allowed (the policy blocks them too)
          if (!o.remoteImages && (name === 'src' || name === 'srcset' || name === 'poster' || name === 'background') && /^\s*(?:https?:)?\/\//i.test(a.value)) return false;
          if (name === 'style' && /expression\s*\(|url\s*\(\s*['"]?\s*javascript:/i.test(a.value)) return false;
          return true;
        });
      }
      if (c.tagName === 'style' && c.childNodes) for (const t of c.childNodes) if (t.value) t.value = t.value.replace(/@import[^;]+;?/gi, '');
      clean(c, depth + 1);
    }
  };
  clean(doc);
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:${o.remoteImages ? ' https:' : ''}; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'`;
  const head = children(children(doc).find((n) => n.tagName === 'html') ?? doc).find((n) => n.tagName === 'head');
  const out = serialize(doc);
  const meta = `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
  // the policy goes first in <head> so it applies before any other element is read
  return head ? out.replace(/<head(\s[^>]*)?>/i, (m) => m + meta) : meta + out;
};
