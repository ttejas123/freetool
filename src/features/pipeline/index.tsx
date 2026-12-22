'use client';

import { Sidebar } from './Sidebar';
import { PipelineCanvas } from './PipelineCanvas';
import { usePipelineStore } from './pipelineStore';
import { toolRegistry } from '@/tools/toolRegistry';
import { useHandoff } from '@/lib/handoff/useHandoff';
import { useToastStore } from '../../store/toastStore';

export default function PipelineBuilder() {
  // a palette sent from the Colour Palette tool arrives as a Colour Palette step with the colours as its input
  useHandoff('pipeline-builder', (h) => {
    const tool = toolRegistry.find((t) => t.id === 'color-palette');
    if (!tool || !h.colors.length) return;
    const store = usePipelineStore.getState();
    const n = store.nodes.length;
    store.addNode(tool, { x: 80 + n * 30, y: 80 + n * 30 });
    const added = usePipelineStore.getState().nodes.at(-1);
    // named colours go in as CSS variables, so the step keeps the names
    const input = h.names ? h.colors.map((c, i) => `--${h.names![i]}: ${c};`).join('\n') : h.colors.join('\n');
    if (added) store.updateNodeData(added.id, { input, config: { format: 'css' } });
    useToastStore.getState().addToast('Your palette is a new Colour Palette step. Choose its output format and run.', 'success');
  });

  return (
    <div className="flex flex-col h-[calc(100vh-8rem)] min-h-[600px] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden shadow-sm bg-white dark:bg-zinc-900">
      <div className="flex-1 flex overflow-hidden">
        <Sidebar />
        <PipelineCanvas />
      </div>
    </div>
  );
}
