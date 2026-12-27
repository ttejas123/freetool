'use client';

/* XML toolkit: format, minify, well-formedness, XSD validation, XPath, WSDL/SOAP and a tree. */
import React, { useEffect, useRef, useState } from 'react';
import { Braces, CheckCircle2, FileCode2, Network, Search, ShieldCheck } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { Choice, Note, Toggle } from '@/components/tools/PanelControls';
import type { Value } from '@/lib/devdata/value';
import type { XmlIssue, XPathResult, XsdResult, WsdlSummary, SoapSummary } from '@/lib/devdata/xml';
import { TwoPane, type PaneOutput } from '../ui/TwoPane';
import { TreeView } from '../ui/TreeView';
import { Label, Row, TextArea, TextField, smallButton, errMsg } from '../ui/bits';

type Mode = 'format' | 'minify' | 'tree' | 'json' | 'yaml' | 'xpath' | 'xsd' | 'soap';

const xml = () => import('@/lib/devdata/xml');

export default function XmlTool() {
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<Mode>('format');
  const [indent, setIndent] = useState<number | 'tab'>(2);
  const [wrapAttrs, setWrapAttrs] = useState(0);
  const [keepComments, setKeepComments] = useState(true);
  const [collapse, setCollapse] = useState(false);
  const [types, setTypes] = useState(false);
  const [issue, setIssue] = useState<XmlIssue | null>(null);
  const [out, setOut] = useState<PaneOutput>({ title: 'Formatted XML' });
  const [xpath, setXpath] = useState('//*');
  const [xsd, setXsd] = useState('');
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  // live: check and redo the current output as the text changes
  useEffect(() => {
    const n = ++seq.current;
    if (!input.trim()) {
      setIssue(null);
      setOut({ title: 'Formatted XML', text: '' });
      return;
    }
    const t = setTimeout(async () => {
      const x = await xml();
      let problem: XmlIssue | null = null;
      try {
        x.refuseEntities(input);
        problem = await x.validateXml(input);
      } catch (e) {
        problem = { message: errMsg(e), line: 1, column: 1 };
      }
      if (n !== seq.current) return;
      setIssue(problem);
      if (['xpath', 'xsd', 'soap'].includes(mode)) return; // run on request
      try {
        if (problem) throw new Error(`Line ${problem.line}, column ${problem.column}: ${problem.message}`);
        if (mode === 'format') setOut({ title: 'Formatted XML', text: x.formatXml(input, { indent, wrapAttributes: wrapAttrs, keepComments, collapseText: collapse }), language: 'xml', filename: 'formatted.xml' });
        else if (mode === 'minify') setOut({ title: 'Minified XML', text: x.minifyXml(input, { keepComments }), language: 'xml', filename: 'minified.xml' });
        else {
          const { toJson, fromJson } = await import('@/lib/devdata/convert');
          const r = await toJson(input, 'xml', { xmlTypes: types });
          if (n !== seq.current) return;
          if (mode === 'tree') setOut({ title: 'Tree', node: <TreeView doc={r.value as Value} readOnly />, notes: ['Attributes are shown as "@_name", text next to elements as "#text".'] });
          else if (mode === 'json') {
            const { stringify } = await import('@/lib/devdata/json/stringify');
            setOut({ title: 'As JSON', text: stringify(r.value, { indent: 2 }), language: 'json', filename: 'converted.json', notes: r.notes });
          } else {
            const y = await fromJson(r.value, 'yaml');
            setOut({ title: 'As YAML', text: y.text, language: 'yaml', filename: 'converted.yaml', notes: r.notes });
          }
        }
      } catch (e) {
        if (n === seq.current) setOut((o) => ({ ...o, error: errMsg(e), node: undefined }));
      }
    }, input.length > 500_000 ? 400 : 150);
    return () => clearTimeout(t);
  }, [input, mode, indent, wrapAttrs, keepComments, collapse, types]);

  const runXPath = async () => {
    setMode('xpath');
    setBusy(true);
    try {
      const r: XPathResult = await (await xml()).runXPath(input, xpath);
      setOut({ title: `XPath: ${r.count.toLocaleString()} ${r.kind === 'nodes' ? (r.count === 1 ? 'node' : 'nodes') : r.kind}`, text: r.items.join('\n\n'), language: 'xml', filename: 'xpath-result.xml', notes: r.count > r.items.length ? [`First ${r.items.length} shown.`] : [] });
    } catch (e) {
      setOut({ title: 'XPath', error: errMsg(e), text: '' });
    } finally {
      setBusy(false);
    }
  };

  const runXsd = async () => {
    setMode('xsd');
    setBusy(true);
    try {
      const r: XsdResult = await (await xml()).validateXsd(input, xsd);
      setOut({
        title: r.valid ? 'Valid against the schema' : `${r.errors.length} schema ${r.errors.length === 1 ? 'error' : 'errors'}`,
        node: (
          <div className="absolute inset-0 overflow-auto p-4 text-[13px]">
            {r.valid ? (
              <p className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-5 h-5" /> The document follows the XSD.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {r.errors.map((e, i) => (
                  <li key={i} className="text-red-700 dark:text-red-300">
                    {e.line !== null && <span className="font-mono text-gray-500 mr-2">line {e.line}</span>}
                    {e.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ),
      });
    } catch (e) {
      setOut({ title: 'XSD validation', error: errMsg(e), text: '' });
    } finally {
      setBusy(false);
    }
  };

  const runSoap = async () => {
    setMode('soap');
    try {
      const r = (await (await xml()).inspectSoap(input)) as WsdlSummary | SoapSummary | null;
      if (!r) throw new Error('This is neither a WSDL (definitions/description) nor a SOAP envelope.');
      setOut({
        title: r.kind === 'wsdl' ? `WSDL ${r.version}` : `SOAP ${r.version} envelope`,
        node: (
          <div className="absolute inset-0 overflow-auto p-4 text-[13px] space-y-4">
            {r.kind === 'wsdl' ? (
              <>
                <p>
                  <span className="text-gray-500">Target namespace:</span> <span className="font-mono">{r.targetNamespace || '(none)'}</span>
                </p>
                <section>
                  <h4 className="font-semibold mb-1">Services</h4>
                  {r.services.map((sv) => (
                    <div key={sv.name} className="mb-2">
                      <p className="font-mono">{sv.name}</p>
                      <ul className="ml-4 list-disc">
                        {sv.ports.map((p) => (
                          <li key={p.name}>
                            {p.name} → <span className="font-mono break-all">{p.address || '(no address)'}</span> <span className="text-gray-500">({p.binding})</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </section>
                <section>
                  <h4 className="font-semibold mb-1">Operations ({r.operations.length})</h4>
                  <table className="w-full text-left font-mono text-[12.5px]">
                    <thead className="text-gray-500">
                      <tr>
                        <th className="pr-3">Port type</th>
                        <th className="pr-3">Operation</th>
                        <th className="pr-3">Input</th>
                        <th>Output</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.operations.map((o, i) => (
                        <tr key={i} className="border-t border-gray-100 dark:border-white/5">
                          <td className="pr-3 py-1">{o.portType}</td>
                          <td className="pr-3 py-1 font-semibold">{o.name}</td>
                          <td className="pr-3 py-1">{o.input ?? ''}</td>
                          <td className="py-1">{o.output ?? ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
                {r.messages.length > 0 && (
                  <section>
                    <h4 className="font-semibold mb-1">Messages</h4>
                    <ul className="font-mono text-[12.5px]">
                      {r.messages.map((m) => (
                        <li key={m.name}>
                          {m.name}: {m.parts.join(', ')}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {r.types.length > 0 && <p className="text-gray-500">Schema types: {r.types.slice(0, 40).join(', ')}</p>}
              </>
            ) : (
              <>
                <p>
                  <span className="text-gray-500">Header blocks:</span> {r.headers.join(', ') || '(none)'}
                </p>
                <p>
                  <span className="text-gray-500">Body:</span> <span className="font-mono">{r.body.join(', ') || '(empty)'}</span>
                </p>
                {r.fault && (
                  <Note tone="error">
                    Fault {r.fault.code}: {r.fault.message}
                  </Note>
                )}
              </>
            )}
          </div>
        ),
      });
    } catch (e) {
      setOut({ title: 'WSDL / SOAP', error: errMsg(e), text: '' });
    }
  };

  const loadSample = async () => {
    const x = await xml();
    setInput(x.SAMPLE_XML);
    setXsd(x.SAMPLE_XSD);
  };

  const tabs = [
    {
      id: 'format',
      label: 'Format',
      icon: FileCode2,
      content: (
        <>
          <PanelSection title="Output">
            <Choice
              value={['format', 'minify', 'tree', 'json', 'yaml'].includes(mode) ? mode : 'format'}
              onChange={(v) => setMode(v as Mode)}
              cols={3}
              options={[
                { value: 'format', label: 'Format' },
                { value: 'minify', label: 'Minify' },
                { value: 'tree', label: 'Tree' },
                { value: 'json', label: 'JSON' },
                { value: 'yaml', label: 'YAML' },
              ]}
            />
          </PanelSection>
          <PanelSection title="Settings">
            <Choice label="Indent" value={String(indent)} onChange={(v) => setIndent(v === 'tab' ? 'tab' : Number(v))} options={['2', '4', 'tab'].map((v) => ({ value: v, label: v === 'tab' ? 'Tab' : v }))} />
            <Choice
              label="Attributes on their own lines"
              value={wrapAttrs}
              onChange={setWrapAttrs}
              options={[
                { value: 0, label: 'Never' },
                { value: 80, label: 'Past 80' },
                { value: 120, label: 'Past 120' },
              ]}
            />
            <Toggle label="Keep comments" checked={keepComments} onChange={setKeepComments} />
            <Toggle label="Collapse spaces in text" checked={collapse} onChange={setCollapse} hint="Off keeps text exactly as written (safe for mixed content)." />
            <Toggle label="Numbers and true/false in JSON" checked={types} onChange={setTypes} hint="For the JSON, YAML and tree outputs. Off keeps every value as text." />
          </PanelSection>
          <PanelSection>
            <button type="button" className={smallButton} onClick={() => void loadSample()}>
              Load example
            </button>
          </PanelSection>
        </>
      ),
    },
    {
      id: 'xpath',
      label: 'XPath',
      icon: Search,
      content: (
        <PanelSection title="XPath 1.0" hint="Default-namespace elements use the prefix d: (//d:item). Prefixes declared in the document work as written.">
          <div className="space-y-2">
            <TextField id="xp" label="XPath expression" value={xpath} onChange={setXpath} mono onEnter={() => void runXPath()} />
            <div className="flex flex-wrap gap-1.5">
              {['//*', 'count(//*)', '//@*', '//book[price > 10]/title', 'string(/*/*[1])'].map((q) => (
                <button key={q} type="button" className="rounded-full border border-gray-200 dark:border-white/15 px-2.5 py-0.5 font-mono text-[12px] hover:border-gray-900 dark:hover:border-white" onClick={() => setXpath(q)}>
                  {q}
                </button>
              ))}
            </div>
            <button type="button" className={smallButton} disabled={!input.trim() || busy} onClick={() => void runXPath()}>
              Run
            </button>
          </div>
        </PanelSection>
      ),
    },
    {
      id: 'xsd',
      label: 'XSD',
      icon: ShieldCheck,
      content: (
        <PanelSection title="Validate with an XSD" hint="Checked by libxml2 in your browser. Imports from the web are not fetched; DTD entities are refused.">
          <div className="space-y-2">
            <Label htmlFor="xsd">Schema (XSD)</Label>
            <TextArea id="xsd" value={xsd} onChange={setXsd} rows={10} placeholder='<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">…' />
            <Row>
              <label className={`${smallButton} cursor-pointer`}>
                Open .xsd
                <input
                  type="file"
                  accept=".xsd,.xml"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void f.text().then(setXsd);
                    e.target.value = '';
                  }}
                />
              </label>
              <button type="button" className={smallButton} disabled={!input.trim() || !xsd.trim() || busy} onClick={() => void runXsd()}>
                Validate
              </button>
            </Row>
          </div>
        </PanelSection>
      ),
    },
    {
      id: 'soap',
      label: 'SOAP',
      icon: Network,
      content: (
        <PanelSection title="WSDL and SOAP" hint="Lists services, ports, operations and messages of a WSDL 1.1/2.0, or the header, body and fault of a SOAP 1.1/1.2 envelope.">
          <button type="button" className={smallButton} disabled={!input.trim()} onClick={() => void runSoap()}>
            Inspect
          </button>
        </PanelSection>
      ),
    },
    {
      id: 'more',
      label: 'More',
      icon: Braces,
      content: (
        <PanelSection title="Related tools">
          <ul className="space-y-2 text-[14px]">
            <li>
              <a className="text-ft-purple dark:text-ft-violet hover:underline" href="/json-converter/">
                JSON Converter
              </a>{' '}
              turns JSON into XML (and many other formats).
            </li>
            <li>
              <a className="text-ft-purple dark:text-ft-violet hover:underline" href="/escape-unescape/">
                Escape / Unescape
              </a>{' '}
              for XML entities in text.
            </li>
            <li>
              <a className="text-ft-purple dark:text-ft-violet hover:underline" href="/code-formatter/">
                Code Formatter
              </a>{' '}
              for HTML.
            </li>
          </ul>
        </PanelSection>
      ),
    },
  ];

  return (
    <TwoPane
      tabs={tabs}
      input={input}
      onInput={setInput}
      inLang="xml"
      accept=".xml,.xsd,.wsdl,.svg,.rss,.atom,.xsl,.xslt,.config,.plist,.txt"
      placeholder="Paste or drop XML…"
      markers={issue ? [{ line: issue.line, column: issue.column, message: issue.message, severity: 'error' }] : []}
      output={out}
      footer={
        <span aria-live="polite">
          {!input.trim() ? 'Empty' : issue ? <span className="text-red-700 dark:text-red-300">✕ Line {issue.line}, col {issue.column}: {issue.message}</span> : <span className="text-emerald-700 dark:text-emerald-300">✓ Well-formed XML</span>}
        </span>
      }
    />
  );
}
