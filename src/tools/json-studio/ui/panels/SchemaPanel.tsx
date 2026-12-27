'use client';

import React, { useState } from 'react';
import { CheckCircle2, Upload, XCircle } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { Choice, Note, Toggle } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import type { Draft } from '@/lib/devdata/schema/infer';
import type { SchemaChange } from '@/lib/devdata/schema/diff';
import type { Value } from '@/lib/devdata/value';
import { parseDocument } from '@/lib/devdata/json/parse';
import { toPlain } from '@/lib/devdata/value';
import type { Studio } from '../../useJsonStudio';
import { run } from '../../worker/client';
import { Badge, Label, Row, TextArea, smallButton, errMsg } from '../bits';
import { toast } from '@/store/toastStore';

type Tab = 'generate' | 'validate' | 'sample' | 'compare';

const readSchema = (text: string): Value => {
  const r = parseDocument(text, { mode: 'jsonc' });
  if (!r.ok) throw new Error(`The schema is not valid JSON: line ${r.error!.line}, ${r.error!.message}`);
  return r.value!;
};

export const SchemaPanel = ({ s, schemaText, setSchemaText, onSchema }: { s: Studio; schemaText: string; setSchemaText: (t: string) => void; onSchema: (schema: unknown | null) => void }) => {
  const [tab, setTab] = useState<Tab>('generate');
  const [draft, setDraft] = useState<Draft>('2020-12');
  const [opts, setOpts] = useState({ required: true, closed: false, formats: true, enums: false, ranges: false, examplesList: false });
  const [report, setReport] = useState<{ valid: boolean; issues: { pointer: string; message: string; keyword: string }[]; warnings: string[]; lint: string[] } | null>(null);
  const [sample, setSample] = useState({ items: 3, optional: true, realistic: true, seed: 1 });
  const [oldS, setOldS] = useState('');
  const [newS, setNewS] = useState('');
  const [changes, setChanges] = useState<SchemaChange[] | null>(null);
  const [error, setError] = useState('');

  const generate = () =>
    s.job('Generating schema', async () => {
      if (s.doc === undefined) throw new Error('There is no valid document.');
      const schema = await run('inferSchema', [s.doc, { draft, ...opts, title: 'Root' }]);
      const text = JSON.stringify(schema, null, 2);
      s.showResult({
        title: `JSON Schema (draft ${draft})`,
        text,
        language: 'json',
        filename: 'schema.json',
        notes: ['Made from this example: review required fields, formats and enums before relying on it.'],
        applyLabel: 'Use for validation',
        onApply: () => {
          setSchemaText(text);
          setTab('validate');
          onSchema(schema);
          toast.success('Schema set: the editor now suggests its keys');
        },
      });
    });

  const validate = () =>
    s.job('Validating', async () => {
      setError('');
      if (s.doc === undefined) throw new Error('There is no valid document.');
      let schema: Value;
      try {
        schema = readSchema(schemaText);
      } catch (e) {
        setError(errMsg(e));
        return;
      }
      onSchema(toPlain(schema, { protoObjects: true }));
      const r = await run('validate', [s.doc, schema, {}]);
      setReport({ valid: r.valid, issues: r.issues, warnings: r.warnings, lint: r.lint });
    });

  const makeSample = () =>
    s.job('Making sample data', async () => {
      setError('');
      let schema: Value;
      try {
        schema = readSchema(schemaText);
      } catch (e) {
        setError(errMsg(e));
        return;
      }
      const [{ sampleFromSchema }, fake] = await Promise.all([import('@/lib/devdata/schema/sample'), sample.realistic ? import('../../fake').then((m) => m.loadFaker(sample.seed)) : Promise.resolve(undefined)]);
      const plain = toPlain(schema, { protoObjects: true });
      const value = sampleFromSchema(plain, { items: sample.items, optional: sample.optional, seed: sample.seed, fake });
      const check = await run('validate', [value, schema, {}]);
      const text = await run('stringify', [value, { indent: 2 }]);
      s.showResult({
        title: 'Sample data',
        text,
        language: 'json',
        filename: 'sample.json',
        notes: [check.valid ? 'Checked: the sample passes the schema.' : `The sample does not fully pass (${check.issues.length} issues, e.g. ${check.issues[0]?.message}); some keywords (patterns, combinations) are hard to satisfy automatically.`, ...(sample.realistic ? ['Names, e-mails, cities and similar fields use the Random Data Generator.'] : [])],
        applyLabel: 'Open as document',
        onApply: () => s.setText(text),
      });
    });

  const compare = () =>
    s.job('Comparing schemas', async () => {
      setError('');
      try {
        const a = toPlain(readSchema(oldS), { protoObjects: true });
        const b = toPlain(readSchema(newS), { protoObjects: true });
        setChanges(await run('diffSchemas', [a, b]));
      } catch (e) {
        setError(errMsg(e));
      }
    });

  const upload = (set: (t: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) void f.text().then(set);
    e.target.value = '';
  };

  const fileBtn = (set: (t: string) => void, label = 'Open file') => (
    <label className={cn(smallButton, 'cursor-pointer')}>
      <Upload className="w-4 h-4" /> {label}
      <input type="file" accept=".json,application/json,.schema.json" className="sr-only" onChange={upload(set)} />
    </label>
  );

  return (
    <>
      <PanelSection>
        <Choice
          value={tab}
          onChange={(v) => {
            setTab(v as Tab);
            setError('');
          }}
          cols={4}
          options={[
            { value: 'generate', label: 'Create' },
            { value: 'validate', label: 'Validate' },
            { value: 'sample', label: 'Sample' },
            { value: 'compare', label: 'Compare' },
          ]}
        />
      </PanelSection>

      {tab === 'generate' && (
        <PanelSection title="Create a schema" hint="From the document in the editor. A list can be read as examples of one item.">
          <Choice
            label="Draft"
            value={draft}
            onChange={(v) => setDraft(v as Draft)}
            options={[
              { value: '2020-12', label: '2020-12' },
              { value: '2019-09', label: '2019-09' },
              { value: '7', label: '7' },
              { value: '4', label: '4' },
            ]}
          />
          <Toggle label="Required keys" checked={opts.required} onChange={(v) => setOpts({ ...opts, required: v })} hint="Keys present in every example become required." />
          <Toggle label="No extra keys" checked={opts.closed} onChange={(v) => setOpts({ ...opts, closed: v })} hint="additionalProperties: false" />
          <Toggle label="Detect formats" checked={opts.formats} onChange={(v) => setOpts({ ...opts, formats: v })} hint="date-time, email, uuid, uri, ipv4" />
          <Toggle label="Enums for repeated values" checked={opts.enums} onChange={(v) => setOpts({ ...opts, enums: v })} />
          <Toggle label="Number ranges seen" checked={opts.ranges} onChange={(v) => setOpts({ ...opts, ranges: v })} />
          <Toggle label="List = examples of one item" checked={opts.examplesList} onChange={(v) => setOpts({ ...opts, examplesList: v })} />
          <button type="button" className={cn(smallButton, 'mt-2')} disabled={s.doc === undefined} onClick={() => void generate()}>
            Create schema
          </button>
        </PanelSection>
      )}

      {(tab === 'validate' || tab === 'sample') && (
        <PanelSection title="Schema" hint="Paste a JSON Schema (drafts 4, 6, 7, 2019-09, 2020-12). Only references inside it ($defs, #/…) are followed; nothing is downloaded.">
          <div className="space-y-2">
            <TextArea id="schema-text" label="JSON Schema" value={schemaText} onChange={setSchemaText} rows={8} placeholder='{ "type": "object", "required": ["id"], ... }' />
            <Row>
              {fileBtn(setSchemaText)}
              <button
                type="button"
                className={smallButton}
                disabled={!schemaText}
                onClick={() => {
                  setSchemaText('');
                  onSchema(null);
                  setReport(null);
                }}
              >
                Clear
              </button>
            </Row>
          </div>
        </PanelSection>
      )}

      {tab === 'validate' && (
        <PanelSection title="Validate the document">
          <button type="button" className={smallButton} disabled={!schemaText.trim() || s.doc === undefined} onClick={() => void validate()}>
            Validate
          </button>
          {report && (
            <div className="mt-3 space-y-2">
              {report.valid ? (
                <p className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-5 h-5" /> The document matches the schema
                </p>
              ) : (
                <p className="flex items-center gap-2 font-semibold text-red-700 dark:text-red-300">
                  <XCircle className="w-5 h-5" /> {report.issues.length} {report.issues.length === 1 ? 'problem' : 'problems'}
                </p>
              )}
              {[...report.lint, ...report.warnings].length > 0 && <Note tone="warn">{[...report.lint, ...report.warnings].join(' ')}</Note>}
              <ul className="max-h-72 overflow-y-auto space-y-1">
                {report.issues.slice(0, 300).map((i, n) => (
                  <li key={n}>
                    <button type="button" className="w-full text-left rounded-lg px-2 py-1.5 text-[12.5px] hover:bg-ft-mist dark:hover:bg-white/5" onClick={() => void s.locate(i.pointer)}>
                      <span className="font-mono text-ft-purple dark:text-ft-violet">{i.pointer || '/'}</span> {i.message}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </PanelSection>
      )}

      {tab === 'sample' && (
        <PanelSection title="Sample data" hint="Example documents that follow the schema.">
          <Choice
            label="Items per list"
            value={sample.items}
            onChange={(v) => setSample({ ...sample, items: v })}
            options={[1, 3, 5, 10, 25].map((n) => ({ value: n, label: String(n) }))}
          />
          <Toggle label="Fill optional keys" checked={sample.optional} onChange={(v) => setSample({ ...sample, optional: v })} />
          <Toggle label="Realistic values" checked={sample.realistic} onChange={(v) => setSample({ ...sample, realistic: v })} hint="Names, e-mails, cities and prices from the Random Data Generator." />
          <Row className="mt-2">
            <button type="button" className={smallButton} disabled={!schemaText.trim()} onClick={() => void makeSample()}>
              Make sample
            </button>
            <button type="button" className={smallButton} disabled={!schemaText.trim()} onClick={() => setSample((x) => ({ ...x, seed: x.seed + 1 }))} title="Next time, different values">
              New seed ({sample.seed})
            </button>
          </Row>
        </PanelSection>
      )}

      {tab === 'compare' && (
        <PanelSection title="Compare two versions" hint="Finds changes that would break existing data or clients.">
          <div className="space-y-2">
            <Label htmlFor="schema-old">Old schema</Label>
            <TextArea id="schema-old" value={oldS} onChange={setOldS} rows={5} />
            <Row>{fileBtn(setOldS)}</Row>
            <Label htmlFor="schema-new">New schema</Label>
            <TextArea id="schema-new" value={newS} onChange={setNewS} rows={5} />
            <Row>
              {fileBtn(setNewS)}
              <button type="button" className={smallButton} disabled={!oldS.trim() || !newS.trim()} onClick={() => void compare()}>
                Compare
              </button>
            </Row>
          </div>
          {changes && (
            <div className="mt-3">
              {!changes.length ? (
                <Note>No differences that affect validation.</Note>
              ) : (
                <ul className="space-y-1.5">
                  {changes.map((c, i) => (
                    <li key={i} className="text-[12.5px]">
                      <Badge tone={c.impact === 'breaking' ? 'red' : c.impact === 'warning' ? 'amber' : 'green'}>{c.impact}</Badge> <span className="font-mono text-gray-500">{c.path || '/'}</span> {c.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </PanelSection>
      )}
      {error && (
        <div className="pb-4">
          <Note tone="error">{error}</Note>
        </div>
      )}
    </>
  );
};
