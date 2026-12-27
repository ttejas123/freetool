/*
 * Which comparison suits a file: from its first bytes (PDF, images, ZIP-based Office files), its
 * name, and a look at the text (JSON, XML, HTML, logs, CSV, code). Used to recommend a mode when
 * files are dropped; the person can always pick another.
 */
import { detectLang, langFromName } from './code';
import { sniffStructured } from './structure';

export type Mode = 'text' | 'code' | 'json' | 'xml' | 'yaml' | 'table' | 'pdf' | 'docx' | 'image' | 'html' | 'log' | 'folder' | 'binary' | 'merge' | 'batch';

export interface ModeInfo {
  id: Mode;
  name: string;
  hint: string;
}

export const MODES: ModeInfo[] = [
  { id: 'text', name: 'Text', hint: 'Lines, words or letters' },
  { id: 'code', name: 'Code', hint: 'Syntax colours, functions, patches' },
  { id: 'json', name: 'JSON', hint: 'By meaning, with JSON Patch' },
  { id: 'xml', name: 'XML', hint: 'Elements, attributes, namespaces' },
  { id: 'yaml', name: 'YAML & config', hint: 'YAML, TOML, .env, Kubernetes' },
  { id: 'table', name: 'CSV & Excel', hint: 'Rows by key, cells, formulas' },
  { id: 'pdf', name: 'PDF', hint: 'Text and pixels, page by page' },
  { id: 'docx', name: 'Word', hint: 'Paragraphs, tables, formatting' },
  { id: 'image', name: 'Images', hint: 'Slider, overlay, heatmap' },
  { id: 'html', name: 'HTML', hint: 'DOM, SEO tags, safe preview' },
  { id: 'log', name: 'Logs', hint: 'Events, levels, stack traces' },
  { id: 'folder', name: 'Folders', hint: 'Folders or ZIP files, by hash' },
  { id: 'binary', name: 'Binary', hint: 'Hex, byte by byte' },
  { id: 'merge', name: 'Merge', hint: 'Three-way merge with conflicts' },
  { id: 'batch', name: 'Batch', hint: 'Many file pairs at once' },
];

export const modeInfo = (m: Mode) => MODES.find((x) => x.id === m)!;

export interface Detected {
  mode: Mode;
  /** Short description: "PNG image", "Excel workbook", "Python code". */
  kind: string;
  /** The file is text (can be shown in an editor). */
  text: boolean;
  /** Language id for code (code.ts). */
  lang?: string;
}

const ascii = (b: Uint8Array, from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len));

/** True when the bytes look like text: valid UTF-8 or UTF-16 with a BOM, and few control characters. */
export const looksText = (b: Uint8Array): boolean => {
  if (!b.length) return true;
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return true;
  const n = Math.min(b.length, 8192);
  let ctrl = 0;
  for (let i = 0; i < n; i++) {
    const c = b[i];
    if (c === 0) return false;
    if (c < 9 || (c > 13 && c < 32)) ctrl++;
  }
  if (ctrl > n * 0.02) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, n - (n < b.length ? 4 : 0)));
    return true;
  } catch {
    // not UTF-8: Latin-1 text has no control bytes, which was checked above
    return ctrl === 0;
  }
};

const LOG_LINE = /^\s*\[?(?:\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}|\d{2}:\d{2}:\d{2}|[A-Z][a-z]{2} +\d{1,2} \d{2}:)|\b(?:INFO|WARN(?:ING)?|ERROR|DEBUG|TRACE|FATAL)\b/;

/** Mode for a text, from its content only. */
export const detectText = (text: string, name = ''): Detected => {
  const t = text.slice(0, 50_000);
  const lower = name.toLowerCase();
  const ext = lower.includes('.') ? lower.split('.').pop()! : '';
  if (/^(?:json|jsonc|json5|geojson|har|ipynb)$/.test(ext)) return { mode: 'json', kind: 'JSON', text: true };
  if (/^(?:jsonl|ndjson)$/.test(ext)) return { mode: 'log', kind: 'JSON Lines', text: true };
  if (/^(?:xml|xsd|xsl|xslt|svg|plist|csproj|pom|wsdl|rss|atom|kml|gpx)$/.test(ext)) return { mode: 'xml', kind: 'XML', text: true };
  if (/^(?:yaml|yml|toml)$/.test(ext) || lower.startsWith('.env') || ext === 'env' || ext === 'properties' || ext === 'ini') return { mode: 'yaml', kind: ext === 'toml' ? 'TOML' : ext === 'yaml' || ext === 'yml' ? 'YAML' : 'Config file', text: true };
  if (ext === 'csv' || ext === 'tsv' || ext === 'tab') return { mode: 'table', kind: ext.toUpperCase(), text: true };
  if (ext === 'html' || ext === 'htm' || ext === 'xhtml') return { mode: 'html', kind: 'HTML', text: true };
  if (ext === 'log' || ext === 'out' || /\.log\.\d+$/.test(lower)) return { mode: 'log', kind: 'Log file', text: true };
  if (/^(?:diff|patch)$/.test(ext)) return { mode: 'code', kind: 'Patch', text: true, lang: 'text' };
  const byName = name ? langFromName(name) : null;
  if (byName && byName.id !== 'text' && !['json', 'xml', 'yaml', 'html', 'markdown'].includes(byName.id)) return { mode: 'code', kind: `${byName.name} code`, text: true, lang: byName.id };
  if (/^\s*<!doctype html|^\s*<html[\s>]/i.test(t)) return { mode: 'html', kind: 'HTML', text: true };
  const s = sniffStructured(t);
  if (s === 'json') {
    try {
      JSON.parse(text);
      return { mode: 'json', kind: 'JSON', text: true };
    } catch {
      // JSON Lines are logs or data, one object per line
      const lines = t.split('\n').filter((l) => l.trim());
      if (lines.length > 1 && lines.slice(0, 20).every((l) => /^\s*\{.*\}\s*$/.test(l))) return { mode: 'log', kind: 'JSON Lines', text: true };
    }
  }
  if (s === 'xml') return { mode: 'xml', kind: 'XML', text: true };
  const lines = t.split('\n').filter((l) => l.trim()).slice(0, 200);
  if (lines.length >= 3 && lines.filter((l) => LOG_LINE.test(l)).length >= lines.length * 0.6) return { mode: 'log', kind: 'Log', text: true };
  // CSV: the same number of commas, tabs or semicolons on most of the first lines
  for (const d of [',', '\t', ';']) {
    const counts = lines.slice(0, 30).map((l) => l.split(d).length - 1);
    if (counts.length >= 2 && counts[0] >= 1 && counts.filter((c) => c === counts[0]).length >= counts.length * 0.8) return { mode: 'table', kind: d === '\t' ? 'TSV' : 'CSV', text: true };
  }
  if (s === 'yaml' || s === 'toml' || s === 'env') {
    const lang = detectLang(t);
    if (!['javascript', 'typescript', 'python', 'java', 'go', 'rust', 'csharp', 'php', 'ruby'].includes(lang.id)) return { mode: 'yaml', kind: s === 'toml' ? 'TOML' : s === 'env' ? '.env file' : 'YAML', text: true };
  }
  const lang = detectLang(t);
  if (lang.id !== 'text') return { mode: 'code', kind: `${lang.name} code`, text: true, lang: lang.id };
  return { mode: 'text', kind: 'Text', text: true };
};

/** Mode for a file from its name and bytes. */
export const detectFile = (name: string, bytes: Uint8Array): Detected => {
  const lower = name.toLowerCase();
  const b = bytes;
  if (b.length >= 5 && ascii(b, 0, 5) === '%PDF-') return { mode: 'pdf', kind: 'PDF', text: false };
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return { mode: 'image', kind: 'PNG image', text: false };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mode: 'image', kind: 'JPEG image', text: false };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return { mode: 'image', kind: 'WebP image', text: false };
  if (ascii(b, 0, 3) === 'GIF') return { mode: 'image', kind: 'GIF image', text: false };
  if (ascii(b, 0, 2) === 'BM' && b.length > 26) return { mode: 'image', kind: 'BMP image', text: false };
  if (b.length > 12 && ascii(b, 4, 4) === 'ftyp' && /^(?:avif|avis)/.test(ascii(b, 8, 4))) return { mode: 'image', kind: 'AVIF image', text: false };
  if (b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5)) {
    if (/\.(?:xlsx|xlsm|xltx)$/.test(lower)) return { mode: 'table', kind: 'Excel workbook', text: false };
    if (/\.ods$/.test(lower)) return { mode: 'table', kind: 'OpenDocument spreadsheet', text: false };
    if (/\.(?:docx|dotx)$/.test(lower)) return { mode: 'docx', kind: 'Word document', text: false };
    if (/\.odt$/.test(lower)) return { mode: 'docx', kind: 'OpenDocument text', text: false };
    // an Office file without the usual name: look at the part names in the first entries
    const head = new TextDecoder('latin1').decode(b.subarray(0, Math.min(b.length, 64 * 1024)));
    if (head.includes('word/')) return { mode: 'docx', kind: 'Word document', text: false };
    if (head.includes('xl/')) return { mode: 'table', kind: 'Excel workbook', text: false };
    return { mode: 'folder', kind: 'ZIP archive', text: false };
  }
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) {
    if (/\.xls$/.test(lower)) return { mode: 'table', kind: 'Excel 97–2003 workbook', text: false };
    return { mode: 'binary', kind: lower.endsWith('.doc') ? 'Word 97–2003 document (compared as bytes)' : 'Office 97–2003 file', text: false };
  }
  if (/\.xlsb$/.test(lower)) return { mode: 'table', kind: 'Excel binary workbook', text: false };
  if (/\.rtf$/.test(lower) || ascii(b, 0, 5) === '{\\rtf') return { mode: 'docx', kind: 'Rich Text document', text: true };
  if (!looksText(b)) return { mode: 'binary', kind: 'Binary file', text: false };
  const text = new TextDecoder().decode(b.subarray(0, Math.min(b.length, 200_000)));
  return detectText(text, name);
};

/** The mode for two files: the same when both agree, else the more general one. */
export const detectPair = (a: Detected, b: Detected): Mode => {
  if (a.mode === b.mode) return a.mode;
  const textual: Mode[] = ['text', 'code', 'json', 'xml', 'yaml', 'html', 'log', 'table'];
  if (textual.includes(a.mode) && textual.includes(b.mode) && a.text && b.text) return a.mode === 'text' || b.mode === 'text' ? 'text' : a.mode === 'code' || b.mode === 'code' ? 'code' : 'text';
  // a Word file and a PDF: compare their text
  if ((a.mode === 'docx' && b.mode === 'pdf') || (a.mode === 'pdf' && b.mode === 'docx')) return 'docx';
  return 'binary';
};
