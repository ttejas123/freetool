/*
 * XML toolkit: format and minify (a tokenizer that keeps comments, CDATA, processing instructions
 * and text exactly), well-formedness checks with line and column, XPath 1.0 (xpath + xmldom),
 * XSD validation (libxml2 compiled to WebAssembly, xmllint-wasm), and summaries of WSDL
 * services and SOAP envelopes.
 *
 * Safety: DOCTYPE entity declarations are refused before parsing to a DOM (no external entities,
 * no entity expansion bombs). Formatting never resolves entities; it only moves whitespace.
 */
import { DataError } from '@/lib/data/limits';

type Tok =
  | { t: 'decl' | 'pi' | 'comment' | 'cdata' | 'doctype'; s: string }
  | { t: 'open'; s: string; name: string; self: boolean }
  | { t: 'close'; s: string; name: string }
  | { t: 'text'; s: string };

export const tokenizeXml = (src: string): Tok[] => {
  const out: Tok[] = [];
  let i = 0;
  const n = src.length;
  const until = (end: string, what: string) => {
    const j = src.indexOf(end, i);
    if (j < 0) throw new DataError(`${what} is never closed`);
    const s = src.slice(i, j + end.length);
    i = j + end.length;
    return s;
  };
  while (i < n) {
    if (src[i] !== '<') {
      const j = src.indexOf('<', i);
      const end = j < 0 ? n : j;
      out.push({ t: 'text', s: src.slice(i, end) });
      i = end;
      continue;
    }
    if (src.startsWith('<?xml', i) && /\s/.test(src[i + 5] ?? '')) out.push({ t: 'decl', s: until('?>', 'The XML declaration') });
    else if (src.startsWith('<?', i)) out.push({ t: 'pi', s: until('?>', 'A processing instruction') });
    else if (src.startsWith('<!--', i)) out.push({ t: 'comment', s: until('-->', 'A comment') });
    else if (src.startsWith('<![CDATA[', i)) out.push({ t: 'cdata', s: until(']]>', 'A CDATA section') });
    else if (src.startsWith('<!', i)) {
      // DOCTYPE, possibly with an internal subset in [ ]
      let depth = 0;
      let j = i;
      for (; j < n; j++) {
        if (src[j] === '[') depth++;
        else if (src[j] === ']') depth--;
        else if (src[j] === '>' && depth <= 0) break;
      }
      out.push({ t: 'doctype', s: src.slice(i, j + 1) });
      i = j + 1;
    } else {
      // a tag: find its end outside quotes
      let j = i + 1;
      let q = '';
      for (; j < n; j++) {
        const c = src[j];
        if (q) {
          if (c === q) q = '';
        } else if (c === '"' || c === "'") q = c;
        else if (c === '>') break;
      }
      if (j >= n) throw new DataError('A tag is never closed with >');
      const s = src.slice(i, j + 1);
      i = j + 1;
      if (s[1] === '/') out.push({ t: 'close', s, name: s.slice(2, -1).trim() });
      else {
        const name = /^<([^\s/>]+)/.exec(s)?.[1] ?? '';
        out.push({ t: 'open', s, name, self: /\/\s*>$/.test(s) });
      }
    }
  }
  return out;
};

export interface XmlFormatOptions {
  indent?: number | 'tab';
  /** Put each attribute on its own line when a tag is longer than this (0 = never). */
  wrapAttributes?: number;
  keepComments?: boolean;
  /** Collapse runs of whitespace inside text. */
  collapseText?: boolean;
}

const tidyTag = (s: string) => s.replace(/\s+/g, ' ').replace(/\s+(\/?>)$/, '$1').replace(/<\s+/, '<');

export const formatXml = (src: string, o: XmlFormatOptions = {}): string => {
  const unit = o.indent === 'tab' ? '\t' : ' '.repeat(o.indent ?? 2);
  const toks = tokenizeXml(src.replace(/^\uFEFF/, ''));
  const lines: string[] = [];
  let depth = 0;
  const pad = () => unit.repeat(Math.max(0, depth));
  const wrap = (tag: string) => {
    const t = tidyTag(tag);
    if (!o.wrapAttributes || t.length <= o.wrapAttributes) return t;
    const m = /^<([^\s>]+)\s+([\s\S]*?)(\/?>)$/.exec(t);
    if (!m) return t;
    const attrs = m[2].match(/[^\s=]+(\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g) ?? [];
    return `<${m[1]}\n${attrs.map((a) => `${pad()}${unit}${a}`).join('\n')}${m[3] === '/>' ? ' />' : '>'}`;
  };
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    switch (t.t) {
      case 'text': {
        const txt = o.collapseText ? t.s.replace(/\s+/g, ' ').trim() : t.s.trim();
        if (txt) lines.push(pad() + txt);
        break;
      }
      case 'comment':
        if (o.keepComments !== false) lines.push(pad() + t.s);
        break;
      case 'decl':
      case 'pi':
      case 'doctype':
      case 'cdata':
        lines.push(pad() + t.s);
        break;
      case 'open': {
        if (t.self) {
          lines.push(pad() + wrap(t.s));
          break;
        }
        // <a>text</a> stays on one line
        const nx = toks[k + 1];
        const nx2 = toks[k + 2];
        if (nx?.t === 'text' && nx2?.t === 'close' && nx2.name === t.name && !nx.s.includes('\n')) {
          lines.push(`${pad()}${wrap(t.s)}${o.collapseText ? nx.s.replace(/\s+/g, ' ').trim() : nx.s.trim() === '' ? '' : nx.s}${nx2.s}`);
          k += 2;
          break;
        }
        if (nx?.t === 'close' && nx.name === t.name) {
          lines.push(`${pad()}${wrap(t.s)}${nx.s}`);
          k += 1;
          break;
        }
        lines.push(pad() + wrap(t.s));
        depth++;
        break;
      }
      case 'close':
        depth--;
        lines.push(pad() + t.s);
        break;
    }
  }
  return lines.join('\n') + '\n';
};

export const minifyXml = (src: string, o: { keepComments?: boolean } = {}): string =>
  tokenizeXml(src.replace(/^\uFEFF/, ''))
    .map((t) => {
      if (t.t === 'text') return t.s.trim() ? t.s.replace(/^\s+|\s+$/g, (m) => (m.includes('\n') ? '' : ' ')).trim() : '';
      if (t.t === 'comment') return o.keepComments ? t.s : '';
      if (t.t === 'open' || t.t === 'close') return tidyTag(t.s);
      return t.s;
    })
    .join('');

export interface XmlIssue {
  message: string;
  line: number;
  column: number;
}

export const validateXml = async (src: string): Promise<XmlIssue | null> => {
  const { XMLValidator } = await import('fast-xml-parser');
  const r = XMLValidator.validate(src, { allowBooleanAttributes: true });
  if (r === true) return null;
  return { message: r.err.msg, line: r.err.line, column: r.err.col };
};

const ENTITY_DECL = /<!ENTITY/i;

export const refuseEntities = (src: string) => {
  if (ENTITY_DECL.test(src)) throw new DataError('This XML declares entities (<!ENTITY …>). They are refused because they can read local files or expand without limit (XXE and "billion laughs" attacks). Remove them to continue.');
};

export interface XPathResult {
  kind: 'nodes' | 'string' | 'number' | 'boolean';
  /** Serialized nodes or the single value. */
  items: string[];
  count: number;
}

export const runXPath = async (src: string, expr: string, max = 5000): Promise<XPathResult> => {
  refuseEntities(src);
  const [{ DOMParser, XMLSerializer }, xpath] = await Promise.all([import('@xmldom/xmldom'), import('xpath')]);
  const errors: string[] = [];
  const doc = new DOMParser({
    onError: (level: string, msg: string) => {
      if (level !== 'warning') errors.push(msg);
    },
  } as never).parseFromString(src, 'text/xml');
  if (errors.length) throw new DataError(`The XML is not well-formed: ${errors[0].split('\n')[0]}`);
  // namespaces: every prefix declared anywhere in the document, plus "d" for a default namespace
  const ns: Record<string, string> = {};
  for (const m of src.matchAll(/xmlns:([\w.-]+)\s*=\s*["']([^"']+)["']/g)) ns[m[1]] = m[2];
  const def = /xmlns\s*=\s*["']([^"']+)["']/.exec(src)?.[1];
  if (def) ns.d = def;
  let r: unknown;
  try {
    r = xpath.useNamespaces(ns)(expr, doc as never);
  } catch (e) {
    throw new DataError(`XPath: ${(e as Error).message}`);
  }
  if (typeof r === 'string') return { kind: 'string', items: [r], count: 1 };
  if (typeof r === 'number') return { kind: 'number', items: [String(r)], count: 1 };
  if (typeof r === 'boolean') return { kind: 'boolean', items: [String(r)], count: 1 };
  const nodes = (Array.isArray(r) ? r : [r]) as { nodeType: number; nodeValue: string | null; nodeName: string }[];
  const ser = new XMLSerializer();
  const items = nodes.slice(0, max).map((nd) => (nd.nodeType === 2 ? `${nd.nodeName}="${nd.nodeValue}"` : nd.nodeType === 3 ? (nd.nodeValue ?? '') : ser.serializeToString(nd as never)));
  return { kind: 'nodes', items, count: nodes.length };
};

export interface XsdResult {
  valid: boolean;
  errors: { message: string; line: number | null }[];
}

export const validateXsd = async (xml: string, xsd: string): Promise<XsdResult> => {
  refuseEntities(xml);
  refuseEntities(xsd);
  if (/<xs(d)?:(import|include|redefine)\b[^>]*schemaLocation\s*=\s*["'](https?:|\/\/)/i.test(xsd)) throw new DataError('This schema imports other schemas from the web. They are not fetched; paste them into one schema or remove the import.');
  const { validateXML } = await import('xmllint-wasm');
  const r = await validateXML({ xml: [{ fileName: 'document.xml', contents: xml }], schema: [{ fileName: 'schema.xsd', contents: xsd }], initialMemoryPages: 256, maxMemoryPages: 2048 });
  return { valid: r.valid, errors: r.errors.map((e) => ({ message: e.message.replace(/^.*?Schemas validity error : /, ''), line: e.loc?.lineNumber ?? null })) };
};

/* ---------------- WSDL and SOAP ---------------- */

export interface WsdlSummary {
  kind: 'wsdl';
  version: '1.1' | '2.0';
  targetNamespace: string;
  services: { name: string; ports: { name: string; binding: string; address: string }[] }[];
  operations: { portType: string; name: string; input?: string; output?: string; fault?: string }[];
  messages: { name: string; parts: string[] }[];
  types: string[];
}

export interface SoapSummary {
  kind: 'soap';
  version: '1.1' | '1.2';
  headers: string[];
  body: string[];
  fault: { code: string; message: string } | null;
}

const arr = <T>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);

export const inspectSoap = async (src: string): Promise<WsdlSummary | SoapSummary | null> => {
  refuseEntities(src);
  const { XMLParser } = await import('fast-xml-parser');
  const p = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', removeNSPrefix: true, parseTagValue: false });
  let d: Record<string, any>;
  try {
    d = p.parse(src);
  } catch {
    return null;
  }
  if (d.definitions || d.description) {
    const w = d.definitions ?? d.description;
    const v2 = !!d.description;
    const ops = arr(w.portType ?? w.interface).flatMap((pt: any) =>
      arr(pt.operation).map((op: any) => ({ portType: pt['@_name'], name: op['@_name'], input: op.input?.['@_message'] ?? op.input?.['@_element'], output: op.output?.['@_message'] ?? op.output?.['@_element'], fault: arr(op.fault)[0]?.['@_message'] })),
    );
    const types: string[] = [];
    for (const s of arr(w.types?.schema)) for (const k of ['element', 'complexType', 'simpleType']) for (const e of arr((s as any)[k])) types.push(`${k} ${(e as any)['@_name']}`);
    return {
      kind: 'wsdl',
      version: v2 ? '2.0' : '1.1',
      targetNamespace: w['@_targetNamespace'] ?? '',
      services: arr(w.service).map((s: any) => ({
        name: s['@_name'],
        ports: arr(s.port ?? s.endpoint).map((pt: any) => ({ name: pt['@_name'], binding: pt['@_binding'] ?? '', address: pt.address?.['@_location'] ?? pt['@_address'] ?? '' })),
      })),
      operations: ops,
      messages: arr(w.message).map((m: any) => ({ name: m['@_name'], parts: arr(m.part).map((pp: any) => `${pp['@_name']}: ${pp['@_element'] ?? pp['@_type'] ?? ''}`) })),
      types,
    };
  }
  if (d.Envelope) {
    const env = d.Envelope;
    const v12 = /www\.w3\.org\/2003\/05\/soap-envelope/.test(src);
    const kids = (x: any) => (x && typeof x === 'object' ? Object.keys(x).filter((k) => !k.startsWith('@_') && k !== '#text') : []);
    const body = env.Body ?? {};
    const f = body.Fault;
    const fault = f ? { code: String(f.faultcode ?? f.Code?.Value ?? ''), message: String(f.faultstring ?? f.Reason?.Text?.['#text'] ?? f.Reason?.Text ?? '') } : null;
    return { kind: 'soap', version: v12 ? '1.2' : '1.1', headers: kids(env.Header), body: kids(body), fault };
  }
  return null;
};

export const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<catalog xmlns:dc="http://purl.org/dc/elements/1.1/">
  <!-- A small book list -->
  <book id="bk101" available="true"><dc:title>XML Developer's Guide</dc:title><author>Gambardella, Matthew</author><price currency="USD">44.95</price><published>2000-10-01</published></book>
  <book id="bk102" available="false"><dc:title>Midnight Rain</dc:title><author>Ralls, Kim</author><price currency="USD">5.95</price><published>2000-12-16</published></book>
</catalog>`;

export const SAMPLE_XSD = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <xs:import namespace="http://purl.org/dc/elements/1.1/"/>
  <xs:element name="catalog">
    <xs:complexType>
      <xs:sequence>
        <xs:element name="book" maxOccurs="unbounded">
          <xs:complexType>
            <xs:sequence>
              <xs:any namespace="http://purl.org/dc/elements/1.1/" processContents="skip"/>
              <xs:element name="author" type="xs:string"/>
              <xs:element name="price">
                <xs:complexType>
                  <xs:simpleContent>
                    <xs:extension base="xs:decimal">
                      <xs:attribute name="currency" type="xs:string" use="required"/>
                    </xs:extension>
                  </xs:simpleContent>
                </xs:complexType>
              </xs:element>
              <xs:element name="published" type="xs:date"/>
            </xs:sequence>
            <xs:attribute name="id" type="xs:ID" use="required"/>
            <xs:attribute name="available" type="xs:boolean"/>
          </xs:complexType>
        </xs:element>
      </xs:sequence>
    </xs:complexType>
  </xs:element>
</xs:schema>`;
