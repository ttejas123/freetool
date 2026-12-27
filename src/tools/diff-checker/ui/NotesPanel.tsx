'use client';

/*
 * Notes on changes. Each note is about one change the current view lists (a block of lines, a JSON
 * path, a table row, a file, a log message) or about the whole comparison. Notes go into every
 * report and are kept with a saved project; they are not stored anywhere on their own.
 */
import { useMemo, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MAX_NOTE, makeNote, type DiffNote, type NoteAnchor } from '@/lib/compare/projects';
import { PanelSection } from '@/components/tools/Editor';
import { Note, smallButton } from '@/components/tools/PanelControls';
import { fieldClass } from '@/components/tools/Studio';

const field = cn(fieldClass, 'h-10');

export const NotesPanel = ({
  anchors,
  notes,
  setNotes,
  pick,
  setPick,
  hasResult,
}: {
  anchors: NoteAnchor[] | undefined;
  notes: DiffNote[];
  setNotes: (fn: (n: DiffNote[]) => DiffNote[]) => void;
  /** Anchor key chosen for the next note ('' = whole comparison). */
  pick: string;
  setPick: (k: string) => void;
  hasResult: boolean;
}) => {
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const live = useMemo(() => new Map((anchors ?? []).map((a) => [a.key, a])), [anchors]);
  const chosen = pick ? live.get(pick) : undefined;

  const add = () => {
    if (!text.trim()) return;
    setNotes((n) => [...n, makeNote(chosen ?? null, text)]);
    setText('');
  };

  return (
    <>
      <PanelSection title="Add a note" hint="Notes appear in every report and are kept when you save a project. Nothing is uploaded.">
        {!hasResult && <Note>Compare two versions first; notes can then be attached to any change.</Note>}
        <label className="block text-sm text-gray-600 dark:text-gray-300">
          This note is about
          <select className={cn(field, 'mt-1')} aria-label="Change the note is about" value={chosen ? pick : ''} onChange={(e) => setPick(e.target.value)}>
            <option value="">The whole comparison</option>
            {(anchors ?? []).map((a) => (
              <option key={a.key} value={a.key}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
        {anchors && anchors.length > 0 && <p className="mt-1 text-xs text-gray-500">In the text and code views you can also double-click a changed line.</p>}
        <textarea
          className={cn(fieldClass, 'mt-2 min-h-[88px] w-full resize-y py-2')}
          value={text}
          maxLength={MAX_NOTE}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && add()}
          placeholder="Why it changed, who should check it, what to do next…"
          aria-label="Note text"
        />
        <button type="button" className={cn(smallButton, 'mt-2')} onClick={add} disabled={!text.trim()}>
          <Plus className="h-4 w-4" /> Add note
        </button>
      </PanelSection>

      <PanelSection title={notes.length ? `Notes (${notes.length})` : 'Notes'}>
        {notes.length === 0 ? (
          <p className="text-sm text-gray-500">No notes yet.</p>
        ) : (
          <ul className="space-y-1.5">
            {notes.map((n) => {
              const gone = n.anchor !== '' && anchors !== undefined && !live.has(n.anchor);
              return (
                <li key={n.id} className="rounded-lg border border-gray-100 p-2 text-[13px] dark:border-white/10">
                  <button type="button" className="block w-full truncate text-left text-xs font-medium text-ft-purple disabled:text-gray-400 dark:text-ft-violet" disabled={!n.anchor || gone} onClick={() => setPick(n.anchor)} title={gone ? 'This change is no longer in the result' : 'Write another note about this change'}>
                    {n.label}
                    {gone && ' (no longer in the result)'}
                  </button>
                  {editing?.id === n.id ? (
                    <>
                      <textarea className={cn(fieldClass, 'mt-1 min-h-[72px] w-full resize-y py-2')} value={editing.text} maxLength={MAX_NOTE} onChange={(e) => setEditing({ id: n.id, text: e.target.value })} aria-label="Edit note" autoFocus />
                      <span className="mt-1 flex gap-1">
                        <button
                          type="button"
                          className={smallButton}
                          disabled={!editing.text.trim()}
                          onClick={() => {
                            setNotes((all) => all.map((x) => (x.id === n.id ? { ...x, text: editing.text.trim() } : x)));
                            setEditing(null);
                          }}
                        >
                          Save
                        </button>
                        <button type="button" className={smallButton} onClick={() => setEditing(null)}>
                          Cancel
                        </button>
                      </span>
                    </>
                  ) : (
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-ft-ink dark:text-white">{n.text}</p>
                  )}
                  <span className="mt-1 flex items-center gap-1 text-xs text-gray-400">
                    {new Date(n.when).toLocaleString()}
                    <span className="flex-1" />
                    <button type="button" className="rounded p-1 hover:text-ft-ink dark:hover:text-white" aria-label="Edit note" onClick={() => setEditing({ id: n.id, text: n.text })}>
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" className="rounded p-1 hover:text-red-600" aria-label="Delete note" onClick={() => setNotes((all) => all.filter((x) => x.id !== n.id))}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </PanelSection>
    </>
  );
};
