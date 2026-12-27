'use client';

/*
 * Send the table (after Clean and Steps, all rows) to another FreeTool tool in this browser.
 * The data goes through IndexedDB on this device (lib/handoff); nothing is uploaded.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowUpRight, Loader2 } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { Note } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import type { FormatId } from '@/lib/data/formats';
import { defaultWrite, type WriteOptions } from '@/lib/data/options';
import { HANDOFF_MAX_TEXT, sendHandoff, type HandoffTarget } from '@/lib/handoff/client';
import { tableName } from '@/lib/data/sql';
import { request } from '../worker/client';
import type { Ds } from './useDatasets';

const TARGETS: { id: HandoffTarget; name: string; what: string; format: FormatId; ext: string; options?: Partial<WriteOptions> }[] = [
  { id: 'data-visualizer', name: 'Data Visualizer', what: 'Charts from this table (CSV)', format: 'csv', ext: 'csv', options: { formulaGuard: false } },
  { id: 'sql-playground', name: 'SQL Playground', what: 'A PostgreSQL script that makes this table', format: 'sql', ext: 'sql', options: { dialect: 'postgres', batch: 500 } },
  { id: 'json-formatter', name: 'JSON Formatter', what: 'This table as JSON', format: 'json', ext: 'json' },
];

export const SendTo = ({ ds }: { ds: Ds }) => {
  const router = useRouter();
  const [busy, setBusy] = useState<HandoffTarget | null>(null);
  const [error, setError] = useState('');
  const send = async (t: (typeof TARGETS)[number]) => {
    setBusy(t.id);
    setError('');
    try {
      const base = ds.name.replace(/\.[^.]+$/, '') || 'data';
      const r = await request<'exported'>({ type: 'export', key: ds.key, format: t.format, options: { ...defaultWrite(), table: tableName(ds.name, new Set()), ...t.options }, preview: 0, all: true });
      if (r.out.bytes.length > HANDOFF_MAX_TEXT) throw new Error(`This table is too big to send (${Math.round(r.out.bytes.length / 1048576)} MB). Download it and open the file in ${t.name}.`);
      const text = new TextDecoder().decode(r.out.bytes);
      router.push(await sendHandoff({ from: 'data-converter', to: t.id, colors: [], text, textName: `${base}.${t.ext}` }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send.');
      setBusy(null);
    }
  };
  return (
    <PanelSection title="Open in another tool">
      <div className="space-y-1.5">
        {TARGETS.map((t) => (
          <button
            key={t.id}
            type="button"
            disabled={!!busy || !ds.result}
            onClick={() => void send(t)}
            className={cn('w-full flex items-center gap-3 rounded-xl border border-gray-200 dark:border-white/10 px-3 py-2.5 text-left transition-colors hover:border-gray-900 dark:hover:border-white disabled:opacity-50')}
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold text-ft-ink dark:text-white">{t.name}</span>
              <span className="block truncate text-[12.5px] text-gray-500 dark:text-gray-400">{t.what}</span>
            </span>
            {busy === t.id ? <Loader2 className="w-4 h-4 animate-spin text-ft-purple" /> : <ArrowUpRight className="w-4 h-4 text-gray-400" />}
          </button>
        ))}
      </div>
      {error && (
        <div className="mt-2">
          <Note tone="error">{error}</Note>
        </div>
      )}
    </PanelSection>
  );
};
