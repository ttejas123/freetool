'use client';

import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { Note, Toggle } from '@/components/tools/PanelControls';
import { TRANSFORMS, defaultParams, type StepParam } from '@/lib/devdata/transform/ops';
import type { Studio } from '../../useJsonStudio';
import { run } from '../../worker/client';
import { Label, Row, Select, TextArea, TextField, smallButton, errMsg } from '../bits';

const ParamField = ({ p, value, onChange }: { p: StepParam; value: string | number | boolean; onChange: (v: string | number | boolean) => void }) => {
  const id = `tf-${p.id}`;
  if (p.type === 'boolean') return <Toggle label={p.label} checked={!!value} onChange={onChange} hint={p.hint} />;
  return (
    <div className="py-2">
      <Label htmlFor={id} hint={p.hint}>
        {p.label}
      </Label>
      {p.type === 'select' ? (
        <Select id={id} value={String(value)} onChange={onChange} options={p.options ?? []} />
      ) : p.type === 'json' || p.type === 'lines' ? (
        <TextArea id={id} value={String(value)} onChange={onChange} rows={p.type === 'json' ? 6 : 3} placeholder={p.placeholder} />
      ) : (
        <TextField id={id} value={String(value)} onChange={(v) => onChange(p.type === 'number' ? Number(v) : v)} type={p.type === 'number' ? 'number' : 'text'} placeholder={p.placeholder} mono />
      )}
    </div>
  );
};

export const TransformPanel = ({ s }: { s: Studio }) => {
  const [id, setId] = useState(TRANSFORMS[0].id);
  const step = TRANSFORMS.find((t) => t.id === id)!;
  const [params, setParams] = useState<Record<string, Record<string, string | number | boolean>>>({});
  const values = { ...defaultParams(step), ...(params[id] ?? {}) };
  const [error, setError] = useState('');

  const preview = () =>
    s.job(`Running ${step.name}`, async () => {
      setError('');
      try {
        if (s.doc === undefined) throw new Error('The document is not valid yet.');
        const r = await run('transform', [id, s.doc, values], { timeout: 30_000 });
        const text = await run('stringify', [r.value, { indent: s.fmt.indent || 2, sortKeys: s.fmt.sortKeys }]);
        s.showResult({
          title: `${step.name}: ${r.summary}`,
          text,
          language: 'json',
          filename: `${id}.json`,
          notes: step.destructive ? ['This step changes or drops data. Check the preview; Undo (Ctrl+Z) brings the old document back after applying.'] : [],
          applyLabel: 'Apply to document',
          onApply: () => s.setText(text),
        });
      } catch (e) {
        setError(errMsg(e));
      }
    });

  return (
    <>
      <PanelSection title="Transform" hint="Preview first, then apply. Every applied step can be undone.">
        <Select id="tf-step" label="Step" value={id} onChange={(v) => setId(v)} options={TRANSFORMS.map((t) => ({ value: t.id, label: t.name }))} />
        <p className="mt-2 text-[13px] text-gray-600 dark:text-gray-300">{step.hint}</p>
        {step.destructive && (
          <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-amber-700 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4" /> Changes or removes data
          </p>
        )}
      </PanelSection>
      {step.params.length > 0 && (
        <PanelSection title="Settings">
          {step.params.map((p) => (
            <ParamField key={p.id} p={p} value={values[p.id]} onChange={(v) => setParams({ ...params, [id]: { ...values, [p.id]: v } })} />
          ))}
        </PanelSection>
      )}
      <PanelSection>
        <Row>
          <button type="button" className={smallButton} disabled={s.doc === undefined} onClick={() => void preview()}>
            Preview
          </button>
          <button type="button" className={smallButton} onClick={() => setParams({ ...params, [id]: {} })}>
            Reset settings
          </button>
        </Row>
        {error && (
          <div className="mt-3">
            <Note tone="error">{error}</Note>
          </div>
        )}
        <p className="mt-3 text-[12.5px] text-gray-500 dark:text-gray-400">
          The same steps are in the{' '}
          <a href="/pipeline-builder/" className="text-ft-purple dark:text-ft-violet hover:underline">
            Pipeline Builder
          </a>{' '}
          for repeatable flows.
        </p>
      </PanelSection>
    </>
  );
};
