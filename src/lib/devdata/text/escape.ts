/*
 * Escaping and unescaping text for a context. Each mode follows that language's own rules:
 * what must be escaped, which escapes exist, and how they read back.
 */

export type EscapeMode = 'json' | 'html' | 'xml' | 'javascript' | 'java' | 'csharp' | 'csv' | 'sql' | 'regex' | 'url' | 'shell' | 'unicode';

export interface EscapeModeInfo {
  id: EscapeMode;
  name: string;
  hint: string;
}

export const ESCAPE_MODES: EscapeModeInfo[] = [
  { id: 'json', name: 'JSON string', hint: 'Quotes, backslashes and control characters (\\n, \\t, \\u0000). Optionally wraps in quotes.' },
  { id: 'html', name: 'HTML', hint: '& < > " \' as entities. Unescape reads every named entity HTML knows (via the browser) and numeric ones.' },
  { id: 'xml', name: 'XML', hint: 'The five XML entities (&amp; &lt; &gt; &quot; &apos;) and invalid control characters as &#xN;.' },
  { id: 'javascript', name: 'JavaScript string', hint: "Quotes, backslash, line breaks, U+2028/2029 and control characters; ' or \" or ` quotes." },
  { id: 'java', name: 'Java string', hint: 'Java escapes: \\b \\t \\n \\f \\r \\" \\\\ and \\uXXXX for other control and non-ASCII characters.' },
  { id: 'csharp', name: 'C# / .NET string', hint: 'C# escapes including \\0 \\a \\v, or a verbatim @"…" string with doubled quotes.' },
  { id: 'csv', name: 'CSV field', hint: 'Quotes the field when it has a comma, quote or line break; doubles quotes inside (RFC 4180).' },
  { id: 'sql', name: 'SQL string literal', hint: "Doubles single quotes ('O''Brien'). Use parameters in real code; this is for one-off scripts." },
  { id: 'regex', name: 'Regular expression', hint: 'Escapes . * + ? ^ $ { } ( ) | [ ] \\ / so the text matches literally.' },
  { id: 'url', name: 'URL component', hint: 'encodeURIComponent: everything except A–Z a–z 0–9 - _ . ! ~ * \' ( ).' },
  { id: 'shell', name: 'Shell argument', hint: "POSIX single quotes: 'it'\\''s'. Safe to paste into sh/bash." },
  { id: 'unicode', name: 'Unicode escapes', hint: 'Non-ASCII as \\uXXXX (surrogate pairs for emoji).' },
];

const hex4 = (n: number) => n.toString(16).toUpperCase().padStart(4, '0');

export interface EscapeOptions {
  quote?: '"' | "'" | '`';
  /** JSON / JS: add the surrounding quotes. */
  wrap?: boolean;
  /** HTML: escape every non-ASCII character as &#x…; too. */
  asciiOnly?: boolean;
  /** C#: verbatim string. */
  verbatim?: boolean;
  csvDelimiter?: string;
}

export const escapeText = (s: string, mode: EscapeMode, o: EscapeOptions = {}): string => {
  switch (mode) {
    case 'json': {
      const j = JSON.stringify(s).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
      return o.wrap ? j : j.slice(1, -1);
    }
    case 'html': {
      const t = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
      return o.asciiOnly ? t.replace(/[\u0080-\u{10FFFF}]/gu, (c) => `&#x${c.codePointAt(0)!.toString(16).toUpperCase()};`) : t;
    }
    case 'xml':
      return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;')
        // eslint-disable-next-line no-control-regex -- matching control characters is the point
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, (c) => `&#x${c.charCodeAt(0).toString(16).toUpperCase()};`);
    case 'javascript': {
      const q = o.quote ?? "'";
      let t = '';
      for (const ch of s) {
        const c = ch.codePointAt(0)!;
        if (ch === '\\') t += '\\\\';
        else if (ch === q) t += `\\${q}`;
        else if (ch === '\n') t += '\\n';
        else if (ch === '\r') t += '\\r';
        else if (ch === '\t') t += '\\t';
        else if (ch === '\b') t += '\\b';
        else if (ch === '\f') t += '\\f';
        else if (ch === '\v') t += '\\v';
        else if (q === '`' && ch === '$') t += '\\$';
        else if (c < 0x20 || c === 0x2028 || c === 0x2029) t += `\\u${hex4(c)}`;
        else t += ch;
      }
      return o.wrap ? `${q}${t}${q}` : t;
    }
    case 'java': {
      let t = '';
      for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        const c = s.charCodeAt(i);
        const map: Record<string, string> = { '\b': '\\b', '\t': '\\t', '\n': '\\n', '\f': '\\f', '\r': '\\r', '"': '\\"', '\\': '\\\\' };
        t += map[ch] ?? (c < 0x20 || c > 0x7e ? `\\u${hex4(c)}` : ch);
      }
      return o.wrap ? `"${t}"` : t;
    }
    case 'csharp': {
      if (o.verbatim) return `@"${s.replace(/"/g, '""')}"`;
      let t = '';
      for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        const c = s.charCodeAt(i);
        const map: Record<string, string> = { '\0': '\\0', '\x07': '\\a', '\b': '\\b', '\t': '\\t', '\n': '\\n', '\v': '\\v', '\f': '\\f', '\r': '\\r', '"': '\\"', '\\': '\\\\' };
        t += map[ch] ?? (c < 0x20 ? `\\u${hex4(c)}` : ch);
      }
      return o.wrap ? `"${t}"` : t;
    }
    case 'csv': {
      const d = o.csvDelimiter ?? ',';
      return s.includes(d) || /["\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }
    case 'sql':
      return o.wrap === false ? s.replace(/'/g, "''") : `'${s.replace(/'/g, "''")}'`;
    case 'regex':
      return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    case 'url':
      return encodeURIComponent(s);
    case 'shell':
      return `'${s.replace(/'/g, `'\\''`)}'`;
    case 'unicode': {
      let t = '';
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        t += s[i] === '\\' ? '\\\\' : c > 0x7e || c < 0x20 ? `\\u${hex4(c)}` : s[i];
      }
      return t;
    }
  }
};

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–', laquo: '«', raquo: '»', euro: '€', pound: '£', yen: '¥', cent: '¢', deg: '°', times: '×', divide: '÷', middot: '·', bull: '•', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', sect: '§', para: '¶' };

const decodeEntities = (s: string, named: boolean): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    if (!named) return ['amp', 'lt', 'gt', 'quot', 'apos'].includes(e) ? NAMED[e] : m;
    if (NAMED[e] !== undefined) return NAMED[e];
    // every other HTML entity, via an inert <textarea> (no scripts run, nothing is fetched)
    if (typeof document !== 'undefined') {
      const t = document.createElement('textarea');
      t.innerHTML = m;
      return t.value;
    }
    return m;
  });

/** Reads backslash escapes of C-like languages. */
const unbackslash = (s: string, extra: Record<string, string> = {}): string => {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '\\' || i === s.length - 1) {
      out += s[i];
      continue;
    }
    const e = s[++i];
    const map: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0', '\\': '\\', '"': '"', "'": "'", '`': '`', '/': '/', $: '$', ...extra };
    if (e === 'u') {
      if (s[i + 1] === '{') {
        const j = s.indexOf('}', i);
        const cp = parseInt(s.slice(i + 2, j), 16);
        if (j < 0 || Number.isNaN(cp) || cp > 0x10ffff) throw new Error(`Bad \\u{…} escape at character ${i}`);
        out += String.fromCodePoint(cp);
        i = j;
      } else {
        const h = s.slice(i + 1, i + 5);
        if (!/^[0-9a-fA-F]{4}$/.test(h)) throw new Error(`\\u needs 4 hex digits (at character ${i})`);
        out += String.fromCharCode(parseInt(h, 16));
        i += 4;
      }
    } else if (e === 'x') {
      const h = s.slice(i + 1, i + 3);
      if (!/^[0-9a-fA-F]{2}$/.test(h)) throw new Error(`\\x needs 2 hex digits (at character ${i})`);
      out += String.fromCharCode(parseInt(h, 16));
      i += 2;
    } else if (e === 'U' && /^[0-9a-fA-F]{8}$/.test(s.slice(i + 1, i + 9))) {
      out += String.fromCodePoint(parseInt(s.slice(i + 1, i + 9), 16));
      i += 8;
    } else if (e === '\n') {
      // line continuation
    } else if (e in map) out += map[e];
    else out += e;
  }
  return out;
};

const unquote = (s: string, qs: string[]) => {
  const t = s.trim();
  for (const q of qs) if (t.length >= 2 && t.startsWith(q) && t.endsWith(q)) return t.slice(q.length, -q.length);
  return s;
};

export const unescapeText = (s: string, mode: EscapeMode): string => {
  switch (mode) {
    case 'json': {
      const t = unquote(s, ['"']);
      try {
        return JSON.parse(`"${t.replace(/(^|[^\\])"/g, '$1\\"')}"`);
      } catch {
        return unbackslash(t);
      }
    }
    case 'html':
      return decodeEntities(s, true);
    case 'xml':
      return decodeEntities(s, false);
    case 'javascript':
      return unbackslash(unquote(s, ['"', "'", '`']));
    case 'java':
      return unbackslash(unquote(s, ['"']));
    case 'csharp': {
      const t = s.trim();
      if (t.startsWith('@"') && t.endsWith('"')) return t.slice(2, -1).replace(/""/g, '"');
      return unbackslash(unquote(s, ['"']), { a: '\x07' });
    }
    case 'csv': {
      const t = s.trim();
      return t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1).replace(/""/g, '"') : s;
    }
    case 'sql': {
      const t = s.trim();
      return (t.startsWith("'") && t.endsWith("'") ? t.slice(1, -1) : s).replace(/''/g, "'");
    }
    case 'regex':
      return s.replace(/\\([.*+?^${}()|[\]\\/])/g, '$1');
    case 'url':
      try {
        return decodeURIComponent(s.replace(/\+/g, '%20'));
      } catch {
        throw new Error('This has a % not followed by two hex digits, or bytes that are not UTF-8');
      }
    case 'shell': {
      const t = s.trim();
      return t.startsWith("'") && t.endsWith("'") ? t.slice(1, -1).replace(/'\\''/g, "'") : t;
    }
    case 'unicode':
      return unbackslash(s);
  }
};
