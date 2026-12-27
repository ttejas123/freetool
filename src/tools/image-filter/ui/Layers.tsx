'use client';

/*
 * The filter stack. The top of the list is the top layer (applied last), like other editors.
 * Rows reorder by dragging the grip (mouse, pen or touch) or with the arrow keys on the grip.
 */
import React, { useRef, useState } from 'react';
import { Copy, Eye, EyeOff, GripVertical, Plus, Trash2 } from 'lucide-react';
import { toolbarSecondary } from '@/components/tools/Editor';
import { SelectField, rowTitle } from '@/components/tools/Studio';
import { RangeField } from '@/components/tools/RangeField';
import { cn } from '@/lib/utils';
import { BLEND_MODES, type BlendMode } from '../engine/blend';
import { isFullMask } from '../engine/mask';
import type { FilterLayer } from '../engine/pipeline';
import { getFilter } from '../engine/registry';

const iconBtn = 'w-8 h-8 shrink-0 grid place-items-center rounded-full text-gray-400 hover:text-ft-ink hover:bg-ft-mist dark:hover:text-white dark:hover:bg-white/10 transition-colors';

export const layerName = (l: FilterLayer) => getFilter(l.id)?.name ?? l.id;

const meta = (l: FilterLayer) => {
  const bits: string[] = [];
  if ((l.blend ?? 'normal') !== 'normal') bits.push(BLEND_MODES.find((b) => b.value === l.blend)?.label ?? '');
  if ((l.opacity ?? 100) < 100) bits.push(`${l.opacity}%`);
  if (!isFullMask(l.mask)) bits.push('Masked');
  return bits.join(' · ');
};

export const LayersPanel = ({
  layers,
  selected,
  thumbs,
  onSelect,
  onToggle,
  onMove,
  onDuplicate,
  onDelete,
  onAdd,
}: {
  /** Bottom layer first, as the pipeline runs them. */
  layers: FilterLayer[];
  selected: string | null;
  thumbs: Record<string, string>;
  onSelect: (key: string) => void;
  onToggle: (key: string) => void;
  /** Move the layer at stack index `from` to stack index `to`. */
  onMove: (from: number, to: number) => void;
  onDuplicate: (key: string) => void;
  onDelete: (key: string) => void;
  onAdd: () => void;
}) => {
  const list = [...layers].reverse(); // top first
  const rows = useRef<(HTMLLIElement | null)[]>([]);
  const [drag, setDrag] = useState<{ key: string; from: number; over: number; dy: number; y0: number } | null>(null);
  const toStack = (row: number) => layers.length - 1 - row;

  const startDrag = (e: React.PointerEvent, key: string, row: number) => {
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDrag({ key, from: row, over: row, dy: 0, y0: e.clientY });
  };
  const moveDrag = (e: React.PointerEvent) => {
    if (!drag) return;
    const mids = rows.current.slice(0, list.length).map((r) => {
      const b = r?.getBoundingClientRect();
      return b ? b.top + b.height / 2 : 0;
    });
    let over = 0;
    for (let i = 0; i < mids.length; i++) if (e.clientY > mids[i]) over = i;
    if (e.clientY < mids[0]) over = 0;
    setDrag({ ...drag, over, dy: e.clientY - drag.y0 });
  };
  const endDrag = () => {
    if (drag && drag.over !== drag.from) onMove(toStack(drag.from), toStack(drag.over));
    setDrag(null);
  };

  return (
    <div>
      {list.length ? (
        <ol aria-label="Filter layers, top first" className="grid gap-1.5">
          {list.map((l, row) => {
            const key = l.key ?? `${row}`;
            const on = selected === key;
            const hidden = l.visible === false;
            const dragging = drag?.key === key;
            const shift = drag && !dragging ? (drag.from < row && drag.over >= row ? -1 : drag.from > row && drag.over <= row ? 1 : 0) : 0;
            return (
              <li
                key={key}
                ref={(el) => {
                  rows.current[row] = el;
                }}
                className={cn(
                  'flex items-center gap-1.5 rounded-xl border-[1.5px] bg-white dark:bg-[#111] pr-1 transition-[border-color,transform] duration-150',
                  on ? 'border-ft-purple' : 'border-gray-200 dark:border-white/10',
                  dragging && 'relative z-10 duration-0',
                )}
                style={dragging ? { transform: `translateY(${drag.dy}px)` } : shift ? { transform: `translateY(${shift * 100}%)` } : undefined}
              >
                <button
                  type="button"
                  aria-label={`Move ${layerName(l)}. Use the up and down arrow keys.`}
                  title="Drag to reorder"
                  onPointerDown={(e) => startDrag(e, key, row)}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={() => setDrag(null)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowUp' && row > 0) {
                      e.preventDefault();
                      onMove(toStack(row), toStack(row - 1));
                    } else if (e.key === 'ArrowDown' && row < list.length - 1) {
                      e.preventDefault();
                      onMove(toStack(row), toStack(row + 1));
                    }
                  }}
                  className="w-7 self-stretch grid place-items-center text-gray-400 hover:text-ft-ink dark:hover:text-white cursor-grab active:cursor-grabbing touch-none"
                >
                  <GripVertical className="w-4 h-4" />
                </button>
                <button type="button" onClick={() => onSelect(key)} aria-pressed={on} className="flex flex-1 min-w-0 items-center gap-2.5 py-1.5 text-left">
                  <span className={cn('w-11 h-8 shrink-0 rounded-md bg-ft-mist dark:bg-white/5 bg-cover bg-center', hidden && 'opacity-40')} style={thumbs[l.id] ? { backgroundImage: `url(${thumbs[l.id]})` } : undefined} />
                  <span className="min-w-0">
                    <span className={cn('block truncate text-[14px] font-medium', hidden ? 'text-gray-400' : 'text-ft-ink dark:text-white')}>{layerName(l)}</span>
                    {meta(l) && <span className="block truncate text-[12px] text-gray-500 dark:text-gray-400">{meta(l)}</span>}
                  </span>
                </button>
                {on && (
                  <>
                    <button type="button" onClick={() => onDuplicate(key)} className={iconBtn} aria-label={`Duplicate ${layerName(l)}`} title="Duplicate">
                      <Copy className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={() => onDelete(key)} className={iconBtn} aria-label={`Delete ${layerName(l)}`} title="Delete">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button type="button" onClick={() => onToggle(key)} className={iconBtn} aria-label={hidden ? `Show ${layerName(l)}` : `Hide ${layerName(l)}`} aria-pressed={!hidden} title={hidden ? 'Show' : 'Hide'}>
                  {hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="pt-1 text-sm text-gray-500 dark:text-gray-400">No filters yet. Add one to start a stack: each filter works on the result of the ones below it.</p>
      )}
      <button type="button" onClick={onAdd} className={cn(toolbarSecondary, 'mt-3 w-full')}>
        <Plus className="w-4 h-4" />
        Add filter
      </button>
    </div>
  );
};

/** Opacity and blend mode of the selected layer. */
export const LayerBlend = ({ layer, onChange }: { layer: FilterLayer; onChange: (patch: Partial<FilterLayer>) => void }) => (
  <div>
    <RangeField id="layer-opacity" label="Opacity" value={layer.opacity ?? 100} min={0} max={100} unit="%" onChange={(opacity) => onChange({ opacity })} hint="How much of this layer shows over the layers below." />
    <div className="flex items-center justify-between gap-3 py-3">
      <label htmlFor="layer-blend" className={cn(rowTitle, 'text-[15px]')}>
        Blend
      </label>
      <SelectField id="layer-blend" value={layer.blend ?? 'normal'} onChange={(v) => onChange({ blend: v as BlendMode })} options={BLEND_MODES} className="w-40" />
    </div>
  </div>
);
