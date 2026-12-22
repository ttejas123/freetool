/*
 * Reads any supported file into the document model: DOCX, ODT, RTF, HTML, Markdown and plain text.
 * The format comes from the file's first bytes, then its name. Old binary .doc files and other
 * formats are refused with a plain explanation rather than read badly.
 */
import { marked } from 'marked';
import { parseDocx } from './docx';
import { parseHtml } from './html';
import { defaultPage, defaultPara, emptyDoc, type Doc, type Inline, type Para, type SourceFormat } from './model';
import { parseOdt } from './odt';
import { parseRtf } from './rtf';

export { ACCEPT, FORMAT_NAMES } from './formats';

export class UnsupportedFile extends Error {}

/** Text from bytes: UTF-8 or UTF-16 by byte-order mark, UTF-8 if it decodes cleanly, otherwise Windows-1252. */
export const decodeText = (b: Uint8Array): string => {
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder('utf-8').decode(b.subarray(3));
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return new TextDecoder('windows-1252').decode(b);
  }
};

const ext = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';

/** The format of a file, or an error that says why it cannot be read. */
export const detectFormat = (bytes: Uint8Array, name: string): SourceFormat => {
  const e = ext(name);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new UnsupportedFile(`“${name}” is an old Word 97–2003 (.doc) file, which cannot be read in the browser. Open it in Word, LibreOffice or Google Docs and save it as .docx, then add it again.`);
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    // a zip: OpenDocument names its type in a "mimetype" file at the start
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 120));
    if (head.includes('mimetypeapplication/vnd.oasis.opendocument.text')) return 'odt';
    if (head.includes('mimetypeapplication/vnd.oasis.opendocument')) throw new UnsupportedFile(`“${name}” is an OpenDocument spreadsheet or presentation. Only text documents (.odt) can be converted here.`);
    if (e === 'odt') return 'odt';
    if (e === 'xlsx' || e === 'pptx') throw new UnsupportedFile(`“${name}” is not a text document. Only Word, OpenDocument, RTF, web pages, Markdown and text files can be converted here.`);
    return 'docx';
  }
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) throw new UnsupportedFile(`“${name}” is already a PDF.`);
  const head = decodeText(bytes.subarray(0, 2048)).trimStart();
  if (head.startsWith('{\\rtf')) return 'rtf';
  if (e === 'html' || e === 'htm' || e === 'xhtml') return 'html';
  if (e === 'md' || e === 'markdown') return 'md';
  if (e === 'txt') return 'txt';
  if (/^(<!doctype html|<html|<\?xml[^>]*>\s*<html)/i.test(head)) return 'html';
  if (e === 'doc') throw new UnsupportedFile(`“${name}” is an old Word (.doc) file, which cannot be read in the browser. Save it as .docx and add it again.`);
  // text with no zero bytes is read as plain text
  if (!bytes.subarray(0, 4096).includes(0) && e === '') return 'txt';
  throw new UnsupportedFile(`“${name}” is not a supported file. Use Word (.docx), OpenDocument (.odt), Rich Text (.rtf), a web page (.html), Markdown (.md) or text (.txt).`);
};

/** Plain text: each line a paragraph, blank lines as space between them, tabs kept. */
export const parseText = (text: string): Doc => {
  const doc = emptyDoc('txt');
  const p = { font: 'Calibri', size: 11 };
  const blocks: Para[] = [];
  const lines = text.replace(/\r\n?/g, '\n').replace(/\f/g, '\n\f\n').split('\n');
  let pageBreak = false;
  for (const line of lines) {
    if (line === '\f') {
      pageBreak = true;
      continue;
    }
    const runs: Inline[] = [];
    line.split('\t').forEach((part, i) => {
      if (i) runs.push({ t: 'tab', p });
      // leading and repeated spaces are kept as they are typed
      if (part) runs.push({ t: 'text', text: part.replace(/ {2,}/g, (m) => ' ' + '\u00a0'.repeat(m.length - 1)).replace(/^ /, '\u00a0'), p });
    });
    blocks.push({ t: 'p', pp: defaultPara({ after: 0, line: 1.15, ...(pageBreak && { breakBefore: true }) }), runs, mark: p });
    pageBreak = false;
  }
  while (blocks.length > 1 && !blocks.at(-1)!.runs.length) blocks.pop();
  doc.sections.push({ page: defaultPage(), blocks, headers: {}, footers: {}, titlePg: false, start: 'next' });
  return doc;
};

/** Markdown (with GitHub tables) through marked, then the HTML reader. Raw HTML in it is read, never run. */
export const parseMarkdown = (text: string): Doc => {
  const html = marked.parse(text, { gfm: true, async: false }) as string;
  const doc = parseHtml(`<!doctype html><html><body>${html}</body></html>`, { format: 'md' });
  const h = doc.sections[0]?.blocks.find((b) => b.t === 'p' && b.pp.level === 0);
  if (h && h.t === 'p') doc.meta.title = h.runs.map((r) => (r.t === 'text' ? r.text : '')).join('');
  return doc;
};

/** Reads a file of any supported format. */
export const readDocument = (bytes: Uint8Array, name: string): Doc => {
  const format = detectFormat(bytes, name);
  const doc = (() => {
    switch (format) {
      case 'docx':
        return parseDocx(bytes);
      case 'odt':
        return parseOdt(bytes);
      case 'rtf':
        return parseRtf(decodeText(bytes));
      case 'html':
        return parseHtml(decodeText(bytes));
      case 'md':
        return parseMarkdown(decodeText(bytes));
      default:
        return parseText(decodeText(bytes));
    }
  })();
  if (!doc.meta.title) doc.meta.title = name.replace(/\.[^.]+$/, '');
  return doc;
};
