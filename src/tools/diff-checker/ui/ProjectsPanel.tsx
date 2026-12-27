'use client';

/*
 * Saved projects: the whole comparison (mode, settings, inputs, notes) kept under a name in this
 * browser, only when the person presses Save. Projects can be exported as a .diffproj file and
 * imported in another browser.
 */
import { useEffect, useRef, useState } from 'react';
import { Download, FolderOpen, Save, Trash2, Upload } from 'lucide-react';
import { cn } from '@/lib/utils';
import { deleteProject, listProjects, loadProject, packProject, saveProject, unpackProject, type Project, type ProjectMeta } from '@/lib/compare/projects';
import { safeName } from '@/lib/compare/report';
import { PanelSection } from '@/components/tools/Editor';
import { Note, smallButton } from '@/components/tools/PanelControls';
import { fieldClass } from '@/components/tools/Studio';
import { fmtBytes, saveBytes } from './kit';

const field = cn(fieldClass, 'h-10');

export const ProjectsPanel = ({
  snapshot,
  current,
  defaultName,
  onOpen,
  onSaved,
  warning,
}: {
  /** The comparison as it is now, as a project with this id and name. */
  snapshot: (id: string | null, name: string) => Project;
  /** Id and name of the project that is open, if any. */
  current: { id: string; name: string } | null;
  defaultName: string;
  onOpen: (p: Project) => void;
  /** After a save: the comparison on screen is now this project. */
  onSaved: (p: Project) => void;
  /** Shown above Save (e.g. folders picked from disk are not kept). */
  warning?: string;
}) => {
  const [list, setList] = useState<ProjectMeta[]>([]);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const load = () =>
    listProjects()
      .then(setList)
      .catch((e: Error) => setMsg({ tone: 'error', text: e.message }));
  useEffect(() => {
    void load();
  }, []);

  const shownName = name || current?.name || defaultName;
  const save = async (asNew: boolean) => {
    setBusy(true);
    try {
      const p = snapshot(asNew ? null : (current?.id ?? null), shownName.trim() || defaultName);
      await saveProject(p);
      onSaved(p);
      setName('');
      setMsg({ tone: 'info', text: `Saved “${p.name}” in this browser.` });
      await load();
    } catch (e) {
      setMsg({ tone: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const open = async (id: string) => {
    const p = await loadProject(id).catch(() => undefined);
    if (!p) return setMsg({ tone: 'error', text: 'This project could not be read.' });
    onOpen(p);
    setMsg({ tone: 'info', text: `Opened “${p.name}”.` });
  };
  const exportOne = async (id: string) => {
    const p = await loadProject(id).catch(() => undefined);
    if (p) saveBytes(packProject(p), `${safeName(p.name)}.diffproj`, 'application/zip');
  };
  const importFile = async (f: File) => {
    setBusy(true);
    try {
      const p = unpackProject(new Uint8Array(await f.arrayBuffer()));
      await saveProject(p);
      onOpen(p);
      setMsg({ tone: 'info', text: `Imported and opened “${p.name}”.` });
      await load();
    } catch (e) {
      setMsg({ tone: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <PanelSection title="Projects" hint="Saving keeps both inputs, settings and notes in this browser so you can come back to them. Nothing is uploaded. Up to 100 MB per project.">
      {warning && <Note tone="warn">{warning}</Note>}
      <label className="block text-sm text-gray-600 dark:text-gray-300">
        Name
        <input className={cn(field, 'mt-1')} value={shownName} onChange={(e) => setName(e.target.value)} maxLength={200} />
      </label>
      <span className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" className={smallButton} disabled={busy} onClick={() => void save(false)}>
          <Save className="h-4 w-4" /> {current ? 'Save changes' : 'Save project'}
        </button>
        {current && (
          <button type="button" className={smallButton} disabled={busy} onClick={() => void save(true)}>
            Save as new
          </button>
        )}
        <button type="button" className={smallButton} disabled={busy} onClick={() => file.current?.click()}>
          <Upload className="h-4 w-4" /> Import
        </button>
        <input
          ref={file}
          type="file"
          accept=".diffproj,application/zip"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void importFile(f);
          }}
        />
      </span>
      {msg && (
        <div className="mt-2">
          <Note tone={msg.tone}>{msg.text}</Note>
        </div>
      )}
      {list.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {list.map((p) => (
            <li key={p.id} className={cn('rounded-lg border p-2 text-[13px]', current?.id === p.id ? 'border-ft-purple' : 'border-gray-100 dark:border-white/10')}>
              <span className="block truncate font-medium text-ft-ink dark:text-white">{p.name}</span>
              <span className="block truncate text-xs text-gray-500">
                {p.mode} · {p.nameA || 'First'} ↔ {p.nameB || 'Second'}
              </span>
              <span className="block truncate text-xs text-gray-500">
                {new Date(p.updated).toLocaleString()} · {fmtBytes(p.bytes)}
                {p.notes ? ` · ${p.notes} ${p.notes === 1 ? 'note' : 'notes'}` : ''}
              </span>
              <span className="mt-1 flex gap-1">
                <button type="button" className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs text-gray-500 hover:text-ft-ink dark:hover:text-white" onClick={() => void open(p.id)}>
                  <FolderOpen className="h-3.5 w-3.5" /> Open
                </button>
                <button type="button" className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs text-gray-500 hover:text-ft-ink dark:hover:text-white" onClick={() => void exportOne(p.id)} title="Download as a .diffproj file to open in another browser">
                  <Download className="h-3.5 w-3.5" /> Export
                </button>
                <span className="flex-1" />
                <button
                  type="button"
                  className="rounded p-1 text-gray-400 hover:text-red-600"
                  aria-label={`Delete ${p.name}`}
                  onClick={async () => {
                    if (!window.confirm(`Delete “${p.name}” from this browser?`)) return;
                    await deleteProject(p.id);
                    await load();
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </PanelSection>
  );
};
