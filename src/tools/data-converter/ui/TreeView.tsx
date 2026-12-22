'use client';

/* A row as a tree: lists and objects open and close; values keep their exact text. */
import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TreeNode } from '../worker/protocol';

const KIND_CLASS: Record<TreeNode['kind'], string> = {
  null: 'text-gray-400 italic',
  bool: 'text-ft-purple dark:text-ft-violet',
  number: 'text-sky-700 dark:text-sky-300 tabular-nums',
  text: 'text-ft-ink dark:text-gray-100',
  date: 'text-emerald-700 dark:text-emerald-300',
  binary: 'text-gray-500',
  list: 'text-gray-500',
  struct: 'text-gray-500',
};

const Item = ({ node, depth, open: startOpen }: { node: TreeNode; depth: number; open: boolean }) => {
  const [open, setOpen] = useState(startOpen);
  const branch = !!node.children;
  return (
    <li role="treeitem" aria-expanded={branch ? open : undefined} aria-level={depth + 1} aria-selected={false}>
      <div className="flex items-start gap-1.5 py-1 rounded-lg hover:bg-ft-mist dark:hover:bg-white/5" style={{ paddingLeft: depth * 18 }}>
        {branch ? (
          <button type="button" onClick={() => setOpen(!open)} aria-label={open ? `Close ${node.key}` : `Open ${node.key}`} className="mt-0.5 w-5 h-5 shrink-0 grid place-items-center rounded text-gray-500 hover:text-ft-ink dark:hover:text-white">
            <ChevronRight className={cn('w-4 h-4 transition-transform', open && 'rotate-90')} />
          </button>
        ) : (
          <span className="w-5 shrink-0" />
        )}
        <span className="shrink-0 text-[13px] font-medium text-gray-700 dark:text-gray-300">{node.key}</span>
        <span className={cn('min-w-0 text-[13px] break-words whitespace-pre-wrap', KIND_CLASS[node.kind])}>{node.kind === 'text' ? `“${node.text}”` : node.text}</span>
      </div>
      {branch && open && (
        <ul role="group">
          {node.children!.map((c, i) => (
            <Item key={`${c.key}:${i}`} node={c} depth={depth + 1} open={false} />
          ))}
          {node.size !== undefined && node.size > node.children!.length && <li className="py-1 text-[12px] text-gray-400" style={{ paddingLeft: (depth + 1) * 18 + 26 }}>and {(node.size - node.children!.length).toLocaleString()} more</li>}
        </ul>
      )}
    </li>
  );
};

export const TreeView = ({ node }: { node: TreeNode }) => (
  <ul role="tree" aria-label={node.key} className="p-4 sm:p-6">
    <Item node={node} depth={0} open />
  </ul>
);
