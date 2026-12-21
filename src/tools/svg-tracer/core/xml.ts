/*
 * A small, strict XML reader and writer for SVG files. It never resolves entities beyond the five
 * built-in ones and refuses DOCTYPE declarations, so "billion laughs" files and external entities
 * can't do anything. Used by the SVG sanitiser and for validating source edits.
 */

export interface XmlElement {
  type: 'element';
  name: string;
  attrs: [string, string][];
  children: XmlNode[];
}
export interface XmlText {
  type: 'text';
  value: string;
}
export type XmlNode = XmlElement | XmlText;

export class XmlError extends Error {
  line: number;
  column: number;
  constructor(message: string, src: string, at: number) {
    const before = src.slice(0, at);
    const line = before.split('\n').length;
    const column = at - before.lastIndexOf('\n');
    super(`${message} (line ${line}, column ${column})`);
    this.line = line;
    this.column = column;
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string, src: string, at: number) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) throw new XmlError(`Bad character reference ${m}`, src, at);
      return String.fromCodePoint(code);
    }
    const v = ENTITIES[e];
    if (v === undefined) throw new XmlError(`Unknown entity ${m}`, src, at);
    return v;
  });

const NAME = /[A-Za-z_:][-A-Za-z0-9_:.]*/y;

/** Parse an XML document and return its root element. Throws XmlError with line and column. */
export const parseXml = (src: string, maxElements = 200000): XmlElement => {
  let i = 0;
  let count = 0;
  const n = src.length;
  const fail = (msg: string, at = i): never => {
    throw new XmlError(msg, src, at);
  };
  const skipWs = () => {
    while (i < n && /\s/.test(src[i])) i++;
  };
  const readName = () => {
    NAME.lastIndex = i;
    const m = NAME.exec(src);
    if (!m) fail('Expected a name');
    i += (m as RegExpExecArray)[0].length;
    return (m as RegExpExecArray)[0];
  };
  const skipMisc = () => {
    for (;;) {
      skipWs();
      if (src.startsWith('<?', i)) {
        const e = src.indexOf('?>', i);
        if (e < 0) fail('Unclosed processing instruction');
        i = e + 2;
      } else if (src.startsWith('<!--', i)) {
        const e = src.indexOf('-->', i + 4);
        if (e < 0) fail('Unclosed comment');
        i = e + 3;
      } else if (src.startsWith('<!DOCTYPE', i) || src.startsWith('<!doctype', i)) {
        fail('DOCTYPE declarations are not allowed in SVG files here');
      } else return;
    }
  };

  const readElement = (depth: number): XmlElement => {
    if (depth > 256) fail('Elements are nested too deeply');
    if (++count > maxElements) fail(`More than ${maxElements} elements`);
    if (src[i] !== '<') fail('Expected "<"');
    i++;
    const name = readName();
    const attrs: [string, string][] = [];
    const seen = new Set<string>();
    for (;;) {
      const ws = i;
      skipWs();
      if (src.startsWith('/>', i)) {
        i += 2;
        return { type: 'element', name, attrs, children: [] };
      }
      if (src[i] === '>') {
        i++;
        break;
      }
      if (i === ws) fail('Expected a space between attributes');
      const an = readName();
      skipWs();
      if (src[i] !== '=') fail(`Attribute "${an}" needs a value`);
      i++;
      skipWs();
      const q = src[i];
      if (q !== '"' && q !== "'") fail(`Attribute "${an}" value must be quoted`);
      const end = src.indexOf(q, i + 1);
      if (end < 0) fail('Unclosed attribute value');
      const raw = src.slice(i + 1, end);
      if (raw.includes('<')) fail('"<" is not allowed in attribute values', i + 1 + raw.indexOf('<'));
      if (seen.has(an)) fail(`Duplicate attribute "${an}"`);
      seen.add(an);
      attrs.push([an, decode(raw, src, i)]);
      i = end + 1;
    }
    const children: XmlNode[] = [];
    for (;;) {
      if (i >= n) fail(`Element <${name}> is not closed`);
      if (src.startsWith('</', i)) {
        const at = i;
        i += 2;
        const close = readName();
        if (close !== name) fail(`Expected </${name}> but found </${close}>`, at);
        skipWs();
        if (src[i] !== '>') fail('Expected ">"');
        i++;
        return { type: 'element', name, attrs, children };
      }
      if (src.startsWith('<!--', i)) {
        const e = src.indexOf('-->', i + 4);
        if (e < 0) fail('Unclosed comment');
        i = e + 3;
        continue;
      }
      if (src.startsWith('<![CDATA[', i)) {
        const e = src.indexOf(']]>', i + 9);
        if (e < 0) fail('Unclosed CDATA section');
        children.push({ type: 'text', value: src.slice(i + 9, e) });
        i = e + 3;
        continue;
      }
      if (src.startsWith('<?', i)) {
        const e = src.indexOf('?>', i);
        if (e < 0) fail('Unclosed processing instruction');
        i = e + 2;
        continue;
      }
      if (src.startsWith('<!', i)) fail('Declarations are not allowed inside elements');
      if (src[i] === '<') {
        children.push(readElement(depth + 1));
        continue;
      }
      const next = src.indexOf('<', i);
      const end = next < 0 ? n : next;
      children.push({ type: 'text', value: decode(src.slice(i, end), src, i) });
      i = end;
    }
  };

  skipMisc();
  if (i >= n) fail('The file is empty');
  const root = readElement(0);
  skipMisc();
  if (i < n) fail('Unexpected content after the root element');
  return root;
};

const esc = (s: string, attr: boolean) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(attr ? /"/g : /$^/, '&quot;');

/** Serialise; `indent` pretty-prints elements that have no text content. */
export const writeXml = (el: XmlElement, indent = ''): string => {
  const walk = (e: XmlElement, depth: number, pretty: boolean): string => {
    const pad = pretty ? '\n' + indent.repeat(depth) : '';
    const open = `<${e.name}${e.attrs.map(([k, v]) => ` ${k}="${esc(v, true)}"`).join('')}`;
    if (!e.children.length) return `${pad}${open}/>`;
    // elements with text inside (text, style) are written as they are, so spacing in the text is kept
    const hasText = e.children.some((c) => c.type === 'text' && c.value.trim());
    const inside = pretty && !hasText;
    const inner = e.children
      .map((c) => (c.type === 'text' ? (inside ? '' : esc(c.value, false)) : walk(c, depth + 1, inside)))
      .join('');
    return `${pad}${open}>${inner}${inside ? `\n${indent.repeat(depth)}` : ''}</${e.name}>`;
  };
  return walk(el, 0, indent !== '').replace(/^\n/, '');
};
