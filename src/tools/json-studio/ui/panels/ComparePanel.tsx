'use client';

import React, { useState } from 'react';
import { Upload } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { Choice, Note, Toggle } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import type { ArrayMode, DiffResult } from '@/lib/devdata/compare/diff';
import { parseDocument } from '@/lib/devdata/json/parse';
import { preview, type Value } from '@/lib/devdata/value';
import { fold, lineRows } from '@/tools/diff-checker/utils';
import type { Studio } from '../../useJsonStudio';
import { run } from '../../worker/client';
import { Badge, Label, Row, TextArea, TextField, smallButton, errMsg } from '../bits';

const readDoc = (text: string, what: string): Value => {
  const r = parseDocument(text, { mode: 'json5' });
  if (!r.ok) throw new Error(`${what} is not valid JSON: line ${r.error!.line}, ${r.error!.message}`);
  return r.value!;
};

export const ChangeList = ({ r, onLocate }: { r: DiffResult; onLocate: (p: string) => void }) => (
  <div className="absolute inset-0 overflow-auto p-4 text-[13px]">
    <div className="mb-3 flex flex-wrap gap-2">
      <Badge tone="green">{r.counts.added} added</Badge>
      <Badge tone="red">{r.counts.removed} removed</Badge>
      <Badge tone="amber">{r.counts.changed} changed</Badge>
      <Badge tone="purple">{r.counts.type} type changes</Badge>
      {r.truncated && <Badge>first {r.changes.length} shown</Badge>}
    </div>
    {r.equal ? (
      <p className="text-emerald-700 dark:text-emerald-300 font-semibold">The documents are the same (with these options).</p>
    ) : (
      <table className="w-full border-collapse font-mono text-[12.5px]">
        <thead>
          <tr className="text-left text-gray-500 border-b border-gray-200 dark:border-white/10">
            <th className="py-1.5 pr-3 font-semibold">Change</th>
            <th className="py-1.5 pr-3 font-semibold">Path</th>
            <th className="py-1.5 pr-3 font-semibold">Before</th>
            <th className="py-1.5 font-semibold">After</th>
          </tr>
        </thead>
        <tbody>
          {r.changes.map((c, i) => (
            <tr key={i} className="border-b border-gray-100 dark:border-white/5 align-top">
              <td className="py-1.5 pr-3">
                <Badge tone={c.kind === 'added' ? 'green' : c.kind === 'removed' ? 'red' : c.kind === 'type' ? 'purple' : 'amber'}>{c.kind}</Badge>
              </td>
              <td className="py-1.5 pr-3">
                <button type="button" className="text-ft-purple dark:text-ft-violet hover:underline text-left break-all" onClick={() => onLocate(c.pointer)}>
                  {c.pointer || '/'}
                </button>
                {c.toPointer && c.toPointer !== c.pointer && <span className="block text-gray-400">→ {c.toPointer}</span>}
              </td>
              <td className="py-1.5 pr-3 text-red-700 dark:text-red-300 break-all">{c.from !== undefined ? preview(c.from, 120) : ''}</td>
              <td className="py-1.5 text-emerald-700 dark:text-emerald-300 break-all">{c.to !== undefined ? preview(c.to, 120) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    )}
  </div>
);

const TextDiff = ({ a, b }: { a: string; b: string }) => {
  const rows = fold(lineRows(a, b, { ignoreSpace: false, ignoreCase: false, ignoreBlank: false, json: false, sortLines: false }), 3);
  return (
    <div className="absolute inset-0 overflow-auto font-mono text-[12.5px]">
      <table className="w-full border-collapse">
        <tbody>
          {rows.map((r, i) =>
            r.type === 'fold' ? (
              <tr key={i}>
                <td colSpan={4} className="bg-ft-mist dark:bg-white/5 px-3 py-1 text-center text-gray-500">
                  {r.count} unchanged lines
                </td>
              </tr>
            ) : (
              <tr key={i} className="align-top">
                <td className="w-10 select-none px-2 text-right text-gray-400">{r.left?.n ?? ''}</td>
                <td className={cn('w-1/2 whitespace-pre-wrap break-all px-2', (r.type === 'del' || r.type === 'change') && 'bg-red-50 dark:bg-red-500/10')}>{r.left?.text ?? ''}</td>
                <td className="w-10 select-none px-2 text-right text-gray-400 border-l border-gray-100 dark:border-white/10">{r.right?.n ?? ''}</td>
                <td className={cn('w-1/2 whitespace-pre-wrap break-all px-2', (r.type === 'add' || r.type === 'change') && 'bg-emerald-50 dark:bg-emerald-500/10')}>{r.right?.text ?? ''}</td>
              </tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
};

export const ComparePanel = ({ s }: { s: Studio }) => {
  const [other, setOther] = useState('');
  const [arrays, setArrays] = useState<ArrayMode>('index');
  const [arrayKey, setArrayKey] = useState('');
  const [ignore, setIgnore] = useState('');
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [looseTypes, setLooseTypes] = useState(false);
  const [tolerance, setTolerance] = useState('');
  const [patchText, setPatchText] = useState('');
  const [error, setError] = useState('');

  const both = () => {
    if (s.doc === undefined) throw new Error('The document in the editor (left side) is not valid yet.');
    return { a: s.doc, b: readDoc(other, 'The second document') };
  };

  const compare = () =>
    s.job('Comparing', async () => {
      setError('');
      try {
        const { a, b } = both();
        const r = await run('diff', [a, b, { arrays, arrayKey: arrayKey || undefined, ignore: ignore.split(/[\n,]/).map((x) => x.trim()).filter(Boolean), ignoreCase, looseTypes, tolerance: Number(tolerance) || 0, maxChanges: 5000 }]);
        s.showResult({ title: r.equal ? 'No differences' : `${r.changes.length}${r.truncated ? '+' : ''} differences`, node: <ChangeList r={r} onLocate={(p) => void s.locate(p)} /> });
      } catch (e) {
        setError(errMsg(e));
      }
    });

  const textDiff = () =>
    s.job('Comparing', async () => {
      setError('');
      try {
        const { a, b } = both();
        const [ta, tb] = await Promise.all([run('stringify', [a, { indent: 2, sortKeys: true }]), run('stringify', [b, { indent: 2, sortKeys: true }])]);
        s.showResult({ title: 'Line by line (keys sorted)', node: <TextDiff a={ta} b={tb} /> });
      } catch (e) {
        setError(errMsg(e));
      }
    });

  const makePatch = (kind: 'json' | 'merge') =>
    s.job('Making patch', async () => {
      setError('');
      try {
        const { a, b } = both();
        if (kind === 'json') {
          const p = await run('makePatch', [a, b]);
          const text = await run('stringify', [p as unknown as Value, { indent: 2 }]);
          s.showResult({ title: `JSON Patch (RFC 6902): ${(p as unknown[]).length} operations`, text, language: 'json', filename: 'patch.json', notes: ['Applying this patch to the left document gives the right one.'] });
        } else {
          const r = await run('makeMergePatch', [a, b]);
          const text = await run('stringify', [r.patch, { indent: 2 }]);
          s.showResult({ title: 'JSON Merge Patch (RFC 7386)', text, language: 'json', filename: 'merge-patch.json', notes: r.limits });
        }
      } catch (e) {
        setError(errMsg(e));
      }
    });

  const applyPatch = () =>
    s.job('Applying patch', async () => {
      setError('');
      try {
        if (s.doc === undefined) throw new Error('The document is not valid yet.');
        const patch = readDoc(patchText, 'The patch');
        const next = Array.isArray(patch) ? await run('applyPatch', [s.doc, patch]) : await run('applyMergePatch', [s.doc, patch]);
        const text = await run('stringify', [next, { indent: s.fmt.indent || 2 }]);
        s.showResult({ title: Array.isArray(patch) ? 'After the JSON Patch' : 'After the Merge Patch', text, language: 'json', applyLabel: 'Use this result', onApply: () => s.setText(text), notes: ['Preview only: press “Use this result” to change the document (Undo brings it back).'] });
      } catch (e) {
        setError(errMsg(e));
      }
    });

  const fileInput = (set: (t: string) => void) => (
    <label className={cn(smallButton, 'cursor-pointer')}>
      <Upload className="w-4 h-4" /> Open file
      <input
        type="file"
        accept=".json,.json5,.jsonc,application/json"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void f.text().then(set);
          e.target.value = '';
        }}
      />
    </label>
  );

  return (
    <>
      <PanelSection title="Second document" hint="The editor holds the first (left) document. Paste the second here.">
        <div className="space-y-2">
          <TextArea id="cmp-other" label="Second document" value={other} onChange={setOther} rows={8} placeholder='{ "id": 1, ... }' />
          <Row>
            {fileInput(setOther)}
            <button type="button" className={smallButton} disabled={!s.text.trim()} onClick={() => setOther(s.text)} title="Start from a copy of the current document">
              Copy current
            </button>
          </Row>
        </div>
      </PanelSection>
      <PanelSection title="Options">
        <Choice
          label="Lists"
          value={arrays}
          onChange={(v) => setArrays(v as ArrayMode)}
          options={[
            { value: 'index', label: 'By position' },
            { value: 'key', label: 'By key', title: 'Match items by id, _id, key or name' },
            { value: 'unordered', label: 'Any order' },
          ]}
        />
        {arrays === 'key' && (
          <div className="pb-2">
            <Label htmlFor="cmp-key" hint="Leave empty to try id, _id, key and name.">
              Item key
            </Label>
            <TextField id="cmp-key" value={arrayKey} onChange={setArrayKey} placeholder="id" mono />
          </div>
        )}
        <div className="py-2">
          <Label htmlFor="cmp-ignore" hint="One per line: /meta/updatedAt, items[*].id, **.timestamp">
            Ignore paths
          </Label>
          <TextArea id="cmp-ignore" value={ignore} onChange={setIgnore} rows={2} />
        </div>
        <Toggle label="Ignore letter case" checked={ignoreCase} onChange={setIgnoreCase} />
        <Toggle label="Loose types" checked={looseTypes} onChange={setLooseTypes} hint={'"1" equals 1, "true" equals true.'} />
        <div className="py-2">
          <Label htmlFor="cmp-tol" hint="Numbers closer than this count as equal.">
            Number tolerance
          </Label>
          <TextField id="cmp-tol" value={tolerance} onChange={setTolerance} placeholder="0" type="number" />
        </div>
        <Row className="mt-2">
          <button type="button" className={smallButton} disabled={!other.trim()} onClick={() => void compare()}>
            Compare
          </button>
          <button type="button" className={smallButton} disabled={!other.trim()} onClick={() => void textDiff()}>
            Line diff
          </button>
        </Row>
      </PanelSection>
      <PanelSection title="Patches">
        <Row>
          <button type="button" className={smallButton} disabled={!other.trim()} onClick={() => void makePatch('json')}>
            Make JSON Patch
          </button>
          <button type="button" className={smallButton} disabled={!other.trim()} onClick={() => void makePatch('merge')}>
            Make Merge Patch
          </button>
        </Row>
        <div className="mt-3 space-y-2">
          <Label htmlFor="cmp-patch" hint="A JSON Patch (a list of operations) or a Merge Patch (an object).">
            Apply a patch to the document
          </Label>
          <TextArea id="cmp-patch" value={patchText} onChange={setPatchText} rows={4} placeholder='[{ "op": "replace", "path": "/name", "value": "New" }]' />
          <button type="button" className={smallButton} disabled={!patchText.trim()} onClick={() => void applyPatch()}>
            Preview patched document
          </button>
        </div>
      </PanelSection>
      {error && (
        <div className="pb-4">
          <Note tone="error">{error}</Note>
        </div>
      )}
    </>
  );
};
