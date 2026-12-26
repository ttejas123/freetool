'use client';

import { useSyncExternalStore } from 'react';
import { toolRegistry } from '@/tools/toolRegistry';

interface ToolRendererProps {
  toolPath: string;
  /** Shown in the published HTML, until the tool runs. */
  fallback: React.ReactNode;
}

const noSubscription = () => () => {};

/** The tools need the browser (files, canvas, storage), so only the page around them is in the HTML. */
export default function ToolRenderer({ toolPath, fallback }: ToolRendererProps) {
  const inBrowser = useSyncExternalStore(noSubscription, () => true, () => false);
  const tool = toolRegistry.find((t) => t.path === toolPath);
  if (!tool) return null;
  if (!inBrowser) return fallback;

  const ToolComponent = tool.component as React.ComponentType<object>;
  return <ToolComponent />;
}
