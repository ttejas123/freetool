'use client';

/* "Remove" tab: subject presets, the removal engine and its settings, AI quality and model status. */
import { Box, Cpu, Eraser, Loader2, MousePointerClick, Pipette, Play, RotateCcw, Sparkles, Trash2, X } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { ColourField } from '@/components/tools/Studio';
import { Choice, Note, Range, Toggle, smallButton } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import { ENGINES, PRESETS, type EngineId, type EngineSettings, type PresetId } from '../core/presets';
import { MODELS, aiPlan, type ModelId, type Quality } from '../ai/models';
import type { BackendPref } from '../ai/session';
import type { CachedModel } from '../ai/fetchModel';
import type { AiTimings } from '../worker/protocol';
import type { Tool } from './Workspace';

export interface LastRun {
  backend: string;
  models: ModelId[];
  timings: AiTimings;
  notes: string[];
}

export const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
const ms = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`);

/** The run will use WebGPU (for models that benefit from it). */
export const usesGpu = (backend: BackendPref, webgpu: boolean | null) => backend !== 'wasm' && webgpu === true;

/** Models a run with these settings needs. */
export const modelsFor = (e: EngineSettings, gpu: boolean): ModelId[] => (e.engine === 'subject' ? ['sam-encoder', 'sam-decoder'] : e.engine === 'ai' || e.engine === 'box' ? [aiPlan(e.family, e.quality, gpu).model] : []);

export const RemovePanel = ({
  engine,
  set,
  preset,
  onPreset,
  tool,
  setTool,
  detected,
  onRun,
  onCancel,
  busy,
  stale,
  hasImage,
  cache,
  webgpu,
  backend,
  setBackend,
  lastRun,
  error,
  onClearCache,
  activeSubject,
  setActiveSubject,
}: {
  engine: EngineSettings;
  set: (patch: Partial<EngineSettings>, tag?: string) => void;
  preset: PresetId | null;
  onPreset: (id: PresetId) => void;
  tool: Tool;
  setTool: (t: Tool) => void;
  detected: { color: string; flat: boolean; screen: boolean } | null;
  onRun: () => void;
  onCancel: () => void;
  busy: boolean;
  stale: boolean;
  hasImage: boolean;
  cache: CachedModel[] | null;
  webgpu: boolean | null;
  backend: BackendPref;
  setBackend: (b: BackendPref) => void;
  lastRun: LastRun | null;
  error: { message: string; kind: string } | null;
  onClearCache: () => void;
  activeSubject: number;
  setActiveSubject: (i: number) => void;
}) => {
  const e = engine;
  const ai = ENGINES.find((x) => x.id === e.engine)?.ai ?? false;
  const gpu = usesGpu(backend, webgpu);
  const need = modelsFor(e, gpu);
  const cachedSet = new Set(cache?.filter((c) => c.cached).map((c) => c.id) ?? []);
  const toDownload = need.filter((m) => !cachedSet.has(m)).reduce((n, m) => n + MODELS[m].bytes, 0);
  const stored = cache?.filter((c) => c.cached).reduce((n, c) => n + c.bytes, 0) ?? 0;
  const pickTool = (t: Tool, label: string, icon: React.ReactNode) => (
    <button type="button" onClick={() => setTool(tool === t ? 'pan' : t)} aria-pressed={tool === t} className={cn(smallButton, 'w-full', tool === t && 'border-ft-purple bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet')}>
      {icon}
      {tool === t ? 'Click the image…' : label}
    </button>
  );

  return (
    <>
      <PanelSection title="Subject" hint="Each preset sets the engine, model and edge settings for that kind of picture.">
        <div className="grid grid-cols-3 gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              title={p.hint}
              aria-pressed={preset === p.id}
              onClick={() => onPreset(p.id)}
              className={cn(
                'h-10 rounded-lg border px-1.5 text-[13px] font-medium leading-tight transition-colors',
                preset === p.id ? 'border-ft-purple bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet' : 'border-gray-200 text-gray-700 hover:border-gray-900 dark:border-white/15 dark:text-gray-300 dark:hover:border-white',
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[13px] text-gray-500 dark:text-gray-400">{preset ? PRESETS.find((p) => p.id === preset)?.hint : 'Custom settings.'}</p>
        {detected && detected.screen && e.engine !== 'chroma' && <div className="mt-2"><Note>The border looks like a coloured screen. The Green screen preset may work better.</Note></div>}
        {detected && detected.flat && !detected.screen && e.engine === 'ai' && <div className="mt-2"><Note>The background is mostly one flat colour, so Logo / graphic (colour removal) may give sharper edges.</Note></div>}
      </PanelSection>

      <PanelSection title="Method">
        <div className="grid grid-cols-1 gap-1.5" role="radiogroup" aria-label="Removal method">
          {ENGINES.map((x) => (
            <button
              key={x.id}
              type="button"
              role="radio"
              aria-checked={e.engine === x.id}
              onClick={() => set({ engine: x.id as EngineId })}
              className={cn(
                'rounded-xl border px-3 py-2 text-left transition-colors',
                e.engine === x.id ? 'border-ft-purple bg-ft-lilac dark:bg-ft-purple/20' : 'border-gray-200 hover:border-gray-900 dark:border-white/15 dark:hover:border-white',
              )}
            >
              <span className="flex items-center justify-between gap-2 text-sm font-semibold text-ft-ink dark:text-white">
                {x.label}
                {x.ai && <span className="rounded-full bg-ft-mist px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:bg-white/10 dark:text-gray-300">AI</span>}
              </span>
              <span className="mt-0.5 block text-[13px] text-gray-500 dark:text-gray-400">{x.hint}</span>
            </button>
          ))}
        </div>
      </PanelSection>

      {(e.engine === 'ai' || e.engine === 'box') && (
        <PanelSection title="AI model">
          <div className="-my-2">
            <Choice
              label="Subject type"
              value={e.family}
              onChange={(v) => set({ family: v })}
              options={[
                { value: 'general', label: 'Any subject', title: 'ISNet / U²-Netp: products, animals, objects, people' },
                { value: 'portrait', label: 'People', title: 'MODNet portrait matting: soft hair edges; not for objects' },
              ]}
            />
            <Choice
              label="Quality"
              value={e.quality}
              onChange={(v) => set({ quality: v as Quality })}
              options={[
                { value: 'fast', label: 'Fast' },
                { value: 'balanced', label: 'Balanced' },
                { value: 'high', label: 'High' },
              ]}
            />
          </div>
          <p className="text-[13px] text-gray-500 dark:text-gray-400">{aiPlan(e.family, e.quality, gpu).summary}.</p>
        </PanelSection>
      )}

      {e.engine === 'box' && (
        <PanelSection title="Box">
          {pickTool('box', e.box ? 'Draw the box again' : 'Draw a box', <Box className="w-4 h-4" />)}
          <p className="mt-2 text-[13px] text-gray-500 dark:text-gray-400">{e.box ? 'Only the area inside the box is kept.' : 'Drag on the image around the subject.'}</p>
          {e.box && (
            <button type="button" className={cn(smallButton, 'mt-2')} onClick={() => set({ box: null })}>
              <X className="w-4 h-4" /> Clear box
            </button>
          )}
        </PanelSection>
      )}

      {e.engine === 'subject' && (
        <PanelSection title="Subjects" hint="Click a subject to keep it (green). Right-click or Alt-click what to leave out (red). Each subject is selected separately and combined.">
          {pickTool('point', 'Add points', <MousePointerClick className="w-4 h-4" />)}
          <div className="mt-3 space-y-1.5">
            {(e.subjects.length ? e.subjects : [{ points: [] }]).map((s, i) => (
              <div key={i} className={cn('flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm', activeSubject === i ? 'border-ft-purple bg-ft-lilac/60 dark:bg-ft-purple/15' : 'border-gray-200 dark:border-white/15')}>
                <button type="button" className="flex-1 text-left font-medium text-ft-ink dark:text-white" onClick={() => setActiveSubject(i)} aria-pressed={activeSubject === i}>
                  Subject {i + 1}
                  <span className="ml-2 text-[13px] font-normal text-gray-500">
                    {s.points.filter((p) => p.positive).length} in · {s.points.filter((p) => !p.positive).length} out
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Remove subject ${i + 1}`}
                  className="w-7 h-7 grid place-items-center rounded-md text-gray-400 hover:text-ft-ink hover:bg-ft-mist dark:hover:bg-white/10"
                  onClick={() => {
                    set({ subjects: e.subjects.filter((_, k) => k !== i) });
                    setActiveSubject(Math.max(0, Math.min(activeSubject, e.subjects.length - 2)));
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className={smallButton}
              disabled={!e.subjects[e.subjects.length - 1]?.points.length || e.subjects.length >= 12}
              onClick={() => {
                set({ subjects: [...e.subjects, { points: [] }] });
                setActiveSubject(e.subjects.length);
                setTool('point');
              }}
            >
              Add another subject
            </button>
            <button
              type="button"
              className={smallButton}
              disabled={!e.subjects[activeSubject]?.points.length}
              onClick={() => set({ subjects: e.subjects.map((s, i) => (i === activeSubject ? { points: s.points.slice(0, -1) } : s)) })}
            >
              <RotateCcw className="w-4 h-4" /> Last point
            </button>
          </div>
          <p className="mt-2 text-[13px] text-gray-500 dark:text-gray-400">The first click studies the whole image (a few seconds); later clicks are quick.</p>
        </PanelSection>
      )}

      {e.engine === 'chroma' && (
        <PanelSection title="Key colour">
          <ColourField id="rb-key" label="Screen colour" value={e.keyColor} onChange={(v) => set({ keyColor: v }, 'key')} />
          <div className="mt-2 grid grid-cols-2 gap-2">
            {pickTool('key', 'Pick from image', <Pipette className="w-4 h-4" />)}
            <button type="button" className={smallButton} disabled={!detected} onClick={() => detected && set({ keyColor: detected.color })} title="Use the colour found around the image border">
              Use border colour
            </button>
          </div>
          <Range id="rb-ktol" label="Tolerance" value={e.keyTolerance} min={0} max={100} unit="%" onChange={(v) => set({ keyTolerance: v }, 'ktol')} hint="How far from the key colour still counts as screen." />
          <Range id="rb-ksoft" label="Edge softness" value={e.keySoftness} min={0} max={100} unit="%" onChange={(v) => set({ keySoftness: v }, 'ksoft')} />
        </PanelSection>
      )}

      {e.engine === 'colour' && (
        <PanelSection title="Colours to remove">
          {pickTool('sample', 'Pick colours', <Pipette className="w-4 h-4" />)}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {e.samples.length === 0 && <span className="text-[13px] text-gray-500 dark:text-gray-400">No colours yet. Click the background.</span>}
            {e.samples.map((s, i) => (
              <button
                key={i}
                type="button"
                title={`${s.color}: click to remove from the list`}
                aria-label={`Remove colour ${s.color}`}
                onClick={() => set({ samples: e.samples.filter((_, k) => k !== i) })}
                className="group relative w-9 h-9 rounded-lg ring-1 ring-black/10 dark:ring-white/20"
                style={{ background: s.color }}
              >
                <X className="absolute inset-0 m-auto w-4 h-4 text-white opacity-0 group-hover:opacity-100 drop-shadow" />
              </button>
            ))}
          </div>
          <Toggle label="Connected areas only" checked={e.contiguous} onChange={(v) => set({ contiguous: v })} hint={e.contiguous ? 'Removes only areas joined to where you clicked (like a paint bucket).' : 'Removes the colour everywhere, including inside the subject.'} />
          <Range id="rb-ctol" label="Tolerance" value={e.colourTolerance} min={0} max={100} unit="%" onChange={(v) => set({ colourTolerance: v }, 'ctol')} />
          <Range id="rb-csoft" label="Edge softness" value={e.colourSoftness} min={0} max={100} unit="%" onChange={(v) => set({ colourSoftness: v }, 'csoft')} />
        </PanelSection>
      )}

      {ai && (
        <PanelSection>
          {busy ? (
            <button type="button" onClick={onCancel} className={cn(smallButton, 'w-full h-11')}>
              <Loader2 className="w-4 h-4 animate-spin" /> Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={onRun}
              disabled={!hasImage || (e.engine === 'box' && !e.box) || (e.engine === 'subject' && !e.subjects.some((s) => s.points.some((p) => p.positive)))}
              className="h-11 w-full rounded-xl bg-ft-purple px-4 text-sm font-semibold text-white inline-flex items-center justify-center gap-2 hover:bg-brand-700 disabled:opacity-50 transition-colors"
            >
              {stale ? <Play className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
              {stale ? 'Run with these settings' : 'Remove background'}
            </button>
          )}
          {toDownload > 0 && !busy && (
            <p className="mt-2 text-[13px] text-gray-500 dark:text-gray-400">
              First use downloads {mb(toDownload)} of model files from Hugging Face. They are stored in this browser, so later runs work without downloading again. Your image is not sent anywhere.
            </p>
          )}
          {error && (
            <div className="mt-3 space-y-2">
              <Note tone="error">{error.message}</Note>
              {error.kind !== 'cancelled' && (
                <button type="button" className={smallButton} onClick={onRun}>
                  <RotateCcw className="w-4 h-4" /> Try again
                </button>
              )}
            </div>
          )}
        </PanelSection>
      )}

      {ai && (
        <PanelSection title="AI engine" hint="Runs on this device. WebGPU uses the graphics card when the browser allows it; otherwise the CPU (WebAssembly).">
          <div className="-my-2">
            <Choice
              value={backend}
              onChange={setBackend}
              options={[
                { value: 'auto', label: 'Automatic' },
                { value: 'webgpu', label: 'WebGPU', title: webgpu === false ? 'Not available in this browser' : 'Graphics card' },
                { value: 'wasm', label: 'CPU' },
              ]}
            />
          </div>
          <p className="text-[13px] text-gray-500 dark:text-gray-400">
            <Cpu className="inline w-3.5 h-3.5 mr-1 -mt-0.5" />
            WebGPU {webgpu === null ? 'not checked yet' : webgpu ? 'is available' : 'isn’t available here: the CPU is used'}.
          </p>
          {lastRun && (
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[13px]">
              <dt className="text-gray-500">Last run on</dt>
              <dd className="text-ft-ink dark:text-white">{lastRun.backend === 'webgpu' ? 'WebGPU' : 'CPU (WASM)'}</dd>
              <dt className="text-gray-500">Model</dt>
              <dd className="text-ft-ink dark:text-white">{lastRun.models.map((m) => MODELS[m].label).join(', ')}</dd>
              {lastRun.timings.download > 0 && (
                <>
                  <dt className="text-gray-500">Download</dt>
                  <dd className="tabular-nums text-ft-ink dark:text-white">{ms(lastRun.timings.download)}</dd>
                </>
              )}
              {lastRun.timings.init > 0 && (
                <>
                  <dt className="text-gray-500">Start-up</dt>
                  <dd className="tabular-nums text-ft-ink dark:text-white">{ms(lastRun.timings.init)}</dd>
                </>
              )}
              <dt className="text-gray-500">Inference</dt>
              <dd className="tabular-nums text-ft-ink dark:text-white">{ms(lastRun.timings.infer)}</dd>
              <dt className="text-gray-500">Mask resizing</dt>
              <dd className="tabular-nums text-ft-ink dark:text-white">{ms(lastRun.timings.post)}</dd>
            </dl>
          )}
          {lastRun?.notes.map((n) => (
            <div key={n} className="mt-2">
              <Note tone="warn">{n}</Note>
            </div>
          ))}
          <div className="mt-3 flex items-center justify-between gap-2 text-[13px] text-gray-500 dark:text-gray-400">
            <span>{cache ? (stored ? `${mb(stored)} of models stored in this browser` : 'No models stored yet') : 'Checking stored models…'}</span>
            <button type="button" className={smallButton} disabled={!stored || busy} onClick={onClearCache}>
              <Eraser className="w-4 h-4" /> Clear
            </button>
          </div>
        </PanelSection>
      )}
    </>
  );
};
