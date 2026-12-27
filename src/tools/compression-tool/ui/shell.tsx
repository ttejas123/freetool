'use client';
/*
 * The studio's frame: one Editor whose top tab bar lists the workspaces. Each workspace renders
 * its own panel (left) and canvas; the input is shared, so switching workspaces keeps it.
 */
import React, { createContext, useContext } from 'react';
import { Maximize2, Minimize2, Archive, BarChart3, Binary, Boxes, BookOpen, Code2, FileCheck2, Gauge, Globe, Layers, PackageOpen, Package, Save, Sparkles, Type, Workflow } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Editor, toolbarSecondary } from '@/components/tools/Editor';
import type { PackStore } from '@/lib/pack/store';
import type { Source } from './kit';

export type WsId = 'compress' | 'decompress' | 'encode' | 'benchmark' | 'http' | 'serialize' | 'pipeline' | 'archives' | 'batch' | 'inspect' | 'checksums' | 'optimize' | 'dictionary' | 'code' | 'saved' | 'learn';

export const WORKSPACES: { id: WsId; label: string; icon: LucideIcon; blurb: string }[] = [
  { id: 'compress', label: 'Compress', icon: Package, blurb: 'Pack text or a file with any algorithm.' },
  { id: 'decompress', label: 'Decompress', icon: PackageOpen, blurb: 'Unpack with format detection.' },
  { id: 'encode', label: 'Encode', icon: Type, blurb: 'Base64, hex, Base32, Base58, Base85, URL and more.' },
  { id: 'benchmark', label: 'Benchmark', icon: BarChart3, blurb: 'Measure every algorithm and level on your data.' },
  { id: 'http', label: 'HTTP', icon: Globe, blurb: 'Simulate Content-Encoding for web responses.' },
  { id: 'serialize', label: 'Serialization', icon: Boxes, blurb: 'JSON vs MessagePack, CBOR, BSON, Protobuf, Avro, Arrow.' },
  { id: 'pipeline', label: 'Pipeline', icon: Workflow, blurb: 'Chain minify, serialize, compress and encode.' },
  { id: 'archives', label: 'Archives', icon: Archive, blurb: 'Open and create ZIP and TAR archives.' },
  { id: 'batch', label: 'Batch', icon: Layers, blurb: 'Compress many files at once.' },
  { id: 'inspect', label: 'Inspector', icon: Binary, blurb: 'Hex view, headers, histogram and entropy.' },
  { id: 'checksums', label: 'Checksums', icon: FileCheck2, blurb: 'SHA-2, CRC32, Adler-32 and round-trip checks.' },
  { id: 'optimize', label: 'Optimize', icon: Sparkles, blurb: 'Minify and find redundancy before compressing.' },
  { id: 'dictionary', label: 'Dictionary', icon: BookOpen, blurb: 'Train and test dictionaries for small payloads.' },
  { id: 'code', label: 'Code', icon: Code2, blurb: 'Snippets for ten languages.' },
  { id: 'saved', label: 'Saved', icon: Save, blurb: 'Presets, pipelines, history and settings.' },
  { id: 'learn', label: 'Guide', icon: Gauge, blurb: 'Compression, encoding and encryption explained.' },
];

export interface Studio {
  src: Source;
  setSrc: (s: Source) => void;
  ws: WsId;
  go: (ws: WsId) => void;
  note: (msg: string) => void;
  store: PackStore;
  /** Panel open state (controlled from the studio). */
  panelOpen: boolean;
  setPanelOpen: (v: boolean) => void;
  /** Footer message set by the studio (notes). */
  flash: string;
  /** Sends the current text to another FreeTool tool. */
  sendTo: (to: 'json-formatter' | 'data-converter' | 'data-visualizer' | 'diff-checker', text: string, name: string) => void;
  full: boolean;
  toggleFull: () => void;
}

export const StudioContext = createContext<Studio | null>(null);
export const useStudio = () => {
  const s = useContext(StudioContext);
  if (!s) throw new Error('useStudio outside the studio');
  return s;
};

export const Shell = ({
  panel,
  canvas,
  toolbar,
  actions,
  footer,
  aspect,
}: {
  panel: React.ReactNode;
  canvas: React.ReactNode;
  toolbar?: React.ReactNode;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  /** Page-shaped canvas (Compress / Decompress); otherwise the canvas fills the stage. */
  aspect?: number;
}) => {
  const s = useStudio();
  return (
    <Editor
      rail="top"
      hints="info"
      tabs={WORKSPACES.map((w) => ({ id: w.id, label: w.label, icon: w.icon, content: w.id === s.ws ? panel : null }))}
      tab={s.panelOpen ? s.ws : null}
      onTab={(id) => {
        if (id) {
          s.go(id as WsId);
          s.setPanelOpen(true);
        } else s.setPanelOpen(false);
      }}
      aspect={aspect ?? 1.4}
      fill={!aspect}
      canvas={canvas}
      toolbar={
        <>
          {toolbar}
          <button type="button" className={toolbarSecondary} onClick={s.toggleFull} aria-label={s.full ? 'Exit full screen' : 'Full screen'} title={s.full ? 'Exit full screen' : 'Full screen'}>
            {s.full ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </>
      }
      actions={actions}
      footer={s.flash || footer}
    />
  );
};
