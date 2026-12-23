'use client';

import React from 'react';
import { PanelSection } from '@/components/tools/Editor';
import { Note } from '@/components/tools/PanelControls';
import { StatTile } from '@/components/tools/TextKit';
import { formatBytes } from '@/lib/devdata/json/stats';
import type { Studio } from '../../useJsonStudio';

/** One-hue horizontal bars with the number written beside each (works as its own table). */
const Bars = ({ rows, label }: { rows: { name: string; value: number }[]; label: string }) => {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <table className="w-full text-[13px]" aria-label={label}>
      <tbody>
        {rows.map((r) => (
          <tr key={r.name} title={`${r.name}: ${r.value.toLocaleString()}`} className="group">
            <th scope="row" className="py-1 pr-2 text-left font-mono font-normal text-gray-600 dark:text-gray-300 truncate max-w-[110px]">
              {r.name}
            </th>
            <td className="py-1 w-full">
              <div className="h-3 rounded-r-[4px] bg-ft-purple/85 group-hover:bg-ft-purple dark:bg-ft-violet/80 dark:group-hover:bg-ft-violet" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
            </td>
            <td className="py-1 pl-2 text-right tabular-nums text-ft-ink dark:text-white">{r.value.toLocaleString()}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

export const StatsPanel = ({ s }: { s: Studio }) => {
  const st = s.parsed?.stats;
  if (!st) return <PanelSection>{s.parsed && !s.parsed.ok ? <Note tone="error">Fix the error to see the numbers.</Note> : <Note>Add a JSON document to see its size, shape and data quality.</Note>}</PanelSection>;
  const types = Object.entries(st.types)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([name, value]) => ({ name, value }));
  return (
    <>
      <PanelSection title="Size">
        <div className="grid grid-cols-2 gap-2">
          <StatTile label="As typed" value={formatBytes(st.bytes)} />
          <StatTile label="Minified" value={formatBytes(st.minifiedBytes)} />
          <StatTile label="Pretty (2)" value={formatBytes(st.prettyBytes)} />
          <StatTile label="Values" value={st.nodes.toLocaleString()} />
          <StatTile label="Objects" value={st.objects.toLocaleString()} />
          <StatTile label="Lists" value={st.arrays.toLocaleString()} />
          <StatTile label="Keys" value={st.properties.toLocaleString()} />
          <StatTile label="Max depth" value={st.maxDepth} />
        </div>
      </PanelSection>
      <PanelSection title="Types">
        <Bars rows={types} label="Values by type" />
      </PanelSection>
      {st.topKeys.length > 0 && (
        <PanelSection title="Most used keys">
          <Bars rows={st.topKeys.slice(0, 12).map((k) => ({ name: k.key, value: k.count }))} label="Most used keys" />
        </PanelSection>
      )}
      <PanelSection title="Data quality">
        <ul className="space-y-1 text-[13px] text-gray-600 dark:text-gray-300">
          <li>{st.nulls.toLocaleString()} null values</li>
          <li>{st.emptyStrings.toLocaleString()} empty strings</li>
          <li>{st.emptyContainers.toLocaleString()} empty objects or lists</li>
          <li>{st.duplicates.length.toLocaleString()} duplicate keys</li>
          <li>Longest string: {st.longestString.toLocaleString()} characters</li>
          {st.largestArray && (
            <li>
              Largest list:{' '}
              <button type="button" className="font-mono text-ft-purple dark:text-ft-violet hover:underline" onClick={() => void s.locate(st.largestArray!.pointer)}>
                {st.largestArray.pointer || '/'}
              </button>{' '}
              ({st.largestArray.length.toLocaleString()} items)
            </li>
          )}
        </ul>
        {st.inconsistencies.length > 0 && (
          <div className="mt-3">
            <p className="mb-1 text-[13px] font-semibold text-amber-700 dark:text-amber-300">Inconsistent fields in lists</p>
            <ul className="space-y-1 text-[12.5px] max-h-60 overflow-y-auto">
              {st.inconsistencies.slice(0, 100).map((i, n) => (
                <li key={n}>
                  <span className="font-mono text-gray-500">{i.path}</span> {i.detail}
                </li>
              ))}
            </ul>
          </div>
        )}
      </PanelSection>
    </>
  );
};
