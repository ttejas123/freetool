'use client';

import React, { useEffect, useRef, useState } from 'react';
import { PanelSection } from '@/components/tools/Editor';
import { Choice, Note, Toggle } from '@/components/tools/PanelControls';
import { CODE_TARGETS } from '@/lib/devdata/codegen';
import type { GenOptions } from '@/lib/devdata/codegen/types';
import type { Studio } from '../../useJsonStudio';
import { run } from '../../worker/client';
import { Label, Select, TextField, errMsg } from '../bits';

const GROUPS = [...new Set(CODE_TARGETS.map((t) => t.group))];

export const CodePanel = ({ s, initialTarget = 'typescript' }: { s: Studio; initialTarget?: string }) => {
  const [target, setTarget] = useState(initialTarget);
  const t = CODE_TARGETS.find((x) => x.id === target) ?? CODE_TARGETS[0];
  const [o, setO] = useState<GenOptions>({ rootName: 'Root', naming: 'auto', optional: 'detect', tsStyle: 'interface', javaStyle: 'class', draft: '2020-12', readonly: false, strict: false, pkg: '' });
  const [error, setError] = useState('');
  const seq = useRef(0);

  // regenerate as settings or the document change
  useEffect(() => {
    if (s.doc === undefined) return;
    const n = ++seq.current;
    const timer = setTimeout(async () => {
      try {
        const name = /^[A-Za-z_][\w]*$/.test(o.rootName) ? o.rootName : 'Root';
        const r = await run('codegen', [s.doc!, target, { ...o, rootName: name }]);
        if (n !== seq.current) return;
        setError('');
        s.showResult({
          title: `${t.name}${t.needs ? ` · needs ${t.needs}` : ''}`,
          text: r.code,
          language: t.lang,
          filename: `${name}.${t.ext}`,
          notes: [...(name !== o.rootName ? ['The type name must start with a letter and use letters, digits and _ only, so "Root" was used.'] : []), ...r.notes],
        });
      } catch (e) {
        if (n === seq.current) setError(errMsg(e));
      }
    }, 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.doc, target, o]);

  const set = (patch: Partial<GenOptions>) => setO({ ...o, ...patch });

  return (
    <>
      <PanelSection title="Language">
        <Select id="cg-target" label="Target" value={target} onChange={setTarget} groups={GROUPS.map((g) => ({ label: g, options: CODE_TARGETS.filter((x) => x.group === g).map((x) => ({ value: x.id, label: x.name })) }))} />
        {t.needs && <p className="mt-2 text-[12.5px] text-gray-500 dark:text-gray-400">Uses {t.needs}.</p>}
      </PanelSection>
      <PanelSection title="Names">
        <div className="pb-2">
          <Label htmlFor="cg-root">Root type name</Label>
          <TextField id="cg-root" value={o.rootName} onChange={(v) => set({ rootName: v })} mono />
        </div>
        <Choice
          label="Field names"
          value={o.naming}
          onChange={(v) => set({ naming: v as GenOptions['naming'] })}
          cols={3}
          options={[
            { value: 'auto', label: 'Language style', title: 'Each language’s usual style, mapped to the JSON key' },
            { value: 'keep', label: 'As in JSON' },
            { value: 'camel', label: 'camelCase' },
            { value: 'pascal', label: 'PascalCase' },
            { value: 'snake', label: 'snake_case' },
          ]}
        />
        <Choice
          label="Optional fields"
          value={o.optional}
          onChange={(v) => set({ optional: v as GenOptions['optional'] })}
          options={[
            { value: 'detect', label: 'From data', title: 'Missing in some list items → optional' },
            { value: 'all', label: 'All' },
            { value: 'none', label: 'None' },
          ]}
        />
      </PanelSection>
      {(t.options?.length ?? 0) > 0 && (
        <PanelSection title="Options">
          {t.options?.includes('tsStyle') && (
            <Choice
              label="Declare as"
              value={o.tsStyle ?? 'interface'}
              onChange={(v) => set({ tsStyle: v as 'interface' | 'type' })}
              options={[
                { value: 'interface', label: 'interface' },
                { value: 'type', label: 'type' },
              ]}
            />
          )}
          {t.options?.includes('javaStyle') && (
            <Choice
              label="Java style"
              value={o.javaStyle ?? 'class'}
              onChange={(v) => set({ javaStyle: v as 'class' | 'record' })}
              options={[
                { value: 'class', label: 'Classes' },
                { value: 'record', label: 'Records (16+)' },
              ]}
            />
          )}
          {t.options?.includes('readonly') && <Toggle label="Read-only fields" checked={!!o.readonly} onChange={(v) => set({ readonly: v })} />}
          {t.options?.includes('strict') && <Toggle label="Reject unknown keys" checked={!!o.strict} onChange={(v) => set({ strict: v })} />}
          {t.options?.includes('pkg') && (
            <div className="py-2">
              <Label htmlFor="cg-pkg" hint="Package, namespace or module name.">
                Package
              </Label>
              <TextField id="cg-pkg" value={o.pkg ?? ''} onChange={(v) => set({ pkg: v })} mono placeholder="com.example.model" />
            </div>
          )}
          {t.options?.includes('draft') && (
            <Choice
              label="Draft"
              value={o.draft ?? '2020-12'}
              onChange={(v) => set({ draft: v as GenOptions['draft'] })}
              options={[
                { value: '2020-12', label: '2020-12' },
                { value: '2019-09', label: '2019-09' },
                { value: '7', label: '7' },
                { value: '4', label: '4' },
              ]}
            />
          )}
        </PanelSection>
      )}
      <PanelSection>
        {s.doc === undefined ? <Note>Add a valid JSON document to generate code.</Note> : <Note>Types are inferred from this example: fields missing in some items become optional, mixed values become unions, and numbers past 64 bits get big-number types. Review before shipping.</Note>}
        {error && (
          <div className="mt-2">
            <Note tone="error">{error}</Note>
          </div>
        )}
      </PanelSection>
    </>
  );
};
