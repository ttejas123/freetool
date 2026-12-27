'use client';

import React, { useState } from 'react';
import { Upload } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { Choice, Note, Toggle } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import { CONV_FORMATS, convFormatFromName, type ConvFormat, type ConvertOptions } from '@/lib/devdata/convert';
import type { Studio } from '../../useJsonStudio';
import { run } from '../../worker/client';
import { Label, Row, Select, TextArea, TextField, smallButton, errMsg } from '../bits';
import { formatBytes } from '@/lib/devdata/json/stats';

const TARGETS = CONV_FORMATS.filter((f) => f.id !== 'json');

export const ConvertPanel = ({ s }: { s: Studio }) => {
  const [dir, setDir] = useState<'out' | 'in'>('out');
  const [fmt, setFmt] = useState<ConvFormat>('yaml');
  const info = CONV_FORMATS.find((f) => f.id === fmt)!;
  const [o, setO] = useState<ConvertOptions>({ indent: 2, xmlRoot: 'root', xmlItem: 'item', xmlTypes: false, flatten: true, formulaGuard: true, delimiter: ',', table: 'data', dialect: 'postgres', feedTitle: 'Feed', feedLink: 'https://example.com/' });
  const [input, setInput] = useState<{ text?: string; bytes?: Uint8Array; name?: string }>({});
  const [error, setError] = useState('');
  const set = (patch: Partial<ConvertOptions>) => setO({ ...o, ...patch });
  const table = ['csv', 'tsv', 'xlsx', 'parquet', 'sql', 'html', 'markdown'].includes(fmt);

  const convertOut = () =>
    s.job(`Converting to ${info.name}`, async () => {
      setError('');
      try {
        if (s.doc === undefined) throw new Error('The document is not valid yet.');
        const r = await run('fromJson', [s.doc, fmt, { ...o, delimiter: fmt === 'tsv' ? '\t' : o.delimiter }], { timeout: 60_000 });
        const name = `converted.${info.ext}`;
        if (r.bytes) {
          s.showResult({ title: `${info.name} · ${formatBytes(r.bytes.length)}${r.rows !== undefined ? ` · ${r.rows.toLocaleString()} rows` : ''}`, bytes: r.bytes, filename: name, mime: info.mime, notes: [...(info.lossy ? [info.lossy] : []), ...r.notes] });
        } else {
          s.showResult({ title: `${info.name}${r.rows !== undefined ? ` · ${r.rows.toLocaleString()} rows` : ''}`, text: r.text ?? '', language: info.lang, filename: name, mime: info.mime, notes: [...(info.lossy ? [info.lossy] : []), ...r.notes] });
        }
      } catch (e) {
        setError(errMsg(e));
      }
    });

  const convertIn = () =>
    s.job(`Reading ${info.name}`, async () => {
      setError('');
      try {
        const src = info.binary ? input.bytes : (input.text ?? (input.bytes ? new TextDecoder().decode(input.bytes) : undefined));
        if (!src || (typeof src === 'string' && !src.trim())) throw new Error(info.binary ? 'Choose a file first.' : 'Paste the text or choose a file first.');
        const r = await run('toJson', [src, fmt, o], { timeout: 60_000 });
        const text = await run('stringify', [r.value, { indent: s.fmt.indent || 2 }]);
        s.showResult({ title: `${info.name} → JSON`, text, language: 'json', filename: 'converted.json', notes: [...(info.lossyIn ? [info.lossyIn] : []), ...r.notes], applyLabel: 'Open as document', onApply: () => s.setText(text) });
      } catch (e) {
        setError(errMsg(e));
      }
    });

  const onFile = async (f: File) => {
    const guess = convFormatFromName(f.name);
    const target = guess && guess !== 'json' ? guess : fmt;
    if (guess && guess !== 'json') setFmt(guess);
    const binary = CONV_FORMATS.find((x) => x.id === target)?.binary;
    if (binary) setInput({ bytes: new Uint8Array(await f.arrayBuffer()), name: f.name });
    else setInput({ text: await f.text(), name: f.name });
  };

  return (
    <>
      <PanelSection>
        <Choice
          value={dir}
          onChange={(v) => {
            setDir(v as 'out' | 'in');
            setError('');
          }}
          options={[
            { value: 'out', label: 'JSON → other' },
            { value: 'in', label: 'Other → JSON' },
          ]}
        />
        <div className="pt-2">
          <Label htmlFor="cv-format">Format</Label>
          <Select id="cv-format" value={fmt} onChange={(v) => setFmt(v)} options={TARGETS.map((f) => ({ value: f.id, label: f.name }))} />
        </div>
        {(dir === 'out' ? info.lossy : info.lossyIn) && (
          <div className="pt-3">
            <Note tone="warn">{dir === 'out' ? info.lossy : info.lossyIn}</Note>
          </div>
        )}
        {dir === 'out' && !info.lossy && (
          <p className="pt-3 text-[12.5px] text-gray-500 dark:text-gray-400">Lossless: converting back gives the same JSON.</p>
        )}
      </PanelSection>

      <PanelSection title="Options">
        {['yaml', 'xml', 'jsonl'].includes(fmt) && dir === 'out' && fmt !== 'jsonl' && (
          <Choice label="Indent" value={o.indent ?? 2} onChange={(v) => set({ indent: v })} options={[2, 4].map((n) => ({ value: n, label: String(n) }))} />
        )}
        {fmt === 'xml' && dir === 'out' && (
          <div className="grid grid-cols-2 gap-2 py-2">
            <div>
              <Label htmlFor="cv-root">Root element</Label>
              <TextField id="cv-root" value={o.xmlRoot ?? ''} onChange={(v) => set({ xmlRoot: v })} mono />
            </div>
            <div>
              <Label htmlFor="cv-item">List item element</Label>
              <TextField id="cv-item" value={o.xmlItem ?? ''} onChange={(v) => set({ xmlItem: v })} mono />
            </div>
          </div>
        )}
        {fmt === 'xml' && dir === 'in' && <Toggle label="Detect numbers and true/false" checked={!!o.xmlTypes} onChange={(v) => set({ xmlTypes: v })} hint="Off keeps every value as text (no leading zeros or long IDs lost)." />}
        {table && dir === 'out' && (
          <>
            <Toggle label="Flatten nested objects" checked={o.flatten !== false} onChange={(v) => set({ flatten: v })} hint="Nested keys become a.b columns; off writes them as JSON text." />
            {['csv', 'tsv', 'xlsx'].includes(fmt) && <Toggle label="Formula guard" checked={o.formulaGuard !== false} onChange={(v) => set({ formulaGuard: v })} hint="Cells starting with = + - @ get a ' so spreadsheets do not run them as formulas (CSV injection)." />}
          </>
        )}
        {fmt === 'csv' && (
          <Choice
            label="Delimiter"
            value={o.delimiter ?? ','}
            onChange={(v) => set({ delimiter: v })}
            options={[
              { value: ',', label: 'Comma' },
              { value: ';', label: 'Semicolon' },
              { value: '|', label: 'Pipe' },
            ]}
          />
        )}
        {fmt === 'sql' && dir === 'out' && (
          <>
            <div className="py-2">
              <Label htmlFor="cv-table">Table name</Label>
              <TextField id="cv-table" value={o.table ?? ''} onChange={(v) => set({ table: v })} mono />
            </div>
            <Choice
              label="Dialect"
              value={o.dialect ?? 'postgres'}
              onChange={(v) => set({ dialect: v as ConvertOptions['dialect'] })}
              options={[
                { value: 'postgres', label: 'PostgreSQL' },
                { value: 'mysql', label: 'MySQL' },
                { value: 'sqlite', label: 'SQLite' },
              ]}
            />
          </>
        )}
        {fmt === 'rss' && dir === 'out' && (
          <div className="grid grid-cols-2 gap-2 py-2">
            <div>
              <Label htmlFor="cv-ft">Feed title</Label>
              <TextField id="cv-ft" value={o.feedTitle ?? ''} onChange={(v) => set({ feedTitle: v })} />
            </div>
            <div>
              <Label htmlFor="cv-fl">Feed link</Label>
              <TextField id="cv-fl" value={o.feedLink ?? ''} onChange={(v) => set({ feedLink: v })} />
            </div>
          </div>
        )}
        {!['yaml', 'xml', 'csv', 'sql', 'rss'].includes(fmt) && !table && <p className="text-[13px] text-gray-500 dark:text-gray-400">No options for {info.name}.</p>}
      </PanelSection>

      <PanelSection>
        {dir === 'in' && (
          <div className="space-y-2 pb-3">
            {!info.binary && <TextArea id="cv-input" label={`${info.name} input`} value={input.text ?? ''} onChange={(t) => setInput({ text: t })} rows={7} placeholder={`Paste ${info.name} here, or choose a file`} />}
            <Row>
              <label className={cn(smallButton, 'cursor-pointer')}>
                <Upload className="w-4 h-4" /> Choose file
                <input
                  type="file"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void onFile(f);
                    e.target.value = '';
                  }}
                />
              </label>
              {input.name && <span className="text-[12.5px] text-gray-500 truncate max-w-[160px]">{input.name}</span>}
            </Row>
          </div>
        )}
        <button type="button" className={smallButton} disabled={dir === 'out' ? s.doc === undefined : !input.text && !input.bytes} onClick={() => void (dir === 'out' ? convertOut() : convertIn())}>
          Convert
        </button>
        {error && (
          <div className="mt-3">
            <Note tone="error">{error}</Note>
          </div>
        )}
        <p className="mt-3 text-[12.5px] text-gray-500 dark:text-gray-400">
          Need more table formats, cleaning or many files at once? Use the{' '}
          <a href="/data-converter/" className="text-ft-purple dark:text-ft-violet hover:underline">
            Data Converter
          </a>
          .
        </p>
      </PanelSection>
    </>
  );
};
