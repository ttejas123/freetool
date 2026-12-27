'use client';

/* YAML toolkit: format (comments kept), sort, safe minify, tree, JSON, Kubernetes/Compose checks, compare. */
import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, FileCode2, GitCompare, ShieldCheck, XCircle } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { Choice, Toggle } from '@/components/tools/PanelControls';
import type { Value } from '@/lib/devdata/value';
import type { YamlIssue, ConfigReport } from '@/lib/devdata/yaml';
import type { ConfigKind } from '@/lib/devdata/yaml/schemas';
import { TwoPane, type PaneOutput } from '../ui/TwoPane';
import { TreeView } from '../ui/TreeView';
import { ChangeList } from '../ui/panels/ComparePanel';
import { Badge, Label, Row, TextArea, smallButton, errMsg } from '../ui/bits';

type Mode = 'format' | 'sort' | 'minify' | 'tree' | 'json';

const yaml = () => import('@/lib/devdata/yaml');

export default function YamlTool() {
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<Mode | 'config' | 'compare'>('format');
  const [indent, setIndent] = useState(2);
  const [lineWidth, setLineWidth] = useState(0);
  const [indentSeq, setIndentSeq] = useState(true);
  const [quotes, setQuotes] = useState<'plain' | 'single' | 'double'>('plain');
  const [issues, setIssues] = useState<YamlIssue[]>([]);
  const [docs, setDocs] = useState(0);
  const [out, setOut] = useState<PaneOutput>({ title: 'Formatted YAML' });
  const [other, setOther] = useState('');
  const [force, setForce] = useState<'auto' | ConfigKind>('auto');
  const seq = useRef(0);

  useEffect(() => {
    const n = ++seq.current;
    if (!input.trim()) {
      setIssues([]);
      setOut({ title: 'Formatted YAML', text: '' });
      return;
    }
    const t = setTimeout(async () => {
      const y = await yaml();
      const check = await y.checkYaml(input);
      if (n !== seq.current) return;
      setIssues(check.issues);
      setDocs(check.docs);
      if (mode === 'config' || mode === 'compare') return;
      const err = check.issues.find((i) => i.severity === 'error');
      try {
        if (err) throw new Error(`Line ${err.line}, column ${err.column}: ${err.message}`);
        if (mode === 'format') setOut({ title: 'Formatted YAML', text: await y.formatYaml(input, { indent, lineWidth, indentSeq, quotes }), language: 'yaml', filename: 'formatted.yaml', notes: ['Comments are kept.'] });
        else if (mode === 'sort') setOut({ title: 'Keys sorted A–Z', text: await y.sortYamlKeys(input, indent), language: 'yaml', filename: 'sorted.yaml' });
        else if (mode === 'minify') {
          const r = await y.minifyYaml(input);
          setOut({ title: 'Minified YAML (flow style)', text: r.text, language: 'yaml', filename: 'minified.yaml', notes: r.notes });
        } else {
          const values = await y.yamlToValues(input);
          const v: Value = values.length === 1 ? values[0] : values;
          if (mode === 'tree') setOut({ title: values.length > 1 ? `Tree (${values.length} documents)` : 'Tree', node: <TreeView doc={v} readOnly /> });
          else {
            const { stringify } = await import('@/lib/devdata/json/stringify');
            setOut({ title: 'As JSON', text: stringify(v, { indent }), language: 'json', filename: 'converted.json', notes: [...(values.length > 1 ? [`${values.length} documents became a list.`] : []), 'Comments are not kept; anchors are expanded.'] });
          }
        }
      } catch (e) {
        if (n === seq.current) setOut((o) => ({ ...o, error: errMsg(e), node: undefined }));
      }
    }, input.length > 500_000 ? 400 : 150);
    return () => clearTimeout(t);
  }, [input, mode, indent, lineWidth, indentSeq, quotes]);

  const runConfig = async () => {
    setMode('config');
    try {
      const reports: ConfigReport[] = await (await yaml()).validateConfig(input, force === 'auto' ? undefined : force);
      setOut({
        title: 'Config check',
        notes: ['Checked against built-in schemas of the common Compose keys and core Kubernetes kinds. Custom resources and every field of every API version are not covered.'],
        node: (
          <div className="absolute inset-0 overflow-auto p-4 space-y-4 text-[13px]">
            {reports.map((r) => (
              <section key={r.doc}>
                <h4 className="flex items-center gap-2 font-semibold">
                  {r.valid ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <XCircle className="w-4 h-4 text-red-600" />}
                  Document {r.doc + 1}: {r.label} {r.kind && <Badge tone="purple">{r.kind}</Badge>}
                </h4>
                {r.issues.length > 0 && (
                  <ul className="mt-1 ml-6 space-y-1">
                    {r.issues.map((i, k) => (
                      <li key={k}>
                        <span className="font-mono text-gray-500">{i.pointer || '/'}</span> {i.message}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        ),
      });
    } catch (e) {
      setOut({ title: 'Config check', error: errMsg(e), text: '' });
    }
  };

  const runCompare = async () => {
    setMode('compare');
    try {
      const y = await yaml();
      const [a, b] = await Promise.all([y.yamlToValues(input), y.yamlToValues(other)]);
      const { diffValues } = await import('@/lib/devdata/compare/diff');
      const r = diffValues(a.length === 1 ? a[0] : a, b.length === 1 ? b[0] : b, { maxChanges: 5000 });
      setOut({ title: r.equal ? 'Same data' : `${r.changes.length} differences`, node: <ChangeList r={r} onLocate={() => {}} />, notes: ['Compares the data, so formatting, comments and key order do not count.'] });
    } catch (e) {
      setOut({ title: 'Compare', error: errMsg(e), text: '' });
    }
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
              value={['format', 'sort', 'minify', 'tree', 'json'].includes(mode) ? mode : 'format'}
              onChange={(v) => setMode(v as Mode)}
              cols={3}
              options={[
                { value: 'format', label: 'Format' },
                { value: 'sort', label: 'Sort keys' },
                { value: 'minify', label: 'Minify' },
                { value: 'tree', label: 'Tree' },
                { value: 'json', label: 'JSON' },
              ]}
            />
          </PanelSection>
          <PanelSection title="Settings">
            <Choice label="Indent" value={indent} onChange={setIndent} options={[2, 4].map((n) => ({ value: n, label: String(n) }))} />
            <Choice
              label="Wrap long text"
              value={lineWidth}
              onChange={setLineWidth}
              options={[
                { value: 0, label: 'Never' },
                { value: 80, label: '80' },
                { value: 120, label: '120' },
              ]}
            />
            <Choice
              label="Quotes"
              value={quotes}
              onChange={(v) => setQuotes(v as typeof quotes)}
              options={[
                { value: 'plain', label: 'Only when needed' },
                { value: 'single', label: "'single'" },
                { value: 'double', label: '"double"' },
              ]}
            />
            <Toggle label="Indent lists under keys" checked={indentSeq} onChange={setIndentSeq} />
          </PanelSection>
          <PanelSection>
            <button
              type="button"
              className={smallButton}
              onClick={() =>
                void yaml().then((y) => {
                  setInput(y.SAMPLE_YAML);
                })
              }
            >
              Load example
            </button>
          </PanelSection>
        </>
      ),
    },
    {
      id: 'config',
      label: 'Config',
      icon: ShieldCheck,
      content: (
        <PanelSection title="Kubernetes and Docker Compose" hint="Checks every document in the file against local schemas: no upload, no cluster access.">
          <Choice
            value={force}
            onChange={(v) => setForce(v as typeof force)}
            options={[
              { value: 'auto', label: 'Detect' },
              { value: 'kubernetes', label: 'Kubernetes' },
              { value: 'compose', label: 'Compose' },
            ]}
          />
          <button type="button" className={`${smallButton} mt-2`} disabled={!input.trim()} onClick={() => void runConfig()}>
            Check
          </button>
        </PanelSection>
      ),
    },
    {
      id: 'compare',
      label: 'Compare',
      icon: GitCompare,
      content: (
        <PanelSection title="Compare with another YAML" hint="The editor holds the first document.">
          <div className="space-y-2">
            <Label htmlFor="y-other">Second YAML</Label>
            <TextArea id="y-other" value={other} onChange={setOther} rows={10} />
            <Row>
              <button type="button" className={smallButton} disabled={!input.trim() || !other.trim()} onClick={() => void runCompare()}>
                Compare
              </button>
            </Row>
          </div>
        </PanelSection>
      ),
    },
  ];

  const errors = issues.filter((i) => i.severity === 'error');
  return (
    <TwoPane
      tabs={tabs}
      input={input}
      onInput={setInput}
      inLang="yaml"
      accept=".yaml,.yml,.txt"
      placeholder="Paste or drop YAML…"
      markers={issues.map((i) => ({ line: i.line, column: i.column, message: i.message, severity: i.severity }))}
      output={out}
      footer={
        <span aria-live="polite">
          {!input.trim() ? (
            'Empty'
          ) : errors.length ? (
            <span className="text-red-700 dark:text-red-300">
              ✕ Line {errors[0].line}, col {errors[0].column}: {errors[0].message}
            </span>
          ) : (
            <span className="text-emerald-700 dark:text-emerald-300">
              ✓ Valid YAML{docs > 1 ? ` · ${docs} documents` : ''}
              {issues.length ? ` · ${issues.length} warnings` : ''}
            </span>
          )}
        </span>
      }
    />
  );
}

